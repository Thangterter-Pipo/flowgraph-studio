// flowImageCapture.ts — Fail-closed URL allowlist and raster magic-byte validation
// for FLOWGRAPH_IMAGE_CAPTURE in the background service worker.
// Pure module: zero chrome.*, DOM, or network dependencies.

export type RasterImageMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif'
  | 'image/avif';

export const MAX_FLOW_IMAGE_CAPTURE_BYTES = 45_000_000;

const MEDIA_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Inspect magic header bytes to prove the payload is a real raster image rather
 * than an HTML sign-in redirect, JSON error, or SVG script container.
 */
export function detectRasterImageMime(bytes: Uint8Array): RasterImageMime | null {
  if (!bytes || bytes.byteLength < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  // GIF: GIF87a / GIF89a
  if (
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38
    && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
  ) {
    return 'image/gif';
  }
  // AVIF: ....ftypavif / ....ftypavis (or compatible brand inside ftyp box)
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const boxLen = Math.min(bytes.byteLength, 64);
    let ascii = '';
    for (let i = 8; i < boxLen; i += 1) {
      ascii += String.fromCharCode(bytes[i]);
    }
    if (ascii.includes('avif') || ascii.includes('avis')) {
      return 'image/avif';
    }
  }
  return null;
}

export interface FlowImageUrlAllowOptions {
  /**
   * Set true ONLY when `rawUrl` was read directly from a provider-authenticated
   * exact-`mediaId` record (`as29s`, `Zzl0ze`, or an exact `[data-media-id]` DOM tile)
   * already scoped to `projectId`. Google Flow's signed GCS object UUID under
   * `flow-content.google/image/<cdnObjectId>?Signature=...` can differ from `mediaId`
   * (same as video assets), whereas untrusted caller URL hints must still match `mediaId`.
   */
  provenanceVerified?: boolean;
}

export function normalizeFlowAsbUrl(rawUrl: string, accountSlot?: string): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (/^\/u\/\d+\/asb\/.+/i.test(trimmed)) {
    return `https://flow.google.com${trimmed}`;
  }
  if (/^\/asb\/.+/i.test(trimmed)) {
    const prefix = accountSlot && /^\d+$/.test(accountSlot) ? `/u/${accountSlot}` : '';
    return `https://flow.google.com${prefix}${trimmed}`;
  }
  return trimmed;
}

/**
 * Strictly allowlist URLs eligible for FLOWGRAPH_IMAGE_CAPTURE.
 * Untrusted hints on `flow-content.google` must match `mediaId` in the pathname;
 * provider-provenanced records (`as29s` / `Zzl0ze` / exact tile) may use Flow's
 * decoupled signed CDN object UUID under `/image/<objectId>`.
 */
export function isAllowedFlowImageCaptureUrl(
  rawUrl: string,
  mediaId: string,
  options?: FlowImageUrlAllowOptions,
): boolean {
  const trimmed = options?.provenanceVerified
    ? normalizeFlowAsbUrl(rawUrl)
    : String(rawUrl ?? '').trim();
  const cleanId = String(mediaId ?? '').trim();
  if (!trimmed || !MEDIA_UUID_RE.test(cleanId)) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'flow.google.com') {
    return /^(?:\/u\/\d+)?\/asb\/.+/i.test(parsed.pathname);
  }
  if (host === 'flow-content.google') {
    if (options?.provenanceVerified) {
      return /^\/image\/[a-z0-9._=-]+$/i.test(parsed.pathname);
    }
    return new RegExp(`^/image/${cleanId}(?:=[a-z0-9_-]+)?$`, 'i').test(parsed.pathname);
  }
  if (
    host === 'lh3.googleusercontent.com'
    || host === 'lh3.google.com'
    || host.endsWith('.googleusercontent.com')
    || host === 'storage.googleapis.com'
  ) {
    return parsed.pathname.length > 1;
  }
  return false;
}

/**
 * `flow.google.com/asb/` is same-origin inside the signed-in Flow tab and carries
 * full SameSite cookies cleanly from MAIN world. Cross-origin Google image hosts
 * should be fetched first from the extension service worker (which bypasses CORS
 * via manifest host_permissions).
 */
export function shouldFetchImageInPageMainWorldFirst(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'flow.google.com';
  } catch {
    return false;
  }
}

export function shouldIncludeFlowCredentials(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // flow-content.google is GCS UploadServer (ACAO: *, query-signed), so cookies must be omitted first.
    if (host === 'flow.google.com') return true;
    if (host === 'lh3.google.com') return /^\/rd-asb\/.+/i.test(parsed.pathname);
    return host.endsWith('.googleusercontent.com') && /^(?:\/u\/\d+)?\/asb\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function collectAllowedFlowImageCandidates(
  urls: Array<string | undefined | null>,
  mediaId: string,
  options?: FlowImageUrlAllowOptions & { accountSlot?: string },
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    const candidate = options?.provenanceVerified
      ? normalizeFlowAsbUrl(trimmed, options.accountSlot)
      : trimmed;
    if (!candidate || seen.has(candidate)) continue;
    if (!isAllowedFlowImageCaptureUrl(candidate, mediaId, options)) continue;
    seen.add(candidate);
    out.push(candidate);
  }
  return out;
}

