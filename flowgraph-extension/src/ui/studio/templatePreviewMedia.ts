import { deleteMediaBlob, getMediaBlob, setMediaBlob } from './mediaStorage';
import type { FlowNode } from './model';

export interface TemplatePreviewMedia {
  kind: 'image' | 'video';
  src: string;
  poster?: string;
  alt: string;
  aspect?: '16/9' | '9/16' | '1/1';
}

const MAX_UPLOAD_VIDEO_BYTES = 15 * 1024 * 1024;
const VIDEO_PREVIEW_NODE_KINDS = new Set([
  't2v',
  'i2v',
  'interpolation',
  'reference',
  'extend',
  'videoConcat',
]);

export function resolveBundledPreviewUrl(src: string): string {
  if (!src) return '';
  if (
    src.startsWith('data:') ||
    src.startsWith('blob:') ||
    src.startsWith('http://') ||
    src.startsWith('https://') ||
    src.startsWith('/')
  ) {
    return src;
  }
  const clean = src.replace(/^\.?\//, '');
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

export function extractSafeCanvasPreview(nodes: readonly FlowNode[]): TemplatePreviewMedia | undefined {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    const candidates = [
      node.data?.result?.previewUrl,
      node.data?.config?.previewDataUrl,
    ];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim().startsWith('data:image/')) {
        return {
          kind: 'image',
          src: candidate.trim(),
          alt: node.data?.title ? `Ảnh mẫu từ ${node.data.title}` : 'Ảnh mẫu chụp từ canvas',
          aspect: '16/9',
        };
      }
    }
  }
  return undefined;
}

export const LEGACY_STOCK_PREVIEW_SRCS = new Set([
  'template-previews/tpl-character-sheet-studio.jpg',
  'template-previews/tpl-video-template-story-3act.mp4',
  'template-previews/tpl-video-template-story-3act.jpg',
  'template-previews/tpl-gemini-enhance-t2i.jpg',
]);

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
      alt: template.title || 'Chưa có video mẫu',
      aspect: '16/9',
    };
  }

  return {
    kind: 'image',
    src: '',
    alt: template.title || 'Chưa có ảnh mẫu',
    aspect: '16/9',
  };
}

/**
 * Best-effort async extraction of a real visual preview (image or video poster frame)
 * from rendered canvas nodes (supports data:, blob:, https:, and local mediaStorage keys),
 * persisted to IndexedDB so custom templates show their actual artwork instead of stock art.
 */
