// Graph planner (FG-0305) — topological sort, cycle detection, ready/downstream resolution.
// Pure logic, no UI dependencies.

export interface PlanNode {
  id: string;
  kind: string;
  title?: string;
  position?: { x: number; y: number };
}

export interface PlanEdge {
  id: string;
  source: string;
  sourceHandle?: string;
  target: string;
  targetHandle?: string;
}

export interface CompiledGraph {
  order: string[];          // topological order of the execution scope (empty when a cycle exists)
  cycles: string[][];       // detected cycles (each = list of node ids)
  disconnected: string[];   // nodes excluded from execution scope
}

export interface OrderableNodeMeta {
  id?: string;
  kind?: string;
  title?: string;
  position?: { x: number; y: number };
  config?: Record<string, string>;
}

/**
 * Extract explicit scene/shot/step index from a node's title or structured scene ID
 * (e.g. "S01 · ...", "S11 · Trích khung cuối S10", "Shot 03", "Cảnh 4", "01 · Hero Ref", "vd12-s09-video").
 */
export function extractSceneSequence(node: Pick<OrderableNodeMeta, 'id' | 'title'>): number | undefined {
  const title = String(node.title ?? '').trim();
  if (title) {
    const shotMatch = title.match(/\b(?:s|shot|scene|cảnh|canh)\s*[-·_:#]?\s*(\d{1,3})\b/i);
    if (shotMatch) {
      const n = Number.parseInt(shotMatch[1], 10);
      if (Number.isFinite(n)) return n;
    }
    const leadingMatch = title.match(/^\s*#?(\d{1,3})\s*(?:[-·.:)—])/);
    if (leadingMatch) {
      const n = Number.parseInt(leadingMatch[1], 10);
      if (Number.isFinite(n)) return n;
    }
  }
  const id = String(node.id ?? '').trim();
  if (id) {
    const idShotMatch = id.match(/(?:^|[-_])(?:s|shot|scene)[-_]?(\d{1,3})(?:[-_]|$)/i);
    if (idShotMatch) {
      const n = Number.parseInt(idShotMatch[1], 10);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

export function compareNodeVisualOrder(
  a: OrderableNodeMeta | undefined,
  b: OrderableNodeMeta | undefined,
  fallbackA = 0,
  fallbackB = 0,
): number {
  if (a && b) {
    const seqA = extractSceneSequence(a);
    const seqB = extractSceneSequence(b);
    if (seqA !== undefined && seqB !== undefined && seqA !== seqB) {
      return seqA - seqB;
    }
    const posA = a.position;
    const posB = b.position;
    if (
      posA && posB
      && Number.isFinite(posA.x) && Number.isFinite(posA.y)
      && Number.isFinite(posB.x) && Number.isFinite(posB.y)
    ) {
      if (Math.abs(posA.y - posB.y) > 24) return posA.y - posB.y;
      if (Math.abs(posA.x - posB.x) > 1) return posA.x - posB.x;
    }
  }
  return fallbackA - fallbackB;
}

/**
 * Canonicalize multi-input `videos` edges entering `videoConcat` by upstream scene
 * number / canvas top-to-bottom order when real Studio scene titles or distinct
 * vertical canvas positions exist, while preserving raw wire order on synthetic
 * unit-test specs that omit titles and positions.
 */
export function sortConcatVideoEdges<
  E extends { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null },
>(
  edges: readonly E[],
  nodesById: ReadonlyMap<string, OrderableNodeMeta>,
): E[] {
  const concatTargets = new Set<string>();
  for (const edge of edges) {
    if ((edge.targetHandle ?? 'videos') !== 'videos') continue;
    const targetNode = nodesById.get(edge.target);
    if (targetNode?.kind === 'videoConcat' && targetNode.config?.preserveWireOrder !== 'true') {
      concatTargets.add(edge.target);
    }
  }
  if (concatTargets.size === 0) return [...edges];

  const result = [...edges];
  for (const targetId of concatTargets) {
    const indices: number[] = [];
    for (let i = 0; i < result.length; i += 1) {
      const e = result[i];
      if (e.target === targetId && (e.targetHandle ?? 'videos') === 'videos') {
        indices.push(i);
      }
    }
    if (indices.length < 2) continue;
    const sources = indices.map((idx) => nodesById.get(result[idx].source));
    const hasExplicitScene = sources.filter((n) => n && extractSceneSequence(n) !== undefined).length >= 2;
    const ys = sources
      .map((n) => n?.position?.y)
      .filter((y): y is number => typeof y === 'number' && Number.isFinite(y));
    const hasDistinctCanvasRows = ys.length >= 2 && Math.max(...ys) - Math.min(...ys) > 24;
    if (!hasExplicitScene && !hasDistinctCanvasRows) continue;

    const sortedEdges = indices
      .map((idx, rank) => ({ edge: result[idx], meta: nodesById.get(result[idx].source), rank }))
      .sort((left, right) => compareNodeVisualOrder(left.meta, right.meta, left.rank, right.rank))
      .map((item) => item.edge);
    for (let k = 0; k < indices.length; k += 1) {
      result[indices[k]] = sortedEdges[k];
    }
  }
  return result;
}

// Chỉ bỏ qua các node nguồn/chú thích thụ động đứng lẻ loi (không nối tới bước chạy nào).
// Mọi node tạo/xử lý/tải kết quả ở cuối nhánh (videoUpscale, videoLastFrame, extend,
// t2v, i2v, t2i, imageSelect có đầu vào, download, ...) đều nằm trong executionScope để
// không nhánh nào bị bỏ qua oan.
const PASSIVE_LEAF_KINDS = new Set([
  'note',
  'prompt',
  'imageInput',
  'videoInput',
  'mediaInput',
  'uploadImage',
]);

export function executionScope(nodes: PlanNode[], edges: PlanEdge[]): Set<string> {
  const nodeIds = new Set(nodes.map((node) => node.id));
  const incoming = new Map<string, string[]>();
  const outdegree = new Map<string, number>();
  for (const id of nodeIds) {
    incoming.set(id, []);
    outdegree.set(id, 0);
  }
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    incoming.get(edge.target)?.push(edge.source);
    outdegree.set(edge.source, (outdegree.get(edge.source) ?? 0) + 1);
  }
  const sinks = nodes
    .filter((node) => {
      if ((outdegree.get(node.id) ?? 0) !== 0) return false;
      if (PASSIVE_LEAF_KINDS.has(node.kind)) return false;
      // imageSelect standing completely alone (no incoming batch) is a passive leaf,
      // while a connected terminal `t2i(batch) -> imageSelect` is an active branch sink.
      if (node.kind === 'imageSelect' && (incoming.get(node.id)?.length ?? 0) === 0) return false;
      return true;
    })
    .map((node) => node.id);
  if (!sinks.length) return nodeIds;
  const scope = new Set<string>();
  const stack = [...sinks];
  while (stack.length) {
    const id = stack.pop()!;
    if (scope.has(id)) continue;
    scope.add(id);
    for (const source of incoming.get(id) ?? []) stack.push(source);
  }
  return scope;
}

export function planGraph(nodes: PlanNode[], edges: PlanEdge[]): CompiledGraph {
  const nodeIds = new Set(nodes.map((node) => node.id));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const indexById = new Map(nodes.map((node, idx) => [node.id, idx]));
  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const id of nodeIds) {
    indegree.set(id, 0);
    outgoing.set(id, []);
  }
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    outgoing.get(edge.source)?.push(edge.target);
  }

  const compareIds = (leftId: string, rightId: string) =>
    compareNodeVisualOrder(
      nodeById.get(leftId),
      nodeById.get(rightId),
      indexById.get(leftId) ?? 0,
      indexById.get(rightId) ?? 0,
    );

  const queue = [...nodeIds].filter((id) => (indegree.get(id) ?? 0) === 0).sort(compareIds);
  const order: string[] = [];
  const remaining = new Map(indegree);
  while (queue.length) {
    const current = queue.shift()!;
    order.push(current);
    let pushed = false;
    for (const next of outgoing.get(current) ?? []) {
      const value = (remaining.get(next) ?? 0) - 1;
      remaining.set(next, value);
      if (value === 0) {
        queue.push(next);
        pushed = true;
      }
    }
    if (pushed && queue.length > 1) queue.sort(compareIds);
  }

  if (order.length === nodeIds.size) {
    const scope = executionScope(nodes, edges);
    const disconnected = nodes.map((node) => node.id).filter((id) => !scope.has(id));
    const scopedOrder = disconnected.length ? order.filter((id) => scope.has(id)) : order;
    return { order: scopedOrder, cycles: [], disconnected };
  }

  // Kahn's algorithm terminates early when a cycle remains — compute cycle membership.
  const leftover = [...nodeIds].filter((id) => (remaining.get(id) ?? 0) > 0);
  return { order: leftover.length ? [] : order, cycles: leftover.length ? [leftover] : [], disconnected: [] };
}

/** Nodes whose required inputs are all satisfied and that haven't run yet. */
export function readyNodes(
  order: string[],
  edges: PlanEdge[],
  completed: ReadonlySet<string>,
  failed: ReadonlySet<string>,
): string[] {
  const nodeIds = new Set(order);
  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const id of nodeIds) {
    indegree.set(id, 0);
    outgoing.set(id, []);
  }
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    outgoing.get(edge.source)?.push(edge.target);
  }
  for (const id of completed) {
    for (const next of outgoing.get(id) ?? []) {
      indegree.set(next, (indegree.get(next) ?? 0) - 1);
    }
  }
  return [...nodeIds].filter((id) => !completed.has(id) && !failed.has(id) && (indegree.get(id) ?? 0) === 0);
}

/** Nodes reachable downstream from `from` (transitive). */
export function downstreamOf(from: string, edges: PlanEdge[]): string[] {
  const nodeIds = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
  const outgoing = new Map<string, string[]>();
  for (const id of nodeIds) outgoing.set(id, []);
  for (const edge of edges) outgoing.get(edge.source)?.push(edge.target);
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const current = stack.pop()!;
    for (const next of outgoing.get(current) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return [...seen];
}
