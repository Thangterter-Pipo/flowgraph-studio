import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleAlert,
  CloudDownload,
  Coins,
  Copy,
  ExternalLink,
  FolderOpen,
  Image,
  LoaderCircle,
  Moon,
  Plus,
  RefreshCcw,
  Search,
  Sun,
  UserRoundCheck,
  Video,
  Workflow,
  X,
} from 'lucide-react';
import { RealGoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { formatProjectDisplayName, formatProjectCreationDate } from '../projectNameFormat';
import {
  applyTheme,
  getPairedTheme,
  isLightTheme,
  readStoredTheme,
  THEME_SETTINGS_STORAGE_KEY,
  type FlowGraphTheme,
} from '../themeSystem';
import { createSidepanelController } from './controller';
import { bindSidepanel } from './lifecycle';
import { openFlow, openStudio, studioIsOpen } from './navigation';
import { formatCreditsResetLabel } from '../../background/flowCreditsRpc';
import { FlowGraphLogo } from '../FlowGraphLogo';

import { creditsView, type LastRun } from './state';

function syncMetaColorScheme(theme: FlowGraphTheme): void {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', isLightTheme(theme) ? 'light' : 'dark');
}

export function toggleSidepanelTheme(current: FlowGraphTheme): FlowGraphTheme {
  const next = getPairedTheme(current);
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(THEME_SETTINGS_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      delete parsed.aiApiKey;
      delete parsed.mcpAuthToken;
      localStorage.setItem(THEME_SETTINGS_STORAGE_KEY, JSON.stringify({ ...parsed, theme: next }));
    }
  } catch {
    // Ignore storage errors; still apply theme immediately.
  }
  applyTheme(next);
  syncMetaColorScheme(next);
  return next;
}

export function formatTruncatedUuid(id: string): string {
  if (!id || id.length <= 12) return id;
  return `${id.slice(0, 4)}...${id.slice(-4)}`;
}

type CopyTimerEntry = { id?: ReturnType<typeof setTimeout>; unmounted: boolean };
const copyTimerRegistry = new WeakMap<object, CopyTimerEntry>();

function getCopyTimerEntry(token: object): CopyTimerEntry {
  let entry = copyTimerRegistry.get(token);
  if (!entry) {
    entry = { unmounted: false };
    copyTimerRegistry.set(token, entry);
  }
  return entry;
}

function clearCopyTimerEntry(token: object): void {
  const entry = copyTimerRegistry.get(token);
  if (entry?.id !== undefined) {
    clearTimeout(entry.id);
    entry.id = undefined;
  }
}

function CopyTimerCleanup({ token }: { token: object }) {
  useEffect(() => {
    const entry = getCopyTimerEntry(token);
    entry.unmounted = false;
    return () => {
      entry.unmounted = true;
      clearCopyTimerEntry(token);
    };
  }, [token]);
  return null;
}

export function CopyButton({ text, label = 'Sao chép' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  // Key timer state by an immutable useState token so direct non-render unit calls mocking only useState stay safe,
  // while CopyTimerCleanup clears any pending timeout on real React unmount.
  const [copyToken] = useState<object>({});
  async function handleCopy() {
    clearCopyTimerEntry(copyToken);
    setCopied(false); setCopyError(false);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        try {
          ta.focus();
          ta.select();
          if (!document.execCommand('copy')) throw new Error('Copy rejected');
        } finally { document.body.removeChild(ta); }
      }
      const entry = getCopyTimerEntry(copyToken);
      if (entry.unmounted) return;
      clearCopyTimerEntry(copyToken);
      setCopied(true);
      entry.id = setTimeout(() => {
        entry.id = undefined;
        if (!entry.unmounted) setCopied(false);
      }, 2000);
    } catch {
      if (!getCopyTimerEntry(copyToken).unmounted) setCopyError(true);
    }
  }
  return (
    <><button
      type="button"
      className="sp-copy-btn"
      aria-label={`${label}: ${text}`}
      title={copied ? 'Đã sao chép!' : `${label}: ${text}`}
      onClick={handleCopy}
    >
      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      <span className="sp-copy-text">{copied ? 'Đã sao chép' : 'Sao chép'}</span>
    </button>{copyError && <span role="alert" className="sp-error">Không thể sao chép. Vui lòng thử lại.</span>}<CopyTimerCleanup token={copyToken} /></>
  );
}

type Controller = ReturnType<typeof createSidepanelController>;
type Snapshot = ReturnType<Controller['getSnapshot']>;

