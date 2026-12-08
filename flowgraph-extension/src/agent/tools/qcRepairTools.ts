import type { FlowEdge, FlowNode } from '../../ui/studio/model';
import type { RunReceipt } from '../../ui/studio/workflowRunMode';
import type { AgentApprovalRequest, AgentTool } from '../types';
import { readFilmBible } from '../filmBible';
import { evaluateVisualQc } from '../visualQc';
import { currentVisionReview, readVisionReviews } from '../visionQcEvidence';
import { prepareQcRepairPlan } from '../qcRepairPlan';
import { qcPromptFingerprint, qcShotPrompt } from '../qcPromptIdentity';
import { runAutonomousVisualQc, type QcSnapshot } from '../evaluation/AutonomousVisualQc';
import { planSelectiveRepair } from '../evaluation/SelectiveRepairPlanner';
import { inspectProductionQuality } from '../evaluation/ProductionQualityGate';
import { assessRepairHistory, readRepairLedger, reserveRepairAttempt, confirmRepairAttempt } from '../evaluation/RepairLedger';
import { diagnoseFailureCauses } from '../evaluation/RepairStrategySelector';
import { recordBenchmarkExperience, type RepairOutcome } from '../memory/ExperienceMemoryStore';
import type { TemporalQcLevelNumber } from '../evaluation/TemporalVisualQc';
import { studioAgentToolsByCategory } from '../../../mcp-server/src/mcp/studioToolCatalog';

function hasVerifiedGoogleFlowProvenance(node: FlowNode | undefined, projectId: string, mediaId: string): boolean {
  if (!node || node.data.status !== 'success') return false;
  const res = node.data.result;
  if (!res || res.projectId !== projectId || res.mediaId !== mediaId) return false;
  if (!/^[A-Za-z0-9_-]{8,150}$/.test(mediaId)) return false;
  if (/^(?:local-|mock:|data:|blob:|stitch-idb:|image-idb:|sim-|fake-)/i.test(mediaId)) return false;
  const receipt = node.data.runReceipt as RunReceipt | undefined;
  const out = receipt?.outputs?.video ?? receipt?.outputs?.image;
  const val =
    out && !Array.isArray(out)
      ? (out.value as { provider?: string; mediaId?: string; projectId?: string } | undefined)
      : undefined;
  return val?.provider === 'GOOGLE_FLOW' && val.mediaId === mediaId && val.projectId === projectId;
}

