import type { FlowEdge, FlowNode } from '../ui/studio/model';
import type { VisionFinding, VisionReview } from './visionQcReview';
import type { FilmBible } from './filmBible';
import { qcPromptFingerprint, qcShotPrompt } from './qcPromptIdentity';
import { applyAffirmativeSurgicalReplacement } from './evaluation/PromptCompressor';
import {
  resolveUnsharedPromptTarget,
  selectSelectiveRepairStrategy,
  type ContinuityQuarantineRecommendation,
  type FailureCauseCode,
  type RepairScope,
  type RepairStrategyKind,
  type ShotSplitRecommendation,
} from './evaluation/RepairStrategySelector';

export type QcRepairPlan = {
  version: 1;
  projectId: string;
  nodeId: string;
  mediaId: string;
  bibleRevision: number;
  targetNodeId: string;
  source: 'node-config' | 'prompt-node';
  originalPrompt: string;
  proposedPrompt: string;
  findings: VisionFinding[];
  summary: string;
  warning: string;
  requiresApproval: true;
  requiresRenderApproval: true;
  failureCauses?: FailureCauseCode[];
  strategy?: RepairStrategyKind;
  repairScope?: RepairScope;
  upstreamKeyframeNodeId?: string;
  upstreamSourceShotId?: string;
  recommendedDuration?: string;
  recommendedConfigPatch?: Record<string, string>;
  recommendedSplit?: ShotSplitRecommendation;
  continuityQuarantine?: ContinuityQuarantineRecommendation;
};

const MAX_PROMPT = 6000;

function getPromptTarget(
  node: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
): { node: FlowNode; source: QcRepairPlan['source'] } | undefined {
  return resolveUnsharedPromptTarget(node, nodes, edges);
}

/** Derives a preview-only repair using affirmative surgical replacement (never negative-prompt stacking). No mutations and no media generation. */
export function prepareQcRepairPlan(input: {
  projectId: string;
  nodeId: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  bible: FilmBible;
  review: VisionReview;
}): QcRepairPlan {
  const { projectId, nodeId, nodes, edges, bible, review } = input;
  const shot = nodes.find((n) => n.id === nodeId);
  if (
    !shot ||
    !shot.data.result ||
    shot.data.status !== 'success' ||
    !shot.data.result.mediaId ||
    shot.data.result.projectId !== projectId ||
    review.projectId !== projectId ||
    review.nodeId !== nodeId ||
    review.mediaId !== shot.data.result.mediaId ||
    review.mediaType !== shot.data.result.type ||
    bible.projectId !== projectId ||
    review.bibleRevision !== bible.revision
  ) {
    throw new Error('QC_REPAIR_STALE_EVIDENCE');
  }
  if (review.promptFingerprint !== qcPromptFingerprint(qcShotPrompt(shot, nodes, edges))) {
    throw new Error('QC_REPAIR_PROMPT_CHANGED');
  }
  if (review.verdict === 'acceptable') throw new Error('QC_REPAIR_NOT_REQUIRED');

  const actionable = review.findings
    .filter((f) => f.observation.trim() && f.suggestion.trim() && ['medium', 'high'].includes(f.severity))
    .slice(0, 6);
  if (!actionable.length) throw new Error('QC_REPAIR_NO_ACTIONABLE_FINDINGS');

  const diagnosis = selectSelectiveRepairStrategy({
    projectId,
    nodeId,
    nodes,
    edges,
    bible,
    review,
    findings: actionable,
  });

  let target: { node: FlowNode; source: QcRepairPlan['source'] } | undefined;
  if (
    (diagnosis.repairScope === 'upstream_keyframe' || diagnosis.repairScope === 'upstream_continuity_source') &&
    diagnosis.targetPromptSource
  ) {
    const redirectedNode = nodes.find((n) => n.id === diagnosis.targetNodeId);
    if (redirectedNode && redirectedNode.data.config.prompt?.trim()) {
      target = { node: redirectedNode, source: diagnosis.targetPromptSource };
    }
  }
  if (!target) {
    target = getPromptTarget(shot, nodes, edges);
  }
  if (!target) throw new Error('QC_REPAIR_NO_SAFE_PROMPT_TARGET');

  const originalPrompt = target.node.data.config.prompt;
  const proposedPrompt = applyAffirmativeSurgicalReplacement(originalPrompt, actionable, {
    bible,
    affirmativeClauses: diagnosis.affirmativeClauses,
    causes: diagnosis.failureCauses,
  });

  if (proposedPrompt.length > MAX_PROMPT) throw new Error('QC_REPAIR_PROMPT_TOO_LONG');

  const redirectNote =
    diagnosis.repairScope === 'upstream_keyframe' && diagnosis.upstreamKeyframeNodeId
      ? ` Chuyển hướng sửa về Start Keyframe nguồn (${diagnosis.upstreamKeyframeNodeId}) để khóa đúng bố cục/trang phục từ Stage 1.`
      : diagnosis.repairScope === 'upstream_continuity_source' && diagnosis.upstreamSourceShotId
        ? ` Cô lập chuỗi continuity lỗi: sửa từ cảnh nguồn (${diagnosis.upstreamSourceShotId}) thay vì render lặp lại cảnh nạn nhân.`
        : '';

  return {
    version: 1,
    projectId,
    nodeId,
    mediaId: review.mediaId,
    bibleRevision: bible.revision,
    targetNodeId: target.node.id,
    source: target.source,
    originalPrompt,
    proposedPrompt,
    findings: actionable,
    summary: `Dự thảo sửa khẳng định (affirmative) cho ${actionable.length} vấn đề quan sát từ frame mẫu.${redirectNote}`,
    warning:
      'Chưa sửa hoặc render. Phải giữ phong cách gốc; dấu sáng cố định một góc có thể là overlay/watermark cần xử lý hậu kỳ, không chắc là lỗi prompt. Mọi lần render cần phê duyệt riêng.',
    requiresApproval: true,
    requiresRenderApproval: true,
    failureCauses: diagnosis.failureCauses,
    strategy: diagnosis.primaryStrategy,
    repairScope: diagnosis.repairScope,
    upstreamKeyframeNodeId: diagnosis.upstreamKeyframeNodeId,
    upstreamSourceShotId: diagnosis.upstreamSourceShotId,
    recommendedDuration: diagnosis.recommendedDuration,
    recommendedConfigPatch: diagnosis.recommendedConfigPatch,
    recommendedSplit: diagnosis.recommendedSplit,
    continuityQuarantine: diagnosis.continuityQuarantine,
  };
}
