import { deleteMediaBlob, getMediaBlob, setMediaBlob } from './mediaStorage';
import type { FlowEdge, FlowNode } from './model';
import { isImageArtifact, loadImageArtifact } from '../../runtime/image/ImageArtifactStore';
import { isStitchArtifact, loadStitchArtifact } from '../../runtime/stitch/StitchArtifactStore';
import { readCachedProviderMediaUrl } from '../../runtime/assets/ProviderMediaCache';
import { isSafeMediaDisplayUrl } from '../../shared/security';

export interface TemplatePreviewMedia {
  kind: 'image' | 'video';
  src: string;
  poster?: string;
  alt: string;
  aspect?: '16/9' | '9/16' | '1/1';
}

export type TemplateSampleAssetRole =
  | 'thumbnail-source'
  | 'sample-output'
  | 'reference'
  | 'before'
  | 'after'
  | 'variant'
  | 'storyboard'
  | 'scene';

export interface TemplateSampleAsset {
  role: TemplateSampleAssetRole;
  label: string;
  media: TemplatePreviewMedia;
  resolution?: string;
  durationSec?: number | null;
}

export type TemplateSampleCompareMode =
  | 'before-after'
  | 'variants'
  | 'storyboard-video'
  | 'continuity-scenes';

export interface TemplateSampleCompare {
  mode: TemplateSampleCompareMode;
  label: string;
  items: readonly TemplateSampleAsset[];
}

export interface TemplateSampleMetadata {
  models: readonly string[];
  durationSec: number | null;
  aspectRatio: string;
  resolution: string;
  creditsUsed: number | null;
  verifiedAt: string;
  runId: string;
  source: 'flowgraph-live-run';
}

export interface TemplateSamplePackage {
  thumbnail: TemplatePreviewMedia;
  preview: TemplatePreviewMedia;
  referenceAssets: readonly TemplateSampleAsset[];
  sampleOutput: TemplatePreviewMedia;
  compare?: TemplateSampleCompare;
  metadata: TemplateSampleMetadata;
}

const MAX_UPLOAD_VIDEO_BYTES = 15 * 1024 * 1024;
const MAX_UPLOAD_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_CAPTURE_VIDEO_BYTES = 25 * 1024 * 1024;
const VIDEO_PREVIEW_NODE_KINDS = new Set([
  't2v',
  'i2v',
  'interpolation',
  'reference',
  'extend',
  'videoConcat',
  'videoUpscale',
  'videoWatermarkRemove',
]);
const LOCAL_MEDIA_KEY_RE = /^(?:local-|dropped-|local-vid-)/i;
const LEGACY_FLAT_STOCK_PREVIEW_RE = /^template-previews\/[^/]+\.(?:jpg|jpeg|png|webp|mp4|webm)$/i;

