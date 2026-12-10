import React, { useEffect, useId, useRef, useState } from 'react';
import {
  CheckCircle2,
  Columns2,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import {
  loadResolvedPreviewUrl,
  resolveBundledPreviewUrl,
  type TemplatePreviewMedia,
  type TemplateSampleAsset,
  type TemplateSamplePackage,
} from './templatePreviewMedia';
import {
  claimVideoPlayback,
  registerVideoElement,
  releaseVideoDecoder,
} from './media/videoPlaybackCoordinator';

function ManagedPreviewVideo(props: React.VideoHTMLAttributes<HTMLVideoElement>) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { src, onPlay, ...rest } = props;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const unregister = registerVideoElement(el);
    return () => {
      unregister();
      releaseVideoDecoder(el);
    };
  }, [src]);

  return (
    <video
      key={typeof src === 'string' ? src : undefined}
      ref={videoRef}
      src={src}
      {...rest}
      onPlay={(event) => {
        claimVideoPlayback(event.currentTarget);
        onPlay?.(event);
      }}
    />
  );
}

export interface TemplateMediaPreviewProps {
  preview: TemplatePreviewMedia;
  variant: 'card' | 'inspector' | 'lightbox';
  onOpenLightbox?: () => void;
  honestEmptyMessage?: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function aspectDimensions(aspect?: TemplatePreviewMedia['aspect']): { width: number; height: number } {
  if (aspect === '9/16') return { width: 720, height: 1280 };
  if (aspect === '1/1') return { width: 720, height: 720 };
  return { width: 1280, height: 720 };
}

function aspectModifierClass(aspect?: TemplatePreviewMedia['aspect']): string {
  if (aspect === '9/16') return ' is-portrait';
  if (aspect === '1/1') return ' is-square';
  return '';
}

function useResolvedMediaPair(
  src?: string,
  poster?: string,
): { mediaUrl: string; posterUrl: string; loading: boolean } {
  const [resolvedSrc, setResolvedSrc] = useState<{ key: string; url: string } | null>(null);
  const [resolvedPoster, setResolvedPoster] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    if (src && src.startsWith('idb:')) {
      void loadResolvedPreviewUrl(src).then((url) => {
        if (active) setResolvedSrc({ key: src, url });
      });
    }
    if (poster && poster.startsWith('idb:')) {
      void loadResolvedPreviewUrl(poster).then((url) => {
        if (active) setResolvedPoster({ key: poster, url });
      });
    }
    return () => {
      active = false;
    };
  }, [src, poster]);

  const waitingSrc = Boolean(src && src.startsWith('idb:') && resolvedSrc?.key !== src);
  const waitingPoster = Boolean(poster && poster.startsWith('idb:') && resolvedPoster?.key !== poster);

  const mediaUrl = !src
    ? ''
    : src.startsWith('idb:')
      ? resolvedSrc?.key === src
        ? resolvedSrc.url
        : ''
      : resolveBundledPreviewUrl(src);

  const posterUrl = !poster
    ? ''
    : poster.startsWith('idb:')
      ? resolvedPoster?.key === poster
        ? resolvedPoster.url
        : ''
      : resolveBundledPreviewUrl(poster);

  return { mediaUrl, posterUrl, loading: waitingSrc || waitingPoster };
}

