import React from 'react';
import { useLanguage } from '../../i18n';
import {
  claimVideoPlayback,
  registerVideoElement,
  releaseVideoDecoder,
} from './videoPlaybackCoordinator';
import { isSafeMediaDisplayUrl } from '../../../shared/security';

export interface SafeVideoPlayerProps {
  src: string;
  posterUrl?: string;
  mediaId?: string;
  isPlaying: boolean;
  onEnded: () => void;
  onForcePause?: () => void;
  onClock?: (current: number, duration: number, sourceToken: string) => void;
  videoRef: React.MutableRefObject<HTMLVideoElement | null>;
  onError: (sourceToken: string) => void;
  onCanPlay: (sourceToken: string) => void;
  sourceToken: string;
  onAspectDetected?: (aspect: string) => void;
}

const VIEWPORT_MARGIN_PX = 300;
const MAX_FRAME_POSTER_CACHE = 32;
const capturedFramePosterCache = new Map<string, string>();

function cacheFramePoster(src: string, dataUrl: string): void {
  if (!src || !dataUrl) return;
  if (capturedFramePosterCache.has(src)) {
    capturedFramePosterCache.delete(src);
  }
  capturedFramePosterCache.set(src, dataUrl);
  if (capturedFramePosterCache.size > MAX_FRAME_POSTER_CACHE) {
    const oldestKey = capturedFramePosterCache.keys().next().value;
    if (oldestKey) capturedFramePosterCache.delete(oldestKey);
  }
}

function measureElementInViewport(el: HTMLElement | null): boolean | null {
  if (!el || typeof window === 'undefined') return null;
  const rect = el.getBoundingClientRect();
  // In test DOMs (e.g. happy-dom) or unlaid-out elements where getBoundingClientRect returns 0x0,
  // defer to IntersectionObserver rather than overriding with empty geometry.
  if (rect.width === 0 && rect.height === 0) return null;
  const vw = window.innerWidth || document.documentElement?.clientWidth || 0;
  const vh = window.innerHeight || document.documentElement?.clientHeight || 0;
  if (vw <= 0 || vh <= 0) return null;
  return (
    rect.right >= -VIEWPORT_MARGIN_PX &&
    rect.left <= vw + VIEWPORT_MARGIN_PX &&
    rect.bottom >= -VIEWPORT_MARGIN_PX &&
    rect.top <= vh + VIEWPORT_MARGIN_PX
  );
}

