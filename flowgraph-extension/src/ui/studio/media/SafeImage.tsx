import React from 'react';
import {
  readCachedProviderMediaUrl,
  saveCachedProviderMedia,
  cacheProviderMediaFromUrl,
} from '../../../runtime/assets/ProviderMediaCache';
import { isImageArtifact, acquireImageArtifactUrl } from '../../../runtime/image/ImageArtifactStore';
import { RealGoogleFlowAdapter } from '../../../adapters/google-flow/GoogleFlowAdapter';
import { isSafeHttpsUrl, isSafeMediaDisplayUrl } from '../../../shared/security';
import { getMediaBlob } from '../mediaStorage';

function isFlowProjectTabUrl(tabUrl: string | undefined, projectId: string): boolean {
  if (!tabUrl || !projectId) return false;
  try {
    const parsed = new URL(tabUrl);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'flow.google.com') return false;
    const match = parsed.pathname.match(/\/project\/([^/?#]+)/);
    if (!match) return false;
    return decodeURIComponent(match[1]) === projectId;
  } catch {
    return false;
  }
}

export interface SafeImageProps {
  src: string;
  alt: string;
  mediaId?: string;
  projectId?: string;
  onAspectDetected?: (aspect: string) => void;
}

function SafeImageImpl({
  src,
  alt,
  mediaId,
  projectId,
  onAspectDetected,
}: SafeImageProps) {
  const hasUsableInlineSrc = Boolean(
    src && (src.startsWith('blob:') || src.startsWith('data:')) && isSafeMediaDisplayUrl(src) && !src.includes('ZHVtbXk='),
  );
  const [blobUrl, setBlobUrl] = React.useState<string | null>(() => (hasUsableInlineSrc ? src : null));
  const [isLoading, setIsLoading] = React.useState(() => Boolean((src || mediaId) && !hasUsableInlineSrc && !(src && src.includes('ZHVtbXk='))));
  const [reloadKey, setReloadKey] = React.useState(0);
  const currentSourceKey = `${src}|${mediaId ?? ''}|${projectId ?? ''}|${reloadKey}`;
  const [failedSourceKey, setFailedSourceKey] = React.useState<string | null>(null);
  const loadFailed = failedSourceKey === currentSourceKey;

  React.useEffect(() => {
    let active = true;
    let ownedBlobUrl: string | undefined;

    if (!src && !mediaId) {
      setBlobUrl(null);
      setIsLoading(false);
      return;
    }

    // Durable local identity takes precedence over an expired raw Blob URL.
    if (mediaId && projectId && isImageArtifact(mediaId)) {
      setBlobUrl(null);
      setIsLoading(true);
      let release: (() => void) | undefined;
      void acquireImageArtifactUrl(mediaId, projectId, 'workflow-image-preview')
        .then((lease) => {
          if (!active) {
            lease.release();
            return;
          }
          release = lease.release;
          setBlobUrl(lease.url);
          setIsLoading(false);
        })
        .catch(() => {
          if (active) setIsLoading(false);
        });
      return () => {
        active = false;
        release?.();
      };
    }

    // 1. Direct valid Blob or raster Data URL (ignoring dummy sentinel payload)
    if (src && (src.startsWith('blob:') || src.startsWith('data:')) && isSafeMediaDisplayUrl(src) && !src.includes('ZHVtbXk=')) {
      setBlobUrl(src);
      setIsLoading(false);
      return;
    }

    // 2. Local dropped/uploaded image stored in IndexedDB
    if (mediaId && (mediaId.startsWith('local-') || mediaId.startsWith('dropped-'))) {
      setBlobUrl(null);
      setIsLoading(true);
      void getMediaBlob(mediaId).then((cached) => {
        if (active) {
          if (cached) setBlobUrl(cached);
          setIsLoading(false);
        }
      });
      return () => {
        active = false;
      };
    }

    setBlobUrl(null);
    setIsLoading(Boolean(mediaId || (src && !src.includes('ZHVtbXk='))));

    // 3. Verified provider mediaId: resolve from LRU cache -> active Flow tab -> provider status API
    const resolveFromDom = async () => {
      const cachedImg = await readCachedProviderMediaUrl(projectId, mediaId);
      if (cachedImg && active) {
        setBlobUrl(cachedImg);
        setIsLoading(false);
        return;
      }

      try {
        if (typeof chrome !== 'undefined' && chrome.tabs && mediaId) {
          const tabs = await chrome.tabs.query({ url: '*://flow.google.com/*' });
          const flowTab = projectId
            ? tabs.find((tab) => isFlowProjectTabUrl(tab.url, projectId))
            : undefined;
          if (flowTab?.id) {
            const injected = await chrome.scripting.executeScript({
              target: { tabId: flowTab.id },
              func: (id: string) => {
                const imgs = Array.from(document.querySelectorAll('img'));
                const directImg = imgs.find((el) => {
                  const attrSrc = el.getAttribute('src') || '';
                  return attrSrc.includes(id) || el.currentSrc?.includes(id) || el.src?.includes(id);
                });
                const holder = Array.from(document.querySelectorAll('[data-media-id]')).find(
                  (el) => el.getAttribute('data-media-id') === id,
                );
                const img = directImg || holder?.querySelector('img') || holder;
                return img?.getAttribute('src') || (img as HTMLImageElement | null)?.currentSrc || (img as HTMLImageElement | null)?.src || null;
              },
              args: [mediaId],
            });
            const domSrc = injected?.[0]?.result;
            if (domSrc && isSafeMediaDisplayUrl(domSrc) && (domSrc.includes('/asb/') || domSrc.includes('flow-content.google')) && active) {
              try {
                const res = await fetch(domSrc);
                if (!res.ok) throw new Error('Preview request failed');
                const blob = await res.blob();
                if (!blob.type.startsWith('image/')) throw new Error('Not an image');
                if (!active) return;
                void saveCachedProviderMedia(projectId, mediaId, blob);
                ownedBlobUrl = URL.createObjectURL(blob);
                setBlobUrl(ownedBlobUrl);
              } catch {
                if (active) setBlobUrl(domSrc);
              }
              if (active) setIsLoading(false);
              return;
            }
          }
        }
      } catch {
        // Fallback to provider status lookup below.
      }

      if (mediaId && projectId) {
        try {
          const status = await new RealGoogleFlowAdapter().waitForMedia({ mediaId, projectId, mediaType: 'IMAGE' });
          const image = status.media;
          if (
            status.status === 'SUCCESSFUL'
            && image?.mediaId === mediaId
            && image.projectId === projectId
            && image.type === 'IMAGE'
            && image.previewUrl
            && /^https:\/\//i.test(image.previewUrl)
          ) {
            if (active) {
              cacheProviderMediaFromUrl(projectId, mediaId, image.previewUrl);
              setBlobUrl(image.previewUrl);
              setIsLoading(false);
            }
            return;
          }
        } catch {
          // Exact media preview could not be verified; do not mutate workflow state.
        }
      }

      if (src && !src.includes('/asb/') && isSafeHttpsUrl(src)) {
        fetch(src)
          .then(async (res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            if (!blob.type.startsWith('image/')) throw new Error('Not an image');
            return blob;
          })
          .then((blob) => {
            if (active) {
              ownedBlobUrl = URL.createObjectURL(blob);
              setBlobUrl(ownedBlobUrl);
              setIsLoading(false);
            }
          })
          .catch(() => {
            if (active) {
              setBlobUrl(src);
              setIsLoading(false);
            }
          });
      } else if (active) {
        setIsLoading(false);
      }
    };

    void resolveFromDom();

    return () => {
      active = false;
      if (ownedBlobUrl) URL.revokeObjectURL(ownedBlobUrl);
    };
  }, [src, mediaId, projectId, reloadKey]);

  const renderPlaceholder = () => {
    const hasRealMedia = Boolean(mediaId && !mediaId.startsWith('local-') && !mediaId.startsWith('dropped-'));
    if (isLoading && hasRealMedia) {
      return (
        <div className="placeholder-art empty-media-well">
          <span className="empty-media-copy">Đang tải bản xem trước…</span>
        </div>
      );
    }
    if (hasRealMedia) {
      return (
        <div className="placeholder-art empty-media-well preview-unavailable">
          <button
            type="button"
            className="empty-media-copy preview-retry-action nodrag nopan"
            title="Thử tải lại bản xem trước ảnh đã tạo"
            aria-label="Thử tải lại bản xem trước ảnh đã tạo"
            onClick={(e) => {
              e.stopPropagation();
              setReloadKey((k) => k + 1);
            }}
          >
            Đã tạo · Tải lại ảnh
          </button>
        </div>
      );
    }
    return (
      <div className="placeholder-art empty-media-well" aria-hidden="true">
        <div className="empty-media-glyph" />
        <span className="empty-media-copy">Chưa có ảnh</span>
      </div>
    );
  };

  if (loadFailed || (!blobUrl && !src)) {
    return renderPlaceholder();
  }

  const safeDirectSrc =
    src && !src.includes('/asb/') && !src.includes('ZHVtbXk=') && isSafeMediaDisplayUrl(src) ? src : '';
  const finalSrc = blobUrl || safeDirectSrc;
  if (!finalSrc) {
    return renderPlaceholder();
  }

  return (
    <img
      src={finalSrc}
      alt={alt || ''}
      loading="lazy"
      decoding="async"
      onLoad={(e) => {
        const img = e.currentTarget;
        if (img.naturalWidth && img.naturalHeight) {
          onAspectDetected?.(`${img.naturalWidth} / ${img.naturalHeight}`);
        }
      }}
      onError={() => {
        setBlobUrl(null);
        setFailedSourceKey(currentSourceKey);
      }}
      style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
    />
  );
}

export const SafeImage = React.memo(SafeImageImpl);
