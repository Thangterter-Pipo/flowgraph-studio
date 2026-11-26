import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FlowEdge, FlowNode } from '../../src/ui/studio/model';
import { resolveSpawnConnection } from '../../src/ui/studio/spawnAndConnect';

const node = (id: string, kind: string): FlowNode => ({
  id, type: 'flowNode', position: { x: 10, y: 30 },
  data: { kind, title: kind, tone: 'blue', subtitle: '', status: 'idle',
    maturity: 'supported' as FlowNode['data']['maturity'],
    capabilityLabel: '', capabilitySummary: '', config: {} },
});
const plan = (kind: string, args: {
  sourceNode?: FlowNode; targetNode?: FlowNode; sourceHandle?: string;
  targetHandle?: string; edges?: FlowEdge[];
}) => resolveSpawnConnection({ kind, newId: 'fresh', edges: [], ...args });

describe('Tạo Mới & Nối Tức Thì', () => {
  it('creates a typed image edge from t2i output to a new i2v input', () => {
    expect(plan('i2v', { sourceNode: node('old-image', 't2i'), sourceHandle: 'image' })).toEqual({
      source: 'old-image', sourceHandle: 'image', target: 'fresh', targetHandle: 'image',
    });
  });
  it('connects new image source to existing i2v image port, not its first arbitrary input', () => {
    expect(plan('t2i', { targetNode: node('old-video', 'i2v'), targetHandle: 'image' })).toEqual({
      source: 'fresh', sourceHandle: 'image', target: 'old-video', targetHandle: 'image',
    });
  });
  it('connects prompt output to the compatible prompt input, not the first unrelated port', () => {
    expect(plan('i2v', { sourceNode: node('old-prompt', 'prompt') })).toEqual({
      source: 'old-prompt', sourceHandle: 'prompt', target: 'fresh', targetHandle: 'prompt',
    });
    expect(plan('prompt', { targetNode: node('old-video', 'i2v') })).toEqual({
      source: 'fresh', sourceHandle: 'prompt', target: 'old-video', targetHandle: 'prompt',
    });
  });
  it('honors compatible preferred handles instead of first available output', () => {
    expect(plan('i2v', { sourceNode: node('old-batch', 't2i'), sourceHandle: 'image' })?.sourceHandle).toBe('image');
    expect(plan('imageSelect', { sourceNode: node('old-batch', 't2i'), sourceHandle: 'images' })).toEqual({
      source: 'old-batch', sourceHandle: 'images', target: 'fresh', targetHandle: 'images',
    });
  });
  it('prevents duplicate occupancy of single-input handles but uses another free compatible input', () => {
    const occupied: FlowEdge[] = [{ id: 'existing', source: 'other', sourceHandle: 'image',
      target: 'old-video', targetHandle: 'image' }];
    expect(plan('t2i', { targetNode: node('old-video', 'i2v'), edges: occupied })).toBeNull();
    const promptOccupied: FlowEdge[] = [{ id: 'existing', source: 'other', sourceHandle: 'prompt',
      target: 'old-video', targetHandle: 'prompt' }];
    expect(plan('prompt', { targetNode: node('old-video', 'i2v'), edges: promptOccupied })).toBeNull();
  });
  it('never creates a disconnected node from incompatible or disabled ports', () => {
    expect(plan('videoInput', { sourceNode: node('old-prompt', 'prompt') })).toBeNull();
    expect(plan('i2v', { sourceNode: node('old-invalid', 'audioInput') })).toBeNull();
    expect(plan('note', { targetNode: node('old-video', 'i2v') })).toBeNull();
    expect(plan('i2v', {})).toBeNull();
  });
  it('main editor inserts a verified edge directly instead of calling stale onConnect', () => {
    const src = readFileSync(resolve(__dirname, '../../src/ui/studio/main.tsx'), 'utf8');
    const handler = src.match(/const handleSpawnAndConnect = \(e: Event\) => \{([\s\S]*?)\n {2}\};/);
    expect(handler).toBeTruthy();
    expect(handler![1]).toContain('resolveSpawnConnection');
    expect(handler![1]).toContain('setNodes(current => [...current, newNode])');
    expect(handler![1]).toContain('setEdges(current => addEdge(');
    expect(handler![1]).not.toContain('onConnect(');
    expect(handler![1]).toContain('pushHistory(nodes, edges)');
  });
});
