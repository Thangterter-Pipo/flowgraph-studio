import { describe, expect, it } from 'vitest';
import { isLocalWatermarkOnlyImageInput } from '../../src/ui/studio/runWorkflowExecution';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';

const original = node('input', 'imageInput', 0, 0, {
  config: { mediaId: 'dropped-real-image', mediaType: 'IMAGE', projectId: 'p1' },
});
const watermark = node('clean', 'imageWatermarkRemove', 300, 0);
const preview = node('preview', 'preview', 600, 0);
const t2v = node('t2v', 'i2v', 900, 0);
const edges: FlowEdge[] = [{ id: 'c', source: 'input', target: 'clean', sourceHandle: 'image', targetHandle: 'image' }];

describe('Image Input local watermark routing', () => {
  it('routes a cached dropped image directly to local-only watermark when this is its only consumer', () => {
    expect(isLocalWatermarkOnlyImageInput(original, [original, watermark, preview], edges)).toBe(true);
  });
  it('keeps provider upload behavior when any other provider/generation consumer is connected', () => {
    expect(isLocalWatermarkOnlyImageInput(original, [original, watermark, t2v], [
      ...edges, { id: 'provider', source: 'input', target: 't2v', targetHandle: 'startImage' },
    ])).toBe(false);
  });
  it('never silently reroutes an existing provider mediaId or unrelated Image Input', () => {
    const fromFlow = node('input', 'imageInput', 0, 0, { config: {
      mediaId: '8cafa59a-0a13-46c1-acbd-97e0b2d57b2b', mediaType: 'IMAGE', projectId: 'p1',
    }});
    expect(isLocalWatermarkOnlyImageInput(fromFlow, [fromFlow, watermark], edges)).toBe(false);
    expect(isLocalWatermarkOnlyImageInput(original, [original, watermark, preview], [
      { id: 'other', source: 'input', target: 'preview', targetHandle: 'media' },
    ])).toBe(false);
  });
  it('requires a connected watermark node, not an empty or dangling connection', () => {
    expect(isLocalWatermarkOnlyImageInput(original, [original], [])).toBe(false);
    expect(isLocalWatermarkOnlyImageInput(original, [original], edges)).toBe(false);
  });
});
