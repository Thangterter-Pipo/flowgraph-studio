/** Stage policy on top of topological readiness. Does not change GraphPlanner. */
import { compareNodeVisualOrder, type OrderableNodeMeta } from './GraphPlanner';

const STAGE_0 = new Set([
  'prompt',
  'gemini',
  'imageInput',
  'uploadImage',
  'mediaInput',
  'videoInput',
]);

const STAGE_1 = new Set([
  't2i',
  'imageSelect',
  'imageUpscale',
  'imageWatermarkRemove',
  'storyboardSplit',
]);

const STAGE_2 = new Set([
  'videoLastFrame',
  'i2v',
  't2v',
  'interpolation',
  'extend',
  'reference',
]);

const STAGE_3 = new Set(['videoUpscale', 'videoWatermarkRemove', 'videoConcat']);

const STAGE_4 = new Set(['download']);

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
  byId: ReadonlyMap<string, OrderableNodeMeta & { kind: string }>,
): string[] {
  if (!ready.length) return [];
  let minStage = Infinity;
  for (const id of ready) {
    const node = byId.get(id);
    if (!node) continue;
    minStage = Math.min(minStage, executionStage(node.kind));
  }
  if (!Number.isFinite(minStage)) return [];
  const filtered = ready
    .map((id, rank) => ({ id, node: byId.get(id), rank }))
    .filter((entry): entry is { id: string; node: OrderableNodeMeta & { kind: string }; rank: number } =>
      entry.node !== undefined && executionStage(entry.node.kind) === minStage,
    );
  filtered.sort((left, right) => {
    // Local 0-credit videoLastFrame bridges take <0.3s and immediately unlock the
    // dependent continuous i2v scene so story scenes execute S01 -> S02 -> ... -> S12
    // without jumping to future scenes first.
    if (minStage === 2) {
      const leftBridge = left.node.kind === 'videoLastFrame' ? 0 : 1;
      const rightBridge = right.node.kind === 'videoLastFrame' ? 0 : 1;
      if (leftBridge !== rightBridge) return leftBridge - rightBridge;
    }
    return compareNodeVisualOrder(
      { id: left.id, ...left.node },
      { id: right.id, ...right.node },
      left.rank,
      right.rank,
    );
  });
  return filtered.map((entry) => entry.id);
}

export const VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT = 1;

// imageInput can upload; download can open the shared provider editor.
const PROVIDER_INDEPENDENT = new Set(['prompt', 'gemini', 'mediaInput', 'videoInput', 'imageSelect']);

export function isProviderIndependent(kind: string): boolean {
  return PROVIDER_INDEPENDENT.has(kind);
}

/** Strictly sequential node execution across every stage (peak concurrency = 1). */
export function resolveEffectiveConcurrencyForStage(
  stage: number,
  requested?: number,
  options?: { allowBurst?: boolean; maxBurst?: number },
): number {
  // Retain the public signature while enforcing strict one-node-at-a-time execution
  // across all stages: the next node never starts until the previous node finishes.
  void stage;
  void requested;
  void options;
  return VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT;
}
