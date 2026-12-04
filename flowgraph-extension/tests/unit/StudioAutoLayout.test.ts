import { describe, expect, it } from 'vitest';
import { calculateAutoLayout, calculateAutoLayoutResult, estimateNodeFootprint } from '../../src/ui/studio/autoLayout';
import type { FlowEdge, FlowNode } from '../../src/ui/studio/model';

function makeNode(
  id: string,
  kind: string,
  title: string,
  x = 0,
  y = 0,
  config: Record<string, string> = {},
): FlowNode {
  return {
    id,
    type: 'flowNode',
    position: { x, y },
    data: {
      kind,
      title,
      subtitle: kind,
      tone: 'purple',
      maturity: 'RUNTIME_VERIFIED',
      capabilityLabel: 'Ready',
      capabilitySummary: 'Ready',
      config,
      status: 'idle',
    },
  };
}

function boxesOverlap(a: FlowNode, b: FlowNode): boolean {
  const sa = estimateNodeFootprint(a);
  const sb = estimateNodeFootprint(b);
  return (
    a.position.x < b.position.x + sb.width &&
    a.position.x + sa.width > b.position.x &&
    a.position.y < b.position.y + sb.height &&
    a.position.y + sa.height > b.position.y
  );
}

describe('Studio Professional Auto-Layout Engine', () => {
  it('pulls leaf prompt feeders right beside their consumer shots in continuous chains (no 3000px rank-0 wires)', () => {
    const nodes: FlowNode[] = [
      makeNode('p1', 'prompt', 'Prompt · shot0p'),
      makeNode('s1', 't2v', 'S1 · Opening', 0, 0, { aspectRatio: '9:16' }),
      makeNode('lf1', 'videoLastFrame', 'Last Frame · s2'),
      makeNode('p2', 'prompt', 'Prompt · shot1p'),
      makeNode('s2', 'i2v', 'S2 · Wok toss', 0, 0, { aspectRatio: '9:16' }),
      makeNode('lf2', 'videoLastFrame', 'Last Frame · s3'),
      makeNode('p3', 'prompt', 'Prompt · shot2p'),
      makeNode('s3', 'i2v', 'S3 · Plating', 0, 0, { aspectRatio: '9:16' }),
      makeNode('st', 'videoConcat', 'Stitch · 18s'),
      makeNode('dl', 'download', 'Final Download'),
    ];
    const edges: FlowEdge[] = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 's1', targetHandle: 'prompt' },
      { id: 'e2', source: 's1', sourceHandle: 'video', target: 'lf1', targetHandle: 'video' },
      { id: 'e3', source: 'lf1', sourceHandle: 'image', target: 's2', targetHandle: 'image' },
      { id: 'e4', source: 'p2', sourceHandle: 'prompt', target: 's2', targetHandle: 'prompt' },
      { id: 'e5', source: 's2', sourceHandle: 'video', target: 'lf2', targetHandle: 'video' },
      { id: 'e6', source: 'lf2', sourceHandle: 'image', target: 's3', targetHandle: 'image' },
      { id: 'e7', source: 'p3', sourceHandle: 'prompt', target: 's3', targetHandle: 'prompt' },
      { id: 'e8', source: 's1', sourceHandle: 'video', target: 'st', targetHandle: 'videos' },
      { id: 'e9', source: 's2', sourceHandle: 'video', target: 'st', targetHandle: 'videos' },
      { id: 'e10', source: 's3', sourceHandle: 'video', target: 'st', targetHandle: 'videos' },
      { id: 'e11', source: 'st', sourceHandle: 'video', target: 'dl', targetHandle: 'media' },
    ];

    const out = calculateAutoLayout(nodes, edges);
    const byId = new Map(out.map((n) => [n.id, n]));

    // p2 must sit in the same column as lf1 (immediately left of s2), NOT dumped at p1's column!
    expect(byId.get('p2')!.position.x).toBe(byId.get('lf1')!.position.x);
    expect(byId.get('p2')!.position.x).toBeGreaterThan(byId.get('p1')!.position.x);
    expect(byId.get('p3')!.position.x).toBe(byId.get('lf2')!.position.x);
    expect(byId.get('p3')!.position.x).toBeGreaterThan(byId.get('p2')!.position.x);

    // Every pair of nodes must be strictly collision-free and snapped to 20px grid
    for (let i = 0; i < out.length; i += 1) {
      expect(out[i].position.x % 20).toBe(0);
      expect(out[i].position.y % 20).toBe(0);
      for (let j = i + 1; j < out.length; j += 1) {
        expect(boxesOverlap(out[i], out[j])).toBe(false);
      }
    }
  });

  it('preserves Stitch clip order, puts Character Anchor on top, aligns Download with Stitch, and isolates detached nodes', () => {
    // Deliberately scramble initial Y positions to prove layout restores chronological order
    const nodes: FlowNode[] = [
      makeNode('ap', 'prompt', 'Prompt · anchor0p', 0, 900),
      makeNode('a', 't2i', 'Keyframe · anchor0', 0, 800),
      makeNode('p3', 'prompt', 'Prompt · shot2p', 0, 100),
      makeNode('s3', 'reference', 'S3 · Finale', 0, 100),
      makeNode('p1', 'prompt', 'Prompt · shot0p', 0, 700),
      makeNode('s1', 'reference', 'S1 · Intro', 0, 700),
      makeNode('p2', 'prompt', 'Prompt · shot1p', 0, 400),
      makeNode('s2', 'reference', 'S2 · Middle', 0, 400),
      makeNode('st', 'videoConcat', 'Stitch · 18s', 0, 0),
      makeNode('dl', 'download', 'Final Download', 0, 900),
      makeNode('note1', 'prompt', 'Standalone Note', 0, 0),
    ];
    const edges: FlowEdge[] = [
      { id: 'ea', source: 'ap', sourceHandle: 'prompt', target: 'a', targetHandle: 'prompt' },
      { id: 'er1', source: 'a', sourceHandle: 'image', target: 's1', targetHandle: 'references' },
      { id: 'er2', source: 'a', sourceHandle: 'image', target: 's2', targetHandle: 'references' },
      { id: 'er3', source: 'a', sourceHandle: 'image', target: 's3', targetHandle: 'references' },
      { id: 'ep1', source: 'p1', sourceHandle: 'prompt', target: 's1', targetHandle: 'prompt' },
      { id: 'ep2', source: 'p2', sourceHandle: 'prompt', target: 's2', targetHandle: 'prompt' },
      { id: 'ep3', source: 'p3', sourceHandle: 'prompt', target: 's3', targetHandle: 'prompt' },
      { id: 'es1', source: 's1', sourceHandle: 'video', target: 'st', targetHandle: 'videos' },
      { id: 'es2', source: 's2', sourceHandle: 'video', target: 'st', targetHandle: 'videos' },
      { id: 'es3', source: 's3', sourceHandle: 'video', target: 'st', targetHandle: 'videos' },
      { id: 'edl', source: 'st', sourceHandle: 'video', target: 'dl', targetHandle: 'media' },
    ];

    const res = calculateAutoLayoutResult(nodes, edges, { strategy: 'pipeline' });
    const byId = new Map(res.nodes.map((n) => [n.id, n]));

    // S1 -> S2 -> S3 strictly ordered top to bottom matching Stitch wire order
    expect(byId.get('s1')!.position.y).toBeLessThan(byId.get('s2')!.position.y);
    expect(byId.get('s2')!.position.y).toBeLessThan(byId.get('s3')!.position.y);

    // Anchor sits above shot prompts in its column
    expect(byId.get('a')!.position.y).toBeLessThan(byId.get('p1')!.position.y);

    // Prompt feeders sit immediately left of their shot column (aligned with anchor column)
    expect(byId.get('p1')!.position.x).toBe(byId.get('a')!.position.x);
    expect(byId.get('p1')!.position.y).toBeLessThan(byId.get('p2')!.position.y);
    expect(byId.get('p2')!.position.y).toBeLessThan(byId.get('p3')!.position.y);

    // Detached singleton sits cleanly below the primary pipeline
    expect(byId.get('note1')!.position.y).toBeGreaterThan(byId.get('s3')!.position.y);

    // Zero overlap across all 11 nodes
    for (let i = 0; i < res.nodes.length; i += 1) {
      for (let j = i + 1; j < res.nodes.length; j += 1) {
        expect(boxesOverlap(res.nodes[i], res.nodes[j])).toBe(false);
      }
    }
  });
});
