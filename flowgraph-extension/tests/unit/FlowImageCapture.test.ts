import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  bytesToValidatedImageDataUrl,
  collectAllowedFlowImageCandidates,
  detectRasterImageMime,
  evaluateFlowImageReadiness,
  isAllowedFlowImageCaptureUrl,
  isReadyFlowImageUrl,
  isSignedFlowContentImageUrl,
  pickBestFlowImagePreviewUrl,
  shouldFetchImageInPageMainWorldFirst,
  shouldIncludeFlowCredentials,
} from '../../src/background/flowImageCapture';

const MEDIA_A = '11111111-1111-1111-1111-111111111111';
const MEDIA_B = '22222222-2222-2222-2222-222222222222';

describe('flowImageCapture validation helpers', () => {
  it('detects valid PNG, JPEG, WebP, GIF, and AVIF magic bytes', () => {
    expect(detectRasterImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe('image/png');
    expect(detectRasterImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]))).toBe('image/jpeg');
    expect(detectRasterImageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
    expect(detectRasterImageMime(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0]))).toBe('image/gif');
    expect(detectRasterImageMime(new TextEncoder().encode('\0\0\0\x1cftypavif\0\0\0\0'))).toBe('image/avif');
  });

  it('rejects HTML sign-in redirects, SVG, JSON, and truncated payloads', () => {
    expect(detectRasterImageMime(new TextEncoder().encode('<!DOCTYPE html><html>Sign in</html>'))).toBeNull();
    expect(detectRasterImageMime(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(detectRasterImageMime(new TextEncoder().encode('{"error":"unauthorized"}'))).toBeNull();
    expect(detectRasterImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(bytesToValidatedImageDataUrl(new TextEncoder().encode('<!DOCTYPE html><html>Sign in</html>'))).toBeNull();
  });

  it('encodes verified raster bytes into a safe base64 data URL', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
    const encoded = bytesToValidatedImageDataUrl(pngBytes);
    expect(encoded).not.toBeNull();
    expect(encoded?.mimeType).toBe('image/png');
    expect(encoded?.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(bytesToValidatedImageDataUrl(pngBytes, 8)).toBeNull();
  });

  it('strictly allowlists capture URLs and blocks cross-media / untrusted hosts', () => {
    expect(isAllowedFlowImageCaptureUrl('https://flow.google.com/asb/abc123', MEDIA_A)).toBe(true);
    expect(isAllowedFlowImageCaptureUrl('https://flow.google.com/u/0/asb/abc123', MEDIA_A)).toBe(true);
    expect(isAllowedFlowImageCaptureUrl(`https://flow-content.google/image/${MEDIA_A}`, MEDIA_A)).toBe(true);
    expect(isAllowedFlowImageCaptureUrl(`https://flow-content.google/image/${MEDIA_A}=s1600`, MEDIA_A)).toBe(true);
    expect(isAllowedFlowImageCaptureUrl('https://lh3.googleusercontent.com/asb/tok=s1600-rw', MEDIA_A)).toBe(true);
    expect(isAllowedFlowImageCaptureUrl('https://lh5.googleusercontent.com/some-asset', MEDIA_A)).toBe(true);
    expect(isAllowedFlowImageCaptureUrl('https://storage.googleapis.com/bucket/img.png', MEDIA_A)).toBe(true);

    // Cross-media ID mismatch on flow-content.google must fail closed.
    expect(isAllowedFlowImageCaptureUrl(`https://flow-content.google/image/${MEDIA_B}`, MEDIA_A)).toBe(false);
    expect(isAllowedFlowImageCaptureUrl(`https://flow-content.google/video/${MEDIA_A}`, MEDIA_A)).toBe(false);
    // Relative /asb/ or non-HTTPS / untrusted hosts / ports / credentials must fail closed.
    expect(isAllowedFlowImageCaptureUrl('/asb/abc123', MEDIA_A)).toBe(false);
    expect(isAllowedFlowImageCaptureUrl('http://flow.google.com/asb/abc123', MEDIA_A)).toBe(false);
    expect(isAllowedFlowImageCaptureUrl('https://flow.google.com:8443/asb/abc123', MEDIA_A)).toBe(false);
    expect(isAllowedFlowImageCaptureUrl('https://evil.example/asb/abc123', MEDIA_A)).toBe(false);
  });

  it('routes same-origin /asb/ to page MAIN world first and limits credentials to Flow origins', () => {
    expect(shouldFetchImageInPageMainWorldFirst('https://flow.google.com/asb/tok')).toBe(true);
    expect(shouldFetchImageInPageMainWorldFirst(`https://flow-content.google/image/${MEDIA_A}`)).toBe(false);
    expect(shouldFetchImageInPageMainWorldFirst('https://lh3.googleusercontent.com/x')).toBe(false);

    expect(shouldIncludeFlowCredentials('https://flow.google.com/asb/tok')).toBe(true);
    expect(shouldIncludeFlowCredentials(`https://flow-content.google/image/${MEDIA_A}`)).toBe(false);
    expect(shouldIncludeFlowCredentials('https://lh3.googleusercontent.com/asb/tok=s1600-rw')).toBe(true);
    expect(shouldIncludeFlowCredentials('https://lh3.googleusercontent.com/x')).toBe(false);
    expect(shouldIncludeFlowCredentials('https://storage.googleapis.com/b/x')).toBe(false);
  });

  it('deduplicates and filters candidate URL lists while preserving priority order', () => {
    const list = collectAllowedFlowImageCandidates(
      [
        'https://evil.example/image.png',
        `https://flow-content.google/image/${MEDIA_B}`,
        'https://flow.google.com/asb/tok-1',
        `https://flow-content.google/image/${MEDIA_A}`,
        'https://flow.google.com/asb/tok-1',
        undefined,
        '',
      ],
      MEDIA_A,
    );
    expect(list).toEqual([
      'https://flow.google.com/asb/tok-1',
      `https://flow-content.google/image/${MEDIA_A}`,
    ]);
  });

  it('accepts decoupled GCS object UUIDs and account-scoped relative /asb/ paths when provenanceVerified is true', () => {
    const signedDecoupled = `https://flow-content.google/image/${MEDIA_B}?Expires=1900000000&Signature=abc`;
    expect(isAllowedFlowImageCaptureUrl(signedDecoupled, MEDIA_A)).toBe(false);
    expect(isAllowedFlowImageCaptureUrl(signedDecoupled, MEDIA_A, { provenanceVerified: true })).toBe(true);

    const verifiedCandidates = collectAllowedFlowImageCandidates(
      ['/asb/tok-rel', signedDecoupled],
      MEDIA_A,
      { provenanceVerified: true, accountSlot: '1' },
    );
    expect(verifiedCandidates).toEqual([
      'https://flow.google.com/u/1/asb/tok-rel',
      signedDecoupled,
    ]);
  });

  it('rejects bare unsigned flow-content URLs and prefers signed GCS > same-origin /asb/ > lh3', () => {
    const bare = `https://flow-content.google/image/${MEDIA_A}`;
    const signed = `https://flow-content.google/image/${MEDIA_A}?Expires=1900000000&Signature=abc`;
    const sameOriginAsb = 'https://flow.google.com/asb/tok-123';
    const lh3Asb = 'https://lh3.googleusercontent.com/asb/tok-123=s512';
    const lh3Redirect = 'https://lh3.google.com/rd-asb/redirect-token=s512';

    expect(isReadyFlowImageUrl('')).toBe(false);
    expect(isReadyFlowImageUrl(bare)).toBe(false);
    expect(isReadyFlowImageUrl(signed)).toBe(true);
    expect(isSignedFlowContentImageUrl(signed)).toBe(true);
    expect(isSignedFlowContentImageUrl(bare)).toBe(false);
    expect(isSignedFlowContentImageUrl(sameOriginAsb)).toBe(false);
    expect(isSignedFlowContentImageUrl(lh3Asb)).toBe(false);
    expect(isReadyFlowImageUrl(sameOriginAsb)).toBe(true);
    expect(isReadyFlowImageUrl(lh3Asb)).toBe(true);
    expect(isReadyFlowImageUrl(lh3Redirect)).toBe(true);
    expect(isAllowedFlowImageCaptureUrl(lh3Redirect, MEDIA_A)).toBe(true);
    expect(shouldIncludeFlowCredentials(lh3Redirect)).toBe(true);

    expect(pickBestFlowImagePreviewUrl(bare, lh3Asb, sameOriginAsb, signed)).toBe(signed);
    expect(pickBestFlowImagePreviewUrl(bare, lh3Asb, sameOriginAsb)).toBe(sameOriginAsb);
    expect(pickBestFlowImagePreviewUrl(bare, lh3Asb)).toBe(lh3Asb);
    expect(pickBestFlowImagePreviewUrl(bare, '')).toBeUndefined();
  });

  it('blocks premature T2I completion while Flow tile is still generating or unrendered', () => {
    const signed = `https://flow-content.google/image/${MEDIA_A}?Expires=1900000000&Signature=abc`;
    const sameOriginAsb = 'https://flow.google.com/asb/tok-ready';
    const lh3Asb = 'https://lh3.googleusercontent.com/asb/tok-ready';

    // Generating spinner / progress % in DOM must always hold completion.
    expect(evaluateFlowImageReadiness({
      dom: { mounted: true, generating: true, loaded: false },
      rpcPreviewUrl: lh3Asb,
      as29sImageUrl: signed,
    })).toEqual({ ready: false, reason: 'dom-generating' });

    // Mounted skeleton tile with no ready img src must hold completion.
    expect(evaluateFlowImageReadiness({
      dom: { mounted: true, generating: false, loaded: false, src: '' },
      rpcPreviewUrl: lh3Asb,
    })).toEqual({ ready: false, reason: 'dom-no-image-src' });

    // Virtualized / not-yet-mounted pending Zzl0ze stub without as29s must hold completion.
    expect(evaluateFlowImageReadiness({
      dom: { mounted: false, generating: false, loaded: false },
      rpcPreviewUrl: `https://flow-content.google/image/${MEDIA_A}`,
    })).toEqual({ ready: false, reason: 'pending' });

    // Decoded DOM tile completes and picks signed URL when available.
    expect(evaluateFlowImageReadiness({
      dom: { mounted: true, generating: false, loaded: true, src: sameOriginAsb },
      rpcPreviewUrl: lh3Asb,
      as29sImageUrl: signed,
    })).toEqual({ ready: true, previewUrl: signed, reason: 'dom-loaded' });

    // Off-screen virtualized gallery completes once as29s confirms the rendered image.
    expect(evaluateFlowImageReadiness({
      dom: { mounted: false, generating: false, loaded: false },
      rpcPreviewUrl: lh3Asb,
      as29sImageUrl: signed,
    })).toEqual({ ready: true, previewUrl: signed, reason: 'as29s-ready' });
  });

  it('grants https://lh3.google.com/* in dev and prod manifests for /asb/ redirect capture', () => {
    for (const rel of ['../../public/manifest.json', '../../public/manifest.prod.json']) {
      const manifest = JSON.parse(readFileSync(resolve(__dirname, rel), 'utf8')) as { host_permissions?: string[] };
      expect(manifest.host_permissions).toContain('https://lh3.googleusercontent.com/*');
      expect(manifest.host_permissions).toContain('https://lh3.google.com/*');
    }
  });
});
