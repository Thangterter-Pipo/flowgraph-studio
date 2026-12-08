import { FLOW_PROMPT_SAFE_LIMIT, normalizeComposerPrompt } from '../../shared/generationPreflight';
import { collectDownstreamNodeIds, resetRuntimeStateForNodes } from '../../ui/studio/reverseSyncInvalidation';
import { evaluateContinueSafety, PAID_MEDIA_KINDS } from '../policies/RecoveryPolicy';
import { qcShotPrompt } from '../qcPromptIdentity';
import { prepareQcRepairPlan } from '../qcRepairPlan';
import { rejectQcStyleDrift } from '../qcStyleGuard';
import { readVisionReviews } from '../visionQcEvidence';
import type { VisionFinding, VisionReview } from '../visionQcReview';
import { isCurrentAutoReview, SHOT_KINDS, type QcSnapshot } from './AutonomousVisualQc';
import { compressRepairPrompt } from './PromptCompressor';
import { computeDefaultMaxRepairCredits, estimateNodesCredits } from './RepairLedger';
import {
  resolveUpstreamKeyframeTarget,
  selectSelectiveRepairStrategy,
  type DiagnosableFinding,
} from './RepairStrategySelector';

const EXPLICIT_WARDROBE_LOCK_RE =
  /\b(?:apron|coat|jacket|t-shirt|tee|shirt|dress|trousers|pants|shorts|sandals|shoes|hat|uniform|outfit|wardrobe)\b/i;

function isFindingActionableForSelectiveRepair(
  finding: VisionFinding,
  shot: QcSnapshot['nodes'][number],
  review: VisionReview & { referenceMediaIds?: string[] },
  s: QcSnapshot,
): boolean {
  if (finding.severity !== 'high' || !finding.suggestion.trim()) return false;
  const typed = finding as DiagnosableFinding;

  // Artifacts / overlays / watermarks are handled by 0-credit postprocess, never paid prompt rerender.
  if (finding.category === 'artifact' || typed.defectType === 'unexpected_text') return false;

  const hasUpstreamKeyframe = Boolean(resolveUpstreamKeyframeTarget(shot, s.nodes, s.edges));
  const hasVerifiedCanonRef =
    review.referenceFrameCount === 1 &&
    Boolean(review.referenceMediaIds?.some((id) => s.bible.characters.some((c) => c.referenceMediaId === id))) &&
    s.edges.filter((e) => e.target === shot.id && e.targetHandle === 'references').length <= 1;

  if (finding.category === 'identity') {
    return hasVerifiedCanonRef || hasUpstreamKeyframe || typed.failureCause === 'CHARACTER_IDENTITY_DRIFT';
  }

  if (finding.category === 'wardrobe') {
    const promptAndBible = `${qcShotPrompt(shot, s.nodes, s.edges)} ${s.bible.characters.map((c) => c.description).join(' ')} ${finding.observation}`;
    return (
      hasVerifiedCanonRef ||
      hasUpstreamKeyframe ||
      typed.failureCause === 'WARDROBE_PROP_COLOR_DRIFT' ||
      EXPLICIT_WARDROBE_LOCK_RE.test(promptAndBible)
    );
  }

  if (finding.category === 'motion') {
    const hasTemporalEvidence =
      Boolean(typed.defectType) ||
      Boolean(typed.failureCause) ||
      Boolean((review as unknown as { temporal?: unknown }).temporal) ||
      /\b(?:action\s+overload|duration\s+insufficient|truncated\s+before\s+completion|too\s+many\s+actions|split\s+shot)\b/i.test(
        `${finding.observation} ${finding.suggestion}`,
      );
    return hasTemporalEvidence;
  }

  return ['composition', 'location', 'style', 'action', 'other'].includes(finding.category);
}

