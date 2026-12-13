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
import { useLanguage } from '../i18n';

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
      void loadResolvedPreviewUrl(src)
        .then((url) => {
          if (active) setResolvedSrc({ key: src, url });
        })
        .catch(() => {
          if (active) setResolvedSrc({ key: src, url: '' });
        });
    } else {
      queueMicrotask(() => {
        if (active) setResolvedSrc((prev) => (prev ? null : prev));
      });
    }
    if (poster && poster.startsWith('idb:')) {
      void loadResolvedPreviewUrl(poster)
        .then((url) => {
          if (active) setResolvedPoster({ key: poster, url });
        })
        .catch(() => {
          if (active) setResolvedPoster({ key: poster, url: '' });
        });
    } else {
      queueMicrotask(() => {
        if (active) setResolvedPoster((prev) => (prev ? null : prev));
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
  const { t } = useLanguage();
  const { mediaUrl, posterUrl, loading } = useResolvedMediaPair(preview.src, preview.poster);
  const mediaPairKey = `${preview.src ?? ''}\0${preview.poster ?? ''}`;
  const [failedState, setFailedState] = useState<{ pairKey: string; urls: Record<string, true> }>({
    pairKey: mediaPairKey,
    urls: {},
  });
  const failedUrls = failedState.pairKey === mediaPairKey ? failedState.urls : {};
  const markFailed = React.useCallback((url: string) => {
    if (!url) return;
    setFailedState((prev) => {
      const base = prev.pairKey === mediaPairKey ? prev.urls : {};
      return base[url] ? prev : { pairKey: mediaPairKey, urls: { ...base, [url]: true } };
    });
  }, [mediaPairKey]);
  const reducedMotion = React.useMemo(() => prefersReducedMotion(), []);
  const dims = aspectDimensions(preview.aspect);
  const ratioClass = aspectModifierClass(preview.aspect);
  const effectiveMediaUrl = mediaUrl && !failedUrls[mediaUrl] ? mediaUrl : '';
  const effectivePosterUrl = posterUrl && !failedUrls[posterUrl] ? posterUrl : '';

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
            onError={() => markFailed(thumbImg)}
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
            onError={() => markFailed(effectiveMediaUrl)}
          />
        ) : loading ? (
          <div className="tpl-media-empty-state is-loading" aria-busy="true">
            <ImageIcon size={22} opacity={0.45} aria-hidden="true" />
            <span>{t('Đang tải mẫu...', 'Loading sample...')}</span>
          </div>
        ) : (
          <div className="tpl-media-empty-state">
            <ImageIcon size={24} opacity={0.55} aria-hidden="true" />
            <span>{t('Chưa có mẫu thực tế', 'No live sample yet')}</span>
          </div>
        )}
        {hasVisual && (
          <span className={`tpl-media-pill is-${preview.kind}`}>
            {isVideo ? (
              <>
                <Play size={10} aria-hidden="true" /> {t('VIDEO MẪU', 'SAMPLE VIDEO')}
              </>
            ) : (
              <>
                <ImageIcon size={10} aria-hidden="true" /> {t('ẢNH MẪU', 'SAMPLE IMAGE')}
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
              onError={() => markFailed(effectiveMediaUrl)}
            />
          ) : (
            <div className="tpl-media-empty-state is-inspector">
              <ImageIcon size={28} opacity={0.55} aria-hidden="true" />
              <span>
                {loading
                  ? t('Đang tải video mẫu...', 'Loading sample video...')
                  : t('Không thể hiển thị video mẫu này.', 'Unable to display this sample video.')}
              </span>
            </div>
          )
        ) : effectiveMediaUrl ? (
          <img
            src={effectiveMediaUrl}
            alt={preview.alt}
            decoding="async"
            onError={() => markFailed(effectiveMediaUrl)}
          />
        ) : (
          <div className="tpl-media-empty-state is-inspector">
            <ImageIcon size={28} opacity={0.55} aria-hidden="true" />
            <span>
              {loading
                ? t('Đang tải ảnh mẫu...', 'Loading sample image...')
                : t('Không thể hiển thị ảnh mẫu này.', 'Unable to display this sample image.')}
            </span>
          </div>
        )}
      </div>
    );
  }

  const hasInspectorVisual = Boolean(effectiveMediaUrl || effectivePosterUrl);
  const emptyCopy = loading
    ? t('Đang tải media mẫu...', 'Loading sample media...')
    : (honestEmptyMessage ??
      t(
        'Chưa có mẫu thực tế — nhấn "Sửa" để tải ảnh hoặc video mẫu riêng',
        'No live sample yet — click "Edit" to upload your own sample image or video',
      ));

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
            onError={() => markFailed(effectiveMediaUrl)}
          />
        ) : effectivePosterUrl ? (
          <img
            src={effectivePosterUrl}
            alt={preview.alt}
            decoding="async"
            onError={() => markFailed(effectivePosterUrl)}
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
          onError={() => markFailed(effectiveMediaUrl)}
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
                <Play size={10} aria-hidden="true" /> {t('VIDEO MẪU', 'SAMPLE VIDEO')}
              </>
            ) : (
              <>
                <ImageIcon size={10} aria-hidden="true" /> {t('ẢNH MẪU', 'SAMPLE IMAGE')}
              </>
            )}
          </span>
          {onOpenLightbox && (
            <button type="button" className="tpl-media-zoom-btn" onClick={onOpenLightbox}>
              <Maximize2 size={12} aria-hidden="true" /> {t('Phóng to', 'Zoom in')}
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
  const { t } = useLanguage();
  const { mediaUrl, posterUrl, loading } = useResolvedMediaPair(asset.media.src, asset.media.poster);
  const assetPairKey = `${asset.media.src ?? ''}\0${asset.media.poster ?? ''}`;
  const [failedState, setFailedState] = useState<{ pairKey: string; urls: Record<string, true> }>({
    pairKey: assetPairKey,
    urls: {},
  });
  const failedUrls = failedState.pairKey === assetPairKey ? failedState.urls : {};
  const markFailed = React.useCallback((url: string) => {
    if (!url) return;
    setFailedState((prev) => {
      const base = prev.pairKey === assetPairKey ? prev.urls : {};
      return base[url] ? prev : { pairKey: assetPairKey, urls: { ...base, [url]: true } };
    });
  }, [assetPairKey]);
  const dims = aspectDimensions(asset.media.aspect);
  const ratioClass = aspectModifierClass(asset.media.aspect);
  const effMediaUrl = mediaUrl && !failedUrls[mediaUrl] ? mediaUrl : '';
  const effPosterUrl = posterUrl && !failedUrls[posterUrl] ? posterUrl : '';
  const thumbImg = asset.media.kind === 'video' ? effPosterUrl : effMediaUrl;
  const subParts = [
    asset.resolution,
    asset.durationSec !== undefined && asset.durationSec !== null ? `${asset.durationSec}s` : null,
  ].filter(Boolean);

  return (
    <div className={`tpl-sample-asset-card${compact ? ' is-compact' : ''}`}>
      <div className={`tpl-sample-asset-media${ratioClass}`}>
        {asset.media.kind === 'video' && !compact ? (
          effMediaUrl ? (
            <ManagedPreviewVideo
              controls
              muted
              playsInline
              preload="metadata"
              width={dims.width}
              height={dims.height}
              poster={effPosterUrl || undefined}
              src={effMediaUrl}
              aria-label={asset.media.alt || asset.label}
              onError={() => markFailed(effMediaUrl)}
            />
          ) : thumbImg ? (
            <img
              src={thumbImg}
              alt={asset.media.alt || asset.label}
              loading="lazy"
              decoding="async"
              onError={() => markFailed(thumbImg)}
            />
          ) : (
            <div className="tpl-media-empty-state">
              <ImageIcon size={20} opacity={0.5} aria-hidden="true" />
              <span>{loading ? t('Đang tải...', 'Loading...') : t('Lỗi media', 'Media error')}</span>
            </div>
          )
        ) : thumbImg ? (
          <img
            src={thumbImg}
            alt={asset.media.alt || asset.label}
            loading="lazy"
            decoding="async"
            onError={() => markFailed(thumbImg)}
          />
        ) : effMediaUrl ? (
          <ManagedPreviewVideo
            muted
            playsInline
            preload="metadata"
            width={dims.width}
            height={dims.height}
            src={effMediaUrl}
            aria-label={asset.media.alt || asset.label}
            onError={() => markFailed(effMediaUrl)}
          />
        ) : (
          <div className="tpl-media-empty-state">
            <ImageIcon size={20} opacity={0.5} aria-hidden="true" />
            <span>{loading ? t('Đang tải...', 'Loading...') : t('Lỗi media', 'Media error')}</span>
          </div>
        )}
        <button
          type="button"
          className="tpl-sample-asset-zoom"
          onClick={() => onOpenLightbox(asset.media)}
          aria-label={t('Phóng to {label}', 'Zoom in on {label}', { label: asset.label })}
          title={t('Phóng to {label}', 'Zoom in on {label}', { label: asset.label })}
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
  const { t } = useLanguage();
  const [viewMode, setViewMode] = useState<'slider' | 'side-by-side'>('slider');
  const [splitPct, setSplitPct] = useState(50);
  const sliderId = useId();
  const { mediaUrl: beforeUrl } = useResolvedMediaPair(before.media.src, before.media.poster);
  const { mediaUrl: afterUrl } = useResolvedMediaPair(after.media.src, after.media.poster);
  const [failedUrls, setFailedUrls] = useState<Record<string, true>>({});
  const effBeforeUrl = beforeUrl && !failedUrls[beforeUrl] ? beforeUrl : '';
  const effAfterUrl = afterUrl && !failedUrls[afterUrl] ? afterUrl : '';
  const markFailed = (url: string) => {
    if (!url) return;
    setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };
  const ratioClass = aspectModifierClass(after.media.aspect ?? before.media.aspect);

  return (
    <div className="tpl-sample-section" aria-label={label}>
      <div className="tpl-sample-section-head">
        <strong>
          <SlidersHorizontal size={12} aria-hidden="true" /> {label}
        </strong>
        <div
          className="tpl-compare-mode-toggle"
          role="group"
          aria-label={t('Kiểu so sánh Trước và Sau', 'Before and After comparison mode')}
        >
          <button
            type="button"
            className="tpl-var-preset-btn"
            aria-pressed={viewMode === 'slider'}
            onClick={() => setViewMode('slider')}
          >
            {t('Trượt so sánh', 'Slider compare')}
          </button>
          <button
            type="button"
            className="tpl-var-preset-btn"
            aria-pressed={viewMode === 'side-by-side'}
            onClick={() => setViewMode('side-by-side')}
          >
            <Columns2 size={11} aria-hidden="true" /> {t('Song song', 'Side by side')}
          </button>
        </div>
      </div>

      {viewMode === 'slider' ? (
        <div className="tpl-ba-slider-wrap">
          <div className={`tpl-ba-stage${ratioClass}`}>
            {effAfterUrl ? (
              <img
                src={effAfterUrl}
                alt={after.media.alt || after.label}
                className="tpl-ba-img is-after"
                decoding="async"
                onError={() => markFailed(effAfterUrl)}
              />
            ) : (
              <div className="tpl-media-empty-state">
                <ImageIcon size={20} opacity={0.5} aria-hidden="true" />
                <span>{t('Không tải được ảnh đối chiếu', 'Unable to load comparison image')}</span>
              </div>
            )}
            {effBeforeUrl && (
              <div
                className="tpl-ba-before-layer"
                style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
              >
                <img
                  src={effBeforeUrl}
                  alt={before.media.alt || before.label}
                  className="tpl-ba-img is-before"
                  decoding="async"
                  onError={() => markFailed(effBeforeUrl)}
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
              {t('Vị trí chia ({pct}%)', 'Split position ({pct}%)', { pct: splitPct })}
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
              aria-label={t('Thanh trượt so sánh Trước và Sau', 'Before and After comparison slider')}
              aria-valuetext={`${before.label} ${splitPct}%, ${after.label} ${100 - splitPct}%`}
              onChange={(e) => setSplitPct(Number(e.target.value))}
            />
            <div className="tpl-ba-zoom-links">
              <button
                type="button"
                className="tpl-var-preset-btn"
                onClick={() => onOpenLightbox(before.media)}
              >
                {t('Xem {label}', 'View {label}', { label: before.label })}
              </button>
              <button
                type="button"
                className="tpl-var-preset-btn"
                onClick={() => onOpenLightbox(after.media)}
              >
                {t('Xem {label}', 'View {label}', { label: after.label })}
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
  const { t } = useLanguage();
  if (!sample) return null;

  const { metadata, referenceAssets, compare } = sample;
  const isVerifiedCredits = metadata.creditsUsed !== null && Number.isFinite(metadata.creditsUsed);
  const dateLabel = metadata.verifiedAt ? metadata.verifiedAt.slice(0, 10) : '';

  return (
    <div className="tpl-sample-showcase" aria-label={t('Thông tin mẫu thực tế', 'Live sample details')}>
      {/* Metadata chips */}
      <div className="tpl-sample-meta-strip" aria-label={t('Thông số chạy thực tế', 'Live run parameters')}>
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
            title={t(
              'Đã xác minh từ run {runId} (số credit thực tế có thể khác theo gói tài khoản Flow)',
              'Verified from run {runId} (actual credits may vary by Google Flow account tier)',
              { runId: metadata.runId },
            )}
          >
            <CheckCircle2 size={11} aria-hidden="true" /> {metadata.creditsUsed} credits · Verified
          </span>
        ) : (
          <span
            className="tpl-sample-meta-chip is-unverified"
            title={t('Chưa đo được số credits chính xác', 'Exact credit usage has not been measured yet')}
          >
            {t('Credits chưa xác minh', 'Credits unverified')}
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
        <div className="tpl-sample-section" aria-label={t('Tài nguyên tham chiếu', 'Reference assets')}>
          <div className="tpl-sample-section-head">
            <strong>
              <Layers size={12} aria-hidden="true" />{' '}
              {t('Ảnh tham chiếu & thành phần ({count})', 'Reference images & components ({count})', {
                count: referenceAssets.length,
              })}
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
