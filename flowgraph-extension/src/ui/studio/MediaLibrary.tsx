import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Music,
  Play,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  MEDIA_ADD_TITLE,
  MEDIA_AUDIO_COMING_SOON,
  MEDIA_DROP_COPY,
  MEDIA_EMPTY_HINT,
  MEDIA_EMPTY_TITLE,
  MEDIA_SESSION_LABEL,
  MEDIA_TAB_TITLE,
  PROJECT_UPLOAD_VIDEO_DISABLED,
  compactProjectLabel,
  filterSessionMedia,
  sessionMediaInspector,
  type ProjectUploadState,
  type RecentProjectUpload,
  type SessionMediaFilter,
} from './projectMediaUploadUi';
import {
  addFileToLocalLibrary,
  formatBytes,
  loadLocalMediaList,
  removeFileFromLocalLibrary,
  resolveLocalMediaUrl,
  type LocalMediaItem,
} from './localMediaStore';
import { FLOWGRAPH_MEDIA_CLIP, FLOWGRAPH_MEDIA_DRAG } from './studioClipboard';
import { ConfirmDialog, type ConfirmDialogSpec } from './ConfirmDialog';

export function MediaLibrary({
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
}: {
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
}) {
  const [sourceTab, setSourceTab] = useState<'local' | 'flow'>('local');
  const [localList, setLocalList] = useState<LocalMediaItem[]>([]);
  const [localUploading, setLocalUploading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const localFileInputRef = useRef<HTMLInputElement>(null);
  const imagePickerRef = useRef<HTMLInputElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SessionMediaFilter>('all');
  const [confirmSpec, setConfirmSpec] = useState<ConfirmDialogSpec | null>(null);

  const projectLabel = compactProjectLabel(projectName, projectId);
  const visibleFlow = useMemo(() => filterSessionMedia(recent, { query, kind }), [recent, query, kind]);
  const selectedFlow = recent.find((item) => item.id === selectedId);
  const inspectorFlow = selectedFlow ? sessionMediaInspector(selectedFlow) : null;
  const uploading = state === 'uploading' || state === 'validating';

  // Tải danh sách media cục bộ khi mở hoặc đổi tab
  useEffect(() => {
    setLocalList(loadLocalMediaList());
  }, []);

  const visibleLocal = useMemo(() => {
    return localList.filter((item) => {
      if (kind !== 'all' && item.type !== kind) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return item.name.toLowerCase().includes(q) || item.id.toLowerCase().includes(q);
      }
      return true;
    });
  }, [localList, query, kind]);

  const selectedLocal = localList.find((item) => item.id === selectedId);

  // Tổng dung lượng đã lưu trữ cục bộ
  const totalLocalSize = useMemo(() => {
    return localList.reduce((acc, cur) => acc + (cur.size || 0), 0);
  }, [localList]);

  // Xử lý nạp file cục bộ không qua Google
  const handleLocalFiles = async (files: File[]) => {
    if (!files || files.length === 0) return;
    setLocalUploading(true);
    try {
      for (const file of files) {
        await addFileToLocalLibrary(file);
      }
      setLocalList(loadLocalMediaList());
    } catch (err) {
      console.error('Lỗi lưu file vào kho cục bộ:', err);
    } finally {
      setLocalUploading(false);
    }
  };

  const startDragFlow = (event: React.DragEvent, item: RecentProjectUpload) => {
    setDraggingId(item.id);
    (window as any).__draggedLibraryMedia = item;
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(FLOWGRAPH_MEDIA_DRAG, JSON.stringify(item));
    event.dataTransfer.setData(FLOWGRAPH_MEDIA_CLIP, JSON.stringify({ type: FLOWGRAPH_MEDIA_CLIP, item }));
    event.dataTransfer.setData('text/plain', item.fileName || item.mediaId);
  };

  const startDragLocal = (event: React.DragEvent, item: LocalMediaItem) => {
    setDraggingId(item.id);
    const clipItem: RecentProjectUpload = {
      id: item.id,
      mediaId: item.id,
      mediaType: item.type === 'AUDIO' ? 'IMAGE' : item.type,
      projectId: 'local',
      fileName: item.name,
      previewUrl: item.previewUrl,
    };
    (window as any).__draggedLibraryMedia = clipItem;
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(FLOWGRAPH_MEDIA_DRAG, JSON.stringify(clipItem));
    event.dataTransfer.setData(FLOWGRAPH_MEDIA_CLIP, JSON.stringify({ type: FLOWGRAPH_MEDIA_CLIP, item: clipItem }));
    event.dataTransfer.setData('text/plain', item.name || item.id);
  };

  const handleAddLocalToCanvas = (item: LocalMediaItem) => {
    if (!onAddToCanvas) return;
    const clipItem: RecentProjectUpload = {
      id: item.id,
      mediaId: item.id,
      mediaType: item.type === 'AUDIO' ? 'IMAGE' : item.type,
      projectId: 'local',
      fileName: item.name,
      previewUrl: item.previewUrl,
    };
    onAddToCanvas(clipItem);
  };

  const handleDownloadLocal = async (item: LocalMediaItem) => {
    const url = await resolveLocalMediaUrl(item.id);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = item.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleCopyId = (id: string) => {
    void navigator.clipboard?.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleDeleteLocal = (id: string) => {
    const target = localList.find((entry) => entry.id === id);
    setConfirmSpec({
      title: 'Xóa tệp khỏi kho cục bộ?',
      description: target
        ? `Tệp “${target.name}” sẽ bị xóa khỏi kho media cục bộ trong trình duyệt.`
        : 'Tệp này sẽ bị xóa khỏi kho media cục bộ trong trình duyệt.',
      metaChips: target ? [target.type, formatBytes(target.size || 0)] : undefined,
      hint: 'Hành động này không thể hoàn tác. File gốc trên ổ đĩa máy tính không bị ảnh hưởng.',
      confirmLabel: 'Xóa tệp',
      cancelLabel: 'Giữ lại',
      tone: 'danger',
      onConfirm: async () => {
        await removeFileFromLocalLibrary(id);
        setLocalList(loadLocalMediaList());
        if (selectedId === id) onSelect('');
      },
    });
  };

  return (
    <aside className="node-library modern-sidebar media-library-sidebar">
      <div className="sidebar-modern-header">
        <div className="media-library-heading">
          <span className="sidebar-modern-title">{MEDIA_TAB_TITLE}</span>
          {sourceTab === 'flow' && projectLabel ? <em className="media-library-project">{projectLabel}</em> : null}
        </div>
        {onClose ? (
          <button className="sidebar-close-btn" onClick={onClose} title="Thu gọn" aria-label="Thu gọn Media Library">
            <X size={15} />
          </button>
        ) : null}
      </div>

      {/* Điều hướng 2 nguồn: Kho Cục Bộ (Độc lập 100%) vs Dự án Google Flow */}
      <div className="media-source-nav">
        <button
          type="button"
          className={`media-source-btn ${sourceTab === 'local' ? 'active' : ''}`}
          onClick={() => setSourceTab('local')}
          title="Kho lưu trữ riêng trên máy tính (Không phụ thuộc Google)"
        >
          <HardDrive size={12} />
          <span>Kho Cục Bộ</span>
        </button>
        <button
          type="button"
          className={`media-source-btn ${sourceTab === 'flow' ? 'active' : ''}`}
          onClick={() => setSourceTab('flow')}
          title="Media tải lên dự án Google Flow"
        >
          <FolderOpen size={12} />
          <span>Dự Án Flow</span>
        </button>
      </div>

      <div className="media-library-search">
        <Search size={13} />
        <input
          id="media-library-search-input"
          type="search"
          aria-label="Tìm kiếm trong kho media"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={sourceTab === 'local' ? 'Tìm trong kho cục bộ...' : 'Tìm media dự án Flow...'}
        />
      </div>

      <div className="media-library-filters">
        {([
          ['all', 'Tất cả'],
          ['IMAGE', 'Ảnh'],
          ['VIDEO', 'Video'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`filter-pill-btn ${kind === id ? 'active' : ''}`}
            onClick={() => setKind(id)}
          >
            {label}
          </button>
        ))}
        {sourceTab === 'local' ? (
          <button
            type="button"
            className={`filter-pill-btn ${kind === 'AUDIO' ? 'active' : ''}`}
            onClick={() => setKind('AUDIO')}
          >
            Âm thanh
          </button>
        ) : (
          <button
            type="button"
            className="filter-pill-btn is-disabled"
            disabled
            title={MEDIA_AUDIO_COMING_SOON}
          >
            Âm thanh
          </button>
        )}
      </div>

      {/* ──────────────── TAB 1: KHO CỤC BỘ (100% ĐỘC LẬP GOOGLE) ──────────────── */}
      {sourceTab === 'local' ? (
        <>
          <div className="media-add-panel">
            <div className="media-add-title">{MEDIA_ADD_TITLE} (CỤC BỘ)</div>
            <div
              className={`media-add-drop ${localUploading ? 'is-uploading' : ''}`}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
              onDrop={(e) => {
                e.preventDefault();
                if (localUploading) return;
                void handleLocalFiles(Array.from(e.dataTransfer.files));
              }}
            >
              <Upload size={14} className="media-drop-icon" />
              <span>{localUploading ? 'Đang lưu vào máy…' : MEDIA_DROP_COPY}</span>
              {localUploading ? <span className="media-add-progress" aria-hidden="true" /> : null}
            </div>
            <div className="media-add-actions">
              <button
                type="button"
                className="project-upload-btn"
                disabled={localUploading}
                onClick={() => localFileInputRef.current?.click()}
              >
                Chọn tệp từ máy
              </button>
            </div>
            <input
              ref={localFileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*"
              className="upload-file-input"
              onChange={(e) => {
                const files = e.target.files;
                if (files && files.length > 0) {
                  void handleLocalFiles(Array.from(files));
                }
                e.target.value = '';
              }}
            />
          </div>

          <div className="media-library-section-label">Tệp cục bộ ({visibleLocal.length})</div>
          <div className="media-library-grid">
            {visibleLocal.length === 0 ? (
              <div className="media-library-empty">
                <strong>{MEDIA_EMPTY_TITLE}</strong>
                <span>{MEDIA_EMPTY_HINT}</span>
              </div>
            ) : (
              visibleLocal.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`media-library-card ${selectedId === item.id ? 'is-selected' : ''} ${draggingId === item.id ? 'is-dragging' : ''}`}
                  draggable
                  onClick={() => onSelect(item.id)}
                  onDoubleClick={() => handleAddLocalToCanvas(item)}
                  onDragStart={(event) => startDragLocal(event, item)}
                  onDragEnd={() => {
                    setDraggingId(null);
                    (window as any).__draggedLibraryMedia = null;
                  }}
                  title="Kéo ra canvas để tạo node · Double-click để thêm"
                >
                  <span className="media-library-thumb">
                    {item.previewUrl ? (
                      <img src={item.previewUrl} alt="" />
                    ) : item.type === 'VIDEO' ? (
                      <span className="project-upload-thumb">
                        <Play size={18} style={{ opacity: 0.7 }} />
                      </span>
                    ) : item.type === 'AUDIO' ? (
                      <span className="project-upload-thumb">
                        <Music size={18} style={{ opacity: 0.7 }} />
                      </span>
                    ) : (
                      <span className="project-upload-thumb" />
                    )}
                    {item.type === 'VIDEO' ? (
                      <Play size={12} className="media-library-play" />
                    ) : item.type === 'AUDIO' ? (
                      <Music size={12} className="media-library-type-icon" />
                    ) : (
                      <ImageIcon size={11} className="media-library-type-icon" />
                    )}
                  </span>
                  <span className="media-library-card-meta">
                    <strong>{item.type} · {formatBytes(item.size)}</strong>
                    <em>{item.name}</em>
                  </span>
                </button>
              ))
            )}
          </div>

          {selectedLocal ? (
            <div className="media-library-inspector">
              <div><span>Tên</span><strong>{selectedLocal.name}</strong></div>
              <div><span>Loại</span><strong>{selectedLocal.type} ({selectedLocal.mimeType})</strong></div>
              <div><span>Dung lượng</span><strong>{formatBytes(selectedLocal.size)}</strong></div>
              <div><span>Mã ID</span><strong title={selectedLocal.id}>{selectedLocal.id.slice(0, 16)}…</strong></div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="project-upload-btn"
                  onClick={() => handleAddLocalToCanvas(selectedLocal)}
                  title="Đưa node lên canvas"
                >
                  Thêm vào Canvas
                </button>
                <button
                  type="button"
                  className="fg-btn"
                  onClick={() => handleDownloadLocal(selectedLocal)}
                  title="Tải về máy tính"
                >
                  <Download size={12} />
                </button>
                <button
                  type="button"
                  className="fg-btn"
                  onClick={() => handleCopyId(selectedLocal.id)}
                  title="Sao chép ID"
                >
                  {copiedId === selectedLocal.id ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
                </button>
                <button
                  type="button"
                  className="fg-btn fg-btn-danger"
                  onClick={() => void handleDeleteLocal(selectedLocal.id)}
                  title="Xóa khỏi máy"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ) : null}

          <div className="media-storage-footer">
            <span>Tổng: {localList.length} tệp</span>
            <span>{formatBytes(totalLocalSize)}</span>
          </div>
        </>
      ) : (
        /* ──────────────── TAB 2: DỰ ÁN GOOGLE FLOW (LEGACY RECENT) ──────────────── */
        <>
          <div className="media-add-panel">
            <div className="media-add-title">{MEDIA_ADD_TITLE}</div>
            <div
              className={`media-add-drop ${enabled ? '' : 'is-disabled'} ${uploading ? 'is-uploading' : ''}`}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = enabled && !uploading ? 'copy' : 'none'; }}
              onDrop={(e) => {
                e.preventDefault();
                if (!enabled || uploading) return;
                onDropFiles(Array.from(e.dataTransfer.files));
              }}
            >
              <Upload size={14} />
              <span>{uploading ? 'Uploading…' : MEDIA_DROP_COPY}</span>
              {uploading ? <span className="media-add-progress" aria-hidden="true" /> : null}
            </div>
            <div className="media-add-actions">
              <button
                type="button"
                className="project-upload-btn"
                disabled={!enabled || uploading}
                onClick={() => imagePickerRef.current?.click()}
              >
                Image
              </button>
              <button type="button" className="project-upload-btn is-disabled" disabled title={PROJECT_UPLOAD_VIDEO_DISABLED}>
                Video
              </button>
            </div>
            <div className="media-add-notes">
              <span>{PROJECT_UPLOAD_VIDEO_DISABLED}</span>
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
              <div className={`project-upload-status is-${state}`}>
                {fileName ? <span>{fileName}</span> : null}
                <span>{message}</span>
              </div>
            ) : null}
          </div>

          <div className="media-library-section-label">{MEDIA_SESSION_LABEL}</div>
          <div className="media-library-grid">
            {visibleFlow.length === 0 ? (
              <div className="media-library-empty">
                <strong>{MEDIA_EMPTY_TITLE}</strong>
                <span>{MEDIA_EMPTY_HINT}</span>
                <em>{PROJECT_UPLOAD_VIDEO_DISABLED}</em>
              </div>
            ) : visibleFlow.map((item) => {
              const label = item.fileName || sessionMediaInspector(item).fileName;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`media-library-card ${selectedId === item.id ? 'is-selected' : ''} ${draggingId === item.id ? 'is-dragging' : ''}`}
                  draggable
                  onClick={() => onSelect(item.id)}
                  onDoubleClick={() => onAddToCanvas?.(item)}
                  onDragStart={(event) => startDragFlow(event, item)}
                  onDragEnd={() => {
                    setDraggingId(null);
                    (window as any).__draggedLibraryMedia = null;
                  }}
                  title="Kéo ra canvas · Ctrl+C/X"
                >
                  <span className="media-library-thumb">
                    {item.previewUrl ? <img src={item.previewUrl} alt="" /> : <span className="project-upload-thumb" />}
                    {item.mediaType === 'VIDEO' ? <Play size={12} className="media-library-play" /> : <ImageIcon size={11} className="media-library-type-icon" />}
                  </span>
                  <span className="media-library-card-meta">
                    <strong>{item.mediaType === 'VIDEO' ? 'Video' : 'Image'}</strong>
                    <em>{label}</em>
                  </span>
                </button>
              );
            })}
          </div>

          {inspectorFlow && selectedFlow ? (
            <div className="media-library-inspector">
              <div><span>Name</span><strong>{inspectorFlow.fileName}</strong></div>
              <div><span>Type</span><strong>{inspectorFlow.type}</strong></div>
              <div><span>Media</span><strong title={selectedFlow.mediaId}>{inspectorFlow.mediaId}</strong></div>
              <div><span>Project</span><strong title={selectedFlow.projectId}>{inspectorFlow.projectId}</strong></div>
              {onAddToCanvas ? (
                <button type="button" className="project-upload-btn" onClick={() => onAddToCanvas(selectedFlow)}>
                  Add to canvas
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
      <ConfirmDialog spec={confirmSpec} onCancel={() => setConfirmSpec(null)} />
    </aside>
  );
}
