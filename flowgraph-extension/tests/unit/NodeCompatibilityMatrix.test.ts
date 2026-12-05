import { describe, expect, it } from 'vitest';
import { checkNodeConnectionSemantics, portsForKind } from '../../src/ui/studio/ports';
import { validateGraph, type NodeSpecForValidation } from '../../src/runtime/GraphValidator';

function makeNode(id: string, kind: string, config: Record<string, string> = {}): NodeSpecForValidation {
  const ports = portsForKind(kind);
  return {
    id,
    kind,
    config,
    inputs: ports.inputs.map((p) => ({
      id: p.id,
      label: p.label,
      type: p.type,
      required: p.required,
      multiple: p.multiple,
      connectable: p.connectable,
      configKey: p.configKey,
    })),
    outputs: ports.outputs.map((p) => ({
      id: p.id,
      label: p.label,
      type: p.type,
      required: p.required,
      multiple: p.multiple,
      connectable: p.connectable,
      configKey: p.configKey,
    })),
  };
}

describe('Node compatibility matrix (all 21 runtime node kinds)', () => {
  it('blocks non-Flow-clip sources into videoUpscale and extend', () => {
    const blockedSources: Array<{ kind: string; config?: Record<string, string> }> = [
      { kind: 'videoConcat' },
      { kind: 'videoWatermarkRemove' },
      { kind: 'videoUpscale' },
      { kind: 'videoInput', config: { mediaId: 'stitch-idb:abc' } },
      { kind: 'videoInput', config: { mediaId: 'local-123' } },
    ];
    for (const src of blockedSources) {
      expect(checkNodeConnectionSemantics(src, { kind: 'videoUpscale' }).compatible).toBe(false);
      expect(checkNodeConnectionSemantics(src, { kind: 'extend' }).compatible).toBe(false);
    }
  });

  it('allows Flow-hosted video sources into videoUpscale and extend', () => {
    const allowedSources: Array<{ kind: string; config?: Record<string, string> }> = [
      { kind: 't2v' },
      { kind: 'i2v' },
      { kind: 'interpolation' },
      { kind: 'reference' },
      { kind: 'extend' },
      { kind: 'videoInput', config: { mediaId: 'flow-vid-uuid-123' } },
    ];
    for (const src of allowedSources) {
      expect(checkNodeConnectionSemantics(src, { kind: 'videoUpscale' }).compatible).toBe(true);
      expect(checkNodeConnectionSemantics(src, { kind: 'extend' }).compatible).toBe(true);
    }
  });

  it('blocks non-Flow-generated image sources into imageUpscale (2K/4K)', () => {
    const blockedSources: Array<{ kind: string; config?: Record<string, string> }> = [
      { kind: 'uploadImage' },
      { kind: 'imageWatermarkRemove' },
      { kind: 'imageUpscale' },
      { kind: 'videoLastFrame' },
      { kind: 'storyboardSplit' },
      { kind: 'imageInput', config: { mediaId: 'local-img-1' } },
      { kind: 'imageInput', config: { mediaId: 'dropped-img-2' } },
      { kind: 'imageInput', config: { mediaId: 'image-idb:xyz' } },
    ];
    for (const src of blockedSources) {
      expect(checkNodeConnectionSemantics(src, { kind: 'imageUpscale', config: { targetResolution: '2K' } }).compatible).toBe(false);
      expect(checkNodeConnectionSemantics(src, { kind: 'imageUpscale', config: { targetResolution: '4K' } }).compatible).toBe(false);
    }
  });

  it('allows Flow-generated image sources into imageUpscale', () => {
    const allowedSources: Array<{ kind: string; config?: Record<string, string> }> = [
      { kind: 't2i' },
      { kind: 'imageSelect' },
      { kind: 'imageInput', config: { mediaId: 'flow-img-uuid-456' } },
    ];
    for (const src of allowedSources) {
      expect(checkNodeConnectionSemantics(src, { kind: 'imageUpscale', config: { targetResolution: '2K' } }).compatible).toBe(true);
      expect(checkNodeConnectionSemantics(src, { kind: 'imageUpscale', config: { targetResolution: '4K' } }).compatible).toBe(true);
    }
  });

  it('requires Image Upscale (4K) before storyboardSplit when sourced from T2I', () => {
    expect(checkNodeConnectionSemantics({ kind: 't2i' }, { kind: 'storyboardSplit' }).compatible).toBe(false);
    expect(checkNodeConnectionSemantics({ kind: 't2i' }, { kind: 'storyboardSplit' }).code).toBe('STORYBOARD_REQUIRES_UPSCALE');
    expect(checkNodeConnectionSemantics({ kind: 'imageSelect' }, { kind: 'storyboardSplit' }).compatible).toBe(false);
    expect(checkNodeConnectionSemantics({ kind: 'imageUpscale', config: { targetResolution: '4K' } }, { kind: 'storyboardSplit' }).compatible).toBe(true);
  });

  it('validates a full end-to-end Flow pipeline without false positives', () => {
    const nodes = [
      makeNode('u1', 'uploadImage', { mediaId: 'local-1' }),
      makeNode('t2i1', 't2i', { model: 'Nano Banana Pro', promptSource: 'Custom', customPrompt: 'hero portrait' }),
      makeNode('iu1', 'imageUpscale', { targetResolution: '2K' }),
      makeNode('iw1', 'imageWatermarkRemove'),
      makeNode('i2v1', 'i2v', { model: 'Veo 3.1 - Fast', prompt: 'hero walks forward' }),
      makeNode('ex1', 'extend', { model: 'Veo 3.1 - Lite', prompt: 'continues walking' }),
      makeNode('vu1', 'videoUpscale', { targetResolution: '1080p' }),
      makeNode('vc1', 'videoConcat'),
      makeNode('vw1', 'videoWatermarkRemove'),
      makeNode('lf1', 'videoLastFrame'),
      makeNode('dl1', 'download'),
    ];
    const edges = [
      { id: 'e1', source: 'u1', sourceHandle: 'image', target: 't2i1', targetHandle: 'references' },
      { id: 'e2', source: 't2i1', sourceHandle: 'image', target: 'iu1', targetHandle: 'image' },
      { id: 'e3', source: 'iu1', sourceHandle: 'image', target: 'iw1', targetHandle: 'image' },
      { id: 'e4', source: 'iw1', sourceHandle: 'image', target: 'i2v1', targetHandle: 'image' },
      { id: 'e5', source: 'i2v1', sourceHandle: 'video', target: 'ex1', targetHandle: 'video' },
      { id: 'e6', source: 'ex1', sourceHandle: 'video', target: 'vu1', targetHandle: 'video' },
      { id: 'e7', source: 'vu1', sourceHandle: 'video', target: 'vc1', targetHandle: 'videos' },
      { id: 'e8', source: 'vc1', sourceHandle: 'video', target: 'vw1', targetHandle: 'video' },
      { id: 'e9', source: 'vw1', sourceHandle: 'video', target: 'lf1', targetHandle: 'video' },
      { id: 'e10', source: 'vw1', sourceHandle: 'video', target: 'dl1', targetHandle: 'media' },
    ];
    const report = validateGraph(nodes, edges, { activeProject: { projectId: 'proj-1' } });
    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
  });

  it('rejects videoUpscale 270p GIF mode and videoConcat -> extend in validateGraph', () => {
    const nodes = [
      makeNode('t2v1', 't2v', { model: 'Veo 3.1 - Fast', promptSource: 'Custom', customPrompt: 'scene' }),
      makeNode('vc1', 'videoConcat'),
      makeNode('ex1', 'extend', { model: 'Veo 3.1 - Lite', prompt: 'more' }),
      makeNode('vu1', 'videoUpscale', { targetResolution: '270p' }),
    ];
    const edges = [
      { id: 'e1', source: 't2v1', sourceHandle: 'video', target: 'vc1', targetHandle: 'videos' },
      { id: 'e2', source: 'vc1', sourceHandle: 'video', target: 'ex1', targetHandle: 'video' },
      { id: 'e3', source: 't2v1', sourceHandle: 'video', target: 'vu1', targetHandle: 'video' },
    ];
    const report = validateGraph(nodes, edges, { activeProject: { projectId: 'proj-1' } });
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.code === 'EXTEND_REQUIRES_FLOW_CLIP')).toBe(true);
    expect(report.errors.some((e) => e.code === 'INVALID_RESOLUTION')).toBe(true);
  });
});
