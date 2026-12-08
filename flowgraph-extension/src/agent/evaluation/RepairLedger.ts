import { estimateCreditConsumption, type CreditEstimateResult } from '../../engine/WorkflowPreflightEngine';
import type { NodeSpecForValidation } from '../../runtime/GraphValidator';
import type { FlowNode } from '../../ui/studio/model';
import { portsForKind } from '../../ui/studio/ports';
import { PAID_MEDIA_KINDS } from '../policies/RecoveryPolicy';
import { qcPromptFingerprint, qcShotPrompt } from '../qcPromptIdentity';
import type { VisionReview } from '../visionQcReview';
import { isCurrentAutoReview, type QcSnapshot } from './AutonomousVisualQc';
import {
  classifyFindingCauses,
  diagnoseFailureCauses,
  isFailureCauseCode,
  isRepairStrategyKind,
  resolveUnsharedPromptTarget,
  resolveUpstreamKeyframeTarget,
  type DiagnosableFinding,
  type FailureCauseCode,
  type RepairScope,
  type RepairStrategyKind,
} from './RepairStrategySelector';

export const MAX_RECORDS = 100;
export const MAX_LINEAGE_ATTEMPTS = 2;
export const MAX_ATTEMPTS = MAX_LINEAGE_ATTEMPTS;
export const MAX_WORKFLOW_REPAIR_ATTEMPTS = 6;

const VALID_REPAIR_SCOPES: ReadonlySet<string> = new Set([
  'shot_prompt',
  'upstream_keyframe',
  'upstream_continuity_source',
  'node_config',
  'graph_structure',
  'local_postprocess',
  'none',
]);

export type Attempt = {
  nodeId: string;
  mediaId: string;
  bibleRevision: number;
  sourceFingerprint: string;
  proposedFingerprint: string;
  beforeHigh: number;
  beforeMedium: number;
  createdAt: number;
  state: 'authorized_edit' | 'applied';
  targetNodeId?: string;
  failureCauses?: FailureCauseCode[];
  strategy?: RepairStrategyKind;
  estimatedCredits?: number;
  repairScope?: RepairScope;
};

export type Ledger = {
  version: 1;
  projectId: string;
  attempts: Attempt[];
};

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export interface RepairHistoryOptions {
  targetNodeId?: string;
  lineageNodeIds?: readonly string[];
  currentFailureCauses?: readonly FailureCauseCode[];
  haltOnNonImprovement?: boolean;
  nextEstimatedCredits?: number;
  regenerateNodeIds?: readonly string[];
  maxRepairCredits?: number;
  maxWorkflowAttempts?: number;
  maxLineageAttempts?: number;
  strategy?: RepairStrategyKind;
}

const key = (id: string) => {
  if (!/^[\w-]{1,128}$/.test(id)) throw Error('INVALID_REPAIR_PROJECT');
  return 'flowgraph.repairLedger.v1.' + id;
};

const fp = (v: unknown) => typeof v === 'string' && /^v1-[a-z0-9]+-[a-f0-9]+$/.test(v);

function validOptionalAttemptFields(a: Attempt): boolean {
  if (a.targetNodeId !== undefined && (typeof a.targetNodeId !== 'string' || !a.targetNodeId || a.targetNodeId.length > 128)) {
    return false;
  }
  if (
    a.failureCauses !== undefined &&
    (!Array.isArray(a.failureCauses) || a.failureCauses.length > 14 || a.failureCauses.some((c) => !isFailureCauseCode(c)))
  ) {
    return false;
  }
  if (a.strategy !== undefined && !isRepairStrategyKind(a.strategy)) {
    return false;
  }
  if (
    a.estimatedCredits !== undefined &&
    (typeof a.estimatedCredits !== 'number' || !Number.isFinite(a.estimatedCredits) || a.estimatedCredits < 0 || a.estimatedCredits > 100000)
  ) {
    return false;
  }
  if (a.repairScope !== undefined && (typeof a.repairScope !== 'string' || !VALID_REPAIR_SCOPES.has(a.repairScope))) {
    return false;
  }
  return true;
}

export function estimateNodesCredits(nodes: readonly FlowNode[]): CreditEstimateResult {
  const specs: NodeSpecForValidation[] = nodes.map((n) => {
    const ports = portsForKind(n.data.kind);
    return {
      id: n.id,
      kind: n.data.kind,
      inputs: ports.inputs,
      outputs: ports.outputs,
      config: n.data.config,
    };
  });
  return estimateCreditConsumption(specs);
}