export function resolveBundledPreviewUrl(src: string): string {
  const trimmed = typeof src === 'string' ? src.trim() : '';
  if (!trimmed) return '';
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('./')
  ) {
    return isSafeMediaDisplayUrl(trimmed) ? trimmed : '';
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return '';
  const clean = trimmed.replace(/^\.?\//, '');
  if (!clean || clean.includes('..') || !isSafeMediaDisplayUrl(`./${clean}`)) return '';
  if (typeof chrome !== 'undefined' && typeof chrome.runtime?.getURL === 'function') {
    return chrome.runtime.getURL(clean);
  }
  return `./${clean}`;
}

export async function loadResolvedPreviewUrl(src: string): Promise<string> {
  if (!src) return '';
  if (src.startsWith('idb:')) {
    const dataUrl = await getMediaBlob(src.slice(4));
    return dataUrl || '';
  }
  return resolveBundledPreviewUrl(src);
}

export const LEGACY_STOCK_PREVIEW_SRCS = new Set<string>();

export function isLegacyStockPreviewSrc(src?: string): boolean {
  if (!src) return false;
  const clean = src.trim();
  if (!clean) return false;
  return LEGACY_STOCK_PREVIEW_SRCS.has(clean) || LEGACY_FLAT_STOCK_PREVIEW_RE.test(clean);
}

function inferAspectFromNode(node?: FlowNode): '16/9' | '9/16' | '1/1' {
  const raw = String(node?.data?.config?.aspectRatio ?? '');
  if (/\b9:16\b/.test(raw)) return '9/16';
  if (/\b1:1\b/.test(raw)) return '1/1';
  return '16/9';
}

export function defaultPreviewForTemplate(template: {
  id?: string;
  title?: string;
  templateKind?: 'character' | 'video' | 'workflow';
  nodes?: readonly FlowNode[];
}): TemplatePreviewMedia {
  const hasVideoNode = (template.nodes ?? []).some((n) => VIDEO_PREVIEW_NODE_KINDS.has(n.data?.kind));
  if (template.templateKind === 'video' || hasVideoNode) {
    return {
      kind: 'video',
      src: '',
      alt: template.title || 'Chưa có mẫu thực tế',
      aspect: '16/9',
    };
  }

  return {
    kind: 'image',
    src: '',
    alt: template.title || 'Chưa có mẫu thực tế',
    aspect: '16/9',
  };
}

function orderNodesForCapture(
  nodes: readonly FlowNode[],
  edges: readonly FlowEdge[] | undefined,
  isVideoWorkflow: boolean,
): FlowNode[] {
  const downloadIds = new Set(nodes.filter((n) => n.data?.kind === 'download').map((n) => n.id));
  const downloadUpstreamIds = new Set<string>();
  const hasNonDownloadOutgoing = new Set<string>();

  for (const edge of edges ?? []) {
    if (downloadIds.has(edge.target)) {
      downloadUpstreamIds.add(edge.source);
    } else {
      hasNonDownloadOutgoing.add(edge.source);
    }
  }

  const videoPriority = (node: FlowNode): number => {
    const kind = node.data?.kind;
    const isTerminal = !hasNonDownloadOutgoing.has(node.id) || downloadUpstreamIds.has(node.id);
    const isVideoResult = node.data?.result?.type === 'video' || VIDEO_PREVIEW_NODE_KINDS.has(kind);

    if (kind === 'download' && (node.data?.result?.type === 'video' || isVideoWorkflow)) return 0;
    if (downloadUpstreamIds.has(node.id) && isVideoResult) return 1;
    if (kind === 'videoConcat') return isTerminal ? 2 : 7;
    if (kind === 'videoWatermarkRemove' || kind === 'videoUpscale') return isTerminal ? 3 : 8;
    if (kind === 'extend') return isTerminal ? 4 : 9;
    if (kind === 'i2v' || kind === 'interpolation' || kind === 'reference' || kind === 't2v') {
      return isTerminal ? 5 : 10;
    }
    if (kind === 'videoInput' || node.data?.result?.type === 'video') return 11;
    if (kind === 'download') return 20;
    if (downloadUpstreamIds.has(node.id)) return 21;
    if (kind === 'imageUpscale' || kind === 'imageWatermarkRemove') return 22;
    if (kind === 'imageSelect') return 23;
    if (kind === 't2i' || kind === 'storyboardSplit') return 24;
    if (kind === 'videoLastFrame') return 25;
    if (kind === 'uploadImage' || kind === 'imageInput') return 26;
    return 30;
  };

  const imagePriority = (node: FlowNode): number => {
    const kind = node.data?.kind;
    if (kind === 'download') return 0;
    if (downloadUpstreamIds.has(node.id)) return 1;
    if (kind === 'imageUpscale' || kind === 'imageWatermarkRemove') return 2;
    if (kind === 'imageSelect') return 3;
    if (kind === 't2i' || kind === 'storyboardSplit') return 4;
    if (kind === 'uploadImage' || kind === 'imageInput') return 5;
    return 10;
  };

  return nodes
    .map((node, index) => ({
      node,
      index,
      priority: isVideoWorkflow ? videoPriority(node) : imagePriority(node),
    }))
    .sort((a, b) => a.priority - b.priority || b.index - a.index)
    .map((entry) => entry.node);
}

async function blobToDataUrl(blob: Blob, fallbackMime = 'application/octet-stream'): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read failed'));
      reader.onerror = () => reject(new Error('read failed'));
      reader.readAsDataURL(blob);
    });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return `data:${blob.type || fallbackMime};base64,${b64}`;
}

/**
 * Best-effort async extraction of a real visual preview (playable video + poster for video workflows,
 * or optimized image) from rendered canvas nodes (supports stitch-idb:, image-idb:, ProviderMediaCache,
 * data:, blob:, https:, and local mediaStorage keys), persisted to IndexedDB so custom templates
 * show their actual terminal output instead of intermediate frames or stock art.
 */
