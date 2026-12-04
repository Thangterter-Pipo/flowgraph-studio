import type { FlowEdge, FlowNode } from './model';

export interface AutoLayoutOptions {
  strategy?: 'pipeline' | 'compact' | 'showcase' | string;
  gridSize?: number;
}

export interface AutoLayoutComputation {
  nodes: FlowNode[];
  layersCount: number;
  positions: Record<string, { x: number; y: number }>;
}

interface BoxSize {
  width: number;
  height: number;
}

const START_X = 80;
const START_Y = 80;
const DEFAULT_GRID_SIZE = 20;

const STRATEGY_SPACING: Record<string, { colGap: number; rowGap: number; componentGap: number }> = {
  compact: { colGap: 110, rowGap: 56, componentGap: 120 },
  pipeline: { colGap: 150, rowGap: 72, componentGap: 160 },
  showcase: { colGap: 190, rowGap: 92, componentGap: 200 },
};

const ANCHOR_TITLE_RE = /\b(?:anchor|character|nhân\s*vật|tạo\s*hình|keyframe\s*·\s*anchor|pinned)\b/i;

function snapToGrid(value: number, gridSize: number): number {
  if (!Number.isFinite(value)) return 0;
  if (gridSize <= 1) return Math.round(value);
  return Math.round(value / gridSize) * gridSize;
}

/**
 * Estimate a node's rendered footprint on the Studio canvas, preferring live
 * React Flow measured dimensions when available and adding clearance for
 * external headers, handle labels, and bottom parameter drawers.
 */
export function estimateNodeFootprint(node: FlowNode): BoxSize {
  const measuredW = Number((node as FlowNode & { measured?: { width?: number; height?: number } }).measured?.width ?? node.width);
  const measuredH = Number((node as FlowNode & { measured?: { width?: number; height?: number } }).measured?.height ?? node.height);

  const kind = node.data?.kind || '';
  const cfg = node.data?.config || {};
  const isPortrait = /9:16|3:4|portrait/i.test(String(cfg.aspectRatio || ''));

  let fallbackW = 300;
  let fallbackH = 300;

  if (kind === 'prompt' || kind === 'note') {
    const promptLen = String(cfg.prompt || cfg.text || '').length;
    fallbackW = 280;
    fallbackH = Math.min(340, Math.max(200, 175 + Math.ceil(promptLen / 95) * 18));
  } else if (kind === 'gemini') {
    fallbackW = 290;
    fallbackH = 260;
  } else if (kind === 't2i' || kind === 't2v' || kind === 'i2v' || kind === 'reference' || kind === 'interpolation' || kind === 'extend' || kind === 'videoUpscale' || kind === 'imageUpscale') {
    fallbackW = isPortrait ? 310 : 350;
    fallbackH = isPortrait ? 450 : 390;
  } else if (kind === 'videoConcat') {
    fallbackW = 340;
    fallbackH = 380;
  } else if (kind === 'videoLastFrame' || kind === 'imageInput' || kind === 'videoInput' || kind === 'mediaInput' || kind === 'uploadImage' || kind === 'imageSelect') {
    fallbackW = 300;
    fallbackH = 330;
  } else if (kind === 'download') {
    fallbackW = 310;
    fallbackH = 310;
  } else if (kind === 'storyboardSplit') {
    fallbackW = 330;
    fallbackH = 360;
  }

  const width = Number.isFinite(measuredW) && measuredW > 120 ? Math.max(measuredW, fallbackW * 0.85) : fallbackW;
  const height = Number.isFinite(measuredH) && measuredH > 90 ? Math.max(measuredH + 28, fallbackH * 0.85) : fallbackH;
  return { width, height };
}