function TemplateMediaPreviewImpl({
  preview,
  variant,
  onOpenLightbox,
  honestEmptyMessage,
}: TemplateMediaPreviewProps) {
  const { mediaUrl, posterUrl, loading } = useResolvedMediaPair(preview.src, preview.poster);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const reducedMotion = React.useMemo(() => prefersReducedMotion(), []);
  const dims = aspectDimensions(preview.aspect);
  const ratioClass = aspectModifierClass(preview.aspect);
  const effectiveMediaUrl = mediaUrl && failedUrl !== mediaUrl ? mediaUrl : '';
  const effectivePosterUrl = posterUrl && failedUrl !== posterUrl ? posterUrl : '';

  if (variant === 'card') {
    const isVideo = preview.kind === 'video';
    const thumbImg = isVideo ? effectivePosterUrl : effectiveMediaUrl;
    const hasVisual = Boolean(thumbImg || effectiveMediaUrl);
    return (
      <div className={`tpl-card-media${ratioClass}`}>
        {thumbImg ? (
          <img
            src={thumbImg}
            alt={preview.alt}
            loading="lazy"
            decoding="async"
            onError={() => setFailedUrl(thumbImg)}
          />
        ) : effectiveMediaUrl ? (
          <ManagedPreviewVideo
            muted
            playsInline
            preload="metadata"
            width={dims.width}
            height={dims.height}
            src={effectiveMediaUrl}
            aria-label={preview.alt}
            onError={() => setFailedUrl(effectiveMediaUrl)}
          />
        ) : loading ? (
          <div className="tpl-media-empty-state is-loading" aria-busy="true">
            <ImageIcon size={22} opacity={0.45} aria-hidden="true" />
            <span>Đang tải mẫu...</span>
          </div>
        ) : (
          <div className="tpl-media-empty-state">
            <ImageIcon size={24} opacity={0.55} aria-hidden="true" />
            <span>Chưa có mẫu thực tế</span>
          </div>
        )}
        {hasVisual && (
          <span className={`tpl-media-pill is-${preview.kind}`}>
            {isVideo ? (
              <>
                <Play size={10} aria-hidden="true" /> VIDEO MẪU
              </>
            ) : (
              <>
                <ImageIcon size={10} aria-hidden="true" /> ẢNH MẪU
              </>
            )}
          </span>
        )}
        {isVideo && hasVisual && (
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
          effectiveMediaUrl ? (
            <ManagedPreviewVideo
              controls
              muted
              autoPlay={!reducedMotion}
              loop
              playsInline
              width={dims.width}
              height={dims.height}
              poster={effectivePosterUrl || undefined}
              src={effectiveMediaUrl}
              aria-label={preview.alt}
              onError={() => setFailedUrl(effectiveMediaUrl)}
            />
          ) : (
            <div className="tpl-media-empty-state is-inspector">
              <ImageIcon size={28} opacity={0.55} aria-hidden="true" />
              <span>{loading ? 'Đang tải video mẫu...' : 'Không thể hiển thị video mẫu này.'}</span>
            </div>
          )
        ) : effectiveMediaUrl ? (
          <img
            src={effectiveMediaUrl}
            alt={preview.alt}
            decoding="async"
            onError={() => setFailedUrl(effectiveMediaUrl)}
          />
        ) : (
          <div className="tpl-media-empty-state is-inspector">
            <ImageIcon size={28} opacity={0.55} aria-hidden="true" />
            <span>{loading ? 'Đang tải ảnh mẫu...' : 'Không thể hiển thị ảnh mẫu này.'}</span>
          </div>
        )}
      </div>
    );
  }

  const hasInspectorVisual = Boolean(effectiveMediaUrl || effectivePosterUrl);
  const emptyCopy = loading
    ? 'Đang tải media mẫu...'
    : (honestEmptyMessage ?? 'Chưa có mẫu thực tế — nhấn "Sửa" để tải ảnh hoặc video mẫu riêng');

  return (
    <div className={`tpl-inspector-media${ratioClass}`}>
      {preview.kind === 'video' ? (
        effectiveMediaUrl ? (
          <ManagedPreviewVideo
            controls
            muted
            loop
            playsInline
            autoPlay={!reducedMotion}
            preload="metadata"
            width={dims.width}
            height={dims.height}
            poster={effectivePosterUrl || undefined}
            src={effectiveMediaUrl}
            aria-label={preview.alt}
            onError={() => setFailedUrl(effectiveMediaUrl)}
          />
        ) : effectivePosterUrl ? (
          <img
            src={effectivePosterUrl}
            alt={preview.alt}
            decoding="async"
            onError={() => setFailedUrl(effectivePosterUrl)}
          />
        ) : (
          <div className="tpl-media-empty-state is-inspector">
            <ImageIcon size={28} opacity={0.55} aria-hidden="true" />
            <span>{emptyCopy}</span>
          </div>
        )
      ) : effectiveMediaUrl ? (
        <img
          src={effectiveMediaUrl}
          alt={preview.alt}
          decoding="async"
          onError={() => setFailedUrl(effectiveMediaUrl)}
        />
      ) : (
        <div className="tpl-media-empty-state is-inspector">
          <ImageIcon size={28} opacity={0.55} aria-hidden="true" />
          <span>{emptyCopy}</span>
        </div>
      )}

      {hasInspectorVisual && (
        <div className="tpl-inspector-media-overlay">
          <span className={`tpl-media-pill is-${preview.kind}`}>
            {preview.kind === 'video' ? (
              <>
                <Play size={10} aria-hidden="true" /> VIDEO MẪU
              </>
            ) : (
              <>
                <ImageIcon size={10} aria-hidden="true" /> ẢNH MẪU
              </>
            )}
          </span>
          {onOpenLightbox && (
            <button type="button" className="tpl-media-zoom-btn" onClick={onOpenLightbox}>
              <Maximize2 size={12} aria-hidden="true" /> Phóng to
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export const TemplateMediaPreview = React.memo(TemplateMediaPreviewImpl);

function SampleAssetTile({
  asset,
  compact = false,
  onOpenLightbox,
}: {
  asset: TemplateSampleAsset;
  compact?: boolean;
  onOpenLightbox: (media: TemplatePreviewMedia) => void;
}) {
  const { mediaUrl, posterUrl } = useResolvedMediaPair(asset.media.src, asset.media.poster);
  const dims = aspectDimensions(asset.media.aspect);
  const ratioClass = aspectModifierClass(asset.media.aspect);
  const thumbImg = asset.media.kind === 'video' ? posterUrl : mediaUrl;
  const subParts = [
    asset.resolution,
    asset.durationSec !== undefined && asset.durationSec !== null ? `${asset.durationSec}s` : null,
  ].filter(Boolean);

  return (
    <div className={`tpl-sample-asset-card${compact ? ' is-compact' : ''}`}>
      <div className={`tpl-sample-asset-media${ratioClass}`}>
        {asset.media.kind === 'video' && !compact ? (
          mediaUrl ? (
            <ManagedPreviewVideo
              controls
              muted
              playsInline
              preload="metadata"
              width={dims.width}
              height={dims.height}
              poster={posterUrl || undefined}
              src={mediaUrl}
              aria-label={asset.media.alt || asset.label}
            />
          ) : thumbImg ? (
            <img src={thumbImg} alt={asset.media.alt || asset.label} loading="lazy" decoding="async" />
          ) : null
        ) : thumbImg ? (
          <img src={thumbImg} alt={asset.media.alt || asset.label} loading="lazy" decoding="async" />
        ) : mediaUrl ? (
          <ManagedPreviewVideo
            muted
            playsInline
            preload="metadata"
            width={dims.width}
            height={dims.height}
            src={mediaUrl}
            aria-label={asset.media.alt || asset.label}
          />
        ) : null}
        <button
          type="button"
          className="tpl-sample-asset-zoom"
          onClick={() => onOpenLightbox(asset.media)}
          aria-label={`Phóng to ${asset.label}`}
          title={`Phóng to ${asset.label}`}
        >
          <Maximize2 size={11} aria-hidden="true" />
        </button>
      </div>
      <div className="tpl-sample-asset-caption">
        <strong title={asset.label}>{asset.label}</strong>
        {subParts.length > 0 && <span>{subParts.join(' · ')}</span>}
      </div>
    </div>
  );
}

function ImageBeforeAfterCompare({
  label,
  before,
  after,
  onOpenLightbox,
}: {
  label: string;
  before: TemplateSampleAsset;
  after: TemplateSampleAsset;
  onOpenLightbox: (media: TemplatePreviewMedia) => void;
}) {
  const [viewMode, setViewMode] = useState<'slider' | 'side-by-side'>('slider');
  const [splitPct, setSplitPct] = useState(50);
  const sliderId = useId();
  const { mediaUrl: beforeUrl } = useResolvedMediaPair(before.media.src, before.media.poster);
  const { mediaUrl: afterUrl } = useResolvedMediaPair(after.media.src, after.media.poster);
  const ratioClass = aspectModifierClass(after.media.aspect ?? before.media.aspect);

  return (
    <div className="tpl-sample-section" aria-label={label}>
      <div className="tpl-sample-section-head">
        <strong>
          <SlidersHorizontal size={12} aria-hidden="true" /> {label}
        </strong>
        <div className="tpl-compare-mode-toggle" role="group" aria-label="Kiểu so sánh Trước và Sau">
          <button
            type="button"
            className="tpl-var-preset-btn"
            aria-pressed={viewMode === 'slider'}
            onClick={() => setViewMode('slider')}
          >
            Trượt so sánh
          </button>
          <button
            type="button"
            className="tpl-var-preset-btn"
            aria-pressed={viewMode === 'side-by-side'}
            onClick={() => setViewMode('side-by-side')}
          >
            <Columns2 size={11} aria-hidden="true" /> Song song
          </button>
        </div>
      </div>

      {viewMode === 'slider' ? (
        <div className="tpl-ba-slider-wrap">
          <div className={`tpl-ba-stage${ratioClass}`}>
            {afterUrl && (
              <img
                src={afterUrl}
                alt={after.media.alt || after.label}
                className="tpl-ba-img is-after"
                decoding="async"
              />
            )}
            {beforeUrl && (
              <div
                className="tpl-ba-before-layer"
                style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
              >
                <img
                  src={beforeUrl}
                  alt={before.media.alt || before.label}
                  className="tpl-ba-img is-before"
                  decoding="async"
                />
              </div>
            )}
            <div className="tpl-ba-divider" style={{ left: `${splitPct}%` }} aria-hidden="true" />
            <span className="tpl-ba-tag is-before">
              {before.label}
              {before.resolution ? ` (${before.resolution})` : ''}
            </span>
            <span className="tpl-ba-tag is-after">
              {after.label}
              {after.resolution ? ` (${after.resolution})` : ''}
            </span>
          </div>
          <div className="tpl-ba-controls">
            <label htmlFor={sliderId} className="tpl-ba-slider-label">
              Vị trí chia ({splitPct}%)
            </label>
            <input
              id={sliderId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={splitPct}
              style={
                {
                  '--attr-min': 0,
                  '--attr-max': 100,
                  '--control-value': splitPct,
                } as React.CSSProperties
              }
              aria-label="Thanh trượt so sánh Trước và Sau"
              aria-valuetext={`${before.label} ${splitPct}%, ${after.label} ${100 - splitPct}%`}
              onChange={(e) => setSplitPct(Number(e.target.value))}
            />
            <div className="tpl-ba-zoom-links">
              <button
                type="button"
                className="tpl-var-preset-btn"
                onClick={() => onOpenLightbox(before.media)}
              >
                Xem {before.label}
              </button>
              <button
                type="button"
                className="tpl-var-preset-btn"
                onClick={() => onOpenLightbox(after.media)}
              >
                Xem {after.label}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="tpl-compare-grid is-2col">
          <SampleAssetTile asset={before} onOpenLightbox={onOpenLightbox} />
          <SampleAssetTile asset={after} onOpenLightbox={onOpenLightbox} />
        </div>
      )}
    </div>
  );
}

export function TemplateSampleShowcase({
  sample,
  onOpenLightbox,
}: {
  sample?: TemplateSamplePackage;
  onOpenLightbox: (media: TemplatePreviewMedia) => void;
}) {
  if (!sample) return null;

  const { metadata, referenceAssets, compare } = sample;
  const isVerifiedCredits = metadata.creditsUsed !== null && Number.isFinite(metadata.creditsUsed);
  const dateLabel = metadata.verifiedAt ? metadata.verifiedAt.slice(0, 10) : '';

  return (
    <div className="tpl-sample-showcase" aria-label="Thông tin mẫu thực tế">
      {/* Metadata chips */}
      <div className="tpl-sample-meta-strip" aria-label="Thông số chạy thực tế">
        {metadata.models.map((model) => (
          <span key={model} className="tpl-sample-meta-chip is-model" title={`Model: ${model}`}>
            {model}
          </span>
        ))}
        {metadata.durationSec !== null && metadata.durationSec > 0 && (
          <span className="tpl-sample-meta-chip">{metadata.durationSec}s</span>
        )}
        {metadata.aspectRatio && (
          <span className="tpl-sample-meta-chip">{metadata.aspectRatio}</span>
        )}
        {metadata.resolution && (
          <span className="tpl-sample-meta-chip">{metadata.resolution}</span>
        )}
        {isVerifiedCredits ? (
          <span
            className="tpl-sample-meta-chip is-verified"
            title={`Đã xác minh từ run ${metadata.runId} (số credit thực tế có thể khác theo gói tài khoản Flow)`}
          >
            <CheckCircle2 size={11} aria-hidden="true" /> {metadata.creditsUsed} credits · Verified
          </span>
        ) : (
          <span className="tpl-sample-meta-chip is-unverified" title="Chưa đo được số credits chính xác">
            Credits chưa xác minh
          </span>
        )}
        {dateLabel && (
          <span className="tpl-sample-meta-chip is-source" title={`Run ID: ${metadata.runId}`}>
            Live Run · {dateLabel}
          </span>
        )}
      </div>

      {/* Reference assets strip */}
      {referenceAssets.length > 0 && (
        <div className="tpl-sample-section" aria-label="Tài nguyên tham chiếu">
          <div className="tpl-sample-section-head">
            <strong>
              <Layers size={12} aria-hidden="true" /> Ảnh tham chiếu &amp; thành phần ({referenceAssets.length})
            </strong>
          </div>
          <div className="tpl-sample-refs-strip">
            {referenceAssets.map((asset, idx) => (
              <SampleAssetTile
                key={`${asset.role}-${asset.label}-${idx}`}
                asset={asset}
                compact
                onOpenLightbox={onOpenLightbox}
              />
            ))}
          </div>
        </div>
      )}

      {/* Specialized compare views */}
      {compare && compare.items.length > 0 && (
        compare.mode === 'before-after' &&
        compare.items.length >= 2 &&
        compare.items[0].media.kind === 'image' &&
        compare.items[1].media.kind === 'image' ? (
          <ImageBeforeAfterCompare
            key={`${compare.label}-${compare.items[0].media.src}-${compare.items[1].media.src}`}
            label={compare.label}
            before={compare.items[0]}
            after={compare.items[1]}
            onOpenLightbox={onOpenLightbox}
          />
        ) : (
          <div className="tpl-sample-section" aria-label={compare.label}>
            <div className="tpl-sample-section-head">
              <strong>
                <Columns2 size={12} aria-hidden="true" /> {compare.label}
              </strong>
            </div>
            <div
              className={`tpl-compare-grid ${compare.items.length === 2 ? 'is-2col' : 'is-multi'}`}
            >
              {compare.items.map((item, idx) => (
                <SampleAssetTile
                  key={`${item.role}-${item.label}-${idx}`}
                  asset={item}
                  onOpenLightbox={onOpenLightbox}
                />
              ))}
            </div>
          </div>
        )
      )}
    </div>
  );
}