export function CreateProjectDialog({ busy, locked, error, createdProject, onClose, onCreate }: {
  busy: boolean; locked: boolean; error?: string; onClose: () => void; onCreate: (title: string) => Promise<void>;
  createdProject?: Snapshot['pendingCreated'];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState('');
  const submitting = useRef(false);
  const [localBusy, setLocalBusy] = useState(false);
  const [localError, setLocalError] = useState<string>();
  const pending = busy || localBusy;
  async function submit() {
    if (submitting.current || busy || locked) return;
    submitting.current = true; setLocalBusy(true); setLocalError(undefined);
    try { await onCreate(title); }
    catch (error) { setLocalError(error instanceof Error ? error.message : String(error)); }
    finally { submitting.current = false; setLocalBusy(false); }
  }
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => { element?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={dialog} className="sp-dialog" aria-modal="true" aria-labelledby="sp-create-heading" aria-describedby="sp-create-help"
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); if (!pending) onClose(); } }}
    onKeyUp={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); if (!pending) onClose(); }}>
    <form aria-busy={pending} onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="sp-dialog-heading"><span className="sp-dialog-icon"><FolderOpen size={22} aria-hidden="true" /></span>
        <button type="button" className="sp-icon-button" aria-label="Đóng hộp thoại" disabled={pending} onClick={onClose}><X size={18} aria-hidden="true" /></button></div>
      <h2 id="sp-create-heading">{createdProject ? 'Đã tạo dự án' : 'Tạo dự án mới'}</h2><p className="sp-dialog-subtitle">{createdProject ? createdProject.projectTitle : 'Một không gian mới cho ý tưởng tiếp theo.'}</p>
      {createdProject ? <p id="sp-create-help">Dự án đã được giữ lại. Thử chọn lại, không tạo thêm dự án.</p> : <><div className="sp-label-row"><label htmlFor="sp-new-title">Tên dự án</label><span id="sp-title-count">{title.length}/100</span></div>
      <input id="sp-new-title" autoFocus maxLength={100} value={title} placeholder="Ví dụ: Bộ phim đầu tiên của tôi" disabled={pending}
        aria-describedby="sp-title-count sp-create-help" onChange={event => setTitle(event.target.value)} />
      <p id="sp-create-help">Để trống để dùng tên “Dự án chưa đặt tên”.</p></>}
      {(localError || error) && <p role="alert" className="sp-error">{localError || error}</p>}
      <div className="sp-dialog-actions"><button type="button" disabled={pending} onClick={onClose}>Hủy</button>
        <button type="submit" className="sp-primary" disabled={pending || locked}>{pending ? <><LoaderCircle size={16} className="sp-spin" aria-hidden="true" />{createdProject ? 'Đang chọn…' : 'Đang tạo…'}</> : createdProject ? 'Thử chọn lại' : 'Tạo'}</button></div>
    </form>
  </dialog>;
}

const MAX_THUMBNAIL_BLOBS = 40;
const thumbnailBlobCache = new Map<string, string>();
const thumbnailBlobRefCounts = new Map<string, number>();
const thumbnailInFlight = new Map<string, Promise<string>>();
let thumbnailPageHideBound = false;

function revokeThumbnailBlob(url: string | undefined): void {
  if (!url || !url.startsWith('blob:')) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // ignore
  }
}

export function clearThumbnailBlobCache(): void {
  for (const url of thumbnailBlobCache.values()) {
    revokeThumbnailBlob(url);
  }
  thumbnailBlobCache.clear();
  thumbnailBlobRefCounts.clear();
  thumbnailInFlight.clear();
}

function evictUnusedThumbnailBlobs(): void {
  if (thumbnailBlobCache.size <= MAX_THUMBNAIL_BLOBS) return;
  for (const [key, objectUrl] of [...thumbnailBlobCache.entries()]) {
    if (thumbnailBlobCache.size <= MAX_THUMBNAIL_BLOBS) break;
    if ((thumbnailBlobRefCounts.get(key) ?? 0) > 0) continue;
    thumbnailBlobCache.delete(key);
    thumbnailBlobRefCounts.delete(key);
    revokeThumbnailBlob(objectUrl);
  }
}

function touchThumbnailBlobLru(sourceUrl: string): string | null {
  const existing = thumbnailBlobCache.get(sourceUrl);
  if (!existing) return null;
  thumbnailBlobCache.delete(sourceUrl);
  thumbnailBlobCache.set(sourceUrl, existing);
  return existing;
}

function acquireThumbnailBlobRef(sourceUrl: string): void {
  thumbnailBlobRefCounts.set(sourceUrl, (thumbnailBlobRefCounts.get(sourceUrl) ?? 0) + 1);
  touchThumbnailBlobLru(sourceUrl);
}

function releaseThumbnailBlobRef(sourceUrl: string): void {
  const next = (thumbnailBlobRefCounts.get(sourceUrl) ?? 1) - 1;
  if (next <= 0) {
    thumbnailBlobRefCounts.delete(sourceUrl);
    evictUnusedThumbnailBlobs();
  } else {
    thumbnailBlobRefCounts.set(sourceUrl, next);
  }
}

