import { planGraph, sortConcatVideoEdges } from '../../runtime/GraphPlanner';
import { executionStage } from '../../runtime/executionPolicy';
import type { RuntimeValue } from '../../runtime/RuntimeValue';
import type { RuntimeOutputs } from '../../engine/execution/NodeExecutor';
import type { FlowEdge, FlowNode } from './model';
import { portsForKind } from './ports';

import { loadImageArtifact } from '../../runtime/image/ImageArtifactStore';
import { loadStitchArtifact } from '../../runtime/stitch/StitchArtifactStore';

export type WorkflowRunMode = 'restart' | 'continue' | 'keyframes';

export interface RunReceipt {
  signature: string;
  outputs: RuntimeOutputs;
}

export function createRunReceipt(signature: string, outputs: RuntimeOutputs): RunReceipt {
  const safeOutputs = JSON.parse(JSON.stringify(outputs, (key, value) =>
    ['previewUrl', 'signedPreviewUrl', 'transientUrl', 'url', 'downloadUrl', 'uri'].includes(key) ? undefined : value,
  )) as RuntimeOutputs;
  return { signature, outputs: safeOutputs };
}

const PROVIDER_TIER_SENSITIVE_KINDS = new Set([
  't2i', 't2v', 'i2v', 'reference', 'interpolation', 'extend',
  'imageUpscale', 'videoUpscale', 'i2i', 'inpaint', 'outpaint', 'camera',
]);

/** Node kinds whose re-execution can spend paid Google Flow provider credits. */
export function isPaidProviderNodeKind(kind: string): boolean {
  return PROVIDER_TIER_SENSITIVE_KINDS.has(kind);
}

// URL refreshes and canvas presentation are not execution changes. Edge order is
// retained: multi-input executors (notably concat) consume that order.
export function runNodeSignatures(
  nodes: FlowNode[],
  edges: FlowEdge[],
  projectId: string,
  qualityMode: 'DRAFT' | 'MASTER' = 'MASTER',
): Map<string, string> {
  const metaById = new Map(nodes.map((node) => [node.id, {
    id: node.id,
    kind: node.data.kind,
    title: node.data.title,
    position: node.position,
    config: node.data.config,
  }]));
  const orderedEdges = sortConcatVideoEdges(edges, metaById);
  return new Map(nodes.map((node) => [node.id, JSON.stringify({
    projectId,
    kind: node.data.kind,
    config: Object.fromEntries(Object.entries(node.data.config)
      .filter(([key]) => !['signedPreviewUrl', 'transientUrl', 'flowMode'].includes(key)
        && !(key === 'serviceTier' && !PROVIDER_TIER_SENSITIVE_KINDS.has(node.data.kind)))
      .sort(([a], [b]) => a.localeCompare(b))),
    incoming: orderedEdges.filter((edge) => edge.target === node.id).map((edge) => [
      edge.source, edge.sourceHandle ?? '', edge.targetHandle ?? '',
    ]),
    qualityMode,
  })]));
}

function normalizeLegacyExecutionSignature(sig: string): string {
  try {
    const parsed = JSON.parse(sig) as {
      projectId?: string;
      kind?: string;
      config?: Record<string, unknown>;
      incoming?: unknown;
      qualityMode?: 'DRAFT' | 'MASTER';
    };
    if (!parsed?.config) return sig;
    let changed = false;
    if (Object.prototype.hasOwnProperty.call(parsed.config, 'flowMode')) {
      delete parsed.config.flowMode;
      changed = true;
    }
    if (
      parsed.kind
      && !PROVIDER_TIER_SENSITIVE_KINDS.has(parsed.kind)
      && Object.prototype.hasOwnProperty.call(parsed.config, 'serviceTier')
    ) {
      delete parsed.config.serviceTier;
      changed = true;
    }
    if (parsed.qualityMode === undefined) {
      parsed.qualityMode = 'MASTER';
      changed = true;
    }
    return changed ? JSON.stringify(parsed) : sig;
  } catch {
    return sig;
  }
}

// Reverse-sync writes flowMode on successful nodes and entitlement sync writes
// serviceTier across canvas nodes as UI hints. Ignore those non-execution fields
// on non-tier-sensitive/local nodes (prompt, videoLastFrame, videoConcat, etc.)
// when comparing signatures; all execution fields, handles and project remain strict.
function sameExecutionSignature(a: string, b: string | undefined): boolean {
  if (!b) return false;
  if (a === b) return true;
  return normalizeLegacyExecutionSignature(a) === normalizeLegacyExecutionSignature(b);
}