export function computeDefaultMaxRepairCredits(nodes: readonly FlowNode[]): {
  baseWorkflowCredits: number;
  maxRepairCredits: number;
} {
  const paidNodes = nodes.filter((n) => PAID_MEDIA_KINDS.has(n.data.kind));
  const estimate = estimateNodesCredits(paidNodes);
  const baseWorkflowCredits = estimate.knownCredits;
  const maxRepairCredits = Math.max(40, Math.round(baseWorkflowCredits * 0.3));
  return { baseWorkflowCredits, maxRepairCredits };
}

export function readRepairLedger(projectId: string, storage: Pick<Storage, 'getItem'> = localStorage): Ledger {
  const raw = storage.getItem(key(projectId));
  if (!raw) return { version: 1, projectId, attempts: [] };
  if (raw.length > 100000) throw Error('REPAIR_LEDGER_INVALID');
  const j = JSON.parse(raw) as Ledger;
  if (
    !j ||
    j.version !== 1 ||
    j.projectId !== projectId ||
    !Array.isArray(j.attempts) ||
    j.attempts.length > MAX_RECORDS ||
    j.attempts.some(
      (a) =>
        !a ||
        typeof a.nodeId !== 'string' ||
        a.nodeId.length > 128 ||
        typeof a.mediaId !== 'string' ||
        a.mediaId.length > 256 ||
        !Number.isSafeInteger(a.bibleRevision) ||
        !fp(a.sourceFingerprint) ||
        !fp(a.proposedFingerprint) ||
        !Number.isSafeInteger(a.beforeHigh) ||
        a.beforeHigh < 0 ||
        a.beforeHigh > 12 ||
        !Number.isSafeInteger(a.beforeMedium) ||
        a.beforeMedium < 0 ||
        a.beforeMedium > 12 ||
        !Number.isFinite(a.createdAt) ||
        !['authorized_edit', 'applied'].includes(a.state) ||
        !validOptionalAttemptFields(a),
    )
  ) {
    throw Error('REPAIR_LEDGER_INVALID');
  }
  return j;
}

function collectLineageIds(s: QcSnapshot, nodeId: string, options?: RepairHistoryOptions): Set<string> {
  const lineageIds = new Set<string>([nodeId]);
  if (options?.targetNodeId) lineageIds.add(options.targetNodeId);
  for (const extra of options?.lineageNodeIds ?? []) lineageIds.add(extra);

  const n = s.nodes.find((x) => x.id === nodeId);
  if (n) {
    const directPrompt = resolveUnsharedPromptTarget(n, s.nodes, s.edges);
    if (directPrompt) lineageIds.add(directPrompt.node.id);
    const upstreamKeyframe = resolveUpstreamKeyframeTarget(n, s.nodes, s.edges);
    if (upstreamKeyframe) {
      lineageIds.add(upstreamKeyframe.keyframeNode.id);
      lineageIds.add(upstreamKeyframe.promptTargetNode.id);
    }
  }
  return lineageIds;
}

function extractExplicitReviewCauses(review: VisionReview, s: QcSnapshot, n: FlowNode): FailureCauseCode[] {
  const causes: FailureCauseCode[] = [];
  const push = (c: FailureCauseCode) => {
    if (!causes.includes(c)) causes.push(c);
  };
  for (const rawFinding of review.findings as DiagnosableFinding[]) {
    if (rawFinding.failureCause && isFailureCauseCode(rawFinding.failureCause)) {
      push(rawFinding.failureCause);
    } else if (rawFinding.defectType) {
      for (const c of classifyFindingCauses(rawFinding, { shot: n, nodes: s.nodes, edges: s.edges, bible: s.bible })) {
        push(c);
      }
    }
  }
  const temporal = (review as unknown as { temporal?: { findings?: Array<Record<string, unknown>> } }).temporal;
  if (temporal && Array.isArray(temporal.findings)) {
    for (const tf of temporal.findings) {
      if (tf && isFailureCauseCode(tf.failureCause)) push(tf.failureCause);
      else if (tf && typeof tf.defectType === 'string') {
        for (const c of classifyFindingCauses(
          {
            category: 'action',
            severity: 'high',
            observation: String(tf.observedState ?? tf.observation ?? ''),
            suggestion: String(tf.suggestedRepair ?? tf.suggestion ?? ''),
            defectType: tf.defectType,
          },
          { shot: n, nodes: s.nodes, edges: s.edges, bible: s.bible },
        )) {
          push(c);
        }
      }
    }
  }
  return causes;
}

