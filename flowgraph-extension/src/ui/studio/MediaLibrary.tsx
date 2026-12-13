import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCw,
  Image as ImageIcon,
  Play,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  MEDIA_ADD_TITLE,
  MEDIA_AUDIO_COMING_SOON,
  MEDIA_DROP_COPY,
  MEDIA_TAB_TITLE,
  PROJECT_UPLOAD_VIDEO_DISABLED,
  compactProjectLabel,
  filterSessionMedia,
  sessionMediaInspector,
  type ProjectUploadState,
  type RecentProjectUpload,
  type SessionMediaFilter,
} from './projectMediaUploadUi';
import { FLOWGRAPH_MEDIA_CLIP, FLOWGRAPH_MEDIA_DRAG } from './studioClipboard';
import { releaseVideoDecoder } from './media/videoPlaybackCoordinator';
import { SafeImage } from './media/SafeImage';
import { t as translate, useLanguage } from '../i18n';

const MEDIA_FILTER_EN: Record<'all' | 'IMAGE' | 'VIDEO', string> = {
  all: 'All',
  IMAGE: 'Images',
  VIDEO: 'Videos',
};

/**
 * Viewport-gated video thumbnail for MediaLibrary:
 * - Only mounts <video> while intersecting the visible grid viewport.
 * - Never triggers simultaneous currentTime seek storms across dozens of cards.
 * - Releases native media decoder buffers (removeAttribute('src') + load()) as soon as
 *   the card scrolls out of view or unmounts.
 */
const MediaLibraryVideoThumb = React.memo(function MediaLibraryVideoThumb({
  src,
  label,
}: {
  src: string;
  label: string;
}) {
  const hostRef = useRef<HTMLSpanElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [visible, setVisible] = useState<boolean>(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setVisible(entry.isIntersecting);
      },
      { rootMargin: '120px 0px', threshold: 0.01 },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const videoEl = videoRef.current;
    return () => {
      releaseVideoDecoder(videoEl);
    };
  }, [visible, src]);

  return (
    <span ref={hostRef} className="media-library-video-host" style={{ display: 'block', width: '100%', height: '100%' }}>
      {visible ? (
        <video
          key={src}
          ref={videoRef}
          src={src}
          width={160}
          height={100}
          preload="metadata"
          muted
          playsInline
          aria-label={label}
          {...({ loading: 'lazy' } as Record<string, unknown>)}
        />
      ) : (
        <span className="project-upload-thumb" aria-label={label}>
          <Play size={21} />
        </span>
      )}
    </span>
  );
});

export interface MediaLibraryProps {
  enabled: boolean;
  disabledReason?: string;
  state: ProjectUploadState;
  message?: string;
  fileName?: string;
  recent: RecentProjectUpload[];
  selectedId?: string;
  projectName?: string;
  projectId?: string;
  onSelect: (id: string) => void;
  onPickImageFile: (file: File) => void;
  onDropFiles: (files: File[]) => void;
  onAddToCanvas?: (item: RecentProjectUpload) => void;
  onClose?: () => void;
}