export function bytesToValidatedImageDataUrl(
  bytes: Uint8Array,
  maxBytes = MAX_FLOW_IMAGE_CAPTURE_BYTES,
): { mimeType: RasterImageMime; dataUrl: string } | null {
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > maxBytes) return null;
  const mimeType = detectRasterImageMime(bytes);
  if (!mimeType) return null;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += 32_768) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32_768)));
  }
  return {
    mimeType,
    dataUrl: `data:${mimeType};base64,${btoa(chunks.join(''))}`,
  };
}

/**
 * True only for a renderable Google Flow image URL (not an empty string and not
 * a bare unsigned `flow-content.google/image/<uuid>` placeholder which always 403s
 * and appears in Zzl0ze/as29s before generation finishes).
 */
export function isReadyFlowImageUrl(rawUrl?: string | null): boolean {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  if (/^https:\/\/flow-content\.google\/image\/[^?]+$/i.test(trimmed)) return false;
  return (
    /^https:\/\/flow\.google\.com\/(?:u\/\d+\/)?asb\/\S+/i.test(trimmed)
    || /^\/(?:u\/\d+\/)?asb\/\S+/i.test(trimmed)
    || /^https:\/\/flow-content\.google\/image\/[^\s?]+\?\S+/i.test(trimmed)
    || /^https:\/\/(?:[a-z0-9-]+\.googleusercontent\.com|lh3\.google\.com|storage\.googleapis\.com)\/\S+/i.test(trimmed)
  );
}

export function isSignedFlowContentImageUrl(rawUrl?: string | null): boolean {
  const trimmed = String(rawUrl ?? '').trim();
  return /^https:\/\/flow-content\.google\/image\/[^\s?]+\?\S+/i.test(trimmed);
}

/**
 * Prefer signed GCS URLs (direct zero-CORS fetch in Studio), then same-origin
 * Flow `/asb/` URLs (MAIN-world lossless capture), then other ready Google URLs.
 */
export function pickBestFlowImagePreviewUrl(
  ...urls: Array<string | null | undefined>
): string | undefined {
  const ready = urls
    .map((u) => String(u ?? '').trim())
    .filter((u) => isReadyFlowImageUrl(u));
  if (ready.length === 0) return undefined;
  return (
    ready.find((u) => isSignedFlowContentImageUrl(u))
    ?? ready.find((u) => /^https:\/\/flow\.google\.com\/(?:u\/\d+\/)?asb\/\S+/i.test(u))
    ?? ready[0]
  );
}

export interface FlowImageDomTileState {
  mounted: boolean;
  generating: boolean;
  loaded: boolean;
  src?: string;
}

export interface FlowImageReadinessInput {
  dom: FlowImageDomTileState;
  rpcPreviewUrl?: string;
  as29sImageUrl?: string;
}

export interface FlowImageReadinessVerdict {
  ready: boolean;
  previewUrl?: string;
  reason:
    | 'dom-generating'
    | 'dom-no-image-src'
    | 'dom-img-decoding'
    | 'dom-loaded'
    | 'as29s-and-dom-src'
    | 'as29s-ready'
    | 'pending';
}

/**
 * Decide whether a newly attributed T2I mediaId has genuinely finished rendering
 * on Google Flow before FlowGraph marks the node complete and starts the next node.
 * Pure decision function: zero DOM/Chrome/network calls.
 */
export function evaluateFlowImageReadiness(
  input: FlowImageReadinessInput,
): FlowImageReadinessVerdict {
  const { dom, rpcPreviewUrl, as29sImageUrl } = input;
  const domSrcReady = isReadyFlowImageUrl(dom.src);
  const as29sReady = isReadyFlowImageUrl(as29sImageUrl);

  // Never complete while the exact Flow gallery tile is visibly still generating.
  if (dom.mounted && dom.generating) {
    return { ready: false, reason: 'dom-generating' };
  }

  if (dom.mounted) {
    if (dom.loaded && domSrcReady) {
      return {
        ready: true,
        previewUrl: pickBestFlowImagePreviewUrl(as29sImageUrl, dom.src, rpcPreviewUrl),
        reason: 'dom-loaded',
      };
    }
    if (!domSrcReady) {
      return { ready: false, reason: 'dom-no-image-src' };
    }
    // Tile has a ready <img src> (e.g. lazy/background tab) and Flow's as29s media
    // record already confirmed the rendered asset URL.
    if (as29sReady) {
      return {
        ready: true,
        previewUrl: pickBestFlowImagePreviewUrl(as29sImageUrl, dom.src, rpcPreviewUrl),
        reason: 'as29s-and-dom-src',
      };
    }
    return { ready: false, reason: 'dom-img-decoding' };
  }

  // Tile is not currently mounted in the DOM (e.g. virtualized/scrolled gallery):
  // require authoritative as29s confirmation so a pending Zzl0ze stub never completes early.
  if (as29sReady) {
    return {
      ready: true,
      previewUrl: pickBestFlowImagePreviewUrl(as29sImageUrl, rpcPreviewUrl),
      reason: 'as29s-ready',
    };
  }
  return { ready: false, reason: 'pending' };
}