function captureVideoFramePoster(video: HTMLVideoElement, src: string): string | null {
  if (!src || typeof document === 'undefined') return null;
  if (typeof video.readyState === 'number' && video.readyState < 2) return null;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh || vw <= 0 || vh <= 0) return null;
  // Avoid cross-origin SecurityError except for same-origin / blob / data / extension URLs.
  if (!src.startsWith('blob:') && !src.startsWith('data:') && !src.startsWith('chrome-extension://')) {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      if (origin && new URL(src, origin).origin !== origin) return null;
    } catch {
      return null;
    }
  }
  try {
    const maxW = 480;
    const scale = vw > maxW ? maxW / vw : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    // Chromium may signal loadeddata/canplay before the first decoded surface
    // is actually painted. Never cache an all-black provisional frame above
    // the live video. A legitimately black scene still plays normally.
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let hasVisiblePixel = false;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 0 && Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 8) {
        hasVisiblePixel = true;
        break;
      }
    }
    if (!hasVisiblePixel) return null;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
    cacheFramePoster(src, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

function SafeVideoPlayerImpl({
  src,
  posterUrl,
  isPlaying,
  onEnded,
  onForcePause,
  onClock,
  videoRef,
  onError,
  onCanPlay,
  sourceToken,
  onAspectDetected,
}: SafeVideoPlayerProps) {
  const { t } = useLanguage();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [blobPoster, setBlobPoster] = React.useState<string | null>(null);
  const [framePoster, setFramePoster] = React.useState<string | null>(() => capturedFramePosterCache.get(src) ?? null);
  const [isInViewport, setIsInViewport] = React.useState<boolean>(() => typeof IntersectionObserver === 'undefined');

  // Mount/decode <video> while visible or near the viewport (even across React Flow CSS transform pan/zoom).
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsInViewport(true);
      return;
    }

    let rafId: number | null = null;
    const syncViewportFromGeometry = (fallbackIntersecting?: boolean) => {
      const measured = measureElementInViewport(el);
      if (measured !== null) {
        setIsInViewport(measured);
      } else if (typeof fallbackIntersecting === 'boolean') {
        setIsInViewport(fallbackIntersecting);
      }
    };

    const scheduleGeometrySync = () => {
      if (rafId !== null || typeof requestAnimationFrame === 'undefined') {
        if (typeof requestAnimationFrame === 'undefined') {
          syncViewportFromGeometry();
        }
        return;
      }
      rafId = requestAnimationFrame(() => {
        rafId = null;
        syncViewportFromGeometry();
      });
    };

    // Immediate mount check when real DOM dimensions exist so centered nodes never wait on observer lag.
    syncViewportFromGeometry();

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        syncViewportFromGeometry(entry.isIntersecting);
      },
      { rootMargin: `${VIEWPORT_MARGIN_PX}px ${VIEWPORT_MARGIN_PX}px`, threshold: 0.01 },
    );
    observer.observe(el);

    const rfViewport = el.closest('.react-flow__viewport');
    let viewportObserver: MutationObserver | null = null;
    if (rfViewport && typeof MutationObserver !== 'undefined') {
      viewportObserver = new MutationObserver(scheduleGeometrySync);
      viewportObserver.observe(rfViewport, { attributes: true, attributeFilter: ['style', 'class'] });
    }
    window.addEventListener('resize', scheduleGeometrySync, { passive: true });

    return () => {
      observer.disconnect();
      viewportObserver?.disconnect();
      window.removeEventListener('resize', scheduleGeometrySync);
      if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
    };
  }, [src]);

  // Fetch poster image safely with guaranteed URL.revokeObjectURL cleanup.
  React.useEffect(() => {
    let active = true;
    let ownedPoster: string | undefined;
    setBlobPoster(null);
    setFramePoster(capturedFramePosterCache.get(src) ?? null);
    const targetUrl = posterUrl || (src.startsWith('data:image/') ? src : src.includes('/asb/') ? src : null);
    if (!targetUrl || !isSafeMediaDisplayUrl(targetUrl)) return;

    if (targetUrl.startsWith('blob:') || targetUrl.startsWith('data:')) {
      setBlobPoster(targetUrl);
      return;
    }

    fetch(targetUrl)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob.type.startsWith('image/')) throw new Error('Not an image');
        return blob;
      })
      .then((blob) => {
        if (active) {
          ownedPoster = URL.createObjectURL(blob);
          setBlobPoster(ownedPoster);
        }
      })
      .catch(() => {
        if (active) setBlobPoster(targetUrl);
      });

    return () => {
      active = false;
      if (ownedPoster) URL.revokeObjectURL(ownedPoster);
    };
  }, [posterUrl, src]);

  const effectivePoster = blobPoster || framePoster;
  const shouldMountVideo = (isInViewport || isPlaying) && !src.startsWith('data:image/');

  // Mutual Exclusion registration + immediate decoder release on unmount/offscreen.
  const onForcePauseRef = React.useRef(onForcePause);
  React.useLayoutEffect(() => {
    onForcePauseRef.current = onForcePause;
  }, [onForcePause]);

  React.useEffect(() => {
    if (!shouldMountVideo) return;
    const video = videoRef.current;
    if (!video) return;
    const unregister = registerVideoElement(video, () => {
      onForcePauseRef.current?.();
    });
    if (isPlaying) {
      claimVideoPlayback(video);
    }
    return () => {
      unregister();
      releaseVideoDecoder(video);
    };
  }, [shouldMountVideo, src, videoRef]);

  React.useEffect(() => {
    if (isPlaying && videoRef.current) {
      claimVideoPlayback(videoRef.current);
    }
  }, [isPlaying, videoRef]);

  const tryCapturePosterFromElement = (video: HTMLVideoElement) => {
    if (blobPoster || framePoster || capturedFramePosterCache.has(src)) return;
    const captured = captureVideoFramePoster(video, src);
    if (captured) {
      setFramePoster(captured);
    }
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%', height: '100%' }}>
      {effectivePoster && (
        <img
          src={effectivePoster}
          alt={t('Ảnh đại diện video', 'Video thumbnail')}
          loading="lazy"
          decoding="async"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth && img.naturalHeight) {
              onAspectDetected?.(`${img.naturalWidth} / ${img.naturalHeight}`);
            }
          }}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            zIndex: isPlaying ? 0 : 1,
            pointerEvents: 'none',
          }}
        />
      )}
      {shouldMountVideo ? (
        <video
          key={src}
          ref={videoRef}
          src={src}
          width={640}
          height={360}
          controls={isPlaying}
          muted
          playsInline
          preload="metadata"
          {...({ loading: 'lazy' } as Record<string, unknown>)}
          onPlay={(event) => claimVideoPlayback(event.currentTarget)}
          onEnded={onEnded}
          onError={() => onError(sourceToken)}
          onCanPlay={(event) => {
            tryCapturePosterFromElement(event.currentTarget);
            onCanPlay(sourceToken);
          }}
          onLoadedData={(event) => {
            tryCapturePosterFromElement(event.currentTarget);
          }}
          onTimeUpdate={(event) => {
            const video = event.currentTarget;
            // Retry after playback progress if the initial decoder surface was black.
            tryCapturePosterFromElement(video);
            onClock?.(video.currentTime || 0, video.duration || 0, sourceToken);
          }}
          onLoadedMetadata={(event) => {
            const video = event.currentTarget;
            if (video.videoWidth && video.videoHeight) {
              onAspectDetected?.(`${video.videoWidth} / ${video.videoHeight}`);
            }
            onClock?.(video.currentTime || 0, video.duration || 0, sourceToken);
          }}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            position: 'relative',
            zIndex: isPlaying ? 2 : 0,
          }}
        />
      ) : (
        !effectivePoster && (
          <div className="placeholder-art empty-media-well" aria-hidden="true">
            <span className="empty-media-copy">{t('Tạm ẩn ngoài khung nhìn', 'Paused offscreen')}</span>
          </div>
        )
      )}
    </div>
  );
}

export const SafeVideoPlayer = React.memo(SafeVideoPlayerImpl);
