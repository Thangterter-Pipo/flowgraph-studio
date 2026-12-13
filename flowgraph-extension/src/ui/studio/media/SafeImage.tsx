import React from 'react';
import { useLanguage } from '../../i18n';
import {
  readCachedProviderMediaUrl,
  revokeCachedProviderMediaUrl,
  saveCachedProviderMedia,
  cacheProviderMediaFromUrl,
  decodeSafeImageDataUrlBlob,
} from '../../../runtime/assets/ProviderMediaCache';
import { isImageArtifact, acquireImageArtifactUrl } from '../../../runtime/image/ImageArtifactStore';
import { RealGoogleFlowAdapter } from '../../../adapters/google-flow/GoogleFlowAdapter';
import { isSafeHttpsUrl, isSafeMediaDisplayUrl } from '../../../shared/security';
import { getMediaBlob } from '../mediaStorage';
import { detectRasterImageMime } from '../../../background/flowImageCapture';

const PROVIDER_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RASTER_IMAGE_MIME_RE = /^image\/(?:png|jpeg|jpg|webp|gif|avif)(?:;|$)/i;

function isFlowProtectedUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'flow.google.com' || host === 'flow-content.google') return true;
    return host.endsWith('.googleusercontent.com') && parsed.pathname.startsWith('/asb/');
  } catch {
    return trimmed.includes('/asb/') || trimmed.includes('flow-content.google');
  }
}

function isRasterImageBlob(blob: Blob | null | undefined): blob is Blob {
  return Boolean(blob && blob.size > 0 && RASTER_IMAGE_MIME_RE.test(blob.type));
}

function isCookieAuthFlowUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'flow.google.com') return true;
    return host.endsWith('.googleusercontent.com') && /^(?:\/u\/\d+)?\/asb\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

// lh3.googleusercontent.com/asb/* always 302s cross-origin (lh3.google.com/rd-asb with
// ACAO:* or accounts.google.com/ServiceLogin), so an extension-page fetch can never read it
// and only spams CORS errors. Those bytes come from the Flow-tab capture or a plain <img>.
function isCrossOriginAsbRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.toLowerCase().endsWith('.googleusercontent.com')
      && /^(?:\/u\/\d+)?\/asb\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

async function fetchVerifiedImageBlob(url: string): Promise<Blob | null> {
  if (!isSafeHttpsUrl(url) || isCrossOriginAsbRedirectUrl(url)) return null;
  // flow-content.google is GCS UploadServer (ACAO: *, query-signed) -> fetch without cookies first.
  const attempts: Array<RequestInit | undefined> = isCookieAuthFlowUrl(url)
    ? [{ credentials: 'include' }, undefined]
    : isFlowProtectedUrl(url)
      ? [undefined, { credentials: 'include' }]
      : [undefined];
  for (const init of attempts) {
    try {
      const res = init ? await fetch(url, init) : await fetch(url);
      if (!res.ok) continue;
      if (typeof res.arrayBuffer === 'function') {
        const bytes = new Uint8Array(await res.arrayBuffer());
        const detectedMime = detectRasterImageMime(bytes);
        if (detectedMime) {
          return new Blob([bytes], { type: detectedMime });
        }
        continue;
      }
      const blob = await res.blob();
      if (isRasterImageBlob(blob)) return blob;
    } catch {
      /* try next credentials mode or fallback */
    }
  }
  return null;
}

type ResolvedProviderImage = {
  blob?: Blob;
  fallbackUrl?: string;
};

const inFlightProviderImageLoads = new Map<string, Promise<ResolvedProviderImage>>();

export function resetSafeImageInFlightForTests(): void {
  inFlightProviderImageLoads.clear();
}

