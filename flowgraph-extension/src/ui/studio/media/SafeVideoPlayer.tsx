import React from 'react';
import {
  claimVideoPlayback,
  registerVideoElement,
  releaseVideoDecoder,
} from './videoPlaybackCoordinator';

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
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [blobPoster, setBlobPoster] = React.useState<string | null>(null);
  const [isInViewport, setIsInViewport] = React.useState<boolean>(() => typeof IntersectionObserver === 'undefined');

  // Mount/decode <video> only while intersecting the viewport (or actively playing).
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsInViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsInViewport(entry.isIntersecting);
      },
      { rootMargin: '200px 0px', threshold: 0.01 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Fetch poster image safely with guaranteed URL.revokeObjectURL cleanup.
  React.useEffect(() => {
    let active = true;
    let ownedPoster: string | undefined;
    setBlobPoster(null);
    const targetUrl = posterUrl || (src.startsWith('data:image/') ? src : src.includes('/asb/') ? src : null);
    if (!targetUrl) return;

    if (targetUrl.startsWith('blob:') || targetUrl.startsWith('data:')) {
      setBlobPoster(targetUrl);
      return;
    }

    fetch(targetUrl)
      .then((res) => res.blob())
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

  const shouldMountVideo = (isInViewport || isPlaying) && !src.startsWith('data:image/');

  // Mutual Exclusion registration + immediate decoder release on unmount/offscreen.
  const onForcePauseRef = React.useRef(onForcePause);
  onForcePauseRef.current = onForcePause;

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

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%', height: '100%' }}>
      {blobPoster && (
        <img
          src={blobPoster}
          alt="Ảnh đại diện video"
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
          onCanPlay={() => onCanPlay(sourceToken)}
          onTimeUpdate={(event) => {
            const video = event.currentTarget;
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
        !blobPoster && (
          <div className="placeholder-art empty-media-well" aria-hidden="true">
            <span className="empty-media-copy">Video ngoài khung nhìn</span>
          </div>
        )
      )}
    </div>
  );
}

export const SafeVideoPlayer = React.memo(SafeVideoPlayerImpl);