export async function captureAndPersistCanvasPreview(
  nodes: readonly FlowNode[],
  keyHint?: string,
): Promise<TemplatePreviewMedia | undefined> {
  if (typeof document === 'undefined' || !nodes.length) return undefined;

  const preferredOrder = [
    ...nodes.filter((n) => n.data?.kind === 't2i' || n.data?.kind === 'imageUpscale'),
    ...nodes.filter((n) => n.data?.kind === 'uploadImage' || n.data?.kind === 'imageInput'),
    ...nodes.filter((n) => n.data?.kind === 'videoConcat' || VIDEO_PREVIEW_NODE_KINDS.has(n.data?.kind)),
    ...nodes,
  ];
  const seen = new Set<string>();
  const ordered = preferredOrder.filter((n) => {
    if (seen.has(n.id)) return false;
    seen.add(n.id);
    return true;
  });

  const slugHint = (keyHint || 'canvas')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const storageKey = `tpl-preview:${slugHint || 'canvas'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read failed')));
      reader.onerror = () => reject(new Error('read failed'));
      reader.readAsDataURL(blob);
    });

  for (const node of ordered) {
    const candidates: string[] = [];
    const resUrl = node.data?.result?.previewUrl;
    const cfgPreview = node.data?.config?.previewDataUrl;
    const mediaId = node.data?.config?.mediaId;
    if (typeof resUrl === 'string' && resUrl.trim()) candidates.push(resUrl.trim());
    if (typeof cfgPreview === 'string' && cfgPreview.trim()) candidates.push(cfgPreview.trim());
    if (typeof mediaId === 'string' && /^(local-|dropped-)/i.test(mediaId.trim())) {
      const stored = await getMediaBlob(mediaId.trim()).catch(() => null);
      if (stored) candidates.push(stored);
    }

    for (const candidate of candidates) {
      try {
        if (candidate.startsWith('data:image/')) {
          const optimized = await downscaleImageDataUrl(candidate, 960);
          const src = await persistPreviewBlob(storageKey, optimized);
          return {
            kind: 'image',
            src,
            alt: node.data?.title ? `Ảnh mẫu từ ${node.data.title}` : 'Ảnh mẫu từ canvas',
            aspect: '16/9',
          };
        }
        if (candidate.startsWith('blob:') || candidate.startsWith('https://')) {
          const resp = await fetch(candidate);
          if (!resp.ok) continue;
          const blob = await resp.blob();
          if (blob.type.startsWith('image/')) {
            const rawDataUrl = await blobToDataUrl(blob);
            const optimized = await downscaleImageDataUrl(rawDataUrl, 960);
            const src = await persistPreviewBlob(storageKey, optimized);
            return {
              kind: 'image',
              src,
              alt: node.data?.title ? `Ảnh mẫu từ ${node.data.title}` : 'Ảnh mẫu từ canvas',
              aspect: '16/9',
            };
          }
          if (blob.type.startsWith('video/')) {
            const rawDataUrl = await blobToDataUrl(blob);
            const posterDataUrl = await captureVideoPosterDataUrl(rawDataUrl);
            if (posterDataUrl) {
              const poster = await persistPreviewBlob(`${storageKey}:poster`, posterDataUrl);
              return {
                kind: 'image',
                src: poster,
                alt: node.data?.title ? `Khung hình mẫu từ ${node.data.title}` : 'Khung hình mẫu từ canvas',
                aspect: '16/9',
              };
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
  if (typeof document === 'undefined' || typeof Image === 'undefined') return dataUrl;
  try {
    return await new Promise<string>((resolve) => {
      const img = new Image();
      const timer = window.setTimeout(() => resolve(dataUrl), 2500);
      img.onload = () => {
        window.clearTimeout(timer);
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) {
            resolve(dataUrl);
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
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, tw, th);
          resolve(canvas.toDataURL('image/jpeg', 0.84));
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(dataUrl);
      };
      img.src = dataUrl;
    });
  } catch {
    return dataUrl;
  }
}

async function captureVideoPosterDataUrl(dataUrl: string): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  try {
    return await new Promise<string | undefined>((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      const timer = window.setTimeout(() => resolve(undefined), 2500);
      const finish = (poster?: string) => {
        window.clearTimeout(timer);
        video.removeAttribute('src');
        resolve(poster);
      };
      video.onloadeddata = () => {
        try {
          const vw = video.videoWidth || 640;
          const vh = video.videoHeight || 360;
          const scale = Math.min(1, 640 / Math.max(vw, vh));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(vw * scale));
          canvas.height = Math.max(1, Math.round(vh * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish(undefined);
            return;
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          finish(canvas.toDataURL('image/jpeg', 0.8));
        } catch {
          finish(undefined);
        }
      };
      video.onerror = () => finish(undefined);
      video.src = dataUrl;
    });
  } catch {
    return undefined;
  }
}

async function persistPreviewBlob(key: string, dataUrl: string): Promise<string> {
  if (typeof indexedDB !== 'undefined') {
    await setMediaBlob(key, dataUrl);
    return `idb:${key}`;
  }
  return dataUrl;
}

export async function saveUploadedTemplatePreview(
  file: File,
  keyHint?: string,
): Promise<TemplatePreviewMedia> {
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
  const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name);

  if (!isImage && !isVideo) {
    throw new Error('Chỉ hỗ trợ tệp ảnh hoặc video (PNG, JPG, WebP, MP4, WebM).');
  }
  if (isVideo && file.size > MAX_UPLOAD_VIDEO_BYTES) {
    throw new Error('Video mẫu tối đa 15 MB để đảm bảo tải nhanh.');
  }

  const slugHint = (keyHint || file.name || 'tpl')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const storageKey = `tpl-preview:${slugHint || 'custom'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const rawDataUrl = await readFileAsDataUrl(file);

  if (isImage) {
    const optimized = await downscaleImageDataUrl(rawDataUrl);
    const src = await persistPreviewBlob(storageKey, optimized);
    return {
      kind: 'image',
      src,
      alt: file.name || 'Ảnh mẫu tùy chỉnh',
      aspect: '16/9',
    };
  }

  const posterDataUrl = await captureVideoPosterDataUrl(rawDataUrl);
  const src = await persistPreviewBlob(storageKey, rawDataUrl);
  const poster = posterDataUrl ? await persistPreviewBlob(`${storageKey}:poster`, posterDataUrl) : undefined;
  return {
    kind: 'video',
    src,
    ...(poster ? { poster } : {}),
    alt: file.name || 'Video mẫu tùy chỉnh',
    aspect: '16/9',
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