async function resolveProviderImageUncached(
  projectId: string | undefined,
  mediaId: string | undefined,
  src: string,
): Promise<ResolvedProviderImage> {
  const safeSrc = isSafeHttpsUrl(src) ? src : '';

  // 1. Fast path: direct authenticated fetch from the extension page (with host_permissions).
  if (safeSrc) {
    const directBlob = await fetchVerifiedImageBlob(safeSrc);
    if (directBlob) {
      if (projectId && mediaId) {
        void saveCachedProviderMedia(projectId, mediaId, directBlob);
      }
      return { blob: directBlob };
    }
  }

  const hasBridge = typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';
  const isProviderUuid = Boolean(mediaId && PROVIDER_UUID_RE.test(mediaId));

  // 2. Authoritative Flow image byte capture via background worker + Flow tab MAIN world
  //    (handles /asb/ same-origin cookies, flow-content.google CORS, off-screen tiles via as29s/Zzl0ze).
  if (isProviderUuid && projectId && hasBridge) {
    try {
      const captured = await new RealGoogleFlowAdapter().captureImageBytes(
        mediaId!,
        projectId,
        safeSrc || undefined,
      );
      if (
        captured?.mediaId === mediaId
        && captured.projectId === projectId
        && captured.dataUrl?.startsWith('data:image/')
        && isSafeMediaDisplayUrl(captured.dataUrl)
      ) {
        const blob = decodeSafeImageDataUrlBlob(captured.dataUrl);
        if (blob) {
          void saveCachedProviderMedia(projectId, mediaId, blob);
          return { blob };
        }
      }
    } catch {
      // Fall through to status lookup below.
    }
  }

  // 3. Verified exact-ID media status lookup (supports non-UUID IDs or mocked status bridges).
  if (mediaId && projectId && hasBridge) {
    try {
      const status = await new RealGoogleFlowAdapter().waitForMedia({
        mediaId,
        projectId,
        mediaType: 'IMAGE',
      });
      const image = status.media;
      if (
        status.status === 'SUCCESSFUL'
        && image?.mediaId === mediaId
        && image.projectId === projectId
        && image.type === 'IMAGE'
        && image.previewUrl
        && isSafeHttpsUrl(image.previewUrl)
      ) {
        const fetchedBlob = await fetchVerifiedImageBlob(image.previewUrl);
        if (fetchedBlob) {
          void saveCachedProviderMedia(projectId, mediaId, fetchedBlob);
          return { blob: fetchedBlob };
        }
        if (isProviderUuid && isFlowProtectedUrl(image.previewUrl) && image.previewUrl !== safeSrc) {
          try {
            const captured = await new RealGoogleFlowAdapter().captureImageBytes(
              mediaId,
              projectId,
              image.previewUrl,
            );
            if (
              captured?.mediaId === mediaId
              && captured.projectId === projectId
              && captured.dataUrl?.startsWith('data:image/')
              && isSafeMediaDisplayUrl(captured.dataUrl)
            ) {
              const blob = decodeSafeImageDataUrlBlob(captured.dataUrl);
              if (blob) {
                void saveCachedProviderMedia(projectId, mediaId, blob);
                return { blob };
              }
            }
          } catch {
            // Exact bytes unavailable; do not emit an unverified Flow URL to <img>.
          }
        }
        // Last-resort direct <img> render (no-cors) when fetch/capture could not read bytes
        // (e.g. cross-origin CDN redirect without ACAO). If <img> itself fails, onError flips to Retry.
        cacheProviderMediaFromUrl(projectId, mediaId, image.previewUrl);
        return { fallbackUrl: image.previewUrl };
      }
    } catch {
      // Exact media preview could not be verified; do not mutate workflow state.
    }
  }

  // 4. Last-resort direct HTTPS fallback so <img> can still attempt a no-cors load
  //    after authenticated fetch and worker capture both failed.
  if (safeSrc) {
    return { fallbackUrl: safeSrc };
  }

  return {};
}