function currentAppliedPromptFingerprint(s: QcSnapshot, shot: FlowNode, last: Attempt): string {
  if (last.targetNodeId) {
    const target = s.nodes.find((x) => x.id === last.targetNodeId);
    if (target) {
      const text = target.data.kind === 'prompt' ? (target.data.config.prompt ?? '') : qcShotPrompt(target, s.nodes, s.edges);
      return qcPromptFingerprint(text);
    }
  }
  return qcPromptFingerprint(qcShotPrompt(shot, s.nodes, s.edges));
}

export function assessRepairHistory(
  s: QcSnapshot,
  nodeId: string,
  review: VisionReview | undefined,
  ledger: Ledger,
  options?: RepairHistoryOptions,
) {
  if (ledger.projectId !== s.projectId) throw Error('REPAIR_LEDGER_PROJECT_MISMATCH');

  const maxAttempts = options?.maxLineageAttempts ?? MAX_LINEAGE_ATTEMPTS;
  const maxWorkflowAttempts = options?.maxWorkflowAttempts ?? MAX_WORKFLOW_REPAIR_ATTEMPTS;
  const { baseWorkflowCredits, maxRepairCredits: defaultMaxCredits } = computeDefaultMaxRepairCredits(s.nodes);
  const maxRepairCredits = options?.maxRepairCredits ?? defaultMaxCredits;

  // Lineage attempt cap spans ALL bibleRevisions (closes the bible-revision reset loophole).
  const lineageIds = collectLineageIds(s, nodeId, options);
  const records = ledger.attempts.filter(
    (a) =>
      lineageIds.has(a.nodeId) ||
      (typeof a.targetNodeId === 'string' && a.targetNodeId.length > 0 && lineageIds.has(a.targetNodeId)),
  );

  const spentRepairCredits = ledger.attempts.reduce(
    (sum, a) => sum + (typeof a.estimatedCredits === 'number' ? a.estimatedCredits : 0),
    0,
  );

  const last = records.at(-1);
  const n = s.nodes.find((x) => x.id === nodeId);

  const nextEstimatedCredits =
    typeof options?.nextEstimatedCredits === 'number'
      ? options.nextEstimatedCredits
      : options?.regenerateNodeIds
        ? estimateNodesCredits(s.nodes.filter((x) => options.regenerateNodeIds!.includes(x.id))).knownCredits
        : n && (!review || review.verdict !== 'acceptable')
          ? estimateNodesCredits([n]).knownCredits
          : 0;

  let outcome = 'NOT_ATTEMPTED';
  let stopReason: string | undefined;

  if (last) {
    if (last.strategy === 'record_model_limitation_and_stop' || last.failureCauses?.includes('MODEL_CAPABILITY_LIMITATION')) {
      outcome = 'MODEL_LIMITATION_RECORDED';
      stopReason = 'MODEL_LIMITATION_RECORDED';
    } else if (!n || n.data.status !== 'success' || !n.data.result?.mediaId || n.data.result.mediaId === last.mediaId) {
      outcome = 'WAIT_NEW_MEDIA';
    } else if (currentAppliedPromptFingerprint(s, n, last) !== last.proposedFingerprint) {
      outcome = 'PROMPT_CHANGED';
    } else if (!isCurrentAutoReview(review, n, s) || review.checkedAt <= last.createdAt) {
      outcome = 'RECHECK_REQUIRED';
    } else if (
      review.verdict === 'acceptable' &&
      !review.findings.some((f) => f.severity === 'high' || f.severity === 'medium')
    ) {
      outcome = 'SAMPLES_IMPROVED';
    } else {
      const currentHigh = review.findings.filter((f) => f.severity === 'high').length;
      const explicitCauses = [
        ...(options?.currentFailureCauses ?? []),
        ...extractExplicitReviewCauses(review, s, n),
      ];
      const currentCauses =
        explicitCauses.length > 0
          ? [...new Set(explicitCauses)]
          : options?.haltOnNonImprovement
            ? diagnoseFailureCauses(review.findings, { shot: n, nodes: s.nodes, edges: s.edges, bible: s.bible })
            : [];
      const sameCauseOverlap = Boolean(
        last.failureCauses?.length && currentCauses.length && last.failureCauses.some((c) => currentCauses.includes(c)),
      );

      if (
        currentHigh >= last.beforeHigh &&
        (sameCauseOverlap || (options?.haltOnNonImprovement === true && (!last.failureCauses?.length || sameCauseOverlap)))
      ) {
        outcome = 'NO_IMPROVEMENT_ESCALATE';
        stopReason = 'NO_IMPROVEMENT_ESCALATE';
      } else {
        outcome = 'REVIEW_STILL_REQUIRED';
      }
    }
  }

  if (
    options?.strategy === 'record_model_limitation_and_stop' ||
    options?.currentFailureCauses?.includes('MODEL_CAPABILITY_LIMITATION')
  ) {
    outcome = 'MODEL_LIMITATION_RECORDED';
    stopReason = 'MODEL_LIMITATION_RECORDED';
  }

  const pendingVerification = ['WAIT_NEW_MEDIA', 'RECHECK_REQUIRED', 'PROMPT_CHANGED'].includes(outcome);
  const lineageCapHit = records.length >= maxAttempts;
  const workflowCapHit = ledger.attempts.length >= maxWorkflowAttempts || ledger.attempts.length >= MAX_RECORDS;
  const creditCapHit = outcome !== 'SAMPLES_IMPROVED' && spentRepairCredits + nextEstimatedCredits > maxRepairCredits;

  if (!stopReason && !pendingVerification && outcome !== 'SAMPLES_IMPROVED') {
    if (lineageCapHit) {
      stopReason = 'LINEAGE_ATTEMPT_CAP_REACHED';
      if (outcome === 'NOT_ATTEMPTED' || outcome === 'REVIEW_STILL_REQUIRED') {
        outcome = 'LINEAGE_ATTEMPT_CAP_REACHED';
      }
    } else if (workflowCapHit) {
      stopReason = 'WORKFLOW_ATTEMPT_CAP_REACHED';
      if (outcome === 'NOT_ATTEMPTED' || outcome === 'REVIEW_STILL_REQUIRED') {
        outcome = 'WORKFLOW_ATTEMPT_CAP_REACHED';
      }
    } else if (creditCapHit) {
      stopReason = 'CREDIT_BUDGET_EXCEEDED';
      if (outcome === 'NOT_ATTEMPTED' || outcome === 'REVIEW_STILL_REQUIRED') {
        outcome = 'CREDIT_BUDGET_EXCEEDED';
      }
    }
  }

  const blocked =
    lineageCapHit ||
    workflowCapHit ||
    creditCapHit ||
    pendingVerification ||
    [
      'NO_IMPROVEMENT_ESCALATE',
      'MODEL_LIMITATION_RECORDED',
      'LINEAGE_ATTEMPT_CAP_REACHED',
      'WORKFLOW_ATTEMPT_CAP_REACHED',
      'CREDIT_BUDGET_EXCEEDED',
    ].includes(outcome);

  const escalationAction: 'HUMAN_REVIEW' | 'MODEL_LIMITATION_RECORDED' | undefined = blocked
    ? outcome === 'MODEL_LIMITATION_RECORDED'
      ? 'MODEL_LIMITATION_RECORDED'
      : 'HUMAN_REVIEW'
    : undefined;

  return {
    attempts: records.length,
    maxAttempts,
    workflowAttempts: ledger.attempts.length,
    maxWorkflowAttempts,
    spentRepairCredits,
    nextEstimatedCredits,
    maxRepairCredits,
    baseWorkflowCredits,
    outcome,
    stopReason,
    escalationAction,
    blocked,
    last,
  };
}

