import { describe, it, expect } from 'vitest';
import { getPresentationSpec, isVideoPresentationNode } from '../../src/ui/studio/nodePresentationSpec';
import { palette } from '../../src/ui/studio/model';

describe('PresentationSemantics & Renderer Verification', () => {
  const ALL_KINDS = [
    'prompt', 'uploadImage', 'mediaInput', 'imageInput', 'videoInput', 'audioInput',
    'gemini', 'creationAgent',
    't2i', 'imageTransform', 'imageUpscale',
    't2v', 'i2v', 'extend', 'interpolation', 'reference', 'videoUpscale', 'videoLastFrame',
    'characterAssign', 'likenessCheck', 'likenessList',
    'download',
    'condition', 'delay', 'note', 'cancelGeneration'
  ];

  it('∀ NodeKind → presentation spec exists and is fully categorized without fallback', () => {
    for (const kind of ALL_KINDS) {
      const spec = getPresentationSpec(kind);
      expect(spec).toBeDefined();
      expect(spec.archetype).toBeDefined();
      expect(spec.category).toBeDefined();
      expect(spec.icon).toBeDefined();
    }
  });

  it('ensures video presentation nodes are strictly unified across runtime & UI', () => {
    const videoKinds = ['t2v', 'i2v', 'interpolation', 'reference', 'extend', 'videoInput', 'videoUpscale'];
    for (const vk of videoKinds) {
      expect(isVideoPresentationNode(vk)).toBe(true);
    }

    const nonVideoKinds = ['t2i', 'prompt', 'gemini', 'uploadImage', 'imageInput', 'imageUpscale'];
    for (const nvk of nonVideoKinds) {
      expect(isVideoPresentationNode(nvk)).toBe(false);
    }
  });

  it('ensures videoLastFrame displays inline images, download keeps OUTPUT semantics, and preview is removed', () => {
    const lastFrameSpec = getPresentationSpec('videoLastFrame');
    expect(lastFrameSpec.controls).toEqual([]);
    expect(lastFrameSpec.isMediaHolder).toBe(true);
    expect(lastFrameSpec.isVideoMedia).toBe(false);
    expect(lastFrameSpec.category).toBe('VIDEO');

    const downloadSpec = getPresentationSpec('download');
    expect(downloadSpec.controls).toEqual([]);
    expect(downloadSpec.archetype).toBe('download');
    expect(downloadSpec.category).toBe('OUTPUT');

    expect(palette.some((spec) => spec.kind === 'preview')).toBe(false);
  });

  it('ensures delay node has compact utility archetype and delay control', () => {
    const delaySpec = getPresentationSpec('delay');
    expect(delaySpec.controls).toContain('delay');
    expect(delaySpec.archetype).toBe('utility');
    expect(delaySpec.isMediaHolder).toBe(false);
  });

  it('ensures logic nodes (condition, note, cancelGeneration) do NOT hold media preview', () => {
    expect(getPresentationSpec('condition').isMediaHolder).toBe(false);
    expect(getPresentationSpec('note').isMediaHolder).toBe(false);
    expect(getPresentationSpec('cancelGeneration').isMediaHolder).toBe(false);
  });

  it('ensures upscale nodes only expose targetResolution control', () => {
    const imgUp = getPresentationSpec('imageUpscale');
    expect(imgUp.controls).toContain('targetResolution');
    expect(imgUp.controls).not.toContain('model');

    const vidUp = getPresentationSpec('videoUpscale');
    expect(vidUp.controls).toContain('targetResolution');
    expect(vidUp.controls).not.toContain('model');
  });
});