function extractNaturalShotOrder(node: FlowNode): number | undefined {
  const title = String(node.data?.title || '');
  const m = title.match(/\b(?:s|shot|scene|cảnh)\s*[-·_:#]?\s*(\d+)\b/i);
  if (m) {
    const n = Number.parseInt(m[1], 10);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function isAnchorLikeNode(node: FlowNode, outgoing: Map<string, string[]>, nodeById: Map<string, FlowNode>): boolean {
  const kind = node.data?.kind || '';
  if (kind === 'imageInput' || kind === 'uploadImage') return true;
  if (ANCHOR_TITLE_RE.test(String(node.data?.title || ''))) return true;
  if (kind === 't2i' && (outgoing.get(node.id)?.length ?? 0) >= 2) return true;
  if (kind === 'prompt') {
    const outs = outgoing.get(node.id) || [];
    if (outs.length === 1) {
      const target = nodeById.get(outs[0]);
      if (target && ANCHOR_TITLE_RE.test(String(target.data?.title || ''))) return true;
    }
  }
  return false;
}

function splitConnectedComponents(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[][] {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const undirected = new Map<string, Set<string>>();
  for (const n of nodes) undirected.set(n.id, new Set());
  for (const e of edges) {
    if (nodeById.has(e.source) && nodeById.has(e.target) && e.source !== e.target) {
      undirected.get(e.source)!.add(e.target);
      undirected.get(e.target)!.add(e.source);
    }
  }

  const visited = new Set<string>();
  const components: FlowNode[][] = [];
  for (const n of nodes) {
    if (visited.has(n.id)) continue;
    const comp: FlowNode[] = [];
    const queue = [n.id];
    visited.add(n.id);
    while (queue.length) {
      const cur = queue.shift()!;
      comp.push(nodeById.get(cur)!);
      for (const nxt of undirected.get(cur) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    components.push(comp);
  }

  // Largest primary workflows first; detached helper/single nodes neatly placed underneath.
  components.sort((a, b) => {
    const aMulti = a.length > 1 ? 1 : 0;
    const bMulti = b.length > 1 ? 1 : 0;
    if (aMulti !== bMulti) return bMulti - aMulti;
    if (a.length !== b.length) return b.length - a.length;
    const minYA = Math.min(...a.map((n) => n.position?.y ?? 0));
    const minYB = Math.min(...b.map((n) => n.position?.y ?? 0));
    return minYA - minYB;
  });

  return components;
}

function layoutComponent(
  compNodes: FlowNode[],
  allEdges: FlowEdge[],
  startY: number,
  spacing: { colGap: number; rowGap: number; componentGap: number },
  gridSize: number,
): { positions: Map<string, { x: number; y: number }>; nextStartY: number; rankCount: number } {
  const nodeById = new Map(compNodes.map((n) => [n.id, n]));
  const compEdges = allEdges.filter((e) => nodeById.has(e.source) && nodeById.has(e.target) && e.source !== e.target);

  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const n of compNodes) {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
    inDegree.set(n.id, 0);
  }
  for (const e of compEdges) {
    outgoing.get(e.source)!.push(e.target);
    incoming.get(e.target)!.push(e.source);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  // Record exact chronological clip order feeding into any videoConcat (Stitch) node.
  const stitchClipIndex = new Map<string, number>();
  for (const n of compNodes) {
    if (n.data?.kind !== 'videoConcat') continue;
    const clipEdges = compEdges.filter((e) => e.target === n.id && e.targetHandle === 'videos');
    clipEdges.forEach((edge, idx) => {
      if (!stitchClipIndex.has(edge.source)) {
        stitchClipIndex.set(edge.source, idx);
      }
    });
  }

  // 1. Longest-path topological layering (ASAP) with cycle-safe fallback.
  const rank = new Map<string, number>();
  const remainingIn = new Map(inDegree);
  const topoOrder: string[] = [];
  const queue: string[] = [];
  for (const n of compNodes) {
    if ((remainingIn.get(n.id) ?? 0) === 0) {
      rank.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (!queue.length) {
    for (const n of compNodes) {
      rank.set(n.id, 0);
      queue.push(n.id);
    }
  }
  while (queue.length) {
    const cur = queue.shift()!;
    topoOrder.push(cur);
    const curRank = rank.get(cur) ?? 0;
    for (const nxt of outgoing.get(cur) || []) {
      rank.set(nxt, Math.max(rank.get(nxt) ?? 0, curRank + 1));
      const nextIn = (remainingIn.get(nxt) ?? 1) - 1;
      remainingIn.set(nxt, nextIn);
      if (nextIn === 0) queue.push(nxt);
    }
  }
  for (const n of compNodes) {
    if (!rank.has(n.id)) {
      rank.set(n.id, 0);
      topoOrder.push(n.id);
    }
  }

  // 2. Right-aligned feeder pulling (ALAP for leaf inputs & feeder chains):
  // Pull Prompt / ImageInput / Anchor chains right next to the exact column that consumes them
  // so long continuous or multi-stage pipelines never shoot 2000px wires across the canvas.
  for (let pass = 0; pass < 3; pass += 1) {
    for (let i = topoOrder.length - 1; i >= 0; i -= 1) {
      const id = topoOrder[i];
      const outs = outgoing.get(id) || [];
      if (!outs.length) continue;
      const minOutRank = Math.min(...outs.map((targetId) => rank.get(targetId) ?? 0));
      const targetRank = minOutRank - 1;
      const ins = incoming.get(id) || [];
      const maxInRank = ins.length ? Math.max(...ins.map((srcId) => rank.get(srcId) ?? 0)) : -1;
      if (targetRank > (rank.get(id) ?? 0) && targetRank > maxInRank) {
        rank.set(id, targetRank);
      }
    }
  }

  // Re-index ranks compactly (0..R-1) in case pulling vacated rank 0.
  const uniqueRanks = [...new Set([...rank.values()])].sort((a, b) => a - b);
  const rankRemap = new Map(uniqueRanks.map((r, idx) => [r, idx]));
  for (const n of compNodes) {
    rank.set(n.id, rankRemap.get(rank.get(n.id) ?? 0) ?? 0);
  }
  const rankCount = uniqueRanks.length;

  // Group into columns by rank.
  const columns: FlowNode[][] = Array.from({ length: rankCount }, () => []);
  for (const n of compNodes) {
    columns[rank.get(n.id) ?? 0].push(n);
  }

  // Initial deterministic sort per column: anchors on top, then Stitch clip order, shot number, original Y.
  const basePriority = (node: FlowNode): number => {
    if (isAnchorLikeNode(node, outgoing, nodeById)) return -10000 + (node.position?.y ?? 0) * 0.001;
    if (stitchClipIndex.has(node.id)) return stitchClipIndex.get(node.id)! * 100;
    const shotNum = extractNaturalShotOrder(node);
    if (shotNum !== undefined) return shotNum * 100;
    return 5000 + (node.position?.y ?? 0) * 0.01;
  };
  for (const col of columns) {
    col.sort((a, b) => basePriority(a) - basePriority(b));
  }

  // 3. Multi-pass Sugiyama Barycenter crossing minimization (4 alternating sweeps).
  const orderInRank = new Map<string, number>();
  const syncOrderIndices = () => {
    for (const col of columns) {
      col.forEach((n, idx) => orderInRank.set(n.id, idx));
    }
  };
  syncOrderIndices();

  const sortColumnByNeighbors = (colIdx: number, useIncoming: boolean) => {
    const col = columns[colIdx];
    if (col.length <= 1) return;
    const scores = new Map<string, number>();
    for (const node of col) {
      if (isAnchorLikeNode(node, outgoing, nodeById)) {
        scores.set(node.id, -10000 + (orderInRank.get(node.id) ?? 0));
        continue;
      }
      if (stitchClipIndex.has(node.id)) {
        // Preserve chronological timeline sequence on clips feeding Stitch.
        scores.set(node.id, stitchClipIndex.get(node.id)! * 10);
        continue;
      }
      const neighbors = (useIncoming ? incoming.get(node.id) : outgoing.get(node.id)) || [];
      const adjIndices = neighbors
        .filter((nb) => Math.abs((rank.get(nb) ?? 0) - colIdx) === 1)
        .map((nb) => orderInRank.get(nb))
        .filter((v): v is number => v !== undefined);
      if (adjIndices.length > 0) {
        const avg = adjIndices.reduce((sum, v) => sum + v, 0) / adjIndices.length;
        scores.set(node.id, avg * 10);
      } else {
        scores.set(node.id, (orderInRank.get(node.id) ?? 0) * 10 + 0.5);
      }
    }
    col.sort((a, b) => {
      const diff = (scores.get(a.id) ?? 0) - (scores.get(b.id) ?? 0);
      if (Math.abs(diff) > 0.01) return diff;
      return basePriority(a) - basePriority(b);
    });
    syncOrderIndices();
  };

  for (let sweep = 0; sweep < 4; sweep += 1) {
    for (let c = 1; c < rankCount; c += 1) sortColumnByNeighbors(c, true);
    for (let c = rankCount - 2; c >= 0; c -= 1) sortColumnByNeighbors(c, false);
  }

  // 4. Compute real node sizes and per-column X coordinates.
  const sizes = new Map<string, BoxSize>();
  for (const n of compNodes) sizes.set(n.id, estimateNodeFootprint(n));

  const colWidths = columns.map((col) =>
    col.length ? Math.max(...col.map((n) => sizes.get(n.id)!.width)) : 300,
  );
  const colX: number[] = [];
  let cursorX = START_X;
  for (let c = 0; c < rankCount; c += 1) {
    colX.push(snapToGrid(cursorX, gridSize));
    cursorX += colWidths[c] + spacing.colGap;
  }

  // 5. Barycenter Vertical Alignment + Collision-Free Packing.
  // Pick the tallest column as the vertical backbone so straight horizontal rails emerge naturally.
  const colHeights = columns.map((col) =>
    col.reduce((sum, n, idx) => sum + sizes.get(n.id)!.height + (idx > 0 ? spacing.rowGap : 0), 0),
  );
  let anchorCol = 0;
  for (let c = 1; c < rankCount; c += 1) {
    if (colHeights[c] > colHeights[anchorCol]) anchorCol = c;
  }

  const nodeY = new Map<string, number>();

  const packColumnTopDown = (col: FlowNode[], desiredTop: Map<string, number>) => {
    let prevBottom = -Infinity;
    for (const node of col) {
      const h = sizes.get(node.id)!.height;
      const want = desiredTop.get(node.id) ?? 0;
      const placed = Math.max(want, prevBottom === -Infinity ? want : prevBottom + spacing.rowGap);
      nodeY.set(node.id, placed);
      prevBottom = placed + h;
    }
    // Gentle upward pull if earlier nodes stayed far above their desired position
    // isn't needed when desiredTop is monotonic; instead center-align isolated singletons cleanly.
  };

  // Place anchor column tightly starting at y = 0.
  {
    let y = 0;
    for (const node of columns[anchorCol]) {
      nodeY.set(node.id, y);
      y += sizes.get(node.id)!.height + spacing.rowGap;
    }
  }

  const alignColumnToSide = (colIdx: number, side: 'left' | 'right') => {
    const col = columns[colIdx];
    if (!col.length) return;
    const desired = new Map<string, number>();
    let fallbackY = 0;
    for (const node of col) {
      const h = sizes.get(node.id)!.height;
      const neighbors = (side === 'left' ? incoming.get(node.id) : outgoing.get(node.id)) || [];
      const neighborCenters = neighbors
        .filter((nb) => nodeY.has(nb))
        .map((nb) => nodeY.get(nb)! + sizes.get(nb)!.height / 2);
      if (neighborCenters.length > 0) {
        const avgCenter = neighborCenters.reduce((sum, v) => sum + v, 0) / neighborCenters.length;
        desired.set(node.id, avgCenter - h / 2);
      } else {
        desired.set(node.id, fallbackY);
      }
      fallbackY = (desired.get(node.id) ?? fallbackY) + h + spacing.rowGap;
    }
    packColumnTopDown(col, desired);
  };

  // Sweep right from anchor column, then sweep left from anchor column, then one refinement sweep.
  for (let c = anchorCol + 1; c < rankCount; c += 1) alignColumnToSide(c, 'left');
  for (let c = anchorCol - 1; c >= 0; c -= 1) alignColumnToSide(c, 'right');
  for (let c = 1; c < rankCount; c += 1) alignColumnToSide(c, 'left');

  // Normalize vertical offset so topmost node sits exactly at startY.
  const minY = Math.min(...compNodes.map((n) => nodeY.get(n.id) ?? 0));
  let maxBottom = startY;
  const positions = new Map<string, { x: number; y: number }>();

  for (let c = 0; c < rankCount; c += 1) {
    for (const node of columns[c]) {
      const y = snapToGrid(startY + (nodeY.get(node.id) ?? 0) - minY, gridSize);
      const x = colX[c];
      positions.set(node.id, { x, y });
      maxBottom = Math.max(maxBottom, y + sizes.get(node.id)!.height);
    }
  }

  return {
    positions,
    nextStartY: snapToGrid(maxBottom + spacing.componentGap, gridSize),
    rankCount,
  };
}

/**
 * Studio-grade Hierarchical DAG Auto-Layout:
 * - Separates disconnected subgraphs cleanly (primary pipeline on top, detached helpers below)
 * - Right-aligns leaf feeders (Prompt / Reference inputs) immediately next to their consumer column
 * - Preserves chronological Stitch clip order & minimizes wire crossings via Sugiyama barycenter sweeps
 * - Aligns connected horizontal rails (Prompt -> Video -> LastFrame -> Video -> Stitch -> Download)
 * - Uses real/per-kind node dimensions to guarantee zero overlaps, snapped to the 20px Studio grid
 */
export function calculateAutoLayoutResult(
  nodes: FlowNode[],
  edges: FlowEdge[],
  options: AutoLayoutOptions = {},
): AutoLayoutComputation {
  if (nodes.length === 0) {
    return { nodes, layersCount: 0, positions: {} };
  }

  const strategyKey = typeof options.strategy === 'string' && STRATEGY_SPACING[options.strategy]
    ? options.strategy
    : 'pipeline';
  const spacing = STRATEGY_SPACING[strategyKey];
  const gridSize = typeof options.gridSize === 'number' && options.gridSize > 0
    ? options.gridSize
    : DEFAULT_GRID_SIZE;

  const components = splitConnectedComponents(nodes, edges);
  const allPositions = new Map<string, { x: number; y: number }>();
  let cursorY = START_Y;
  let maxRanks = 0;

  // Group standalone disconnected nodes (size 1) into a neat horizontal shelf below the main pipelines.
  const multiNodeComponents = components.filter((c) => c.length > 1);
  const singletons = components.filter((c) => c.length === 1).map((c) => c[0]);

  for (const comp of multiNodeComponents) {
    const res = layoutComponent(comp, edges, cursorY, spacing, gridSize);
    for (const [id, pos] of res.positions) allPositions.set(id, pos);
    cursorY = res.nextStartY;
    maxRanks = Math.max(maxRanks, res.rankCount);
  }

  if (singletons.length > 0) {
    const perRow = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(singletons.length))));
    let x = START_X;
    let y = cursorY;
    let rowMaxH = 0;
    singletons.forEach((node, idx) => {
      if (idx > 0 && idx % perRow === 0) {
        x = START_X;
        y = snapToGrid(y + rowMaxH + spacing.rowGap, gridSize);
        rowMaxH = 0;
      }
      const box = estimateNodeFootprint(node);
      allPositions.set(node.id, { x: snapToGrid(x, gridSize), y: snapToGrid(y, gridSize) });
      x += box.width + spacing.colGap * 0.7;
      rowMaxH = Math.max(rowMaxH, box.height);
    });
    maxRanks = Math.max(maxRanks, 1);
  }

  const positionsRecord: Record<string, { x: number; y: number }> = {};
  const layoutedNodes = nodes.map((node) => {
    const pos = allPositions.get(node.id) ?? node.position;
    positionsRecord[node.id] = pos;
    return {
      ...node,
      position: pos,
    };
  });

  return {
    nodes: layoutedNodes,
    layersCount: maxRanks,
    positions: positionsRecord,
  };
}

export function calculateAutoLayout(
  nodes: FlowNode[],
  edges: FlowEdge[],
  options: AutoLayoutOptions = {},
): FlowNode[] {
  return calculateAutoLayoutResult(nodes, edges, options).nodes;
}