function setCachedThumbnailBlob(sourceUrl: string, objectUrl: string): string {
  if (!thumbnailPageHideBound && typeof window !== 'undefined') {
    thumbnailPageHideBound = true;
    window.addEventListener('pagehide', clearThumbnailBlobCache);
  }
  const previous = thumbnailBlobCache.get(sourceUrl);
  if (previous && previous !== objectUrl) {
    // Keep the already-live blob URL when mounted components are still using it.
    if ((thumbnailBlobRefCounts.get(sourceUrl) ?? 0) > 0) {
      revokeThumbnailBlob(objectUrl);
      touchThumbnailBlobLru(sourceUrl);
      return previous;
    }
    revokeThumbnailBlob(previous);
  }
  thumbnailBlobCache.delete(sourceUrl);
  thumbnailBlobCache.set(sourceUrl, objectUrl);
  evictUnusedThumbnailBlobs();
  return objectUrl;
}

function fetchThumbnailBlobDeduped(sourceUrl: string): Promise<string> {
  const cached = thumbnailBlobCache.get(sourceUrl);
  if (cached) return Promise.resolve(cached);
  const inflight = thumbnailInFlight.get(sourceUrl);
  if (inflight) return inflight;
  const promise = fetch(sourceUrl)
    .then((res) => {
      if (!res.ok) throw new Error('Fetch failed');
      return res.blob();
    })
    .then((blob) => {
      const objectUrl = URL.createObjectURL(blob);
      return setCachedThumbnailBlob(sourceUrl, objectUrl);
    })
    .finally(() => {
      thumbnailInFlight.delete(sourceUrl);
    });
  thumbnailInFlight.set(sourceUrl, promise);
  return promise;
}

function useThumbnailBlobUrl(url?: string): {
  blobUrl: string | null;
  failed: boolean;
  markFailed: () => void;
} {
  const [fetched, setFetched] = useState<{ sourceUrl: string; blobUrl: string | null; failed: boolean } | null>(null);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    acquireThumbnailBlobRef(url);
    const existing = thumbnailBlobCache.get(url);
    if (!existing) {
      void fetchThumbnailBlobDeduped(url)
        .then((objectUrl) => {
          if (!cancelled) setFetched({ sourceUrl: url, blobUrl: objectUrl, failed: false });
        })
        .catch(() => {
          if (!cancelled) setFetched({ sourceUrl: url, blobUrl: null, failed: true });
        });
    }
    return () => {
      cancelled = true;
      releaseThumbnailBlobRef(url);
    };
  }, [url]);

  const cached = url ? (thumbnailBlobCache.get(url) ?? null) : null;
  const match = url && fetched?.sourceUrl === url ? fetched : null;
  return {
    blobUrl: cached ?? match?.blobUrl ?? null,
    failed: Boolean(match?.failed),
    markFailed: () => {
      if (url) setFetched({ sourceUrl: url, blobUrl: null, failed: true });
    },
  };
}

function ProjectThumbnail({ url, title, hue, variant = 'default' }: {
  url?: string; title: string; hue: number; variant?: 'default' | 'compact' | 'cover';
}) {
  const { blobUrl, failed, markFailed } = useThumbnailBlobUrl(url);
  const coverClass = variant === 'cover' ? ' is-cover' : '';

  if (blobUrl && !failed) {
    return (
      <span className={`sp-thumbnail has-image${coverClass}`} aria-hidden="true">
        <img
          src={blobUrl}
          alt={title}
          className="sp-thumbnail-img"
          onError={markFailed}
        />
      </span>
    );
  }

  const initials = title.trim().split(/\s+/u).filter(Boolean)
    .slice(0, 2).map(part => Array.from(part)[0]?.toLocaleUpperCase('vi-VN') ?? '').join('') || 'FG';
  return (
    <span className={`sp-thumbnail sp-project-logo${coverClass}`} style={{ '--project-hue': hue } as React.CSSProperties}
      aria-hidden="true" title={title}>
      <span className="sp-project-logo-mark">{initials}</span>
    </span>
  );
}