function validValue(
  value: RuntimeValue | undefined,
  projectId: string,
  nodeKind?: string,
  verifiedLocalArtifactIds?: ReadonlySet<string>,
): boolean {
  if (!value || value.value === null || value.value === undefined) return false;
  if (['image', 'video', 'media'].includes(value.type)) {
    const media = value.value as Record<string, unknown>;
    const id = typeof media.mediaId === 'string' ? media.mediaId.trim() : '';
    const isStitch = /^stitch-idb:/i.test(id);
    const isImageIdb = /^image-idb:/i.test(id);
    const localArtifactAllowed = isStitch
      ? (nodeKind === 'videoInput' || Boolean(verifiedLocalArtifactIds?.has(id)))
      : isImageIdb
        ? (!verifiedLocalArtifactIds || verifiedLocalArtifactIds.has(id))
        : true;
    return media.provider === 'GOOGLE_FLOW' && media.projectId === projectId
      && Boolean(id)
      && !/^(?:local-|dropped-|local-vid-|stitched-|concat-)/i.test(id)
      && localArtifactAllowed
      && (value.type === 'image' ? media.type === 'IMAGE'
        : value.type === 'video' ? media.type === 'VIDEO'
        : media.type === 'IMAGE' || media.type === 'VIDEO');
  }
  if (['text', 'file'].includes(value.type)) return typeof value.value === 'string' && Boolean(value.value.trim());
  if (value.type === 'number') return typeof value.value === 'number' && Number.isFinite(value.value);
  if (value.type === 'boolean') return typeof value.value === 'boolean';
  return ['character', 'json'].includes(value.type) && typeof value.value === 'object';
}

function validOutputs(
  node: FlowNode,
  outputs: RuntimeOutputs,
  projectId: string,
  verifiedLocalArtifactIds?: ReadonlySet<string>,
): boolean {
  if (node.data.kind === 'imageWatermarkRemove' || node.data.kind === 'videoWatermarkRemove') {
    const key = node.data.kind === 'imageWatermarkRemove' ? 'image' : 'video';
    const expectedType = key;
    const outVal = outputs[key];
    if (!outVal || Array.isArray(outVal) || outVal.type !== expectedType) return false;
    const media = outVal.value as Record<string, unknown> | null;
    // Never cache a previous "unchanged" pass-through: re-running local watermark removal
    // costs 0 provider credits and lets upgraded/retried runs clean existing upstream media.
    if (!media || media.watermarkStatus === 'unchanged') return false;
  }
  if (node.data.kind === 't2i') {
    const rawBatch = String(node.data.config.batchCount ?? '1').trim().replace(/^x/i, '');
    const count = Number(rawBatch);
    if (!Number.isInteger(count) || count < 1 || count > 4) return false;
    if (count > 1) {
      const images = outputs.images;
      if (!Array.isArray(images) || images.length !== count || outputs.image !== undefined) return false;
      const ids = images.map((image) => (image.value as { mediaId?: string } | null)?.mediaId);
      return images.every((image) => validValue(image, projectId, node.data.kind, verifiedLocalArtifactIds) && image.type === 'image')
        && ids.every((id) => typeof id === 'string') && new Set(ids).size === count;
    }
  }
  return portsForKind(node.data.kind).outputs.every((port) => {
    if (port.connectable === false && !outputs[port.id]) return true;
    if (port.required === false && !outputs[port.id]) return true;
    const value = outputs[port.id];
    if (Array.isArray(value)) return false;
    if (!validValue(value, projectId, node.data.kind, verifiedLocalArtifactIds)) return false;
    const expected = port.type.toLowerCase();
    return expected === 'any' || (expected === 'prompt' ? value.type === 'text'
      : expected === 'media' ? ['media', 'image', 'video'].includes(value.type)
      : expected === 'character_list' ? value.type === 'json' : value.type === expected);
  });
}

export function collectKeyframeNodeIds(
  nodes: ReadonlyArray<{ id: string; kind: string }>,
  edges: ReadonlyArray<{ source: string; target: string }>,
): Set<string> {
  const included = new Set(nodes.filter((node) => executionStage(node.kind) <= 1).map((node) => node.id));
  const queue = [...included];
  while (queue.length) {
    const targetId = queue.pop()!;
    for (const edge of edges) {
      if (edge.target === targetId && !included.has(edge.source)) {
        included.add(edge.source);
        queue.push(edge.source);
      }
    }
  }
  return included;
}