export async function captureAndPersistCanvasPreview(
  nodes: readonly FlowNode[],
  keyHint?: string,
  edges?: readonly FlowEdge[],
): Promise<TemplatePreviewMedia | undefined> {
  if (!nodes.length) return undefined;

  const isVideoWorkflow = nodes.some(
    (n) => VIDEO_PREVIEW_NODE_KINDS.has(n.data?.kind) || n.data?.result?.type === 'video',
  );
  const ordered = orderNodesForCapture(nodes, edges, isVideoWorkflow);

  const slugHint = (keyHint || 'canvas')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const storageKey = `tpl-preview:${slugHint || 'canvas'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const persistVideoCapture = async (
    rawDataUrl: string,
    node: FlowNode,
  ): Promise<TemplatePreviewMedia> => {
    const { poster: posterDataUrl } = await captureVideoMetadata(rawDataUrl, 640, 2500);
    const src = await persistPreviewBlob(storageKey, rawDataUrl);
    let poster: string | undefined;
    if (posterDataUrl) {
      try {
        poster = await persistPreviewBlob(`${storageKey}:poster`, posterDataUrl);
      } catch (err) {
        if (src.startsWith('idb:')) await deleteMediaBlob(src.slice(4)).catch(() => {});
        throw err;
      }
    }
    return {
      kind: 'video',
      src,
      ...(poster ? { poster } : {}),
      alt: node.data?.title ? `Video mẫu từ ${node.data.title}` : 'Video mẫu từ canvas',
      aspect: inferAspectFromNode(node),
    };
  };

  const persistImageCapture = async (
    rawDataUrl: string,
    node: FlowNode,
  ): Promise<TemplatePreviewMedia> => {
    const optimized = await downscaleImageDataUrl(rawDataUrl, 960);
    const src = await persistPreviewBlob(storageKey, optimized);
    return {
      kind: 'image',
      src,
      alt: node.data?.title ? `Ảnh mẫu từ ${node.data.title}` : 'Ảnh mẫu từ canvas',
      aspect: inferAspectFromNode(node),
    };
  };

  for (const node of ordered) {
    const mediaId = String(node.data?.result?.mediaId || node.data?.config?.mediaId || '').trim();
    const projectId = String(node.data?.result?.projectId || node.data?.config?.projectId || '').trim();
    const nodeExpectsVideo =
      node.data?.result?.type === 'video' || VIDEO_PREVIEW_NODE_KINDS.has(node.data?.kind);
    const aspectFallbackMime =
      node.data?.result?.mimeType || (nodeExpectsVideo ? 'video/mp4' : 'image/png');

    // 1. Direct IndexedDB artifact stores (highest reliability — survives ephemeral blob revocation)
    if (mediaId && projectId && isStitchArtifact(mediaId)) {
      try {
        const artifact = await loadStitchArtifact(mediaId, projectId);
        if (artifact.blob.size > 0 && artifact.blob.size <= MAX_CAPTURE_VIDEO_BYTES) {
          const rawDataUrl = await blobToDataUrl(artifact.blob, node.data?.result?.mimeType || 'video/webm');
          return await persistVideoCapture(rawDataUrl, node);
        }
      } catch {
        // Fall through to other candidate sources
      }
    }

    if (mediaId && projectId && isImageArtifact(mediaId)) {
      try {
        const blob = await loadImageArtifact(mediaId, projectId);
        if (blob.size > 0) {
          const rawDataUrl = await blobToDataUrl(blob, 'image/png');
          return await persistImageCapture(rawDataUrl, node);
        }
      } catch {
        // Fall through
      }
    }

    const candidates: string[] = [];
    const seenCandidates = new Set<string>();
    const pushCandidate = (val?: string | null) => {
      if (typeof val !== 'string') return;
      const trimmed = val.trim();
      if (!trimmed || seenCandidates.has(trimmed)) return;
      seenCandidates.add(trimmed);
      candidates.push(trimmed);
    };

    if (mediaId && LOCAL_MEDIA_KEY_RE.test(mediaId)) {
      pushCandidate(await getMediaBlob(mediaId).catch(() => null));
    }
    if (mediaId && projectId) {
      pushCandidate(await readCachedProviderMediaUrl(projectId, mediaId).catch(() => null));
    }
    pushCandidate(node.data?.result?.previewUrl);
    pushCandidate(node.data?.config?.previewDataUrl);
    pushCandidate(node.data?.config?.localDataUrl);

    for (const candidate of candidates) {
      try {
        if (candidate.startsWith('data:video/')) {
          const approxBytes = Math.ceil((candidate.length * 3) / 4);
          if (approxBytes > MAX_CAPTURE_VIDEO_BYTES) continue;
          return await persistVideoCapture(candidate, node);
        }
        if (candidate.startsWith('data:image/') && !/^data:image\/svg\+xml/i.test(candidate)) {
          const approxBytes = Math.ceil((candidate.length * 3) / 4);
          if (approxBytes > MAX_UPLOAD_IMAGE_BYTES) continue;
          return await persistImageCapture(candidate, node);
        }
        if (candidate.startsWith('blob:') || candidate.startsWith('https://')) {
          const resp = await fetch(candidate);
          if (!resp.ok) continue;
          const declaredLen = Number.parseInt(resp.headers.get('content-length') ?? '', 10);
          if (Number.isFinite(declaredLen) && declaredLen > MAX_CAPTURE_VIDEO_BYTES) continue;
          const blob = await resp.blob();
          const isVideoBlob =
            blob.type.startsWith('video/') ||
            (nodeExpectsVideo && (!blob.type || blob.type === 'application/octet-stream'));
          if (isVideoBlob) {
            if (blob.size > 0 && blob.size <= MAX_CAPTURE_VIDEO_BYTES) {
              const rawDataUrl = await blobToDataUrl(blob, aspectFallbackMime);
              return await persistVideoCapture(rawDataUrl, node);
            }
            continue;
          }
          if (blob.type.startsWith('image/') && blob.type !== 'image/svg+xml') {
            if (blob.size > 0 && blob.size <= MAX_UPLOAD_IMAGE_BYTES) {
              const rawDataUrl = await blobToDataUrl(blob, 'image/png');
              return await persistImageCapture(rawDataUrl, node);
            }
          }
        }
      } catch {
        // Try next candidate
      }
    }
  }
  return undefined;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Không đọc được dữ liệu tệp.'));
    };
    reader.onerror = () => reject(new Error('Không đọc được tệp đã chọn.'));
    reader.readAsDataURL(file);
  });
}

async function downscaleImageDataUrl(dataUrl: string, maxDim = 960): Promise<string> {
  if (/^data:image\/svg\+xml/i.test(dataUrl)) {
    throw new Error('Không hỗ trợ định dạng ảnh SVG cho mẫu xem trước.');
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return isSafeMediaDisplayUrl(dataUrl) ? dataUrl : '';
  }
  return await new Promise<string>((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      img.removeAttribute?.('src');
    };
    const fallbackOrReject = () => {
      if (isSafeMediaDisplayUrl(dataUrl)) {
        resolve(dataUrl);
      } else {
        reject(new Error('Dữ liệu ảnh xem trước không hợp lệ.'));
      }
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      fallbackOrReject();
    }, 2500);
    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          cleanup();
          fallbackOrReject();
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const tw = Math.max(1, Math.round(w * scale));
        const th = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          fallbackOrReject();
          return;
        }
        ctx.drawImage(img, 0, 0, tw, th);
        const encoded = canvas.toDataURL('image/jpeg', 0.84);
        cleanup();
        resolve(encoded);
      } catch {
        cleanup();
        fallbackOrReject();
      }
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      fallbackOrReject();
    };
    img.src = dataUrl;
  });
}

async function persistPreviewBlob(key: string, dataUrl: string): Promise<string> {
  if (typeof indexedDB !== 'undefined') {
    await setMediaBlob(key, dataUrl);
    return `idb:${key}`;
  }
  if (dataUrl.length > 64_000) {
    throw new Error('IndexedDB không khả dụng để lưu media xem trước dung lượng lớn.');
  }
  return dataUrl;
}

function inferAspectFromDimensions(width: number, height: number): '16/9' | '9/16' | '1/1' {
  if (!width || !height) return '16/9';
  const ratio = width / height;
  if (ratio < 0.85) return '9/16';
  if (ratio <= 1.18) return '1/1';
  return '16/9';
}

async function detectImageAspect(dataUrl: string): Promise<'16/9' | '9/16' | '1/1'> {
  if (typeof Image === 'undefined') return '16/9';
  return await new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (aspect: '16/9' | '9/16' | '1/1') => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      img.removeAttribute?.('src');
      resolve(aspect);
    };
    const timer = window.setTimeout(() => finish('16/9'), 2500);
    img.onload = () => finish(inferAspectFromDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height));
    img.onerror = () => finish('16/9');
    img.src = dataUrl;
  });
}

async function captureVideoMetadata(
  sourceUrl: string,
  maxDim = 960,
  timeoutMs = 3000,
): Promise<{ poster?: string; aspect: '16/9' | '9/16' | '1/1' }> {
  try {
    if (typeof document === 'undefined') return { aspect: '16/9' };
    return await new Promise((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      let done = false;
      const finish = (result: { poster?: string; aspect: '16/9' | '9/16' | '1/1' }) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        video.onloadeddata = null;
        video.onerror = null;
        video.removeAttribute('src');
        try {
          video.load();
        } catch {
          // ignore non-browser test stubs
        }
        resolve(result);
      };
      const timer = window.setTimeout(() => finish({ aspect: '16/9' }), timeoutMs);
      video.onloadeddata = () => {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) {
          finish({ aspect: '16/9' });
          return;
        }
        const aspect = inferAspectFromDimensions(vw, vh);
        try {
          const scale = Math.min(1, maxDim / Math.max(vw, vh));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(vw * scale));
          canvas.height = Math.max(1, Math.round(vh * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) return finish({ aspect });
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          finish({ poster: canvas.toDataURL('image/jpeg', 0.8), aspect });
        } catch {
          finish({ aspect });
        }
      };
      video.onerror = () => finish({ aspect: '16/9' });
      video.src = sourceUrl;
    });
  } catch {
    return { aspect: '16/9' };
  }
}

export async function saveUploadedTemplatePreview(
  file: File,
  keyHint?: string,
): Promise<TemplatePreviewMedia> {
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  const isImage = !isSvg && (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif)$/i.test(file.name));
  const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name);

  if (!isImage && !isVideo) {
    throw new Error('Chỉ hỗ trợ tệp ảnh hoặc video (PNG, JPG, WebP, MP4, WebM).');
  }
  if (isImage && file.size > MAX_UPLOAD_IMAGE_BYTES) {
    throw new Error('Ảnh mẫu tối đa 15 MB để đảm bảo tải nhanh.');
  }
  if (isVideo && file.size > MAX_UPLOAD_VIDEO_BYTES) {
    throw new Error('Video mẫu tối đa 15 MB để đảm bảo tải nhanh.');
  }

  const slugHint = (keyHint || file.name || 'tpl')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const storageKey = `tpl-preview:${slugHint || 'custom'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  if (isImage) {
    const rawDataUrl = await readFileAsDataUrl(file);
    const aspect = await detectImageAspect(rawDataUrl);
    const optimized = await downscaleImageDataUrl(rawDataUrl);
    const src = await persistPreviewBlob(storageKey, optimized);
    return {
      kind: 'image',
      src,
      alt: file.name || 'Ảnh mẫu tùy chỉnh',
      aspect,
    };
  }

  let objectUrl: string | null = null;
  let videoMeta: { poster?: string; aspect: '16/9' | '9/16' | '1/1' } | undefined;
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      objectUrl = URL.createObjectURL(file);
      videoMeta = await captureVideoMetadata(objectUrl);
    } catch {
      videoMeta = undefined;
    } finally {
      if (objectUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    }
  }
  const rawDataUrl = await readFileAsDataUrl(file);
  const { poster: posterDataUrl, aspect } = videoMeta ?? (await captureVideoMetadata(rawDataUrl));
  const src = await persistPreviewBlob(storageKey, rawDataUrl);
  let poster: string | undefined;
  if (posterDataUrl) {
    try {
      poster = await persistPreviewBlob(`${storageKey}:poster`, posterDataUrl);
    } catch (err) {
      if (src.startsWith('idb:')) await deleteMediaBlob(src.slice(4)).catch(() => {});
      throw err;
    }
  }
  return {
    kind: 'video',
    src,
    ...(poster ? { poster } : {}),
    alt: file.name || 'Video mẫu tùy chỉnh',
    aspect,
  };
}

export async function cleanupTemplatePreviewMedia(preview?: TemplatePreviewMedia): Promise<void> {
  if (!preview) return;
  if (preview.src?.startsWith('idb:')) {
    await deleteMediaBlob(preview.src.slice(4));
  }
  if (preview.poster?.startsWith('idb:')) {
    await deleteMediaBlob(preview.poster.slice(4));
  }
}