function MediaLibraryImpl({
  enabled,
  disabledReason,
  state,
  message,
  fileName,
  recent,
  selectedId,
  projectName,
  projectId,
  onSelect,
  onPickImageFile,
  onDropFiles,
  onAddToCanvas,
  onClose,
}: MediaLibraryProps) {
  const { t, isEnglish } = useLanguage();
  const imagePickerRef = useRef<HTMLInputElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SessionMediaFilter>('all');
  const [projectMedia, setProjectMedia] = useState<RecentProjectUpload[] | null>(null);
  const [listingState, setListingState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [listingError, setListingError] = useState('');
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(36);

  useEffect(() => {
    const id = String(projectId ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      setProjectMedia(null);
      setListingState('idle');
      return;
    }
    let alive = true;
    setProjectMedia(null);
    setListingError('');
    setListingState('loading');
    chrome.runtime.sendMessage({
      type: 'FLOWGRAPH_PROJECT_MEDIA_LIST',
      requestId: crypto.randomUUID(),
      payload: { projectId: id },
    }, (reply: {
      ok?: boolean;
      data?: { projectId: string; items: RecentProjectUpload[] };
      error?: { message?: string };
    } | undefined) => {
      // Always consume chrome.runtime.lastError even after unmount so Chrome
      // does not report "Unchecked runtime.lastError" on studio.html.
      const lastError = chrome.runtime.lastError;
      if (!alive) return;
      if (lastError || !reply?.ok || reply.data?.projectId !== id
        || !Array.isArray(reply.data.items)) {
        setListingState('error');
        setListingError(
          lastError?.message
            || reply?.error?.message
            || translate('Không thể đọc danh sách Google Flow.', 'Unable to read Google Flow media list.'),
        );
        return;
      }
      const items = reply.data.items.filter(item => item.projectId === id);
      setProjectMedia(items.map(item => item.mediaType === 'IMAGE' ? { ...item, previewUrl: undefined } : item));
      setListingState('ready');

      // Resolve each unique asset's authoritative type and signed image URL.
      // Never persist signed URLs or accept results from another project.
      void (async () => {
        const assets = items.filter(item => /^[0-9a-f-]{36}$/i.test(item.mediaId));
        type MediaUpdate = { key: string; mediaType: 'IMAGE' | 'VIDEO'; previewUrl?: string };
        for (let index = 0; index < assets.length && alive; index += 4) {
          const group = assets.slice(index, index + 4);
          const updates = await Promise.all(group.map(item => new Promise<MediaUpdate | null>(resolve => {
            chrome.runtime.sendMessage({
              type: 'FLOWGRAPH_MEDIA_STATUS',
              requestId: crypto.randomUUID(),
              payload: { projectId: id, mediaId: item.mediaId, mediaType: item.mediaType },
            }, (status: {
              ok?: boolean;
              data?: { media?: { projectId?: string; type?: string; previewUrl?: string } };
            } | undefined) => {
              const lastError = chrome.runtime.lastError;
              if (!alive || lastError || !status?.ok || status.data?.media?.projectId !== id) {
                resolve(null);
                return;
              }
              const media = status.data.media;
              if (media?.type !== 'IMAGE' && media?.type !== 'VIDEO') {
                resolve(null);
                return;
              }
              const result: MediaUpdate = { key: item.id, mediaType: media.type };
              try {
                const url = media.previewUrl || '';
                const parsed = new URL(url);
                if (parsed.protocol === 'https:') {
                  if (media.type === 'VIDEO') {
                    if (
                      parsed.origin === 'https://flow-content.google'
                      && /^\/video\/[0-9a-f._=-]+$/i.test(parsed.pathname)
                    ) {
                      result.previewUrl = url;
                    }
                  } else {
                    const host = parsed.hostname.toLowerCase();
                    const allowedImageHost =
                      (host === 'flow-content.google' && /^\/image\/[0-9a-f._=-]+$/i.test(parsed.pathname))
                      || (host === 'flow.google.com' && /^(?:\/u\/\d+)?\/asb\/.+/i.test(parsed.pathname))
                      || host.endsWith('.googleusercontent.com')
                      || host === 'storage.googleapis.com';
                    if (allowedImageHost) {
                      result.previewUrl = url;
                    }
                  }
                }
              } catch { /* Missing provider preview is not a type failure. */ }
              resolve(result);
            });
          })));
          if (!alive) return;
          const valid = new Map(updates.filter((entry): entry is MediaUpdate => Boolean(entry))
            .map(entry => [entry.key, entry]));
          if (valid.size) {
            setProjectMedia(current => current?.map(item => {
              const update = valid.get(item.id);
              return update ? { ...item, mediaType: update.mediaType, previewUrl: update.previewUrl } : item;
            }) ?? null);
          }
        }
      })();
    });
    return () => { alive = false; };
  }, [projectId, refreshIndex]);

  const projectLabel = compactProjectLabel(projectName, projectId);
  const allFlow = useMemo(() => {
    if (!projectMedia) return recent;
    const merged = new Map(projectMedia.map(item => [item.id, item]));
    for (const item of recent) {
      if (item.projectId !== projectId) continue;
      if (!merged.has(item.id)) merged.set(item.id, item);
    }
    return [...merged.values()];
  }, [projectMedia, recent, projectId]);
  const visibleFlow = useMemo(() => filterSessionMedia(allFlow, { query, kind }), [allFlow, query, kind]);
  const shownFlow = visibleFlow.slice(0, visibleLimit);
  const uploading = state === 'uploading' || state === 'validating';

  const startDragFlow = (event: React.DragEvent, item: RecentProjectUpload) => {
    setDraggingId(item.id);
    (window as unknown as Record<string, unknown>).__draggedLibraryMedia = item;
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(FLOWGRAPH_MEDIA_DRAG, JSON.stringify(item));
    event.dataTransfer.setData(FLOWGRAPH_MEDIA_CLIP, JSON.stringify({ type: FLOWGRAPH_MEDIA_CLIP, item }));
    event.dataTransfer.setData('text/plain', item.fileName || item.mediaId);
  };

  return (
    <aside className="node-library modern-sidebar media-library-sidebar">
      <div className="sidebar-modern-header">
        <div className="media-library-heading">
          <span className="sidebar-modern-title">{MEDIA_TAB_TITLE}</span>
          {projectLabel ? (
            <em className="media-library-project" title={projectLabel} style={{ fontVariantNumeric: 'tabular-nums' }}>
              {projectLabel}
            </em>
          ) : null}
        </div>
        {onClose ? (
          <button type="button" className="sidebar-close-btn" onClick={onClose} title={t('Thu gọn', 'Collapse')} aria-label={t('Thu gọn Kho Media', 'Collapse Media Library')}>
            <X size={15} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="media-library-search">
        <Search size={13} aria-hidden="true" />
        <input
          id="media-library-search-input"
          type="search"
          aria-label={t('Tìm kiếm trong kho media', 'Search media library')}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setVisibleLimit(36); }}
          placeholder={t('Tìm media dự án Flow...', 'Search Flow project media...')}
        />
      </div>

      <div className="media-library-filters" role="group" aria-label={t('Lọc loại media', 'Filter media type')}>
        {([
          ['all', 'Tất cả'],
          ['IMAGE', 'Ảnh'],
          ['VIDEO', 'Video'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={kind === id}
            className={`filter-pill-btn ${kind === id ? 'active' : ''}`}
            onClick={() => { setKind(id); setVisibleLimit(36); }}
          >
            {t(label, MEDIA_FILTER_EN[id])}
          </button>
        ))}
        <button
          type="button"
          className="filter-pill-btn is-disabled"
          disabled
          title={t(MEDIA_AUDIO_COMING_SOON, 'Audio coming soon')}
        >
          {isEnglish ? 'Audio' : <>Âm thanh</>}
        </button>
      </div>

      <div className="media-add-panel">
        <div className="media-add-title">{t(MEDIA_ADD_TITLE, 'Add media')}</div>
        <div
          className={`media-add-drop ${enabled ? '' : 'is-disabled'} ${uploading ? 'is-uploading' : ''}`}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = enabled && !uploading ? 'copy' : 'none'; }}
          onDrop={(e) => {
            e.preventDefault();
            if (!enabled || uploading) return;
            onDropFiles(Array.from(e.dataTransfer.files));
          }}
        >
          <Upload size={14} aria-hidden="true" />
          <span>{uploading ? t('Đang tải lên…', 'Uploading…') : t(MEDIA_DROP_COPY, 'Drop files here')}</span>
          {uploading ? <span className="media-add-progress" aria-hidden="true" /> : null}
        </div>
        <div className="media-add-actions">
          <button
            type="button"
            className="project-upload-btn"
            disabled={!enabled || uploading}
            onClick={() => imagePickerRef.current?.click()}
          >
            {t('Ảnh', 'Image')}
          </button>
          {isEnglish ? (
            <button type="button" className="project-upload-btn is-disabled" disabled title="Video upload is not runtime-verified yet">
              Video
            </button>
          ) : (
            <button type="button" className="project-upload-btn is-disabled" disabled title={PROJECT_UPLOAD_VIDEO_DISABLED}>
              Video
            </button>
          )}
        </div>
        <div className="media-add-notes">
          <span>{t(PROJECT_UPLOAD_VIDEO_DISABLED, 'Video upload is not runtime-verified yet')}</span>
        </div>
        <input
          ref={imagePickerRef}
          type="file"
          accept="image/png,image/jpeg"
          className="upload-file-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onPickImageFile(file);
          }}
        />
        {!enabled ? <div className="project-upload-hint">{disabledReason}</div> : null}
        {state !== 'idle' && !uploading ? (
          <div className={`project-upload-status is-${state}`} style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {fileName ? (
              <span
                title={fileName}
                style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}
              >
                {fileName}
              </span>
            ) : null}
            <span style={{ overflowWrap: 'anywhere' }}>{message}</span>
          </div>
        ) : null}
      </div>

      <div className="media-library-section-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{t('MEDIA DỰ ÁN ({count})', 'PROJECT MEDIA ({count})', { count: visibleFlow.length })}</span>
        <button
          type="button"
          className="fg-btn"
          title={t('Đồng bộ danh sách ảnh và video từ Google Flow', 'Sync images and videos from Google Flow')}
          aria-label={t('Làm mới media dự án', 'Refresh project media')}
          onClick={() => { setVisibleLimit(36); setRefreshIndex(i => i + 1); }}
          disabled={listingState === 'loading'}
          style={{ minWidth: 28, minHeight: 28, padding: '4px 6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <RefreshCw size={13} className={listingState === 'loading' ? 'spin' : undefined} aria-hidden="true" />
        </button>
      </div>
      {listingState === 'loading' ? (
        <div className="project-upload-hint" role="status" style={{ padding: '0 12px 6px' }}>{t('Đang tải ảnh và video của dự án Google Flow…', 'Loading Google Flow project images and videos…')}</div>
      ) : null}
      {listingState === 'error' ? (
        <div className="project-upload-hint" role="alert" style={{ padding: '0 12px 6px', overflowWrap: 'anywhere' }}>
          {isEnglish
            ? `Unable to sync all media: ${listingError}. Showing recorded media.`
            : `Không thể đồng bộ toàn bộ media: ${listingError}. Đang hiển thị media đã ghi nhận.`}
        </div>
      ) : null}
      <div
        className="media-library-grid nowheel nopan"
        onWheelCapture={(event) => {
          event.stopPropagation();
        }}
      >
        {visibleFlow.length === 0 ? (
          listingState === 'loading' ? null : <div className="media-library-empty">
            <strong>{listingState === 'error' ? t('Chưa có media đã đồng bộ', 'No synced media yet') : t('Dự án chưa có media', 'No project media yet')}</strong>
            <span>{listingState === 'error' ? t('Nhấn Làm mới để thử tải lại.', 'Click Refresh to try loading again.') : t('Ảnh và video trong Google Flow sẽ xuất hiện tại đây.', 'Images and videos from Google Flow will appear here.')}</span>
          </div>
        ) : shownFlow.map((item) => {
          const label = item.fileName || sessionMediaInspector(item).fileName;
          return (
            <button
              key={item.id}
              type="button"
              className={`media-library-card ${selectedId === item.id ? 'is-selected' : ''} ${draggingId === item.id ? 'is-dragging' : ''}`}
              data-media-id={item.mediaId}
              draggable={/^[0-9a-f-]{36}$/i.test(item.mediaId)}
              onClick={() => onSelect(item.id)}
              onDoubleClick={() => { if (/^[0-9a-f-]{36}$/i.test(item.mediaId)) onAddToCanvas?.(item); }}
              onDragStart={(event) => {
                if (!/^[0-9a-f-]{36}$/i.test(item.mediaId)) { event.preventDefault(); return; }
                startDragFlow(event, item);
              }}
              onDragEnd={() => {
                setDraggingId(null);
                (window as unknown as Record<string, unknown>).__draggedLibraryMedia = null;
              }}
              title={/^[0-9a-f-]{36}$/i.test(item.mediaId)
                ? t('Kéo ra canvas · Nhấp đúp để tạo node', 'Drag to canvas · Double-click to create node')
                : t('Phiên bản upscale của Flow — chưa hỗ trợ nối trực tiếp vào node', 'Flow upscaled variant — direct node linking is not supported yet')}
            >
              <span className="media-library-thumb">
                {item.mediaType === 'IMAGE' && (item.previewUrl || /^[0-9a-f-]{36}$/i.test(item.mediaId)) ? (
                  <SafeImage
                    src={item.previewUrl || ''}
                    mediaId={item.mediaId}
                    projectId={item.projectId}
                    alt={label}
                  />
                ) : item.previewUrl && item.mediaType === 'VIDEO' ? (
                  <MediaLibraryVideoThumb src={item.previewUrl} label={label} />
                ) : (
                  <span className="project-upload-thumb" aria-label={t('Chưa có hình xem trước', 'No preview available')}>
                    {item.mediaType === 'VIDEO' ? <Play size={21} aria-hidden="true" /> : <ImageIcon size={21} aria-hidden="true" />}
                  </span>
                )}
                {item.mediaType === 'VIDEO' ? (
                  <Play size={12} className="media-library-play" aria-hidden="true" />
                ) : (
                  <ImageIcon size={11} className="media-library-type-icon" aria-hidden="true" />
                )}
              </span>
              <span className="media-library-card-meta" style={{ fontVariantNumeric: 'tabular-nums' }}>
                <strong>{item.mediaType === 'VIDEO' ? 'Video' : t('Ảnh', 'Image')}</strong>
                <em title={label}>{label}</em>
              </span>
            </button>
          );
        })}
      </div>

      {visibleFlow.length > shownFlow.length ? (
        <button
          type="button"
          className="project-upload-btn"
          style={{ flex: '0 0 auto', margin: '0 10px 8px', minHeight: 32, fontVariantNumeric: 'tabular-nums' }}
          onClick={() => setVisibleLimit(n => n + 36)}
        >
          {t('Hiển thị thêm ({shown}/{total})', 'Show more ({shown}/{total})', { shown: shownFlow.length, total: visibleFlow.length })}
        </button>
      ) : null}
      {listingState === 'ready' ? (
        <div className="media-storage-footer" style={{ fontVariantNumeric: 'tabular-nums' }}>
          <span style={{ minWidth: 0 }}>
            {t('{images} ảnh · {videos} video', '{images} images · {videos} videos', {
              images: allFlow.filter(item => item.mediaType === 'IMAGE').length,
              videos: allFlow.filter(item => item.mediaType === 'VIDEO').length,
            })}
          </span>
          <span style={{ flexShrink: 0 }}>{allFlow.length} media</span>
        </div>
      ) : null}
    </aside>
  );
}

export const MediaLibrary = React.memo(MediaLibraryImpl);