export function reserveRepairAttempt(
  s: QcSnapshot,
  plan: {
    nodeId: string;
    targetNodeId?: string;
    mediaId: string;
    sourceFingerprint: string;
    proposedPrompt: string;
    failureCauses?: FailureCauseCode[];
    strategy?: RepairStrategyKind;
    estimatedCredits?: number;
    repairScope?: RepairScope;
    regenerateNodeIds?: string[];
  },
  review: VisionReview | undefined,
  storage: Store = localStorage,
  options?: RepairHistoryOptions,
) {
  const n = s.nodes.find((x) => x.id === plan.nodeId);
  if (!n || !isCurrentAutoReview(review, n, s) || review.mediaId !== plan.mediaId || review.sourceFingerprint !== plan.sourceFingerprint) {
    throw Error('REPAIR_LEDGER_STALE_EVIDENCE');
  }
  const ledger = readRepairLedger(s.projectId, storage);

  const estimatedCredits =
    typeof plan.estimatedCredits === 'number'
      ? plan.estimatedCredits
      : plan.regenerateNodeIds
        ? estimateNodesCredits(s.nodes.filter((x) => plan.regenerateNodeIds!.includes(x.id))).knownCredits
        : estimateNodesCredits([n]).knownCredits;

  const history = assessRepairHistory(s, plan.nodeId, review, ledger, {
    ...options,
    targetNodeId: plan.targetNodeId ?? options?.targetNodeId,
    currentFailureCauses: options?.currentFailureCauses,
    nextEstimatedCredits: estimatedCredits,
    strategy: plan.strategy ?? options?.strategy,
  });

  const proposedFingerprint = qcPromptFingerprint(plan.proposedPrompt);
  const lineageIds = collectLineageIds(s, plan.nodeId, { ...options, targetNodeId: plan.targetNodeId });
  const duplicateInLineage = ledger.attempts.some(
    (a) =>
      (lineageIds.has(a.nodeId) || (a.targetNodeId && lineageIds.has(a.targetNodeId))) &&
      (a.mediaId === plan.mediaId || a.proposedFingerprint === proposedFingerprint),
  );

  if (history.blocked || duplicateInLineage) {
    if (history.outcome === 'NO_IMPROVEMENT_ESCALATE') throw Error('NO_IMPROVEMENT_ESCALATE');
    if (history.outcome === 'CREDIT_BUDGET_EXCEEDED') throw Error('REPAIR_CREDIT_BUDGET_EXCEEDED');
    if (history.outcome === 'MODEL_LIMITATION_RECORDED') throw Error('MODEL_LIMITATION_RECORDED');
    throw Error('REPAIR_ATTEMPT_LIMIT_OR_DUPLICATE');
  }

  const inferredCauses =
    plan.failureCauses ??
    diagnoseFailureCauses(review.findings, { shot: n, nodes: s.nodes, edges: s.edges, bible: s.bible });

  const attempt: Attempt = {
    nodeId: plan.nodeId,
    mediaId: plan.mediaId,
    bibleRevision: s.bible.revision,
    sourceFingerprint: plan.sourceFingerprint,
    proposedFingerprint,
    beforeHigh: review.findings.filter((f) => f.severity === 'high').length,
    beforeMedium: review.findings.filter((f) => f.severity === 'medium').length,
    createdAt: Date.now(),
    state: 'authorized_edit',
    ...(plan.targetNodeId ? { targetNodeId: plan.targetNodeId } : {}),
    ...(inferredCauses.length ? { failureCauses: inferredCauses } : {}),
    ...(plan.strategy ? { strategy: plan.strategy } : {}),
    estimatedCredits,
    ...(plan.repairScope ? { repairScope: plan.repairScope } : {}),
  };
  ledger.attempts.push(attempt);
  // Save before edit. A lost/failed commit consumes an attempt conservatively; never silently retry it.
  storage.setItem(key(s.projectId), JSON.stringify(ledger));
  return attempt;
}

