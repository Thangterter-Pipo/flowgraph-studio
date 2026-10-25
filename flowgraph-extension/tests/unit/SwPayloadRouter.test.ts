import { describe, expect, it } from 'vitest';
import { buildRequestPayload, endpointFor } from '../../src/background/swPayloadRouter';
import type { GeneratePayload } from '../../src/shared/bridge';

const projectId = '12345678-1234-4123-8123-1234567890ab';

function base(kind: GeneratePayload['kind'], extra: Partial<GeneratePayload> = {}): GeneratePayload {
  return { kind, projectId, prompt: 'a cat', ...extra } as GeneratePayload;
}

describe('endpointFor', () => {
  it('substitutes the projectId into the t2i image endpoint', () => {
    expect(endpointFor(base('t2i'))).toBe(
      `projects/${projectId}/flowMedia:batchGenerateImages`,
    );
  });

  it('returns the fixed video endpoints for video kinds', () => {
    expect(endpointFor(base('t2v'))).toBe('video:batchAsyncGenerateVideoText');
    expect(endpointFor(base('i2v', { startImage: { mediaId: 'm' } }))).toBe(
      'video:batchAsyncGenerateVideoStartImage',
    );
    expect(endpointFor(base('imageUpscale'))).toBe('flow/upsampleImage');
  });
});

describe('buildRequestPayload — input validation (fail-closed)', () => {
  it('rejects i2v without a start image', () => {
    expect(() => buildRequestPayload(base('i2v'))).toThrowError(/start image/i);
  });

  it('rejects extend without a video input', () => {
    expect(() => buildRequestPayload(base('extend'))).toThrowError(/video input/i);
  });

  it('rejects interpolation without both start and end images', () => {
    expect(() => buildRequestPayload(base('interpolation', { startImage: { mediaId: 'm' } }))).toThrowError(
      /start and end/i,
    );
  });

  it('rejects reference with no images', () => {
    expect(() => buildRequestPayload(base('reference', { imageRefs: [] }))).toThrowError(
      /at least one image/i,
    );
  });

  it('rejects an unknown generation kind', () => {
    expect(() => buildRequestPayload(base('nonsense' as GeneratePayload['kind']))).toThrowError(
      /Unsupported generation kind/i,
    );
  });
});

describe('buildRequestPayload — imageUpscale resolution normalization', () => {
  it('normalizes the 2K/4K shorthand and defaults to 2K', () => {
    const defaulted = buildRequestPayload(base('imageUpscale', { imageRefs: [{ mediaId: 'img-1' }] }));
    expect(defaulted.targetResolution).toBe('UPSAMPLE_IMAGE_RESOLUTION_2K');

    const fourK = buildRequestPayload(
      base('imageUpscale', { imageRefs: [{ mediaId: 'img-1' }], targetResolution: '4K' }),
    );
    expect(fourK.targetResolution).toBe('UPSAMPLE_IMAGE_RESOLUTION_4K');
    expect(fourK.mediaId).toBe('img-1');
  });

  it('rejects imageUpscale without a media id', () => {
    expect(() => buildRequestPayload(base('imageUpscale'))).toThrowError(/image mediaId/i);
  });
});