function loadProviderImage(
  projectId: string | undefined,
  mediaId: string | undefined,
  src: string,
  forceRefresh: boolean,
): Promise<ResolvedProviderImage> {
  if (!projectId || !mediaId || forceRefresh) {
    return resolveProviderImageUncached(projectId, mediaId, src);
  }
  const key = `${projectId}:${mediaId}`;
  const existing = inFlightProviderImageLoads.get(key);
  if (existing) return existing;
  const work = resolveProviderImageUncached(projectId, mediaId, src).finally(() => {
    if (inFlightProviderImageLoads.get(key) === work) {
      inFlightProviderImageLoads.delete(key);
    }
  });
  inFlightProviderImageLoads.set(key, work);
  return work;
}

export interface SafeImageProps {
  src: string;
  alt: string;
  mediaId?: string;
  projectId?: string;
  onAspectDetected?: (aspect: string) => void;
}

interface ResolvedImageState {
  key: string;
  url: string | null;
  done: boolean;
  fromCache: boolean;
}

function SafeImageImpl({
  src,
  alt,
  mediaId,
  projectId,
  onAspectDetected,
}: SafeImageProps) {
  const { t } = useLanguage();
  const [reloadKey, setReloadKey] = React.useState(0);
  const isDurableArtifact = Boolean(mediaId && projectId && isImageArtifact(mediaId));
  const isLocalBlobMedia = Boolean(mediaId && (mediaId.startsWith('local-') || mediaId.startsWith('dropped-')));
  const hasRealMedia = Boolean(mediaId && !isLocalBlobMedia);
  const isDummySrc = Boolean(src && src.includes('ZHVtbXk='));
  const hasUsableInlineSrc = Boolean(
    !isDurableArtifact
    && (reloadKey === 0 || !hasRealMedia)
    && src
    && (src.startsWith('blob:') || src.startsWith('data:'))
    && isSafeMediaDisplayUrl(src)
    && !isDummySrc,
  );
  const needsAsyncResolve = Boolean(
    !hasUsableInlineSrc
    && (isDurableArtifact || isLocalBlobMedia || Boolean(mediaId) || (Boolean(src) && isSafeHttpsUrl(src) && !isDummySrc)),
  );
  const currentSourceKey = `${src}|${mediaId ?? ''}|${projectId ?? ''}|${reloadKey}`;
  const [resolvedState, setResolvedState] = React.useState<ResolvedImageState | null>(null);
  const [failedState, setFailedState] = React.useState<{ key: string; url: string } | null>(null);

  React.useEffect(() => {
    if (!needsAsyncResolve) return;

    let active = true;
    let ownedBlobUrl: string | undefined;

    // 1. Durable local identity takes precedence over an expired raw Blob URL.
    if (isDurableArtifact && mediaId && projectId) {
      let release: (() => void) | undefined;
      void acquireImageArtifactUrl(mediaId, projectId, 'workflow-image-preview')
        .then((lease) => {
          if (!active) {
            lease.release();
            return;
          }
          release = lease.release;
          setFailedState(null);
          setResolvedState({ key: currentSourceKey, url: lease.url, done: true, fromCache: false });
        })
        .catch(() => {
          if (active) {
            setResolvedState({ key: currentSourceKey, url: null, done: true, fromCache: false });
          }
        });
      return () => {
        active = false;
        release?.();
      };
    }

    // 2. Local dropped/uploaded image stored in IndexedDB.
    if (isLocalBlobMedia && mediaId) {
      void getMediaBlob(mediaId).then((cached) => {
        if (!active) return;
        if (cached) setFailedState(null);
        setResolvedState({ key: currentSourceKey, url: cached || null, done: true, fromCache: false });
      });
      return () => {
        active = false;
      };
    }

    // 3. Verified provider mediaId / remote HTTPS: LRU/IDB cache -> authenticated fetch -> worker capture -> status API.
    const resolveImage = async () => {
      if (reloadKey > 0 && projectId && mediaId) {
        revokeCachedProviderMediaUrl(projectId, mediaId);
      } else if (projectId && mediaId) {
        const cachedImg = await readCachedProviderMediaUrl(projectId, mediaId);
        if (cachedImg && active) {
          setFailedState(null);
          setResolvedState({ key: currentSourceKey, url: cachedImg, done: true, fromCache: true });
          return;
        }
      }

      const resolved = await loadProviderImage(projectId, mediaId, src, reloadKey > 0);
      if (!active) return;

      if (resolved.blob) {
        ownedBlobUrl = URL.createObjectURL(resolved.blob);
        setFailedState(null);
        setResolvedState({ key: currentSourceKey, url: ownedBlobUrl, done: true, fromCache: false });
        return;
      }

      if (resolved.fallbackUrl) {
        setFailedState(null);
        setResolvedState({ key: currentSourceKey, url: resolved.fallbackUrl, done: true, fromCache: false });
        return;
      }

      setResolvedState({ key: currentSourceKey, url: null, done: true, fromCache: false });
    };

    void resolveImage();

    return () => {
      active = false;
      if (ownedBlobUrl) URL.revokeObjectURL(ownedBlobUrl);
    };
  }, [currentSourceKey, needsAsyncResolve, isDurableArtifact, isLocalBlobMedia, src, mediaId, projectId, reloadKey]);

  const activeResolved = resolvedState?.key === currentSourceKey ? resolvedState : null;
  const isLoading = needsAsyncResolve && !activeResolved?.done;
  const blobUrl = hasUsableInlineSrc ? src : (activeResolved?.url ?? null);

  const renderPlaceholder = () => {
    if (isLoading && hasRealMedia) {
      return (
        <div className="placeholder-art empty-media-well">
          <span className="empty-media-copy">{t('Đang tải bản xem trước…', 'Loading preview…')}</span>
        </div>
      );
    }
    if (hasRealMedia) {
      const retryLabel = t('Thử tải lại bản xem trước ảnh đã tạo', 'Retry loading generated image preview');
      return (
        <div className="placeholder-art empty-media-well preview-unavailable">
          <button
            type="button"
            className="empty-media-copy preview-retry-action nodrag nopan"
            title={retryLabel}
            aria-label={retryLabel}
            onClick={(e) => {
              e.stopPropagation();
              setFailedState(null);
              setReloadKey((k) => k + 1);
            }}
          >
            {t('Đã tạo · Tải lại ảnh', 'Generated · Reload image')}
          </button>
        </div>
      );
    }
    return (
      <div className="placeholder-art empty-media-well" aria-hidden="true">
        <div className="empty-media-glyph" />
        <span className="empty-media-copy">{t('Chưa có ảnh', 'No image yet')}</span>
      </div>
    );
  };

  const safeDirectSrc = hasUsableInlineSrc
    ? src
    : !isLoading
      && src
      && !isFlowProtectedUrl(src)
      && !isDummySrc
      && isSafeMediaDisplayUrl(src)
      ? src
      : '';
  const finalSrc = blobUrl || safeDirectSrc;
  const loadFailed = Boolean(
    failedState
    && failedState.key === currentSourceKey
    && (!finalSrc || failedState.url === finalSrc),
  );

  if (loadFailed || !finalSrc) {
    return renderPlaceholder();
  }

  return (
    <img
      src={finalSrc}
      alt={alt || ''}
      loading={finalSrc.startsWith('blob:') || finalSrc.startsWith('data:') ? 'eager' : 'lazy'}
      decoding="async"
      onLoad={(e) => {
        const img = e.currentTarget;
        if (img.naturalWidth && img.naturalHeight) {
          onAspectDetected?.(`${img.naturalWidth} / ${img.naturalHeight}`);
        }
      }}
      onError={() => {
        if (activeResolved?.fromCache && projectId && mediaId) {
          revokeCachedProviderMediaUrl(projectId, mediaId);
        }
        setFailedState({ key: currentSourceKey, url: finalSrc });
      }}
      style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
    />
  );
}

export const SafeImage = React.memo(SafeImageImpl);
