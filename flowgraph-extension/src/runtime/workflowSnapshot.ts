import type { NodeSpecForValidation, RuntimePlanEdge } from './GraphValidator';

const TRANSIENT_UI_CONFIG_KEYS = new Set(['signedPreviewUrl', 'transientUrl', 'flowMode']);

function stableRecord(value: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value ?? {})
      .filter(([key]) => !TRANSIENT_UI_CONFIG_KEYS.has(key))
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

/** Order-insensitive snapshot of execution-relevant graph identity for retry fencing. */
export function workflowRetrySnapshot(
  nodes: NodeSpecForValidation[],
  edges: RuntimePlanEdge[],
): string {
  const nodePart = [...nodes]
    .map((node) => ({ id: node.id, kind: node.kind, config: stableRecord(node.config) }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const edgePart = [...edges]
    .map((edge, order) => ({
      source: edge.source,
      sourceHandle: edge.sourceHandle ?? '',
      target: edge.target,
      targetHandle: edge.targetHandle ?? '',
      order,
    }))
    .sort((a, b) => {
      const targetOrder = `${a.target}|${a.targetHandle}`.localeCompare(`${b.target}|${b.targetHandle}`);
      return targetOrder !== 0 ? targetOrder : a.order - b.order;
    })
    .map(({ order: _order, ...rest }) => rest);
  return JSON.stringify({ nodes: nodePart, edges: edgePart });
}

export function retryGraphChanged(
  snapshot: string,
  nodes: NodeSpecForValidation[],
  edges: RuntimePlanEdge[],
): boolean {
  return workflowRetrySnapshot(nodes, edges) !== snapshot;
}