export async function verifyReceiptLocalArtifacts(nodes: FlowNode[], projectId: string): Promise<Set<string>> {
  const verified = new Set<string>();
  if (!projectId) return verified;
  const candidateIds = new Set<string>();
  for (const node of nodes) {
    const outputs = (node.data.runReceipt as RunReceipt | undefined)?.outputs;
    if (!outputs) continue;
    for (const raw of Object.values(outputs)) {
      const items = Array.isArray(raw) ? raw : [raw];
      for (const item of items) {
        const mediaId = typeof (item?.value as { mediaId?: unknown } | null)?.mediaId === 'string'
          ? String((item?.value as { mediaId: string }).mediaId).trim()
          : '';
        if (/^(?:image-idb:|stitch-idb:)/i.test(mediaId)) candidateIds.add(mediaId);
      }
    }
  }
  await Promise.all([...candidateIds].map(async (id) => {
    try {
      if (/^stitch-idb:/i.test(id)) await loadStitchArtifact(id, projectId);
      else await loadImageArtifact(id, projectId);
      verified.add(id);
    } catch {
      // Missing/corrupt local IDB artifact stays excluded from verifiedLocalArtifactIds.
    }
  }));
  return verified;
}

/** Planning never mutates the canvas or the project cache. */
export function buildRunModePlan(
  mode: WorkflowRunMode,
  nodes: FlowNode[],
  edges: FlowEdge[],
  projectId: string,
  options?: { verifiedLocalArtifactIds?: ReadonlySet<string>; qualityMode?: 'DRAFT' | 'MASTER' },
) {
  const metaById = new Map(nodes.map((node) => [node.id, {
    id: node.id,
    kind: node.data.kind,
    title: node.data.title,
    position: node.position,
    config: node.data.config,
  }]));
  const orderedEdges = sortConcatVideoEdges(edges, metaById);
  const graph = planGraph(
    nodes.map((node) => ({ id: node.id, kind: node.data.kind, title: node.data.title, position: node.position })),
    orderedEdges.map((edge) => ({
      ...edge, sourceHandle: edge.sourceHandle ?? undefined, targetHandle: edge.targetHandle ?? undefined,
    })),
  );
  const signatures = runNodeSignatures(nodes, orderedEdges, projectId, options?.qualityMode ?? 'MASTER');
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const run: string[] = [];
  const reuse: string[] = [];
  const initialOutputs = new Map<string, RuntimeOutputs>();
  const initialCompleted = new Set<string>();
  const blocked = graph.cycles.flat();
  let blockReason = blocked.length ? 'Quy trình có vòng lặp; hãy sửa kết nối trước khi chạy.' : undefined;
  const continueLike = mode === 'continue' || mode === 'keyframes';
  const keyframeIds = mode === 'keyframes'
    ? collectKeyframeNodeIds(nodes.map((n) => ({ id: n.id, kind: n.data.kind })), edges)
    : undefined;
  const targetOrder = keyframeIds
    ? graph.order.filter((id) => keyframeIds.has(id))
    : graph.order;
  if (!blocked.length) for (const id of targetOrder) {
    const node = byId.get(id)!;
    const receipt = node.data.runReceipt as RunReceipt | undefined;
    if (continueLike && ((node.data.status === 'success' && !receipt && isPaidProviderNodeKind(node.data.kind))
      || edges.some((edge) => edge.target === id && blocked.includes(edge.source)))) {
      blocked.push(id);
      blockReason = 'Không thể Tiếp tục chạy: bước đã thành công thiếu run receipt để xác minh đầu ra. Chọn Chạy lại từ đầu (Restart) và xác nhận tiêu tốn credit để tạo lại; các bước phụ thuộc cũng bị chặn.';
      continue;
    }
    const upstreamValid = edges.filter((edge) => edge.target === id).every((edge) => initialCompleted.has(edge.source));
    if (continueLike && node.data.status === 'success' && upstreamValid
      && receipt && sameExecutionSignature(receipt.signature, signatures.get(id)) && receipt.outputs
      && validOutputs(node, receipt.outputs, projectId, options?.verifiedLocalArtifactIds)) {
      reuse.push(id);
      initialCompleted.add(id);
      initialOutputs.set(id, receipt.outputs);
    } else run.push(id);
  }
  return { mode, projectId, run, reuse, blocked, blockReason, initialOutputs, initialCompleted,
    // Reopened failures/changes must not silently replay the old project cache.
    bypassCacheNodeIds: new Set(run), signatures };
}
