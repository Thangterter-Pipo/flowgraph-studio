import { planGraph } from '../../runtime/GraphPlanner';
import { executionStage } from '../../runtime/executionPolicy';
import type { RuntimeValue } from '../../runtime/RuntimeValue';
import type { RuntimeOutputs } from '../../engine/execution/NodeExecutor';
import type { FlowEdge, FlowNode } from './model';
import { portsForKind } from './ports';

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

// URL refreshes and canvas presentation are not execution changes. Edge order is
// retained: multi-input executors (notably concat) consume that order.
export function runNodeSignatures(nodes: FlowNode[], edges: FlowEdge[], projectId: string): Map<string, string> {
  return new Map(nodes.map((node) => [node.id, JSON.stringify({
    projectId,
    kind: node.data.kind,
    config: Object.fromEntries(Object.entries(node.data.config)
      .filter(([key]) => !['signedPreviewUrl', 'transientUrl', 'flowMode'].includes(key)
        && !(node.data.kind === 'prompt' && key === 'serviceTier'))
      .sort(([a], [b]) => a.localeCompare(b))),
    incoming: edges.filter((edge) => edge.target === node.id).map((edge) => [
      edge.source, edge.sourceHandle ?? '', edge.targetHandle ?? '',
    ]),
  })]));
}

// Reverse-sync writes flowMode on successful nodes as a UI control hint.
 // A past receipt can include this UI-only field even when the generation
 // model/prompt/inputs did not change. Ignore that one legacy field when
 // comparing signatures; all execution fields, handles and project remain strict.
function sameExecutionSignature(a: string, b: string | undefined): boolean {
  if (!b) return false;
  if (a === b) return true;
  try {
    const parsed = JSON.parse(a) as { config?: Record<string, unknown> };
    if (!parsed?.config || !Object.prototype.hasOwnProperty.call(parsed.config, 'flowMode')) return false;
    delete parsed.config.flowMode;
    return JSON.stringify(parsed) === b;
  } catch { return false; }
}

function validValue(value: RuntimeValue | undefined, projectId: string, nodeKind?: string): boolean {
  if (!value || value.value === null || value.value === undefined) return false;
  if (['image', 'video', 'media'].includes(value.type)) {
    const media = value.value as Record<string, unknown>;
    const id = typeof media.mediaId === 'string' ? media.mediaId.trim() : '';
    return media.provider === 'GOOGLE_FLOW' && media.projectId === projectId
      && Boolean(id)
      && !/^(?:local-|dropped-|local-vid-|stitched-|concat-)/i.test(id)
      && (nodeKind === 'videoInput' || !/^stitch-idb:/i.test(id))
      && (value.type === 'image' ? media.type === 'IMAGE'
        : value.type === 'video' ? media.type === 'VIDEO'
        : media.type === 'IMAGE' || media.type === 'VIDEO');
  }
  if (['text', 'file'].includes(value.type)) return typeof value.value === 'string' && Boolean(value.value.trim());
  if (value.type === 'number') return typeof value.value === 'number' && Number.isFinite(value.value);
  if (value.type === 'boolean') return typeof value.value === 'boolean';
  return ['character', 'json'].includes(value.type) && typeof value.value === 'object';
}

function validOutputs(node: FlowNode, outputs: RuntimeOutputs, projectId: string): boolean {
  if (node.data.kind === 't2i') {
    const count = Number(node.data.config.batchCount ?? '1');
    if (!Number.isInteger(count) || count < 1 || count > 4) return false;
    if (count > 1) {
      const images = outputs.images;
      if (!Array.isArray(images) || images.length !== count || outputs.image !== undefined) return false;
      const ids = images.map((image) => (image.value as { mediaId?: string } | null)?.mediaId);
      return images.every((image) => validValue(image, projectId, node.data.kind) && image.type === 'image')
        && ids.every((id) => typeof id === 'string') && new Set(ids).size === count;
    }
  }
  return portsForKind(node.data.kind).outputs.every((port) => {
    if (port.required === false && !outputs[port.id]) return true;
    const value = outputs[port.id];
    if (Array.isArray(value)) return false;
    if (!validValue(value, projectId, node.data.kind)) return false;
    const expected = port.type.toLowerCase();
    return expected === 'any' || (expected === 'prompt' ? value.type === 'text'
      : expected === 'media' ? ['media', 'image', 'video'].includes(value.type)
      : expected === 'character_list' ? value.type === 'json' : value.type === expected);
  });
}

/** Planning never mutates the canvas or the project cache. */
export function buildRunModePlan(mode: WorkflowRunMode, nodes: FlowNode[], edges: FlowEdge[], projectId: string) {
  const graph = planGraph(nodes.map((node) => ({ id: node.id, kind: node.data.kind })), edges.map((edge) => ({
    ...edge, sourceHandle: edge.sourceHandle ?? undefined, targetHandle: edge.targetHandle ?? undefined,
  })));
  const signatures = runNodeSignatures(nodes, edges, projectId);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const run: string[] = [];
  const reuse: string[] = [];
  const initialOutputs = new Map<string, RuntimeOutputs>();
  const initialCompleted = new Set<string>();
  const blocked = graph.cycles.flat();
  let blockReason = blocked.length ? 'Quy trình có vòng lặp; hãy sửa kết nối trước khi chạy.' : undefined;
  const continueLike = mode === 'continue' || mode === 'keyframes';
  const targetOrder = mode === 'keyframes'
    ? graph.order.filter((id) => executionStage(byId.get(id)!.data.kind) <= 1)
    : graph.order;
  if (!blocked.length) for (const id of targetOrder) {
    const node = byId.get(id)!;
    const receipt = node.data.runReceipt as RunReceipt | undefined;
    if (continueLike && ((node.data.status === 'success' && !receipt)
      || edges.some((edge) => edge.target === id && blocked.includes(edge.source)))) {
      blocked.push(id);
      blockReason = 'Không thể Tiếp tục chạy: bước đã thành công thiếu run receipt để xác minh đầu ra. Chọn Chạy lại từ đầu (Restart) và xác nhận tiêu tốn credit để tạo lại; các bước phụ thuộc cũng bị chặn.';
      continue;
    }
    const upstreamValid = edges.filter((edge) => edge.target === id).every((edge) => initialCompleted.has(edge.source));
    if (continueLike && node.data.status === 'success' && upstreamValid
      && receipt && sameExecutionSignature(receipt.signature, signatures.get(id)) && receipt.outputs
      && validOutputs(node, receipt.outputs, projectId)) {
      reuse.push(id);
      initialCompleted.add(id);
      initialOutputs.set(id, receipt.outputs);
    } else run.push(id);
  }
  return { mode, projectId, run, reuse, blocked, blockReason, initialOutputs, initialCompleted,
    // Reopened failures/changes must not silently replay the old project cache.
    bypassCacheNodeIds: new Set(run), signatures };
}