export function SidepanelView({ state, controller, lastRun: _lastRun, historyError: _historyError }: {
  state: Snapshot; controller: Controller; lastRun?: LastRun | null; historyError?: string;
}) {
  const [actionError, setActionError] = useState<string>();
  const [opening, setOpening] = useState(false);
  const [creating, setCreating] = useState(false);
  const [projectQuery, setProjectQuery] = useState('');
  const [projectSort, setProjectSort] = useState<'newest' | 'oldest' | 'name'>('newest');
  const [theme, setTheme] = useState<FlowGraphTheme>(() => readStoredTheme());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_SETTINGS_STORAGE_KEY) {
        const synced = readStoredTheme();
        applyTheme(synced);
        syncMetaColorScheme(synced);
        setTheme(synced);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const lightTheme = isLightTheme(theme);

  const actionBusy = useRef(false);
  const creatingBusy = useRef(false);
  // If window opening fails after creation, retry opening the same project.
  const createdForOpen = useRef<{ projectId: string; title: string }>();
  useEffect(() => {
    createdForOpen.current = undefined;
  }, [state.account.email, state.account.state]);
  // The panel can mount while CHECKING (no projectId yet); fall back to the live Flow project.
  // Current Flow account is authoritative; never prefer an old local selection.
  const studioProjectId = state.flow.projectId || '';
  const currentProject = studioProjectId
    ? state.projects.find(project => project.projectId.toLowerCase() === studioProjectId.toLowerCase())
    : undefined;
  const currentProjectName = currentProject?.projectTitle
    || (state.flow.state === 'READY' ? (state.flow.title || '').replace(/^Google Flow\s*[-–—]\s*/i, '').trim() : '')
    || 'Dự án đang mở';
  const currentProjectHue = Array.from(studioProjectId).reduce(
    (sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 0);
  const credits = creditsView(state.credits, state.refreshing);
  const creditResetLabel = formatCreditsResetLabel(state.credits?.resetAt);
  const creditTooltip = credits.state === 'known' || credits.state === 'zero'
    ? [`${credits.text} tín dụng Google Flow`, creditResetLabel].filter(Boolean).join(' · ')
    : credits.text;
  const visibleProjects = useMemo(() => {
    const query = projectQuery.trim().toLocaleLowerCase('vi-VN');
    return state.projects.filter(project => !query || (project.projectTitle || 'Dự án chưa đặt tên').toLocaleLowerCase('vi-VN').includes(query) || project.projectId.toLowerCase().includes(query))
      .sort((a, b) => {
        if (projectSort === 'name') return (a.projectTitle || '').localeCompare(b.projectTitle || '', 'vi');
        const aTime = a.creationTime ? new Date(a.creationTime).getTime() : 0;
        const bTime = b.creationTime ? new Date(b.creationTime).getTime() : 0;
        const diff = (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
        return (projectSort === 'oldest' ? -diff : diff) || a.projectId.localeCompare(b.projectId);
      });
  }, [state.projects, projectQuery, projectSort]);
  const latestError = state.runtimeError;
  const projectLocked = state.running || state.selecting || opening || creating;
  const checking = !state.selecting && (state.account.state === 'CHECKING' || state.flow.state === 'CHECKING');
  // PROJECT_REQUIRED is a connected Flow landing page: allow the first project to be created.
  const connected = state.account.state === 'CONNECTED'
    && (['READY', 'CONNECTED', 'PROJECT_REQUIRED'].includes(state.flow.state) || state.selecting);
  const { blobUrl: ambientBlobUrl, failed: ambientFailed, markFailed: markAmbientFailed } = useThumbnailBlobUrl(
    connected ? currentProject?.thumbnailUrl : undefined,
  );
  const hasAmbientHeader = Boolean(connected && ambientBlobUrl && !ambientFailed);
  async function action(work: () => Promise<unknown>) {
    if (actionBusy.current) return;
    actionBusy.current = true;
    setActionError(undefined); setOpening(true);
    try { await work(); } catch (error) { setActionError(error instanceof Error ? error.message : String(error)); }
    finally { actionBusy.current = false; setOpening(false); }
  }
  async function selectAndOpen(projectId: string, title?: string) {
    if (projectLocked) return;
    await action(async () => {
      const current = controller.getSnapshot();
      // The Flow tab already confirms this project: opening Studio does not
      // require reselecting it or waiting for the library to finish loading.
      if (current.flow.state !== 'READY' || current.flow.projectId !== projectId) {
        await controller.selectProject(projectId);
      }
      const snap = controller.getSnapshot();
      if (snap.flow.state !== 'READY' || snap.flow.projectId !== projectId) {
        throw new Error(snap.projectsError || 'Google Flow chưa xác nhận dự án đã chọn.');
      }
      await openStudio(projectId, title);
      createdForOpen.current = undefined;
    });
  }
  async function handleInstantCreateAndOpen() {
    if (creatingBusy.current || creating || projectLocked) return;
    creatingBusy.current = true;
    setActionError(undefined);
    setCreating(true);
    try {
      if (!createdForOpen.current) {
        await controller.createProject('');
        const snap = controller.getSnapshot();
        if (snap.projectsError) throw new Error(snap.projectsError);
        const nextId = snap.flow.projectId;
        if (!nextId || snap.flow.state !== 'READY') throw new Error('Google Flow chưa xác nhận dự án đã tạo.');
        const resolvedTitle =
          snap.projects.find((project) => project.projectId === nextId)?.projectTitle
          || 'Dự án mới';
        createdForOpen.current = { projectId: nextId, title: resolvedTitle };
      }
      const created = createdForOpen.current;
      await openStudio(created.projectId, created.title);
      createdForOpen.current = undefined;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      creatingBusy.current = false;
      setCreating(false);
    }
  }
  const welcomeIsRefreshing = state.refreshing;
  const welcomeConnectionError = state.account.error || state.flow.error;
  const welcomeIsExpectedDisconnect = Boolean(welcomeConnectionError)
    && state.account.state === 'DISCONNECTED'
    && state.flow.state === 'DISCONNECTED';
  const welcomeHasAlerts = Boolean(welcomeConnectionError || actionError || latestError);
  const handleWelcomeRefresh = () => {
    if (welcomeIsRefreshing || opening) return;
    setActionError(undefined);
    controller.clearRuntimeError();
    void controller.refresh();
  };
  return <main className="sp-app" data-screen={checking ? 'connecting' : connected ? 'projects' : 'welcome'}>
    <header className={`sp-header${hasAmbientHeader ? ' has-ambient' : ''}`}>
      {hasAmbientHeader && ambientBlobUrl && <>
        <div className="sp-header-ambient" aria-hidden="true">
          <img src={ambientBlobUrl} alt="" className="sp-header-ambient-img" onError={markAmbientFailed} />
        </div>
        <div className="sp-header-ambient-scrim" aria-hidden="true" />
      </>}
      <div className="sp-header-top">
        <h1><span className="sp-logo" aria-label="FlowGraph logo"><FlowGraphLogo /></span><span>Flow<span className="sp-brand-accent">Graph</span></span></h1>
        <div className="sp-header-actions">
          <button type="button" className="sp-icon-button sp-theme-toggle"
            aria-label={lightTheme ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
            title={lightTheme ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
            onClick={() => setTheme((prev) => toggleSidepanelTheme(prev))}>
            {lightTheme ? <Moon size={15} aria-hidden="true" /> : <Sun size={15} aria-hidden="true" />}
          </button>
          <button type="button" className="sp-icon-button" aria-label="Làm mới kết nối" title="Làm mới kết nối và dự án"
            disabled={state.refreshing || state.projectsLoading}
            onClick={() => {
              setActionError(undefined);
              controller.clearRuntimeError();
              void Promise.all([controller.refresh(), controller.loadProjects()]);
            }}>
            <RefreshCcw size={15} className={state.refreshing ? 'sp-spin' : ''} aria-hidden="true" /></button>
          {connected && <button type="button" className="sp-primary sp-new" aria-label="Tạo mới" disabled={projectLocked} onClick={() => void handleInstantCreateAndOpen()}>
            {creating ? <LoaderCircle size={14} className="sp-spin" aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}Tạo mới</button>}
        </div>
      </div>
      {connected && <div className="sp-account" title={state.account.email}><span className="sp-dot" aria-hidden="true" />
        <span className="sp-account-email">{state.account.email || 'Tài khoản đã kết nối'}</span>
        {(credits.state === 'known' || credits.state === 'zero') && (
          <span className="sp-credits-pill" title={creditTooltip}><Coins size={11} aria-hidden="true" />{credits.text} cr</span>
        )}
        <span className="sp-account-label">Đã kết nối</span></div>}
      {connected && studioProjectId && <div className="sp-header-project" role="status" title={currentProjectName}
        aria-label={`Dự án đang mở: ${currentProjectName}`}>
        <ProjectThumbnail url={currentProject?.thumbnailUrl} title={currentProjectName} hue={currentProjectHue} />
        <span className="sp-header-project-tag">Đang mở</span>
        <span className="sp-header-project-name">{formatProjectDisplayName(currentProjectName)}</span>
      </div>}
    </header>
    <div className="sp-content">
      {(checking || connected) && <>
        {(state.account.error || state.flow.error) && <p className="sp-error" role="alert">{state.account.error || state.flow.error}</p>}
        {actionError && <p className="sp-error sp-error-dismissible" role="alert">{actionError}<button type="button" className="sp-error-dismiss" aria-label="Đóng thông báo lỗi" title="Đóng thông báo lỗi" onClick={() => setActionError(undefined)}><X size={13} aria-hidden="true" /></button></p>}
        {latestError && <p role="alert" className="sp-error sp-error-dismissible">{latestError.text}<button type="button" className="sp-error-dismiss" aria-label="Đóng thông báo lỗi lượt chạy" title="Đóng thông báo lỗi" onClick={() => controller.clearRuntimeError()}><X size={13} aria-hidden="true" /></button></p>}
      </>}
      {checking ? <section className="sp-hero" role="status" aria-live="polite">
        <div className="sp-radar" aria-hidden="true"><span /><Workflow size={30} /></div>
        <h2>Đang kết nối Google Flow...</h2><p>Đang phát hiện tab Google Flow và phiên làm việc...</p>
      </section> : !connected ? <section className="sp-hero sp-welcome sp-welcome-poster" aria-label="Bắt đầu với FlowGraph Studio">
        <div className="sp-welcome-statusbar">
          <div
            className={`sp-welcome-status${welcomeIsRefreshing || opening ? ' is-pending' : ' is-idle'}`}
            role="status"
            aria-live="polite"
          >
            {welcomeIsRefreshing || opening ? (
              <LoaderCircle size={13} className="sp-welcome-spinner" aria-hidden="true" />
            ) : (
              <span className="sp-welcome-status-dot" aria-hidden="true" />
            )}
            <span>
              {opening
                ? 'Đang mở Google Flow…'
                : welcomeIsRefreshing
                  ? 'Đang kiểm tra kết nối…'
                  : 'Chờ kết nối Google Flow'}
            </span>
          </div>
          <button
            type="button"
            className="sp-welcome-refresh"
            disabled={welcomeIsRefreshing || opening}
            onClick={handleWelcomeRefresh}
            aria-label="Kiểm tra lại kết nối"
            title="Kiểm tra lại kết nối"
          >
            <RefreshCcw
              size={13}
              className={welcomeIsRefreshing ? 'sp-welcome-spinner' : undefined}
              aria-hidden="true"
            />
            <span>Kiểm tra lại</span>
          </button>
        </div>

        <div className="sp-poster-stage">
          <img src={lightTheme ? './sidepanel-hero-light.jpg' : './sidepanel-hero.jpg'} alt="" className="sp-poster-img" decoding="async" />
          <div className="sp-poster-fade" aria-hidden="true" />
          <div className="sp-poster-pipeline" aria-hidden="true">
            <span className="sp-pipe-chip"><Image size={13} />Keyframe</span>
            <span className="sp-pipe-wire" />
            <span className="sp-pipe-chip is-accent"><Workflow size={13} />Veo 3.1</span>
            <span className="sp-pipe-wire" />
            <span className="sp-pipe-chip"><Video size={13} />Master</span>
          </div>
        </div>

        {welcomeHasAlerts && (
          <div className="sp-poster-alerts">
            {welcomeConnectionError && (
              <p
                className={`sp-error${welcomeIsExpectedDisconnect ? ' sp-error-neutral' : ''}`}
                role="alert"
              >
                {welcomeIsExpectedDisconnect ? (
                  <span className="sp-poster-alert-dot" aria-hidden="true" />
                ) : (
                  <CircleAlert size={15} className="sp-error-symbol" aria-hidden="true" />
                )}
                <span className="sp-error-text">{welcomeConnectionError}</span>
              </p>
            )}
            {actionError && (
              <p className="sp-error sp-error-dismissible" role="alert">
                <CircleAlert size={15} className="sp-error-symbol" aria-hidden="true" />
                <span className="sp-error-text">{actionError}</span>
                <button
                  type="button"
                  className="sp-error-dismiss"
                  aria-label="Đóng thông báo lỗi"
                  title="Đóng thông báo lỗi"
                  onClick={() => setActionError(undefined)}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </p>
            )}
            {latestError && (
              <p className="sp-error sp-error-dismissible" role="alert">
                <CircleAlert size={15} className="sp-error-symbol" aria-hidden="true" />
                <span className="sp-error-text">{latestError.text}</span>
                <button
                  type="button"
                  className="sp-error-dismiss"
                  aria-label="Đóng thông báo lỗi lượt chạy"
                  title="Đóng thông báo lỗi"
                  onClick={() => controller.clearRuntimeError()}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </p>
            )}
          </div>
        )}

        <div className="sp-welcome-body">
          <div className="sp-welcome-copy">
            <h2>Workflow AI trực quan cho Google Flow</h2>
            <p className="sp-welcome-description">
              Biến ý tưởng thành ảnh và video với quy trình sáng tạo liền mạch.
            </p>
          </div>
          <div className="sp-welcome-actions">
            <button
              type="button"
              className="sp-primary sp-wide sp-welcome-cta"
              disabled={opening || welcomeIsRefreshing}
              aria-label="Mở Google Flow"
              aria-busy={opening}
              onClick={() => void action(openFlow)}
            >
              <span>{opening ? 'Đang mở Google Flow…' : 'Mở Google Flow'}</span>
              {opening ? (
                <LoaderCircle size={16} className="sp-welcome-spinner" aria-hidden="true" />
              ) : (
                <ArrowUpRight size={16} aria-hidden="true" />
              )}
            </button>
            <p className="sp-hint sp-welcome-hint">Đăng nhập Google để kết nối không gian làm việc.</p>
          </div>
        </div>

        <section className="sp-welcome-section sp-quickstart" aria-label="Hướng dẫn bắt đầu">
          <div className="sp-welcome-section-header">
            <h3>Bắt đầu trong 3 bước</h3>
            <span className="sp-welcome-section-meta" aria-hidden="true">01 — 03</span>
          </div>
          <ol className="sp-quickstart-list">
            <li className="sp-quickstart-step">
              <span className="sp-quickstart-icon"><ExternalLink size={14} aria-hidden="true" /></span>
              <span className="sp-quickstart-number" aria-hidden="true">01</span>
              <div className="sp-quickstart-content">
                <span className="sp-quickstart-title">Mở Google Flow</span>
                <p>Mở trang tạo ảnh &amp; video.</p>
              </div>
            </li>
            <li className="sp-quickstart-step">
              <span className="sp-quickstart-icon"><UserRoundCheck size={14} aria-hidden="true" /></span>
              <span className="sp-quickstart-number" aria-hidden="true">02</span>
              <div className="sp-quickstart-content">
                <span className="sp-quickstart-title">Đăng nhập</span>
                <p>Kết nối tài khoản Google.</p>
              </div>
            </li>
            <li className="sp-quickstart-step">
              <span className="sp-quickstart-icon"><Workflow size={14} aria-hidden="true" /></span>
              <span className="sp-quickstart-number" aria-hidden="true">03</span>
              <div className="sp-quickstart-content">
                <span className="sp-quickstart-title">Tạo workflow</span>
                <p>Sáng tạo cùng FlowGraph.</p>
              </div>
            </li>
          </ol>
        </section>
      </section> : <>
        <div className="sp-section-heading">
          <div className="sp-section-title-group">
            <h2>Dự án của bạn</h2>
            <span className="sp-count" aria-label={`${state.projects.length} dự án`}>{state.projects.length}</span>
          </div>
          {projectQuery.trim() && <span className="sp-filter-meta" role="status" aria-live="polite">Hiển thị {visibleProjects.length}/{state.projects.length}</span>}
        </div>
        <div className="sp-project-controls">
          <div className="sp-search">
            <Search size={14} aria-hidden="true" />
            <input type="search" aria-label="Tìm dự án theo tên hoặc ID" placeholder="Tìm tên hoặc ID dự án..." value={projectQuery} onChange={event => setProjectQuery(event.target.value)} />
            {projectQuery && <button type="button" className="sp-search-clear" aria-label="Xóa từ khóa tìm kiếm" title="Xóa từ khóa tìm kiếm" onClick={() => setProjectQuery('')}><X size={13} aria-hidden="true" /></button>}
          </div>
          <label className="sp-sort">
            <ArrowDownWideNarrow size={14} aria-hidden="true" />
            <select aria-label="Sắp xếp dự án" value={projectSort} onChange={event => setProjectSort(event.target.value as 'newest' | 'oldest' | 'name')}>
              <option value="newest">Mới nhất</option>
              <option value="oldest">Cũ nhất</option>
              <option value="name">Tên A–Z</option>
            </select>
            <ChevronDown size={13} className="sp-sort-chevron" aria-hidden="true" />
          </label>
        </div>
        <div className="sp-status" role="status" aria-live="polite" data-running={state.running ? 'true' : undefined}>{state.running ? 'Đang chạy — không thể đổi dự án.' : state.selecting ? 'Đang chọn và xác nhận dự án…'
          : state.projectsLoading ? 'Đang tải danh sách dự án…' : !state.projectsLoaded && !state.projectsError ? 'Chưa tải danh sách dự án. Bấm làm mới để tải.' : ''}</div>
        {state.projectsError && !state.projects.length && <div className="sp-error" role="alert"><p>{state.projectsError}</p>
          <button type="button" disabled={state.projectsLoading} onClick={() => void controller.loadProjects()}>Thử tải lại dự án</button></div>}
        {state.projectsLoading && !state.projectsLoaded && !state.projects.length ? <div className="sp-skeleton-list" role="status" aria-label="Đang tải dự án">{[0, 1, 2, 3].map(i => <div className="sp-skeleton-card" key={i}><span className="sp-skeleton-thumb" /><span className="sp-skeleton-lines"><i /><i /></span></div>)}</div> : !state.projects.length && state.projectsLoaded && !state.projectsLoading && !state.projectsError ? <section className="sp-hero sp-empty">
          <div className="sp-empty-icon"><FolderOpen size={36} strokeWidth={1.3} aria-hidden="true" /><span><Plus size={12} aria-hidden="true" /></span></div>
          <h2>Chưa có dự án nào</h2><p>Tạo dự án đầu tiên để bắt đầu tạo ảnh và video bằng FlowGraph Studio.</p>
          <button type="button" className="sp-primary" disabled={projectLocked} onClick={() => void handleInstantCreateAndOpen()}>
            {creating ? <LoaderCircle size={15} className="sp-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}Tạo dự án</button>
        </section> : !visibleProjects.length && state.projects.length ? <section className="sp-search-empty" role="status"><Search size={22} aria-hidden="true" /><strong>Không tìm thấy dự án</strong><p>Hãy thử từ khóa khác hoặc xóa bộ lọc.</p><button type="button" onClick={() => setProjectQuery('')}>Xóa tìm kiếm</button></section> : <ul className="sp-project-list" aria-label="Danh sách dự án" aria-busy={state.projectsLoading}>
          {visibleProjects.map((project) => {
            const selected = project.projectId === state.flow.projectId;
            const title = project.projectTitle || 'Dự án chưa đặt tên';
            const date = project.creationTime ? new Date(project.creationTime) : undefined;
            const hue = Array.from(project.projectId).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 0);
            return <li className={`sp-project-card${selected ? ' is-selected' : ''}`} key={project.projectId}>
              <button type="button" className={`sp-project-select${selected ? ' is-cover-select' : ''}`} disabled={projectLocked} aria-label={`Chọn dự án ${title}`} aria-pressed={selected}
                onClick={() => void selectAndOpen(project.projectId, title)}>
                {selected ? <span className="sp-project-cover">
                  <ProjectThumbnail url={project.thumbnailUrl} title={title} hue={hue} variant="cover" />
                  <span className="sp-cover-scrim" aria-hidden="true" />
                  <span className="sp-cover-top">
                    <span className="sp-selected"><Check size={10} aria-hidden="true" />Đang chọn</span>
                    <span className="sp-open-studio-btn" title={`Mở Studio cho ${title}`}>
                      <Workflow size={12} aria-hidden="true" />
                      <span>Mở Studio</span>
                      <ArrowUpRight size={12} aria-hidden="true" />
                    </span>
                  </span>
                  <span className="sp-project-info sp-cover-info">
                    <strong title={title}>{formatProjectDisplayName(title)}</strong>
                    {date && Number.isFinite(date.getTime()) && <span className="sp-meta">Tạo {formatProjectCreationDate(date)}</span>}
                  </span>
                </span> : <>
                  <ProjectThumbnail url={project.thumbnailUrl} title={title} hue={hue} />
                  <span className="sp-project-info">
                    <span className="sp-project-title-row">
                      <strong title={title}>{formatProjectDisplayName(title)}</strong>
                    </span>
                    {date && Number.isFinite(date.getTime()) && <span className="sp-meta">Tạo {formatProjectCreationDate(date)}</span>}
                  </span>
                  <span className="sp-open-studio-btn" title={`Mở Studio cho ${title}`}>
                    <Workflow size={12} aria-hidden="true" />
                    <span>Mở Studio</span>
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </span>
                </>}
              </button>
              <div className="sp-card-footer"><code title={project.projectId}>ID · {formatTruncatedUuid(project.projectId)}</code><CopyButton text={project.projectId} label="Sao chép ID" /></div>
            </li>;
          })}
        </ul>}

      </>}
    </div>
    {connected && !checking ? <footer className="sp-bottom-actions">
      <button type="button" className="sp-studio sp-wide" disabled={projectLocked || !studioProjectId} title={!studioProjectId ? 'Chọn hoặc tạo dự án trước khi mở Studio' : undefined} onClick={() => void selectAndOpen(studioProjectId, state.projects.find(project => project.projectId === studioProjectId)?.projectTitle)}><Workflow size={18} aria-hidden="true" />Mở Studio<ArrowUpRight size={16} aria-hidden="true" /></button>
      <div className="sp-utilities"><button type="button" disabled={opening} onClick={() => void action(openFlow)}><ExternalLink size={14} aria-hidden="true" />Trang Flow</button>
        <button type="button" disabled={opening} onClick={() => void action(async () => {
          if (typeof chrome === 'undefined' || !chrome.downloads?.showDefaultFolder) throw new Error('Không mở được thư mục tải xuống.');
          await chrome.downloads.showDefaultFolder();
        })}><CloudDownload size={15} aria-hidden="true" />Tệp đã tải</button></div>
    </footer> : <footer className="sp-brand-footer">
      <Workflow size={13} strokeWidth={1.7} aria-hidden="true" />
      <span className="sp-brand-footer-name">FlowGraph Studio</span>
      <span className="sp-brand-footer-divider" aria-hidden="true" />
      <span className="sp-brand-footer-caption">Không gian sáng tạo của bạn</span>
    </footer>}
  </main>;
}

export function Sidepanel() {
  const [controller] = useState<Controller>(() => createSidepanelController(new RealGoogleFlowAdapter(), studioIsOpen));
  const [state, setState] = useState<Snapshot>(() => controller.getSnapshot());
  useEffect(() => {
    const unsubscribe = controller.subscribe(() => {
      setState(controller.getSnapshot());
    });
    const cleanup = bindSidepanel(controller, () => {});
    return () => {
      unsubscribe();
      cleanup();
    };
  }, [controller]);
  return <SidepanelView state={state} controller={controller} lastRun={null} />;
}