export function recordModelLimitationAttempt(
  s: QcSnapshot,
  nodeId: string,
  review: VisionReview | undefined,
  storage: Store = localStorage,
): Attempt {
  const n = s.nodes.find((x) => x.id === nodeId);
  if (!n || !isCurrentAutoReview(review, n, s)) throw Error('REPAIR_LEDGER_STALE_EVIDENCE');
  const ledger = readRepairLedger(s.projectId, storage);
  const currentPromptFp = qcPromptFingerprint(qcShotPrompt(n, s.nodes, s.edges));
  const attempt: Attempt = {
    nodeId,
    mediaId: review.mediaId,
    bibleRevision: s.bible.revision,
    sourceFingerprint: review.sourceFingerprint,
    proposedFingerprint: currentPromptFp,
    beforeHigh: review.findings.filter((f) => f.severity === 'high').length,
    beforeMedium: review.findings.filter((f) => f.severity === 'medium').length,
    createdAt: Date.now(),
    state: 'applied',
    failureCauses: ['MODEL_CAPABILITY_LIMITATION'],
    strategy: 'record_model_limitation_and_stop',
    estimatedCredits: 0,
    repairScope: 'none',
  };
  ledger.attempts.push(attempt);
  storage.setItem(key(s.projectId), JSON.stringify(ledger));
  return attempt;
}

export function confirmRepairAttempt(projectId: string, attempt: Attempt, storage: Store = localStorage) {
  const ledger = readRepairLedger(projectId, storage);
  const a = ledger.attempts.find(
    (x) =>
      x.nodeId === attempt.nodeId &&
      x.mediaId === attempt.mediaId &&
      x.createdAt === attempt.createdAt &&
      x.proposedFingerprint === attempt.proposedFingerprint,
  );
  if (!a) throw Error('REPAIR_ATTEMPT_MISSING');
  a.state = 'applied';
  storage.setItem(key(projectId), JSON.stringify(ledger));
}
