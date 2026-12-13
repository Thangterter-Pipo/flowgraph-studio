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
import {
  LanguageToggle,
  applyDocumentLanguage,
  getLocale,
  t as translate,
  useLanguage,
} from '../i18n';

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

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  // Key timer state by an immutable useState token so direct non-render unit calls mocking only useState stay safe,
  // while CopyTimerCleanup clears any pending timeout on real React unmount.
  const [copyToken] = useState<object>({});
  const resolvedLabel = label ?? translate('Sao chép', 'Copy');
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
      aria-label={`${resolvedLabel}: ${text}`}
      title={copied ? translate('Đã sao chép!', 'Copied!') : `${resolvedLabel}: ${text}`}
      onClick={handleCopy}
    >
      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      <span className="sp-copy-text">{copied ? translate('Đã sao chép', 'Copied') : translate('Sao chép', 'Copy')}</span>
    </button>{copyError && <span role="alert" className="sp-error">{translate('Không thể sao chép. Vui lòng thử lại.', 'Unable to copy. Please try again.')}</span>}<CopyTimerCleanup token={copyToken} /></>
  );
}

type Controller = ReturnType<typeof createSidepanelController>;
type Snapshot = ReturnType<Controller['getSnapshot']>;

export function CreateProjectDialog({ busy, locked, error, createdProject, onClose, onCreate }: {
  busy: boolean; locked: boolean; error?: string; onClose: () => void; onCreate: (title: string) => Promise<void>;
  createdProject?: Snapshot['pendingCreated'];
}) {
  const { t } = useLanguage();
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
        <button type="button" className="sp-icon-button" aria-label={t('Đóng hộp thoại', 'Close dialog')} disabled={pending} onClick={onClose}><X size={18} aria-hidden="true" /></button></div>
      <h2 id="sp-create-heading">{createdProject ? t('Đã tạo dự án', 'Project created') : t('Tạo dự án mới', 'Create new project')}</h2><p className="sp-dialog-subtitle">{createdProject ? createdProject.projectTitle : t('Một không gian mới cho ý tưởng tiếp theo.', 'A fresh workspace for your next idea.')}</p>
      {createdProject ? <p id="sp-create-help">{t('Dự án đã được giữ lại. Thử chọn lại, không tạo thêm dự án.', 'Your project was kept. Retry selecting it without creating another.')}</p> : <><div className="sp-label-row"><label htmlFor="sp-new-title">{t('Tên dự án', 'Project name')}</label><span id="sp-title-count">{title.length}/100</span></div>
      <input id="sp-new-title" autoFocus maxLength={100} value={title} placeholder={t('Ví dụ: Bộ phim đầu tiên của tôi', 'e.g. My first short film')} disabled={pending}
        aria-describedby="sp-title-count sp-create-help" onChange={event => setTitle(event.target.value)} />
      <p id="sp-create-help">{t('Để trống để dùng tên “Dự án chưa đặt tên”.', 'Leave blank to use “Untitled project”.')}</p></>}
      {(localError || error) && <p role="alert" className="sp-error">{localError || error}</p>}
      <div className="sp-dialog-actions"><button type="button" disabled={pending} onClick={onClose}>{t('Hủy', 'Cancel')}</button>
        <button type="submit" className="sp-primary" disabled={pending || locked}>{pending ? <><LoaderCircle size={16} className="sp-spin" aria-hidden="true" />{createdProject ? t('Đang chọn…', 'Selecting…') : t('Đang tạo…', 'Creating…')}</> : createdProject ? t('Thử chọn lại', 'Retry selecting') : t('Tạo', 'Create')}</button></div>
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
    .slice(0, 2).map(part => Array.from(part)[0]?.toLocaleUpperCase(getLocale()) ?? '').join('') || 'FG';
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
  const { lang, locale, t } = useLanguage();
  const [actionError, setActionError] = useState<string>();
  const [opening, setOpening] = useState(false);
  const [creating, setCreating] = useState(false);
  const [projectQuery, setProjectQuery] = useState('');
  const [projectSort, setProjectSort] = useState<'newest' | 'oldest' | 'name'>('newest');
  const [theme, setTheme] = useState<FlowGraphTheme>(() => readStoredTheme());

  useEffect(() => {
    applyDocumentLanguage(lang);
  }, [lang]);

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
    || t('Dự án đang mở', 'Active project');
  const currentProjectHue = Array.from(studioProjectId).reduce(
    (sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 0);
  const credits = creditsView(state.credits, state.refreshing);
  const creditResetLabel = formatCreditsResetLabel(state.credits?.resetAt);
  const creditTooltip = credits.state === 'known' || credits.state === 'zero'
    ? [t('{count} tín dụng Google Flow', '{count} Google Flow credits', { count: credits.text }), creditResetLabel].filter(Boolean).join(' · ')
    : credits.text;
  const untitledProjectLabel = t('Dự án chưa đặt tên', 'Untitled project');
  const visibleProjects = useMemo(() => {
    const query = projectQuery.trim().toLocaleLowerCase(locale);
    return state.projects.filter(project => !query || (project.projectTitle || untitledProjectLabel).toLocaleLowerCase(locale).includes(query) || project.projectId.toLowerCase().includes(query))
      .sort((a, b) => {
        if (projectSort === 'name') return (a.projectTitle || '').localeCompare(b.projectTitle || '', lang);
        const aTime = a.creationTime ? new Date(a.creationTime).getTime() : 0;
        const bTime = b.creationTime ? new Date(b.creationTime).getTime() : 0;
        const diff = (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
        return (projectSort === 'oldest' ? -diff : diff) || a.projectId.localeCompare(b.projectId);
      });
  }, [state.projects, projectQuery, projectSort, locale, lang, untitledProjectLabel]);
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
        throw new Error(snap.projectsError || t('Google Flow chưa xác nhận dự án đã chọn.', 'Google Flow has not confirmed the selected project yet.'));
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
        if (!nextId || snap.flow.state !== 'READY') {
          throw new Error(t('Google Flow chưa xác nhận dự án đã tạo.', 'Google Flow has not confirmed the created project yet.'));
        }
        const resolvedTitle =
          snap.projects.find((project) => project.projectId === nextId)?.projectTitle
          || t('Dự án mới', 'New project');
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
          <LanguageToggle compact />
          <button type="button" className="sp-icon-button sp-theme-toggle"
            aria-label={lightTheme ? t('Chuyển sang giao diện tối', 'Switch to dark mode') : t('Chuyển sang giao diện sáng', 'Switch to light mode')}
            title={lightTheme ? t('Chuyển sang giao diện tối', 'Switch to dark mode') : t('Chuyển sang giao diện sáng', 'Switch to light mode')}
            onClick={() => setTheme((prev) => toggleSidepanelTheme(prev))}>
            {lightTheme ? <Moon size={15} aria-hidden="true" /> : <Sun size={15} aria-hidden="true" />}
          </button>
          <button type="button" className="sp-icon-button" aria-label={t('Làm mới kết nối', 'Refresh connection')} title={t('Làm mới kết nối và dự án', 'Refresh connection and projects')}
            disabled={state.refreshing || state.projectsLoading}
            onClick={() => {
              setActionError(undefined);
              controller.clearRuntimeError();
              void Promise.all([controller.refresh(), controller.loadProjects()]);
            }}>
            <RefreshCcw size={15} className={state.refreshing ? 'sp-spin' : ''} aria-hidden="true" /></button>
          {connected && <button type="button" className="sp-primary sp-new" aria-label={t('Tạo mới', 'New project')} disabled={projectLocked} onClick={() => void handleInstantCreateAndOpen()}>
            {creating ? <LoaderCircle size={14} className="sp-spin" aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}{t('Tạo mới', 'New')}</button>}
        </div>
      </div>
      {connected && <div className="sp-account" title={state.account.email}><span className="sp-dot" aria-hidden="true" />
        <span className="sp-account-email">{state.account.email || t('Tài khoản đã kết nối', 'Connected account')}</span>
        {(credits.state === 'known' || credits.state === 'zero') && (
          <span className="sp-credits-pill" title={creditTooltip}><Coins size={11} aria-hidden="true" />{credits.text} cr</span>
        )}
        <span className="sp-account-label">{t('Đã kết nối', 'Connected')}</span></div>}
      {connected && studioProjectId && <div className="sp-header-project" role="status" title={currentProjectName}
        aria-label={t('Dự án đang mở: {name}', 'Active project: {name}', { name: currentProjectName })}>
        <ProjectThumbnail url={currentProject?.thumbnailUrl} title={currentProjectName} hue={currentProjectHue} />
        <span className="sp-header-project-tag">{t('Đang mở', 'Active')}</span>
        <span className="sp-header-project-name">{formatProjectDisplayName(currentProjectName, lang)}</span>
      </div>}
    </header>
    <div className="sp-content">
      {(checking || connected) && <>
        {(state.account.error || state.flow.error) && <p className="sp-error" role="alert">{state.account.error || state.flow.error}</p>}
        {actionError && <p className="sp-error sp-error-dismissible" role="alert">{actionError}<button type="button" className="sp-error-dismiss" aria-label={t('Đóng thông báo lỗi', 'Dismiss error')} title={t('Đóng thông báo lỗi', 'Dismiss error')} onClick={() => setActionError(undefined)}><X size={13} aria-hidden="true" /></button></p>}
        {latestError && <p role="alert" className="sp-error sp-error-dismissible">{latestError.text}<button type="button" className="sp-error-dismiss" aria-label={t('Đóng thông báo lỗi lượt chạy', 'Dismiss run error')} title={t('Đóng thông báo lỗi', 'Dismiss error')} onClick={() => controller.clearRuntimeError()}><X size={13} aria-hidden="true" /></button></p>}
      </>}
      {checking ? <section className="sp-hero" role="status" aria-live="polite">
        <div className="sp-radar" aria-hidden="true"><span /><Workflow size={30} /></div>
        <h2>{t('Đang kết nối Google Flow...', 'Connecting to Google Flow...')}</h2><p>{t('Đang phát hiện tab Google Flow và phiên làm việc...', 'Detecting Google Flow tab and session...')}</p>
      </section> : !connected ? <section className="sp-hero sp-welcome sp-welcome-poster" aria-label={t('Bắt đầu với FlowGraph Studio', 'Get started with FlowGraph Studio')}>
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
                ? t('Đang mở Google Flow…', 'Opening Google Flow…')
                : welcomeIsRefreshing
                  ? t('Đang kiểm tra kết nối…', 'Checking connection…')
                  : t('Chờ kết nối Google Flow', 'Waiting for Google Flow connection')}
            </span>
          </div>
          <button
            type="button"
            className="sp-welcome-refresh"
            disabled={welcomeIsRefreshing || opening}
            onClick={handleWelcomeRefresh}
            aria-label={t('Kiểm tra lại kết nối', 'Recheck connection')}
            title={t('Kiểm tra lại kết nối', 'Recheck connection')}
          >
            <RefreshCcw
              size={13}
              className={welcomeIsRefreshing ? 'sp-welcome-spinner' : undefined}
              aria-hidden="true"
            />
            <span>{t('Kiểm tra lại', 'Recheck')}</span>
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
                  aria-label={t('Đóng thông báo lỗi', 'Dismiss error')}
                  title={t('Đóng thông báo lỗi', 'Dismiss error')}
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
                  aria-label={t('Đóng thông báo lỗi lượt chạy', 'Dismiss run error')}
                  title={t('Đóng thông báo lỗi', 'Dismiss error')}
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
            <h2>{t('Workflow AI trực quan cho Google Flow', 'Visual AI workflows for Google Flow')}</h2>
            <p className="sp-welcome-description">
              {t(
                'Biến ý tưởng thành ảnh và video với quy trình sáng tạo liền mạch.',
                'Turn ideas into images and videos with a seamless creative pipeline.',
              )}
            </p>
          </div>
          <div className="sp-welcome-actions">
            <button
              type="button"
              className="sp-primary sp-wide sp-welcome-cta"
              disabled={opening || welcomeIsRefreshing}
              aria-label={t('Mở Google Flow', 'Open Google Flow')}
              aria-busy={opening}
              onClick={() => void action(openFlow)}
            >
              <span>{opening ? t('Đang mở Google Flow…', 'Opening Google Flow…') : t('Mở Google Flow', 'Open Google Flow')}</span>
              {opening ? (
                <LoaderCircle size={16} className="sp-welcome-spinner" aria-hidden="true" />
              ) : (
                <ArrowUpRight size={16} aria-hidden="true" />
              )}
            </button>
            <p className="sp-hint sp-welcome-hint">
              {t('Đăng nhập Google để kết nối không gian làm việc.', 'Sign in with Google to connect your workspace.')}
            </p>
          </div>
        </div>

        <section className="sp-welcome-section sp-quickstart" aria-label={t('Hướng dẫn bắt đầu', 'Quick start guide')}>
          <div className="sp-welcome-section-header">
            <h3>{t('Bắt đầu trong 3 bước', 'Get started in 3 steps')}</h3>
            <span className="sp-welcome-section-meta" aria-hidden="true">01 — 03</span>
          </div>
          <ol className="sp-quickstart-list">
            <li className="sp-quickstart-step">
              <span className="sp-quickstart-icon"><ExternalLink size={14} aria-hidden="true" /></span>
              <span className="sp-quickstart-number" aria-hidden="true">01</span>
              <div className="sp-quickstart-content">
                <span className="sp-quickstart-title">{t('Mở Google Flow', 'Open Google Flow')}</span>
                <p>{t('Mở trang tạo ảnh & video.', 'Open the image & video workspace.')}</p>
              </div>
            </li>
            <li className="sp-quickstart-step">
              <span className="sp-quickstart-icon"><UserRoundCheck size={14} aria-hidden="true" /></span>
              <span className="sp-quickstart-number" aria-hidden="true">02</span>
              <div className="sp-quickstart-content">
                <span className="sp-quickstart-title">{t('Đăng nhập', 'Sign in')}</span>
                <p>{t('Kết nối tài khoản Google.', 'Connect your Google account.')}</p>
              </div>
            </li>
            <li className="sp-quickstart-step">
              <span className="sp-quickstart-icon"><Workflow size={14} aria-hidden="true" /></span>
              <span className="sp-quickstart-number" aria-hidden="true">03</span>
              <div className="sp-quickstart-content">
                <span className="sp-quickstart-title">{t('Tạo workflow', 'Build a workflow')}</span>
                <p>{t('Sáng tạo cùng FlowGraph.', 'Create with FlowGraph.')}</p>
              </div>
            </li>
          </ol>
        </section>
      </section> : <>
        <div className="sp-section-heading">
          <div className="sp-section-title-group">
            <h2>{t('Dự án của bạn', 'Your projects')}</h2>
            <span className="sp-count" aria-label={t('{count} dự án', '{count} projects', { count: state.projects.length })}>{state.projects.length}</span>
          </div>
          {projectQuery.trim() && <span className="sp-filter-meta" role="status" aria-live="polite">{t('Hiển thị {visible}/{total}', 'Showing {visible}/{total}', { visible: visibleProjects.length, total: state.projects.length })}</span>}
        </div>
        <div className="sp-project-controls">
          <div className="sp-search">
            <Search size={14} aria-hidden="true" />
            <input type="search" aria-label={t('Tìm dự án theo tên hoặc ID', 'Search projects by name or ID')} placeholder={t('Tìm tên hoặc ID dự án...', 'Search project name or ID...')} value={projectQuery} onChange={event => setProjectQuery(event.target.value)} />
            {projectQuery && <button type="button" className="sp-search-clear" aria-label={t('Xóa từ khóa tìm kiếm', 'Clear search query')} title={t('Xóa từ khóa tìm kiếm', 'Clear search query')} onClick={() => setProjectQuery('')}><X size={13} aria-hidden="true" /></button>}
          </div>
          <label className="sp-sort">
            <ArrowDownWideNarrow size={14} aria-hidden="true" />
            <select aria-label={t('Sắp xếp dự án', 'Sort projects')} value={projectSort} onChange={event => setProjectSort(event.target.value as 'newest' | 'oldest' | 'name')}>
              <option value="newest">{t('Mới nhất', 'Newest')}</option>
              <option value="oldest">{t('Cũ nhất', 'Oldest')}</option>
              <option value="name">{t('Tên A–Z', 'Name A–Z')}</option>
            </select>
            <ChevronDown size={13} className="sp-sort-chevron" aria-hidden="true" />
          </label>
        </div>
        <div className="sp-status" role="status" aria-live="polite" data-running={state.running ? 'true' : undefined}>{state.running ? t('Đang chạy — không thể đổi dự án.', 'Running — cannot switch projects.') : state.selecting ? t('Đang chọn và xác nhận dự án…', 'Selecting and confirming project…')
          : state.projectsLoading ? t('Đang tải danh sách dự án…', 'Loading project list…') : !state.projectsLoaded && !state.projectsError ? t('Chưa tải danh sách dự án. Bấm làm mới để tải.', 'Project list not loaded yet. Click refresh to load.') : ''}</div>
        {state.projectsError && !state.projects.length && <div className="sp-error" role="alert"><p>{state.projectsError}</p>
          <button type="button" disabled={state.projectsLoading} onClick={() => void controller.loadProjects()}>{t('Thử tải lại dự án', 'Retry loading projects')}</button></div>}
        {state.projectsLoading && !state.projectsLoaded && !state.projects.length ? <div className="sp-skeleton-list" role="status" aria-label={t('Đang tải dự án', 'Loading projects')}>{[0, 1, 2, 3].map(i => <div className="sp-skeleton-card" key={i}><span className="sp-skeleton-thumb" /><span className="sp-skeleton-lines"><i /><i /></span></div>)}</div> : !state.projects.length && state.projectsLoaded && !state.projectsLoading && !state.projectsError ? <section className="sp-hero sp-empty">
          <div className="sp-empty-icon"><FolderOpen size={36} strokeWidth={1.3} aria-hidden="true" /><span><Plus size={12} aria-hidden="true" /></span></div>
          <h2>{t('Chưa có dự án nào', 'No projects yet')}</h2><p>{t('Tạo dự án đầu tiên để bắt đầu tạo ảnh và video bằng FlowGraph Studio.', 'Create your first project to start generating images and videos with FlowGraph Studio.')}</p>
          <button type="button" className="sp-primary" disabled={projectLocked} onClick={() => void handleInstantCreateAndOpen()}>
            {creating ? <LoaderCircle size={15} className="sp-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}{t('Tạo dự án', 'Create project')}</button>
        </section> : !visibleProjects.length && state.projects.length ? <section className="sp-search-empty" role="status"><Search size={22} aria-hidden="true" /><strong>{t('Không tìm thấy dự án', 'No projects found')}</strong><p>{t('Hãy thử từ khóa khác hoặc xóa bộ lọc.', 'Try a different keyword or clear the filter.')}</p><button type="button" onClick={() => setProjectQuery('')}>{t('Xóa tìm kiếm', 'Clear search')}</button></section> : <ul className="sp-project-list" aria-label={t('Danh sách dự án', 'Project list')} aria-busy={state.projectsLoading}>
          {visibleProjects.map((project) => {
            const selected = project.projectId === state.flow.projectId;
            const title = project.projectTitle || untitledProjectLabel;
            const date = project.creationTime ? new Date(project.creationTime) : undefined;
            const hue = Array.from(project.projectId).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 0);
            return <li className={`sp-project-card${selected ? ' is-selected' : ''}`} key={project.projectId}>
              <button type="button" className={`sp-project-select${selected ? ' is-cover-select' : ''}`} disabled={projectLocked} aria-label={t('Chọn dự án {title}', 'Select project {title}', { title })} aria-pressed={selected}
                onClick={() => void selectAndOpen(project.projectId, title)}>
                {selected ? <span className="sp-project-cover">
                  <ProjectThumbnail url={project.thumbnailUrl} title={title} hue={hue} variant="cover" />
                  <span className="sp-cover-scrim" aria-hidden="true" />
                  <span className="sp-cover-top">
                    <span className="sp-selected"><Check size={10} aria-hidden="true" />{t('Đang chọn', 'Selected')}</span>
                    <span className="sp-open-studio-btn" title={t('Mở Studio cho {title}', 'Open Studio for {title}', { title })}>
                      <Workflow size={12} aria-hidden="true" />
                      <span>{t('Mở Studio', 'Open Studio')}</span>
                      <ArrowUpRight size={12} aria-hidden="true" />
                    </span>
                  </span>
                  <span className="sp-project-info sp-cover-info">
                    <strong title={title}>{formatProjectDisplayName(title, lang)}</strong>
                    {date && Number.isFinite(date.getTime()) && <span className="sp-meta">{t('Tạo {date}', 'Created {date}', { date: formatProjectCreationDate(date, lang) })}</span>}
                  </span>
                </span> : <>
                  <ProjectThumbnail url={project.thumbnailUrl} title={title} hue={hue} />
                  <span className="sp-project-info">
                    <span className="sp-project-title-row">
                      <strong title={title}>{formatProjectDisplayName(title, lang)}</strong>
                    </span>
                    {date && Number.isFinite(date.getTime()) && <span className="sp-meta">{t('Tạo {date}', 'Created {date}', { date: formatProjectCreationDate(date, lang) })}</span>}
                  </span>
                  <span className="sp-open-studio-btn" title={t('Mở Studio cho {title}', 'Open Studio for {title}', { title })}>
                    <Workflow size={12} aria-hidden="true" />
                    <span>{t('Mở Studio', 'Open Studio')}</span>
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </span>
                </>}
              </button>
              <div className="sp-card-footer"><code title={project.projectId}>ID · {formatTruncatedUuid(project.projectId)}</code><CopyButton text={project.projectId} label={t('Sao chép ID', 'Copy ID')} /></div>
            </li>;
          })}
        </ul>}

      </>}
    </div>
    {connected && !checking ? <footer className="sp-bottom-actions">
      <button type="button" className="sp-studio sp-wide" disabled={projectLocked || !studioProjectId} title={!studioProjectId ? t('Chọn hoặc tạo dự án trước khi mở Studio', 'Select or create a project before opening Studio') : undefined} onClick={() => void selectAndOpen(studioProjectId, state.projects.find(project => project.projectId === studioProjectId)?.projectTitle)}><Workflow size={18} aria-hidden="true" />{t('Mở Studio', 'Open Studio')}<ArrowUpRight size={16} aria-hidden="true" /></button>
      <div className="sp-utilities"><button type="button" disabled={opening} onClick={() => void action(openFlow)}><ExternalLink size={14} aria-hidden="true" />{t('Trang Flow', 'Flow Page')}</button>
        <button type="button" disabled={opening} onClick={() => void action(async () => {
          if (typeof chrome === 'undefined' || !chrome.downloads?.showDefaultFolder) throw new Error(t('Không mở được thư mục tải xuống.', 'Unable to open downloads folder.'));
          await chrome.downloads.showDefaultFolder();
        })}><CloudDownload size={15} aria-hidden="true" />{t('Tệp đã tải', 'Downloads')}</button></div>
    </footer> : <footer className="sp-brand-footer">
      <Workflow size={13} strokeWidth={1.7} aria-hidden="true" />
      <span className="sp-brand-footer-name">FlowGraph Studio</span>
      <span className="sp-brand-footer-divider" aria-hidden="true" />
      <span className="sp-brand-footer-caption">{t('Không gian sáng tạo của bạn', 'Your creative workspace')}</span>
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