function parseDurationSec(raw: unknown, fallback = 6): number {
  const num = Number.parseFloat(String(raw ?? ''));
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function recordSettledQcExperiences(
  snapshot: QcSnapshot,
  items: Awaited<ReturnType<typeof runAutonomousVisualQc>>['items'],
): void {
  try {
    const ledger = readRepairLedger(snapshot.projectId);
    const genre = snapshot.bible.genreId || snapshot.bible.project.genre || 'cinematic_story';
    for (const item of items) {
      if (item.status !== 'reviewed' || !item.review) continue;
      const review = item.review;
      const node = snapshot.nodes.find((n) => n.id === item.nodeId);
      const verifiedLive = hasVerifiedGoogleFlowProvenance(node, snapshot.projectId, review.mediaId);
      const findings = review.findings ?? [];
      const afterHigh = findings.filter((f) => f.severity === 'high').length;
      const afterMedium = findings.filter((f) => f.severity === 'medium').length;
      const diagnoses = findings.length > 0 ? diagnoseFailureCauses(findings) : [];
      const primaryCause = diagnoses[0];

      const priorAttempts = ledger.attempts.filter(
        (a) => a.state === 'applied' && a.nodeId === item.nodeId && a.mediaId !== review.mediaId,
      );
      const lastAttempt = priorAttempts.at(-1);
      let repairOutcome: RepairOutcome = 'not_attempted';
      if (lastAttempt) {
        if (
          afterHigh < lastAttempt.beforeHigh ||
          (afterHigh === lastAttempt.beforeHigh && afterMedium < lastAttempt.beforeMedium)
        ) {
          repairOutcome = 'improved';
        } else if (
          afterHigh > lastAttempt.beforeHigh ||
          (afterHigh === lastAttempt.beforeHigh && afterMedium > lastAttempt.beforeMedium)
        ) {
          repairOutcome = 'regressed';
        } else {
          repairOutcome = 'unchanged';
        }
      }

      const model =
        node?.data.config?.model ||
        review.model ||
        (review.mediaType === 'image' ? 'Nano Banana Pro' : 'Omni 1.2 Flash');
      const shotDurationSec =
        review.mediaType === 'image' ? 1 : parseDurationSec(node?.data.config?.duration, 6);

      recordBenchmarkExperience({
        id: `qc-${snapshot.projectId}-${item.nodeId}-${review.mediaId}`,
        genre,
        taskCategory: `visual_qc_${review.mediaType}`,
        model,
        capabilityVersion: 'v1',
        promptVersion: review.promptFingerprint || 'v1',
        workflowVersion: `bible-r${snapshot.bible.revision}`,
        shotDurationSec,
        actionComplexity: 'observed',
        referenceStrategy: node?.data.kind || 't2v',
        expectedResult: 'Visual QC acceptable with zero high/medium defects',
        observedResult: `${review.verdict.toUpperCase()}: ${review.summary}`,
        ...(primaryCause ? { failureClassification: primaryCause } : {}),
        ...(lastAttempt?.strategy ? { repairStrategy: lastAttempt.strategy } : {}),
        repairOutcome,
        creditCost: lastAttempt?.estimatedCredits ?? 0,
        renderLatencyMs: 0,
        evidenceRefs: [`${snapshot.projectId}:${item.nodeId}:${review.mediaId}`],
        commitSha: 'runtime',
        verifiedLive,
      });
    }
  } catch {
    // Experience memory persistence is advisory and must never block QC delivery.
  }
}

export const QC_REPAIR_TOOL_DEFS: AgentTool[] = studioAgentToolsByCategory('qc');

export interface QcRepairState {
  qcInFlight: boolean;
  qcRequested: number;
  directorPlanSequence: number;
  selectiveRepair?: { id: string; graph: string; plan: ReturnType<typeof planSelectiveRepair> };
}

export interface QcRepairRuntime {
  state: QcRepairState;
  getActiveProjectId: () => string | undefined;
  initialProjectId: string | undefined;
  getNodes: () => FlowNode[];
  getEdges: () => FlowEdge[];
  qcSnapshot: () => QcSnapshot;
  planEvidenceIdentity: () => string;
  clearApprovedRender: () => void;
  validateGraph: () => { valid: boolean };
  onRequestApproval: (req: AgentApprovalRequest) => Promise<boolean>;
  updateNodeConfig: (args: { nodeId: string; expectedPrompt?: string; config: Record<string, any> }) => any;
}

export async function executeQcRepairTool(
  name:
    | 'get_quality_action_plan'
    | 'run_autonomous_qc'
    | 'plan_selective_repair'
    | 'apply_selective_repair'
    | 'get_qc_repair_plan'
    | 'get_visual_qc_report',
  args: Record<string, any>,
  rt: QcRepairRuntime,
  signal?: AbortSignal,
): Promise<any> {
  switch (name) {
    case 'get_quality_action_plan': {
      try {
        return {
          success: true,
          ...inspectProductionQuality(rt.qcSnapshot(), undefined, localStorage, {
            maxRepairCredits: typeof args?.maxRepairCredits === 'number' ? args.maxRepairCredits : undefined,
          }),
        };
      } catch (e) {
        return { success: false, error: e instanceof Error ? e.message : 'QUALITY_PLAN_FAILED' };
      }
    }
    case 'run_autonomous_qc': {
      if (rt.state.qcInFlight) return { success: false, error: 'QC_ALREADY_RUNNING' };
      const limit = args.limit ?? 4;
      const maxTurnBudget = 24;
      const remaining = maxTurnBudget - rt.state.qcRequested;
      if (!Number.isInteger(limit) || limit < 1 || limit > 4) return { success: false, error: 'QC_TURN_BUDGET_EXCEEDED' };
      if (args.qcLevel !== undefined && (!Number.isInteger(args.qcLevel) || args.qcLevel < 1 || args.qcLevel > 5)) {
        return { success: false, error: 'INVALID_QC_LEVEL' };
      }
      if (remaining <= 0) return { success: false, error: 'QC_TURN_BUDGET_EXCEEDED', remainingBudget: 0 };
      const effectiveLimit = Math.min(limit, remaining);
      rt.state.qcInFlight = true;
      try {
        const result = await runAutonomousVisualQc({
          snapshot: () => rt.qcSnapshot(),
          nodeIds: args.nodeIds,
          ...(args.qcLevel !== undefined ? { qcLevel: args.qcLevel as TemporalQcLevelNumber } : {}),
          ...(typeof args.includeImages === 'boolean' ? { includeImages: args.includeImages } : {}),
          limit: effectiveLimit,
          signal,
          fresh: args.fresh === true,
        });
        const charged =
          typeof result.reviewedCount === 'number' && Number.isFinite(result.reviewedCount)
            ? Math.max(0, result.reviewedCount)
            : 0;
        rt.state.qcRequested += charged;
        if (!signal?.aborted && result.items.some((item) => item.status === 'reviewed')) {
          try {
            recordSettledQcExperiences(rt.qcSnapshot(), result.items);
          } catch {
            // Snapshot may be busy or changed after QC finished; skip experience recording safely.
          }
        }
        return { success: !signal?.aborted, ...result, remainingBudget: Math.max(0, maxTurnBudget - rt.state.qcRequested) };
      } catch (e) {
        return { success: false, error: e instanceof Error ? e.message : 'QC_FAILED' };
      } finally {
        rt.state.qcInFlight = false;
      }
    }
    case 'plan_selective_repair': {
      rt.state.selectiveRepair = undefined;
      try {
        const snapshot = rt.qcSnapshot();
        const plan = planSelectiveRepair(snapshot, args.nodeId, undefined, args.revisedPrompt, {
          maxRepairCredits: typeof args?.maxRepairCredits === 'number' ? args.maxRepairCredits : undefined,
        });
        const id = 'repair-' + ++rt.state.directorPlanSequence;
        rt.state.selectiveRepair = { id, graph: rt.planEvidenceIdentity(), plan };
        return { success: true, planId: id, plan };
      } catch (e) {
        return { success: false, error: e instanceof Error ? e.message : 'REPAIR_PLAN_FAILED' };
      }
    }
    case 'apply_selective_repair': {
      const saved = rt.state.selectiveRepair;
      rt.state.selectiveRepair = undefined;
      rt.clearApprovedRender();
      if (!saved || saved.id !== args.planId || saved.graph !== rt.planEvidenceIdentity()) {
        return { success: false, error: 'STALE_OR_MISSING_REPAIR_PLAN' };
      }
      try {
        const verify = () => {
          const snapshot = rt.qcSnapshot();
          if (snapshot.nodes.some((n) => n.data.status === 'running' || n.data.status === 'queued')) {
            throw Error('QC_RUNTIME_BUSY');
          }
          const current = planSelectiveRepair(snapshot, saved.plan.nodeId, undefined, saved.plan.revisedPrompt, {
            maxRepairCredits: saved.plan.maxRepairCredits,
          });
          if (JSON.stringify(current) !== JSON.stringify(saved.plan) || saved.graph !== rt.planEvidenceIdentity()) {
            throw Error('STALE_REPAIR_EVIDENCE');
          }
          if (!current.canContinueSelectively) throw Error('SELECTIVE_CONTINUE_NOT_SAFE');
          const review = readVisionReviews(snapshot.projectId).find((r) => r.nodeId === current.nodeId);
          const history = assessRepairHistory(snapshot, current.nodeId, review, readRepairLedger(snapshot.projectId), {
            targetNodeId: current.targetNodeId,
            currentFailureCauses: current.failureCauses,
            haltOnNonImprovement: true,
            nextEstimatedCredits: current.estimatedCredits,
            maxRepairCredits: current.maxRepairCredits,
            strategy: current.strategy,
          });
          if (history.blocked) {
            if (history.outcome === 'NO_IMPROVEMENT_ESCALATE') throw Error('NO_IMPROVEMENT_ESCALATE');
            if (history.outcome === 'CREDIT_BUDGET_EXCEEDED') throw Error('REPAIR_CREDIT_BUDGET_EXCEEDED');
            if (history.outcome === 'MODEL_LIMITATION_RECORDED') throw Error('MODEL_LIMITATION_RECORDED');
            throw Error('REPAIR_ATTEMPT_LIMIT_OR_RECHECK_REQUIRED');
          }
          if (
            review?.briefCoverage !== 'complete_input' ||
            review.limitations.some((l) =>
              /truncat|ends mid.sentenc|incomplete (?:brief|prompt)|brief.{0,35}(?:cut off|missing)/i.test(l),
            )
          ) {
            throw Error('REPAIR_REQUIRES_FULL_BRIEF_RESCAN');
          }
          return { snapshot, current };
        };
        const { snapshot, current } = verify();
        if (!rt.validateGraph().valid) throw Error('REPAIR_GRAPH_INVALID');
        const targetLabel =
          current.targetNodeId !== current.nodeId
            ? `${current.targetNodeId} (nguồn của ${current.nodeId})`
            : current.nodeId;
        const approved = await rt.onRequestApproval({
          id: 'repair_' + Date.now(),
          kind: 'repair',
          title: 'Duyệt sửa cảnh theo Visual QC',
          summary:
            'Chỉ chỉnh prompt khẳng định; node tạo media cần chạy lại khi render riêng: ' +
            current.regenerateNodeIds.join(', ') +
            '. Giữ node media độc lập: ' +
            (current.preserveNodeIds.join(', ') || 'không có') +
            '. Không render hoặc tiêu credit ở bước này.',
          scenes: [
            { index: 1, title: 'Prompt gốc · ' + current.targetNodeId, prompt: current.originalPrompt },
            { index: 2, title: 'Prompt đề xuất · ' + targetLabel, prompt: current.proposedPrompt },
          ],
          nodeCount: current.affectedNodeIds.length,
          edgeCount: snapshot.edges.length,
          estimatedCredits: 'Chưa render · không tạo media',
          graphSnapshot: { nodes: snapshot.nodes, edges: snapshot.edges },
        });
        if (!approved || signal?.aborted) return { success: false, cancelled: true, error: 'REPAIR_NOT_APPROVED' };
        const verified = verify();
        const attempt = reserveRepairAttempt(
          verified.snapshot,
          current,
          readVisionReviews(snapshot.projectId).find((r) => r.nodeId === current.nodeId),
        );
        const applied = rt.updateNodeConfig({
          nodeId: current.targetNodeId,
          expectedPrompt: current.originalPrompt,
          config: { prompt: current.proposedPrompt },
        });
        // Prompt-only mutation changes neither ports nor node kinds. Validate again to establish structural receipt.
        let ledgerConfirmed = false;
        if (applied.success === true) {
          try {
            confirmRepairAttempt(snapshot.projectId, attempt);
            ledgerConfirmed = true;
          } catch {
            /* reserved attempt remains; never repeat blind */
          }
        }
        return {
          ...applied,
          ledgerConfirmed,
          validated: applied.success === true && rt.validateGraph().valid,
          renderDispatched: false,
          targetNodeId: current.targetNodeId,
          repairScope: current.repairScope,
          strategy: current.strategy,
          failureCauses: current.failureCauses,
          preserveNodeIds: current.preserveNodeIds,
          regenerateNodeIds: current.regenerateNodeIds,
        };
      } catch (e) {
        return { success: false, error: e instanceof Error ? e.message : 'REPAIR_APPLY_FAILED' };
      }
    }
    case 'get_qc_repair_plan': {
      const projectId = rt.getActiveProjectId();
      if (!projectId) return { success: false, error: 'PROJECT_REQUIRED' };
      if (projectId !== rt.initialProjectId) return { success: false, error: 'PROJECT_CHANGED' };
      const shot = rt.getNodes().find((n) => n.id === args?.nodeId);
      if (!shot?.data.result?.mediaId) return { success: false, error: 'QC_REPAIR_NO_MEDIA' };
      const bible = readFilmBible(projectId);
      const review = currentVisionReview(projectId, shot.id, shot.data.result.mediaId, bible.revision);
      if (!review) return { success: false, error: 'QC_REPAIR_REVIEW_MISSING' };
      try {
        const plan = prepareQcRepairPlan({
          projectId,
          nodeId: shot.id,
          nodes: rt.getNodes(),
          edges: rt.getEdges(),
          bible,
          review,
        });
        return {
          success: true,
          plan,
          note: 'Preview only: requires explicit graph edit and separate approval to render.',
        };
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : 'QC_REPAIR_FAILED' };
      }
    }
    case 'get_visual_qc_report': {
      const projectId = rt.getActiveProjectId();
      if (!projectId) return { success: false, error: 'PROJECT_REQUIRED' };
      if (projectId !== rt.initialProjectId) return { success: false, error: 'PROJECT_CHANGED' };
      const bible = readFilmBible(projectId);
      const nodes = rt.getNodes();
      const report = evaluateVisualQc(projectId, nodes, rt.getEdges(), bible);
      const sampledFrameReviews = nodes.flatMap((node) => {
        const mediaId = node.data.result?.mediaId;
        if (!mediaId || node.data.result?.projectId !== projectId) return [];
        const saved = currentVisionReview(projectId, node.id, mediaId, bible.revision);
        return saved && saved.promptFingerprint === qcPromptFingerprint(qcShotPrompt(node, nodes, rt.getEdges()))
          ? [saved]
          : [];
      });
      return {
        success: true,
        report,
        sampledFrameReviews,
        note: 'sampledFrameReviews is model assessment of sampled frames, not full-video or identity verification.',
      };
    }
  }
}
