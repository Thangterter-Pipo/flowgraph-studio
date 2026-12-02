import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, Maximize2, Play } from 'lucide-react';
import {
  loadResolvedPreviewUrl,
  resolveBundledPreviewUrl,
  type TemplatePreviewMedia,
} from './templatePreviewMedia';

export interface TemplateMediaPreviewProps {
  preview: TemplatePreviewMedia;
  variant: 'card' | 'inspector' | 'lightbox';
  onOpenLightbox?: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function TemplateMediaPreviewImpl({
  preview,
  variant,
  onOpenLightbox,
}: TemplateMediaPreviewProps) {
  const [resolvedSrc, setResolvedSrc] = useState<{ key: string; url: string } | null>(null);
  const [resolvedPoster, setResolvedPoster] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    if (preview.src.startsWith('idb:')) {
      void loadResolvedPreviewUrl(preview.src).then((url) => {
        if (active) setResolvedSrc({ key: preview.src, url });
      });
    }
    if (preview.poster?.startsWith('idb:')) {
      const posterKey = preview.poster;
      void loadResolvedPreviewUrl(posterKey).then((url) => {
        if (active) setResolvedPoster({ key: posterKey, url });
      });
    }
    return () => {
      active = false;
    };
  }, [preview.src, preview.poster]);

  const mediaUrl = preview.src.startsWith('idb:')
    ? (resolvedSrc?.key === preview.src ? resolvedSrc.url : '')
    : resolveBundledPreviewUrl(preview.src);
  const posterUrl = preview.poster
    ? preview.poster.startsWith('idb:')
      ? (resolvedPoster?.key === preview.poster ? resolvedPoster.url : '')
      : resolveBundledPreviewUrl(preview.poster)
    : '';
  const reducedMotion = prefersReducedMotion();

  if (variant === 'card') {
    const isVideo = preview.kind === 'video';
    const thumbImg = isVideo ? posterUrl : mediaUrl;
    return (
      <div className="tpl-card-media">
        {thumbImg ? (
          <img src={thumbImg} alt={preview.alt} loading="lazy" decoding="async" />
        ) : mediaUrl ? (
          <video muted playsInline preload="metadata" src={mediaUrl} aria-label={preview.alt} />
        ) : null}
        <span className={`tpl-media-pill is-${preview.kind}`}>
          {isVideo ? (
            <>
              <Play size={10} /> VIDEO MẪU
            </>
          ) : (
            <>
              <ImageIcon size={10} /> ẢNH MẪU
            </>
          )}
        </span>
        {isVideo && (
          <span className="tpl-card-play-badge" aria-hidden="true">
            <Play size={16} fill="currentColor" />
          </span>
        )}
      </div>
    );
  }

  if (variant === 'lightbox') {
    return (
      <div className="tpl-lightbox-stage">
        {preview.kind === 'video' ? (
          mediaUrl ? (
            <video
              controls
              autoPlay={!reducedMotion}
              loop
              playsInline
              poster={posterUrl || undefined}
              src={mediaUrl}
              aria-label={preview.alt}
            />
          ) : null
        ) : mediaUrl ? (
          <img src={mediaUrl} alt={preview.alt} decoding="async" />
        ) : null}
      </div>
    );
  }

  return (
    <div className="tpl-inspector-media">
      {preview.kind === 'video' ? (
        mediaUrl ? (
          <video
            controls
            muted
            loop
            playsInline
            autoPlay={!reducedMotion}
            preload="metadata"
            poster={posterUrl || undefined}
            src={mediaUrl}
            aria-label={preview.alt}
          />
        ) : posterUrl ? (
          <img src={posterUrl} alt={preview.alt} decoding="async" />
        ) : null
      ) : mediaUrl ? (
        <img src={mediaUrl} alt={preview.alt} decoding="async" />
      ) : null}

      <div className="tpl-inspector-media-overlay">
        <span className={`tpl-media-pill is-${preview.kind}`}>
          {preview.kind === 'video' ? (
            <>
              <Play size={10} /> VIDEO MẪU
            </>
          ) : (
            <>
              <ImageIcon size={10} /> ẢNH MẪU
            </>
          )}
        </span>
        {onOpenLightbox && (
          <button type="button" className="tpl-media-zoom-btn" onClick={onOpenLightbox}>
            <Maximize2 size={12} /> Phóng to
          </button>
        )}
      </div>
    </div>
  );
}

export const TemplateMediaPreview = React.memo(TemplateMediaPreviewImpl);
