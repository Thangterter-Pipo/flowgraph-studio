/** Stage policy on top of topological readiness. Does not change GraphPlanner. */

const STAGE_0 = new Set([
  'prompt',
  'gemini',
  'imageInput',
  'uploadImage',
  'mediaInput',
  'videoInput',
  'creationAgent',
  'sceneGroup',
]);

const STAGE_1 = new Set([
  't2i',
  'characterCreate',
  'characterAssign',
  'imageUpscale',
  'imageWatermarkRemove',
  'imageTransform',
  'storyboardSplit',
]);

const STAGE_2 = new Set([
  'i2v',
  't2v',
  'interpolation',
  'extend',
  'reference',
]);

const STAGE_3 = new Set(['videoUpscale', 'videoWatermarkRemove', 'videoConcat', 'videoLastFrame']);

const STAGE_4 = new Set(['preview', 'download']);

export function executionStage(kind: string): number {
  if (STAGE_0.has(kind)) return 0;
  if (STAGE_1.has(kind)) return 1;
  if (STAGE_2.has(kind)) return 2;
  if (STAGE_3.has(kind)) return 3;
  if (STAGE_4.has(kind)) return 4;
  return 99;
}

export function selectReadyStage(
  ready: readonly string[],
  byId: ReadonlyMap<string, { kind: string }>,
): string[] {
  if (!ready.length) return [];
  let minStage = Infinity;
  for (const id of ready) {
    const node = byId.get(id);
    if (!node) continue;
    minStage = Math.min(minStage, executionStage(node.kind));
  }
  if (!Number.isFinite(minStage)) return [];
  return ready.filter((id) => {
    const node = byId.get(id);
    return node !== undefined && executionStage(node.kind) === minStage;
  });
}

export const VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT = 1;

// imageInput can upload; download can open the shared provider editor.
const PROVIDER_INDEPENDENT = new Set(['prompt', 'gemini', 'mediaInput', 'videoInput', 'sceneGroup', 'preview']);

export function isProviderIndependent(kind: string): boolean {
  return PROVIDER_INDEPENDENT.has(kind);
}

/** Stage budgets apply only to provider-independent batches. */
export function resolveEffectiveConcurrencyForStage(
  stage: number,
  requested?: number,
  options?: { allowBurst?: boolean; maxBurst?: number },
): number {
  // Retain the public options shape, never a transport/quality bypass.
  void options;
  const fallback = stage === 0 ? 4 : stage === 4 ? 2 : 1;
  const count = requested === undefined ? fallback
    : Number.isFinite(requested) ? Math.max(1, Math.floor(requested)) : 1;
  if (stage === 0) return Math.min(count, 8);
  if (stage === 4) return Math.min(count, 4);
  return VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT;
}