export function planSelectiveRepair(
  s: QcSnapshot,
  nodeId: string,
  reviews: VisionReview[] = readVisionReviews(s.projectId),
  revisedPrompt?: string,
  options?: { maxRepairCredits?: number },
) {
  if (revisedPrompt === null || revisedPrompt === '') revisedPrompt = undefined;
  const shot = s.nodes.find((n) => n.id === nodeId);
  const review = reviews.find((r) => r.nodeId === nodeId);
  if (!shot || (!SHOT_KINDS.has(shot.data.kind) && shot.data.kind !== 't2i') || !isCurrentAutoReview(review, shot, s)) {
    throw Error('REPAIR_CURRENT_AUTO_QC_REQUIRED');
  }
  if (review.verdict === 'acceptable') throw Error('REPAIR_REVIEW_NOT_CONFIRMED');

  const highFindings = review.findings.filter((f) => f.severity === 'high' && !!f.suggestion.trim());
  const preDiagnosis = highFindings.length
    ? selectSelectiveRepairStrategy({
        projectId: s.projectId,
        nodeId,
        nodes: s.nodes,
        edges: s.edges,
        bible: s.bible,
        review,
        findings: highFindings,
      })
    : undefined;

  if (preDiagnosis?.primaryStrategy === 'record_model_limitation_and_stop') {
    throw Error('MODEL_LIMITATION_RECORDED');
  }
  if (
    preDiagnosis?.primaryStrategy === 'change_transition_boundary' &&
    preDiagnosis.continuityQuarantine?.quarantineAction === 'switch_to_anchored_keyframe_i2v'
  ) {
    throw Error('CONTINUITY_CHAIN_POISONED_SWITCH_TO_KEYFRAME');
  }

  // Ambiguous motion, watermark/overlay, or identity without an actual anchor cannot justify rerender.
  const actionable = review.findings.filter((f) => isFindingActionableForSelectiveRepair(f, shot, review, s));

  if (
    review.verdict === 'needs_review' &&
    (!actionable.length ||
      review.briefCoverage !== 'complete_input' ||
      review.limitations.some((l) => /truncat|incomplete (?:brief|prompt)/i.test(l)) ||
      actionable.some((f) => /\b(?:unclear|cannot confirm|cannot verify|possibly|may be|uncertain)\b/i.test(f.observation)))
  ) {
    throw Error('REPAIR_REVIEW_NOT_CONFIRMED');
  }
  if (!actionable.length) throw Error('REPAIR_NEEDS_HUMAN_REVIEW');

  const plan = prepareQcRepairPlan({ ...s, nodeId, review: { ...review, findings: actionable } });

  // Preview longer suggestions honestly: never silently truncate the original locks.
  const compression =
    revisedPrompt === undefined ? compressRepairPrompt(plan.originalPrompt, plan.proposedPrompt, actionable) : undefined;
  const proposed =
    revisedPrompt === undefined
      ? (compression?.prompt ?? normalizeComposerPrompt(plan.proposedPrompt))
      : normalizeComposerPrompt(revisedPrompt);

  if (
    revisedPrompt !== undefined &&
    (typeof revisedPrompt !== 'string' ||
      !proposed ||
      proposed === normalizeComposerPrompt(plan.originalPrompt) ||
      proposed.length > FLOW_PROMPT_SAFE_LIMIT)
  ) {
    throw Error('REPAIR_INVALID_COMPACT_PROMPT');
  }

  const promptBudgetOk = proposed.length <= FLOW_PROMPT_SAFE_LIMIT;
  if (rejectQcStyleDrift(plan.originalPrompt, proposed)) throw Error('QC_STYLE_DRIFT');
  plan.proposedPrompt = proposed;

  const affected = collectDownstreamNodeIds([plan.targetNodeId], s.edges);
  const affectedGeneration = s.nodes.filter((n) => affected.has(n.id) && PAID_MEDIA_KINDS.has(n.data.kind)).map((n) => n.id);
  const preserve = s.nodes
    .filter((n) => !affected.has(n.id) && n.data.status === 'success' && PAID_MEDIA_KINDS.has(n.data.kind))
    .map((n) => n.id);

  // Simulate the edit, compare the real runtime Continue planner. Never claim unrelated media is safe if its receipt is stale.
  const candidate = resetRuntimeStateForNodes(
    s.nodes.map((n) =>
      n.id === plan.targetNodeId
        ? { ...n, data: { ...n.data, config: { ...n.data.config, prompt: plan.proposedPrompt } } }
        : n,
    ),
    affected,
  );
  const safety = evaluateContinueSafety(s.projectId, candidate, s.edges);
  const outsideGeneration = safety.runtime.run.filter(
    (id) => !affected.has(id) && s.nodes.some((n) => n.id === id && PAID_MEDIA_KINDS.has(n.data.kind)),
  );

  const creditEstimate = estimateNodesCredits(s.nodes.filter((n) => affectedGeneration.includes(n.id)));
  const { baseWorkflowCredits, maxRepairCredits: defaultMaxRepairCredits } = computeDefaultMaxRepairCredits(s.nodes);
  const maxRepairCredits = options?.maxRepairCredits ?? defaultMaxRepairCredits;

  return {
    ...plan,
    confirmed: true,
    confirmationBasis: 'current_source_bound_high_severity_finding' as const,
    sourceFingerprint: review.sourceFingerprint,
    checkedAt: review.checkedAt,
    affectedNodeIds: [...affected],
    regenerateNodeIds: affectedGeneration,
    preserveNodeIds: preserve,
    unrelatedGenerationNodeIds: outsideGeneration,
    successfulPaidAtRisk: safety.successfulPaidAtRisk,
    estimatedCredits: creditEstimate.knownCredits,
    baseWorkflowCredits,
    maxRepairCredits,
    compressionMethod: compression?.method ?? (revisedPrompt !== undefined ? 'reviewed-replacement' : 'blocked'),
    promptBudgetOk,
    promptLength: proposed.length,
    revisedPrompt: revisedPrompt === undefined ? undefined : proposed,
    blockers: [
      ...(!promptBudgetOk
        ? [
            'REPAIR_PROMPT_BUDGET_EXCEEDED: compact the full original and QC findings together, preserving locks; submit revisedPrompt for explicit approval.',
          ]
        : []),
      ...(!safety.allowed || outsideGeneration.length ? ['SELECTIVE_CONTINUE_NOT_SAFE'] : []),
    ],
    canContinueSelectively: promptBudgetOk && safety.allowed && outsideGeneration.length === 0,
    note: 'Preview only; dependent continuous shots may also require regeneration. Never restart the entire workflow for a QC edit.',
  };
}
