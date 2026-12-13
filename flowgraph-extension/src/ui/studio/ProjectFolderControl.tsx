import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  FileDown,
  FileUp,
  FolderInput,
  FolderOpen,
  FolderSync,
  Save,
  Unlink,
} from 'lucide-react';
import { isImeComposing } from './canvasKeyboard';
import type { FlowEdge, FlowNode, RunStatus } from './model';
import { t as translate, useLanguage } from '../i18n';
import {
  activateProjectFolderMediaSaver,
  checkOrRequestFolderPermission,
  clearProjectDirectoryHandle,
  getProjectDirectoryHandle,
  importProjectJsonFileForHandoff,
  isDirectoryPickerSupported,
  loadProjectFromDirectoryForHandoff,
  pickProjectDirectory,
  saveProjectDirectoryHandle,
  syncProjectToDirectory,
  type FileSystemDirectoryHandleLike,
  type HandoffLoadResult,
} from './projectFolderSync';

export interface ProjectFolderControlProps {
  projectId?: string;
  projectName?: string;
  workflowId: string;
  workflowName: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  isGraphEditable: boolean;
  isProjectMismatch?: boolean;
  runStatus: RunStatus;
  onApplyHandoff: (result: HandoffLoadResult) => Promise<void> | void;
  onSaveWorkflow?: () => void;
  onExportJson?: () => void;
  onFeedback?: (msg: string) => void;
}

interface BoundFolderState {
  projectId: string;
  name: string;
  folderName: string;
  handle: FileSystemDirectoryHandleLike;
  hasPermission: boolean;
}

function isUserAbortError(error: unknown): boolean {
  return Boolean(
    error
    && typeof error === 'object'
    && 'name' in error
    && (error as { name?: string }).name === 'AbortError',
  );
}

