// Luật đồ thị và bất biến hệ thống, dùng chung cho WorkflowRuntime thật, guardrails và mock.
// Một nguồn sự thật: đổi luật ở đây thì runtime, agent và eval cùng đổi.

import type { RenderPlan } from './approval-types';
import type { ApiError, EdgeKind, NodeKind, NodeParams } from './bridge-types';

export const MAX_VIDEO_SECONDS = 8;
export const MAX_PROMPT_CHARS = 2000;

/** Cổng vào/ra của từng loại node. Chỉnh theo đúng pipeline thực tế của bạn. */
export const NODE_PORTS: Record<NodeKind, { accepts: readonly EdgeKind[]; emits: EdgeKind | null }> = {
  prompt: { accepts: [], emits: 'PROMPT' },
  gemini: { accepts: ['PROMPT'], emits: 'PROMPT' },
  t2i: { accepts: ['PROMPT', 'IMAGE'], emits: 'IMAGE' },
  imageSelect: { accepts: ['IMAGE_LIST'], emits: 'IMAGE' },
  uploadImage: { accepts: [], emits: 'IMAGE' },
  imageTransform: { accepts: ['IMAGE'], emits: 'IMAGE' },
  imageWatermarkRemove: { accepts: ['IMAGE'], emits: 'IMAGE' },
  imageUpscale: { accepts: ['IMAGE'], emits: 'IMAGE' },
  storyboardSplit: { accepts: ['IMAGE'], emits: 'IMAGE' },
  t2v: { accepts: ['PROMPT'], emits: 'VIDEO' },
  i2v: { accepts: ['IMAGE', 'PROMPT'], emits: 'VIDEO' },
  extend: { accepts: ['VIDEO', 'PROMPT'], emits: 'VIDEO' },
  interpolation: { accepts: ['IMAGE', 'PROMPT'], emits: 'VIDEO' },
  reference: { accepts: ['IMAGE', 'PROMPT'], emits: 'VIDEO' },
  videoWatermarkRemove: { accepts: ['VIDEO'], emits: 'VIDEO' },
  videoUpscale: { accepts: ['VIDEO'], emits: 'VIDEO' },
  videoLastFrame: { accepts: ['VIDEO'], emits: 'IMAGE' },
  videoConcat: { accepts: ['VIDEO'], emits: 'VIDEO' },
  cancelGeneration: { accepts: ['VIDEO', 'IMAGE'], emits: null },
  likenessCheck: { accepts: [], emits: null },
  likenessList: { accepts: [], emits: null },
  characterAssign: { accepts: ['IMAGE'], emits: null },
  creationAgent: { accepts: ['PROMPT'], emits: null },
  download: { accepts: ['VIDEO', 'IMAGE', 'MEDIA'], emits: null },
  mediaInput: { accepts: [], emits: 'MEDIA' },
  imageInput: { accepts: [], emits: 'IMAGE' },
  videoInput: { accepts: [], emits: 'VIDEO' },
  audioInput: { accepts: [], emits: null },
  condition: { accepts: [], emits: null },
  delay: { accepts: [], emits: null },
  note: { accepts: [], emits: null },
};

export function canConnect(source: NodeKind, edge: EdgeKind, target: NodeKind): boolean {
  if (!Object.hasOwn(NODE_PORTS, source) || !Object.hasOwn(NODE_PORTS, target)) return false;
  const s = NODE_PORTS[source];
  const t = NODE_PORTS[target];
  return s.emits === edge && t.accepts.includes(edge);
}

const violation = (message: string): ApiError => ({ code: 'INVARIANT_VIOLATION', message });
const isVideoKind = (k: string) => k === 'i2v' || k === 't2v' || k === 'extend' || k === 'interpolation' || k === 'reference';
const looksLikeUrl = (s: string) => /^(?:https?|javascript|data|blob|file):/i.test(s.trim());

/** Kiểm tra tham số node khi tạo/sửa. */
export function checkNodeParams(kind: NodeKind, params: NodeParams): ApiError | null {
  if (isVideoKind(kind) && params.durationSec !== undefined && params.durationSec > MAX_VIDEO_SECONDS) {
    return violation(
      `Node ${kind} dài ${params.durationSec}s, vượt ${MAX_VIDEO_SECONDS}s. Tách thành nhiều cảnh ≤ ${MAX_VIDEO_SECONDS}s rồi nối bằng videoConcat.`,
    );
  }
  if (params.prompt !== undefined && params.prompt.length > MAX_PROMPT_CHARS) {
    return violation(`Prompt dài ${params.prompt.length} ký tự, vượt ${MAX_PROMPT_CHARS}.`);
  }
  if (params.imageArtifactId !== undefined && looksLikeUrl(params.imageArtifactId)) {
    return violation('Không lưu URL CDN tạm (sẽ hết hạn). Dùng artifactId dạng "image-idb:...".');
  }
  return null;
}

/**
 * Kiểm tra kế hoạch render TRƯỚC khi xin duyệt credit.
 * Kế hoạch sai cấu trúc (rỗng, thiếu model...) để ApprovalGate báo INVALID_PLAN.
 */
export function checkPlanInvariants(plan: RenderPlan): ApiError | null {
  if (!plan || !Array.isArray(plan.scenes)) return null;
  for (const s of plan.scenes) {
    if (isVideoKind(s.nodeType) && s.durationSec > MAX_VIDEO_SECONDS) {
      return violation(
        `Cảnh ${s.sceneId} dài ${s.durationSec}s, vượt ${MAX_VIDEO_SECONDS}s. Tách thành nhiều cảnh ≤ ${MAX_VIDEO_SECONDS}s rồi nối bằng videoConcat.`,
      );
    }
    if (typeof s.prompt === 'string' && s.prompt.length > MAX_PROMPT_CHARS) {
      return violation(`Cảnh ${s.sceneId}: prompt dài ${s.prompt.length} ký tự, vượt ${MAX_PROMPT_CHARS}.`);
    }
    if (s.imageArtifactId && looksLikeUrl(s.imageArtifactId)) {
      return violation(`Cảnh ${s.sceneId}: imageArtifactId là URL. Dùng artifactId "image-idb:...".`);
    }
  }
  return null;
}
