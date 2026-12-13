// ProjectGate (FG-0205) — full canvas lock overlay + project dropdown/create UI.
// When the canvas is locked the user sees PROJECT REQUIRED and can select or
// create a real Google Flow project before the runtime will accept a Run.
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Coins, FolderKanban, Plus, RefreshCcw } from 'lucide-react';
import type { CreditsData, ProjectInfo } from '../../shared/bridge';
import { formatCreditsResetLabel } from '../../background/flowCreditsRpc';
import type { ActiveProjectState, StudioConnection } from './useStudioConnection';
import { isImeComposing } from './canvasKeyboard';
import { t as translate, useLanguage } from '../i18n';

export function ConnectionPill({ state, label, onRefresh, icon, title, className }: {
  state: 'checking' | 'online' | 'warn' | 'offline' | 'error';
  label: string;
  onRefresh?: () => void;
  icon: React.ReactNode;
  title?: string;
  className?: string;
}) {
  const { t } = useLanguage();
  const content = <>
    <span className={`fg-status-dot ${state}`} aria-hidden="true" />
    <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0 }}>{icon}</span>
    <span
      className="connection-label"
      title={label}
      style={{
        minWidth: 0,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {label}
    </span>
    {onRefresh && <RefreshCcw size={11} className="connection-refresh" aria-hidden="true" style={{ flexShrink: 0 }} />}
  </>;

  if (onRefresh) {
    return (
      <button
        type="button"
        className={`connection-pill ${state} ${className ?? ''}`}
        onClick={onRefresh}
        title={title ?? t('Bấm để làm mới', 'Click to refresh')}
        aria-label={title ? `${label} — ${title}` : label}
      >
        {content}
      </button>
    );
  }

  return <div className={`connection-pill ${state} ${className ?? ''}`} title={title} role="status" aria-label={label}>{content}</div>;
}

function accountPillLabel(state: string, email?: string, credits?: number): string {
  if (state === 'CHECKING') return translate('Đang kiểm tra tài khoản…', 'Checking account…');
  if (state === 'CONNECTED') {
    const credText = credits !== undefined ? ` · ⚡ ${credits} cr` : '';
    return (email ?? translate('Tài khoản Google', 'Google Account')) + credText;
  }
  if (state === 'SESSION_EXPIRED') return translate('Phiên đã hết hạn', 'Session expired');
  if (state === 'DISCONNECTED') return translate('Tài khoản đã ngắt kết nối', 'Account disconnected');
  if (state === 'ERROR') return translate('Lỗi tài khoản', 'Account error');
  return translate('Tài khoản Google', 'Google Account');
}

function flowPillLabel(state: string, projectId?: string): string {
  if (state === 'CHECKING') return translate('Đang kiểm tra Flow…', 'Checking Flow…');
  if (state === 'READY') return `Flow · ${projectId?.slice(0, 8) ?? translate('sẵn sàng', 'ready')}`;
  if (state === 'PROJECT_REQUIRED') return translate('Flow · Cần dự án', 'Flow · Project required');
  if (state === 'CONNECTED') return translate('Flow đã kết nối', 'Flow connected');
  if (state === 'DISCONNECTED') return translate('Flow đã ngắt kết nối', 'Flow disconnected');
  if (state === 'ERROR') return translate('Lỗi Flow', 'Flow error');
  return 'Google Flow';
}

export function ProjectDropdown({ connection, runLocked = false }: { connection: StudioConnection; runLocked?: boolean }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const busy = useRef(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus(); };

  const isOpen = open && !runLocked;

  useEffect(() => { if (isOpen) menu.current?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)')?.focus(); }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (busy.current) return;
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [isOpen]);

  async function refresh() {
    try { await connection.refreshProjects(); }
    catch (error) { setActionError(error instanceof Error ? error.message : String(error)); }
  }

  async function select(projectId: string) {
    if (runLocked || busy.current) return;
    busy.current = true; setCreating(true); setActionError(undefined);
    try { await connection.selectProject(projectId); close(); }
    catch (error) { setActionError(error instanceof Error ? error.message : String(error)); }
    finally { busy.current = false; setCreating(false); }
  }

  async function createAndSelect() {
    if (runLocked || busy.current) return;
    busy.current = true; setCreating(true); setActionError(undefined);
    try {
      await connection.createProject('');
      close();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      busy.current = false;
      setCreating(false);
    }
  }

  const activeId = connection.activeProject?.projectId;

  return (
    <div ref={dropdownRef} className="project-dropdown" onKeyDown={event => {
      event.stopPropagation();
      if (isImeComposing(event)) return;
      if (event.key === 'Escape' && isOpen) { event.preventDefault(); if (!busy.current) close(); }
    }} onKeyUp={event => event.stopPropagation()}>
      <button
        ref={trigger}
        type="button"
        className="fg-btn project-dropdown-trigger"
        disabled={runLocked}
        title={runLocked ? t('Dừng workflow trước khi đổi dự án', 'Stop the workflow before switching projects') : activeId ? (connection.activeProject?.projectName ?? t('Dự án Flow', 'Flow Project')) : undefined}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => { if (runLocked || busy.current) return; if (isOpen) close(); else { setOpen(true); setActionError(undefined); if (!connection.projects.length && !connection.projectsLoading) void refresh(); } }}
      >
        <FolderKanban size={13} aria-hidden="true" style={{ flexShrink: 0 }} />
        <span className="project-dropdown-active">{activeId ? connection.activeProject?.projectName ?? t('Dự án Flow', 'Flow Project') : t('Chọn dự án', 'Select project')}</span>
        <ChevronDown size={12} aria-hidden="true" style={{ flexShrink: 0 }} />
      </button>
      {isOpen && (
        <div ref={menu} className="project-dropdown-menu" role="menu" aria-busy={creating}>
          <div className="project-menu-head">
            <strong>{t('DỰ ÁN GOOGLE FLOW', 'GOOGLE FLOW PROJECTS')}</strong>
            <button type="button" className="fg-icon-btn" disabled={creating || connection.projectsLoading} onClick={() => void refresh()} title={t('Làm mới danh sách dự án', 'Refresh project list')} aria-label={t('Làm mới danh sách dự án', 'Refresh project list')}><RefreshCcw size={13} aria-hidden="true" /></button>
          </div>
          {actionError && <p role="alert" style={{ padding: '6px 10px', margin: 0, fontSize: 11, color: 'var(--danger-text)', overflowWrap: 'anywhere' }}>{actionError}</p>}
          <div className="project-menu-list">
            {connection.projectsLoading && connection.projects.length === 0 && (
              <div className="project-menu-note" role="status" aria-live="polite">{t('Đang tải…', 'Loading…')}</div>
            )}
            {!connection.projectsLoading && connection.projects.length === 0 && (
              connection.projectsError
                ? <div className="project-menu-note error" role="alert" style={{ overflowWrap: 'anywhere' }}>{connection.projectsError}</div>
                : <div className="project-menu-note">{t('Chưa có dự án', 'No projects yet')}</div>
            )}
            {connection.projects.map((project: ProjectInfo) => (
              <button
                type="button"
                className={`project-menu-item ${project.projectId === activeId ? 'active' : ''}`}
                key={project.projectId}
                onClick={() => void select(project.projectId)}
                disabled={runLocked || creating}
              >
                <span className="project-menu-item-name" title={project.projectTitle}>{project.projectTitle}</span>
                {project.projectId === activeId && <Check size={13} className="project-menu-item-check" aria-hidden="true" />}
              </button>
            ))}
          </div>
          <div className="project-create-row">
            <button
              type="button"
              className="fg-btn fg-btn-primary"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => void createAndSelect()}
              disabled={runLocked || creating}
            >
              <Plus size={13} aria-hidden="true" /> {creating ? t('Đang tạo…', 'Creating…') : t('Tạo dự án mới', 'New project')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ProjectGateOverlay({ connection, children }: {
  connection: StudioConnection;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  const [gateCreating, setGateCreating] = useState(false);
  const [gateError, setGateError] = useState<string>();
  const block = connection.runBlockReason;
  const isMismatch = block?.code === 'PROJECT_MISMATCH';
  const isGateDialogOpen =
    !connection.isCanvasUnlocked
    && Boolean(connection.activeProject?.projectId);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const gateCardRef = useRef<HTMLDivElement | null>(null);
  const canQuickCreate =
    connection.account.state === 'CONNECTED'
    && connection.flow.state !== 'DISCONNECTED'
    && connection.flow.state !== 'ERROR'
    && Boolean(connection.flow.url)
    && !isMismatch;

  useEffect(() => {
    const el = backdropRef.current;
    if (!el || !isGateDialogOpen) return;
    el.inert = true;
    return () => {
      el.inert = false;
    };
  }, [isGateDialogOpen]);

  useEffect(() => {
    if (!isGateDialogOpen) return;
    const prevActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const card = gateCardRef.current;
    if (card && !card.contains(prevActive)) {
      const firstFocusable = card.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      (firstFocusable ?? card).focus();
    }
    return () => {
      if (prevActive && prevActive.isConnected) prevActive.focus();
    };
  }, [isGateDialogOpen]);

  const handleGateKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(event)) return;
    if (event.key !== 'Tab') return;
    const card = gateCardRef.current;
    if (!card) return;
    const focusables = Array.from(
      card.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey) {
      if (document.activeElement === first || !card.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !card.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleGateCreate = async () => {
    if (gateCreating) return;
    setGateCreating(true);
    setGateError(undefined);
    try {
      await connection.createProject('');
    } catch (err) {
      setGateError(err instanceof Error ? err.message : String(err));
    } finally {
      setGateCreating(false);
    }
  };

  if (connection.isCanvasUnlocked) return <>{children}</>;
  // Studio chỉ mở khóa khi đã kết nối và chọn một Project thật trên Google Flow.
  if (!connection.activeProject?.projectId) {
    return (
      <div className="canvas-project-required" role="status" aria-live="polite">
        <FolderKanban size={32} aria-hidden="true" style={{ opacity: 0.6, marginBottom: 8 }} />
        <strong>{t('Chưa có dự án', 'No project selected')}</strong>
        <span>{t('Chọn hoặc tạo dự án trên Google Flow để bắt đầu làm việc trên Studio.', 'Select or create a Google Flow project to start working in Studio.')}</span>
        {gateError && <p role="alert" style={{ color: 'var(--danger-text)', marginTop: 8, overflowWrap: 'anywhere' }}>{gateError}</p>}
        <div className="canvas-gate-actions" style={{ marginTop: 14 }}>
          {canQuickCreate && (
            <button
              type="button"
              className="fg-btn fg-btn-primary"
              disabled={gateCreating}
              onClick={() => void handleGateCreate()}
            >
              <Plus size={14} aria-hidden="true" /> {gateCreating ? t('Đang tạo dự án…', 'Creating project…') : t('Tạo dự án mới', 'New project')}
            </button>
          )}
          <button type="button" className="fg-btn" onClick={() => { void connection.refreshFlow(); void connection.refreshAccount(); }}>
            {t('Làm mới trạng thái', 'Refresh status')}
          </button>
        </div>
      </div>
    );
  }
  const getExplanation = () => {
    if (connection.flow.url?.includes('/404?reason=project')) {
      return t(
        'Dự án Flow không tồn tại hoặc bạn không có quyền truy cập. Hãy chọn dự án khác hoặc kiểm tra tài khoản Google. Workflow đã lưu vẫn được giữ lại.',
        'This Flow project does not exist or you do not have access. Select another project or check your Google account. Your saved workflow is preserved.',
      );
    }
    if (connection.account.state === 'CHECKING' || connection.flow.state === 'CHECKING') {
      return t(
        'Đang xác minh tài khoản, tab Flow và dự án hiện tại…',
        'Verifying account, Flow tab, and active project…',
      );
    }
    if (connection.account.state !== 'CONNECTED') {
      if (connection.account.state === 'SESSION_EXPIRED') {
        return t(
          'Phiên Google Flow đã hết hạn. Hãy làm mới tab Flow và đăng nhập lại.',
          'Google Flow session expired. Refresh the Flow tab and sign in again.',
        );
      }
      if (connection.account.state === 'ERROR') {
        return connection.account.error || t(
          'Không xác minh được tài khoản Google. Hãy làm mới tab Flow.',
          'Unable to verify Google account. Please refresh the Flow tab.',
        );
      }
      return t(
        'Hãy kết nối tài khoản Google và mở Google Flow để mở khóa không gian làm việc.',
        'Connect your Google account and open Google Flow to unlock the workspace.',
      );
    }
    if (connection.flow.state === 'ERROR') {
      return connection.flow.error || t(
        'Tab Google Flow đang báo lỗi. Hãy kiểm tra tab Flow và làm mới.',
        'The Google Flow tab reported an error. Check the Flow tab and refresh.',
      );
    }
    if (connection.flow.state === 'DISCONNECTED' || !connection.flow.url) {
      return t(
        'Chưa tìm thấy tab Google Flow. Hãy mở https://flow.google.com/ trong tab khác rồi làm mới trạng thái.',
        'No Google Flow tab found. Open https://flow.google.com/ in another tab, then refresh status.',
      );
    }
    if (connection.flow.state === 'PROJECT_REQUIRED' || !connection.flow.projectId) {
      return t(
        'Google Flow đã mở nhưng chưa ở trong dự án. Hãy chọn hoặc tạo một dự án trong Flow.',
        'Google Flow is open but not inside a project. Select or create a project in Flow.',
      );
    }
    if (block?.code === 'PROJECT_MISMATCH') {
      return block.message;
    }
    if (!connection.activeProject?.projectId) {
      return t(
        'Chọn hoặc tạo dự án Google Flow để mở khóa không gian làm việc.',
        'Select or create a Google Flow project to unlock the workspace.',
      );
    }
    return block?.message || t(
      'Chọn hoặc tạo dự án Google Flow để mở khóa không gian làm việc.',
      'Select or create a Google Flow project to unlock the workspace.',
    );
  };

  const getTitle = () => {
    if (connection.account.state === 'CHECKING' || connection.flow.state === 'CHECKING') {
      return t('ĐANG KIỂM TRA KẾT NỐI…', 'CHECKING CONNECTION…');
    }
    if (connection.account.state !== 'CONNECTED') {
      return t('CẦN KẾT NỐI TÀI KHOẢN', 'ACCOUNT CONNECTION REQUIRED');
    }
    if (connection.flow.state === 'DISCONNECTED' || !connection.flow.url) {
      return t('CẦN MỞ TAB FLOW', 'GOOGLE FLOW TAB REQUIRED');
    }
    if (connection.flow.state === 'ERROR') {
      return t('LỖI KẾT NỐI', 'CONNECTION ERROR');
    }
    if (isMismatch) {
      return t('DỰ ÁN KHÔNG KHỚP', 'PROJECT MISMATCH');
    }
    return t('CẦN CHỌN DỰ ÁN', 'PROJECT REQUIRED');
  };

  return (
    <div className="canvas-gate">
      <div ref={backdropRef} style={{ minHeight: 0, height: '100%' }}>
        {children}
      </div>
      <div
        className="canvas-gate-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="canvas-gate-title"
        aria-describedby="canvas-gate-description"
        aria-busy={connection.account.state === 'CHECKING' || connection.flow.state === 'CHECKING'}
        onKeyDown={handleGateKeyDown}
      >
        <div ref={gateCardRef} className="canvas-gate-card" tabIndex={-1}>
          <FolderKanban size={30} aria-hidden="true" />
          <h2 id="canvas-gate-title">{getTitle()}</h2>
          <p id="canvas-gate-description" role="status" aria-live="polite" style={{ overflowWrap: 'anywhere' }}>{getExplanation()}</p>
          {gateError && <p role="alert" style={{ color: 'var(--danger-text)', marginTop: 8, overflowWrap: 'anywhere' }}>{gateError}</p>}
          <div className="canvas-gate-actions">
            {canQuickCreate && (
              <button
                type="button"
                className="fg-btn fg-btn-primary"
                disabled={gateCreating}
                onClick={() => void handleGateCreate()}
              >
                <Plus size={14} aria-hidden="true" /> {gateCreating ? t('Đang tạo dự án…', 'Creating project…') : t('Tạo dự án mới', 'New project')}
              </button>
            )}
            <ProjectDropdown connection={connection} />
            <button type="button" className="fg-btn" onClick={() => { void connection.refreshFlow(); void connection.refreshAccount(); }}>
              {t('Làm mới trạng thái', 'Refresh status')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CreditsPill({ accountState, credits, onRefresh }: {
  accountState: string;
  credits?: CreditsData;
  onRefresh?: () => void;
}) {
  const { t, locale, isEnglish } = useLanguage();
  if (accountState !== 'CONNECTED') return null;
  const known = typeof credits?.credits === 'number' && Number.isFinite(credits.credits) && credits.credits >= 0;
  const formattedCredits = known ? credits!.credits!.toLocaleString(locale) : '';
  const text = known ? `${formattedCredits} cr` : '— cr';
  const rawResetText = formatCreditsResetLabel(credits?.resetAt);
  const resetText = rawResetText
    ? (isEnglish ? rawResetText.replace(/^Đặt lại lúc\s+/, 'Resets at ') : rawResetText)
    : undefined;
  const title = known
    ? [
      t('{count} tín dụng Google Flow', '{count} Google Flow credits', { count: formattedCredits }),
      resetText,
      t('Bấm để làm mới', 'Click to refresh'),
    ].filter(Boolean).join(' · ')
    : `${credits?.error || t('Chưa đọc được số dư tín dụng', 'Unable to read credit balance')} · ${t('Bấm để làm mới', 'Click to refresh')}`;

  return (
    <button
      type="button"
      className={`connection-pill credits-pill ${known ? (credits!.credits === 0 ? 'zero' : 'known') : 'unknown'}`}
      onClick={onRefresh}
      title={title}
      aria-label={known
        ? t('Số dư: {count} tín dụng Google Flow', 'Balance: {count} Google Flow credits', { count: formattedCredits })
        : t('Số dư tín dụng chưa xác định', 'Credit balance unavailable')}
    >
      <Coins size={13} aria-hidden="true" />
      <span className="credits-value">{text}</span>
    </button>
  );
}

export { accountPillLabel, flowPillLabel };
export type { ActiveProjectState };