export function ProjectFolderControl({
  projectId,
  projectName,
  workflowId,
  workflowName,
  nodes,
  edges,
  isGraphEditable: _isGraphEditable,
  isProjectMismatch = false,
  runStatus,
  onApplyHandoff,
  onSaveWorkflow,
  onExportJson,
  onFeedback,
}: ProjectFolderControlProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorState, setErrorState] = useState<{ projectId?: string; message: string }>({ message: '' });
  const [boundFolderState, setBoundFolderState] = useState<BoundFolderState | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number; maxHeight: number }>({
    top: 54,
    right: 16,
    maxHeight: 420,
  });

  const boundFolder = projectId && boundFolderState?.projectId === projectId ? boundFolderState : null;
  const errorMessage = errorState.projectId === projectId ? errorState.message : '';
  const setErrorMessage = useCallback((message: string) => {
    setErrorState({ projectId, message });
  }, [projectId]);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const popoverId = useId();
  const autoSyncInFlightRef = useRef(false);
  const pendingAutoSyncRef = useRef<{ checkpoint?: 'keyframes' | 'complete'; projectId?: string } | null>(null);
  const latestSyncArgsRef = useRef({
    projectId,
    projectName,
    workflowId,
    workflowName,
    nodes,
    edges,
    boundFolder,
    onFeedback,
  });

  useLayoutEffect(() => {
    latestSyncArgsRef.current = {
      projectId,
      projectName,
      workflowId,
      workflowName,
      nodes,
      edges,
      boundFolder,
      onFeedback,
    };
  }, [projectId, projectName, workflowId, workflowName, nodes, edges, boundFolder, onFeedback]);

  const pickerSupported = isDirectoryPickerSupported();
  const canOpenHandoff = runStatus !== 'running' && !isProjectMismatch;

  useEffect(() => {
    activateProjectFolderMediaSaver();
  }, []);

  useEffect(() => {
    const runAutosync = (detail: { checkpoint?: 'keyframes' | 'complete'; projectId?: string } | undefined) => {
      const snapshot = latestSyncArgsRef.current;
      if (!snapshot.projectId || detail?.projectId !== snapshot.projectId || !snapshot.boundFolder) return;
      if (autoSyncInFlightRef.current) {
        // Never drop a trailing 'complete' checkpoint while 'keyframes' sync is still writing.
        if (detail?.checkpoint === 'complete' || !pendingAutoSyncRef.current) {
          pendingAutoSyncRef.current = detail ?? null;
        }
        return;
      }
      autoSyncInFlightRef.current = true;
      void (async () => {
        try {
          // Wait for the final React node status/result commit to flush into latestSyncArgsRef.
          await new Promise((resolve) => setTimeout(resolve, 150));
          const latest = latestSyncArgsRef.current;
          if (!latest.projectId || latest.projectId !== detail?.projectId || !latest.boundFolder) return;
          const granted = await checkOrRequestFolderPermission(latest.boundFolder.handle, false, 'readwrite');
          if (!granted) {
            setBoundFolderState((prev) => (prev && prev.projectId === latest.projectId ? { ...prev, hasPermission: false } : prev));
            if (detail?.checkpoint === 'complete') {
              latest.onFeedback?.(
                translate(
                  'Không tự động đồng bộ được vào thư mục dự án vì mất quyền ghi.',
                  'Unable to auto-sync to the project folder because write permission was lost.',
                ),
              );
            }
            return;
          }
          const res = await syncProjectToDirectory(latest.boundFolder.handle, {
            projectId: latest.projectId,
            projectName: latest.projectName || latest.workflowName || latest.projectId,
            workflowId: latest.workflowId,
            workflowName: latest.workflowName,
            nodes: latest.nodes,
            edges: latest.edges,
          });
          if (detail?.checkpoint === 'complete') {
            latest.onFeedback?.(
              translate(
                'Đã tự động lưu dự án ({images} ảnh, {videos} video) vào thư mục {folder}',
                'Auto-saved project ({images} images, {videos} videos) to folder {folder}',
                { images: res.imagesSaved, videos: res.videosSaved, folder: res.folderName },
              ),
            );
          }
        } catch (err) {
          if (detail?.checkpoint === 'complete') {
            const msg = err instanceof Error ? err.message : String(err);
            latestSyncArgsRef.current.onFeedback?.(
              translate(
                'Tự động lưu vào thư mục dự án gặp lỗi: {msg}',
                'Auto-saving to project folder failed: {msg}',
                { msg },
              ),
            );
          }
        } finally {
          autoSyncInFlightRef.current = false;
          const queued = pendingAutoSyncRef.current;
          pendingAutoSyncRef.current = null;
          if (queued) {
            runAutosync(queued);
          }
        }
      })();
    };
    const onAutosyncCheckpoint = (event: Event) => {
      const detail = (event as CustomEvent<{ checkpoint?: 'keyframes' | 'complete'; projectId?: string }>).detail;
      runAutosync(detail);
    };
    window.addEventListener('flowgraph:project-autosync-checkpoint', onAutosyncCheckpoint);
    return () => {
      window.removeEventListener('flowgraph:project-autosync-checkpoint', onAutosyncCheckpoint);
    };
  }, []);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    void (async () => {
      const handle = await getProjectDirectoryHandle(projectId);
      if (cancelled) return;
      if (!handle) {
        setBoundFolderState((prev) => (prev?.projectId === projectId ? null : prev));
        return;
      }
      const hasPermission = await checkOrRequestFolderPermission(handle, false, 'readwrite');
      if (cancelled) return;
      setBoundFolderState({
        projectId,
        name: handle.name,
        folderName: handle.name,
        handle,
        hasPermission,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const syncPos = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const top = Math.round(rect.bottom + 6);
      setPopoverPos({
        top,
        right: Math.max(12, Math.round(window.innerWidth - rect.right)),
        maxHeight: Math.max(180, Math.round(window.innerHeight - top - 12)),
      });
    };
    syncPos();
    window.addEventListener('resize', syncPos);
    window.addEventListener('scroll', syncPos, true);
    return () => {
      window.removeEventListener('resize', syncPos);
      window.removeEventListener('scroll', syncPos, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && !wrapRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        closeMenu(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open, closeMenu]);

  const handleBindOrChangeFolder = async () => {
    if (!projectId || !pickerSupported || busy) return;
    setBusy(true);
    setErrorMessage('');
    try {
      const dirHandle = await pickProjectDirectory('readwrite');
      await saveProjectDirectoryHandle(projectId, dirHandle);
      setBoundFolderState({
        projectId,
        name: dirHandle.name,
        folderName: dirHandle.name,
        handle: dirHandle,
        hasPermission: true,
      });
      const res = await syncProjectToDirectory(dirHandle, {
        projectId,
        projectName: projectName || workflowName || projectId,
        workflowId,
        workflowName,
        nodes,
        edges,
      });
      onFeedback?.(
        t(
          'Đã lưu {images} ảnh, {videos} video vào {folder}',
          'Saved {images} images, {videos} videos to {folder}',
          { images: res.imagesSaved, videos: res.videosSaved, folder: res.folderName },
        ),
      );
      closeMenu(false);
    } catch (error) {
      if (!isUserAbortError(error)) {
        const msg = error instanceof Error ? error.message : t('Không thể gắn Thư mục Dự án.', 'Unable to bind Project Folder.');
        setErrorMessage(msg);
        onFeedback?.(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    if (!projectId || !boundFolder || busy) return;
    setBusy(true);
    setErrorMessage('');
    try {
      const granted = await checkOrRequestFolderPermission(boundFolder.handle, true, 'readwrite');
      if (!granted) {
        setBoundFolderState((prev) => (prev ? { ...prev, hasPermission: false } : prev));
        const msg = t('Chưa được cấp quyền ghi vào thư mục dự án.', 'Write permission for the project folder was not granted.');
        setErrorMessage(msg);
        onFeedback?.(msg);
        return;
      }
      setBoundFolderState((prev) => (prev ? { ...prev, hasPermission: true } : prev));
      const res = await syncProjectToDirectory(boundFolder.handle, {
        projectId,
        projectName: projectName || workflowName || projectId,
        workflowId,
        workflowName,
        nodes,
        edges,
      });
      onFeedback?.(
        t(
          'Đã lưu {images} ảnh, {videos} video vào {folder}',
          'Saved {images} images, {videos} videos to {folder}',
          { images: res.imagesSaved, videos: res.videosSaved, folder: res.folderName },
        ),
      );
      closeMenu(false);
    } catch (error) {
      if (!isUserAbortError(error)) {
        const msg = error instanceof Error ? error.message : t('Đồng bộ thư mục dự án thất bại.', 'Project folder sync failed.');
        setErrorMessage(msg);
        onFeedback?.(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async () => {
    if (!projectId || !boundFolder || busy) return;
    setBusy(true);
    setErrorMessage('');
    try {
      await clearProjectDirectoryHandle(projectId);
      setBoundFolderState(null);
      onFeedback?.(
        t(
          'Đã ngắt liên kết Thư mục Dự án (không xóa tệp trên ổ đĩa).',
          'Unlinked Project Folder (files on disk were not deleted).',
        ),
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('Không thể ngắt liên kết thư mục.', 'Unable to unlink folder.');
      setErrorMessage(msg);
      onFeedback?.(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleOpenHandoffFolder = async () => {
    if (!pickerSupported || !canOpenHandoff || busy) return;
    setBusy(true);
    setErrorMessage('');
    try {
      const dirHandle = await pickProjectDirectory('readwrite');
      const targetPid = projectId || 'offline-draft';
      const loaded = await loadProjectFromDirectoryForHandoff(dirHandle, targetPid, {
        targetProjectName: projectName,
      });
      if (projectId) {
        await saveProjectDirectoryHandle(projectId, dirHandle);
        const hasPermission = await checkOrRequestFolderPermission(dirHandle, false, 'readwrite');
        setBoundFolderState({
          projectId,
          name: dirHandle.name,
          folderName: dirHandle.name,
          handle: dirHandle,
          hasPermission,
        });
      }
      await onApplyHandoff(loaded);
      closeMenu(false);
    } catch (error) {
      if (!isUserAbortError(error)) {
        const msg = error instanceof Error ? error.message : t('Không thể mở Thư mục Dự án.', 'Unable to open Project Folder.');
        setErrorMessage(msg);
        onFeedback?.(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleImportJsonChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canOpenHandoff || busy) return;
    setBusy(true);
    setErrorMessage('');
    try {
      const text = await file.text();
      const targetPid = projectId || 'offline-draft';
      const loaded = await importProjectJsonFileForHandoff(text, targetPid, {
        targetProjectName: projectName,
      });
      await onApplyHandoff(loaded);
      closeMenu(false);
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('Không thể nhập tệp .json dự án.', 'Unable to import project .json file.');
      setErrorMessage(msg);
      onFeedback?.(msg);
    } finally {
      setBusy(false);
    }
  };

  const triggerTitle = boundFolder
    ? boundFolder.hasPermission
      ? t('Thư mục dự án đang đồng bộ: {folder}', 'Syncing project folder: {folder}', { folder: boundFolder.folderName })
      : t('Thư mục đã gắn ({folder}) — bấm để cấp lại quyền ghi', 'Bound folder ({folder}) — click to re-grant write permission', { folder: boundFolder.folderName })
    : t('Thư mục Dự án · Lưu, Xuất và Chuyển tài khoản làm tiếp', 'Project Folder · Save, Export & Account Handoff');

  return (
    <div
      ref={wrapRef}
      className="project-folder-wrap"
      onKeyDown={(event) => {
        if (isImeComposing(event)) return;
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          event.stopPropagation();
          closeMenu(true);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`fg-btn project-folder-trigger${boundFolder?.hasPermission ? ' is-bound' : ''}`}
        onClick={() => {
          setErrorMessage('');
          setOpen((prev) => !prev);
        }}
        title={triggerTitle}
        aria-label={boundFolder ? boundFolder.name : t('Thư mục dự án', 'Project folder')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        disabled={busy}
      >
        <FolderOpen size={14} aria-hidden="true" />
        <span className="fg-btn-label">{boundFolder ? boundFolder.name : t('Thư mục', 'Folder')}</span>
        {boundFolder?.hasPermission ? (
          <span className="project-folder-dot is-granted" aria-hidden="true" />
        ) : boundFolder ? (
          <span className="project-folder-dot is-pending" aria-hidden="true" />
        ) : null}
      </button>

      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        aria-label={t('Chọn tệp JSON dự án', 'Select project JSON file')}
        onChange={(event) => {
          void handleImportJsonChange(event);
        }}
      />

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          id={popoverId}
          role="dialog"
          aria-label={t('Thư mục Dự án', 'Project Folder')}
          aria-busy={busy}
          className="project-folder-popover"
          style={{
            top: `${popoverPos.top}px`,
            right: `${popoverPos.right}px`,
            maxHeight: `${popoverPos.maxHeight}px`,
            overflowY: 'auto',
          }}
          onKeyDown={(event) => {
            if (isImeComposing(event)) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              closeMenu(true);
            }
          }}
        >
          <div className="project-folder-header">
            <span className="project-folder-title">{t('Thư mục Dự án', 'Project Folder')}</span>
            {boundFolder ? (
              <span
                className={`project-folder-status${boundFolder.hasPermission ? ' is-granted' : ' is-pending'}`}
                title={boundFolder.folderName}
              >
                {boundFolder.hasPermission ? (
                  <>
                    <Check size={12} aria-hidden="true" />
                    <span>{boundFolder.folderName}</span>
                  </>
                ) : (
                  <span>{t('Cần cấp lại quyền · {folder}', 'Permission required · {folder}', { folder: boundFolder.folderName })}</span>
                )}
              </span>
            ) : (
              <span className="project-folder-status">{t('Chưa gắn thư mục', 'No folder bound')}</span>
            )}
          </div>

          {!pickerSupported && (
            <p className="project-folder-note" role="status" style={{ overflowWrap: 'anywhere' }}>
              {t(
                'Trình duyệt hiện tại không hỗ trợ chọn thư mục trực tiếp. Bạn vẫn có thể nhập tệp .json bên dưới.',
                'This browser does not support direct folder selection. You can still import a .json file below.',
              )}
            </p>
          )}

          {errorMessage && (
            <p className="project-folder-error" role="alert" style={{ overflowWrap: 'anywhere' }}>
              {errorMessage}
            </p>
          )}

          {(onSaveWorkflow || onExportJson) && (
            <>
              <div className="project-folder-section">
                {onSaveWorkflow && (
                  <button
                    type="button"
                    className="project-folder-item"
                    disabled={busy}
                    onClick={() => {
                      onSaveWorkflow();
                      closeMenu(false);
                    }}
                  >
                    <Save size={14} aria-hidden="true" />
                    <span className="project-folder-item-copy">
                      <span className="project-folder-item-head">
                        <strong>{t('Lưu dự án', 'Save project')}</strong>
                        <kbd className="project-folder-kbd">Ctrl+S</kbd>
                      </span>
                      <small>{t('Lưu đồ thị hiện tại và đồng bộ vào thư mục đã gắn', 'Save the current graph and sync to the bound folder')}</small>
                    </span>
                  </button>
                )}

                {onExportJson && (
                  <button
                    type="button"
                    className="project-folder-item"
                    disabled={busy}
                    onClick={() => {
                      onExportJson();
                      closeMenu(false);
                    }}
                  >
                    <FileDown size={14} aria-hidden="true" />
                    <span className="project-folder-item-copy">
                      <strong>{t('Xuất file .json dự án', 'Export project .json')}</strong>
                      <small>{t('Tải tệp JSON sao lưu đồ thị và Film Bible về máy', 'Download a JSON backup of the graph and Film Bible')}</small>
                    </span>
                  </button>
                )}
              </div>

              <div className="project-folder-divider" role="separator" />
            </>
          )}

          <div className="project-folder-section">
            <button
              type="button"
              className="project-folder-item"
              disabled={busy || !projectId || !pickerSupported}
              title={!projectId ? t('Hãy mở một dự án trước khi gắn thư mục trên ổ đĩa', 'Open a project before binding a local folder') : undefined}
              onClick={() => {
                void handleBindOrChangeFolder();
              }}
            >
              <FolderOpen size={14} aria-hidden="true" />
              <span className="project-folder-item-copy">
                <strong>
                  {boundFolder
                    ? t('Đổi Thư mục Dự án trên ổ đĩa…', 'Change local Project Folder…')
                    : t('Gắn Thư mục Dự án trên ổ đĩa…', 'Bind local Project Folder…')}
                </strong>
                <small>{t('Lưu JSON, Film Bible, nhân vật, ảnh và video vào 1 thư mục', 'Save JSON, Film Bible, characters, images, and videos into one folder')}</small>
              </span>
            </button>

            {boundFolder && (
              <>
                <button
                  type="button"
                  className="project-folder-item"
                  disabled={busy || !projectId}
                  onClick={() => {
                    void handleSyncNow();
                  }}
                >
                  <FolderSync size={14} aria-hidden="true" />
                  <span className="project-folder-item-copy">
                    <strong>
                      {boundFolder.hasPermission
                        ? t('Đồng bộ ngay vào Thư mục', 'Sync to Folder now')
                        : t('Cấp lại quyền & Đồng bộ ngay', 'Re-grant permission & Sync now')}
                    </strong>
                    <small style={{ overflowWrap: 'anywhere' }}>
                      {t('Ghi đè bản mới nhất vào {folder}', 'Write the latest changes into {folder}', { folder: boundFolder.folderName })}
                    </small>
                  </span>
                </button>

                <button
                  type="button"
                  className="project-folder-item is-danger"
                  disabled={busy || !projectId}
                  onClick={() => {
                    void handleUnlink();
                  }}
                >
                  <Unlink size={14} aria-hidden="true" />
                  <span className="project-folder-item-copy">
                    <strong>{t('Ngắt liên kết', 'Unlink folder')}</strong>
                    <small>{t('Chỉ ngắt kết nối với Studio, không xóa tệp trên ổ đĩa', 'Disconnect from Studio only; files on disk are not deleted')}</small>
                  </span>
                </button>
              </>
            )}
          </div>

          <div className="project-folder-divider" role="separator" />

          <div className="project-folder-section">
            <button
              type="button"
              className="project-folder-item"
              disabled={busy || !pickerSupported || !canOpenHandoff}
              title={
                runStatus === 'running'
                  ? t('Dừng workflow đang chạy trước khi mở dự án khác', 'Stop the running workflow before opening another project')
                  : isProjectMismatch
                    ? t('Đang lệch dự án trên tab Google Flow — hãy chọn đúng dự án trước', 'Project mismatch on the Google Flow tab — select the matching project first')
                    : undefined
              }
              onClick={() => {
                void handleOpenHandoffFolder();
              }}
            >
              <FolderInput size={14} aria-hidden="true" />
              <span className="project-folder-item-copy">
                <strong>{t('Mở Thư mục Dự án (Chuyển tài khoản làm tiếp)…', 'Open Project Folder (Account handoff)…')}</strong>
                <small>{t('Giữ nguyên cảnh video đã xong (0 credit) và nạp ảnh chờ upload', 'Keep completed video scenes (0 credits) and stage images for upload')}</small>
              </span>
            </button>

            <button
              type="button"
              className="project-folder-item"
              disabled={busy || !canOpenHandoff}
              title={
                runStatus === 'running'
                  ? t('Dừng workflow đang chạy trước khi nhập tệp', 'Stop the running workflow before importing a file')
                  : isProjectMismatch
                    ? t('Đang lệch dự án trên tab Google Flow — hãy chọn đúng dự án trước', 'Project mismatch on the Google Flow tab — select the matching project first')
                    : undefined
              }
              onClick={() => {
                jsonInputRef.current?.click();
              }}
            >
              <FileUp size={14} aria-hidden="true" />
              <span className="project-folder-item-copy">
                <strong>{t('Nhập file .json dự án…', 'Import project .json…')}</strong>
                <small>{t('Khôi phục đồ thị và Film Bible từ tệp dự án đã xuất', 'Restore the graph and Film Bible from an exported project file')}</small>
              </span>
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
