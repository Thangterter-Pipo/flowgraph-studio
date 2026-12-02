// ProjectGate (FG-0205) — full canvas lock overlay + project dropdown/create UI.
// When the canvas is locked the user sees PROJECT REQUIRED and can select or
// create a real Google Flow project before the runtime will accept a Run.
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Coins, FolderKanban, Plus, RefreshCcw } from 'lucide-react';
import type { CreditsData, ProjectInfo } from '../../shared/bridge';
import { formatCreditsResetLabel } from '../../background/flowCreditsRpc';
import type { ActiveProjectState, StudioConnection } from './useStudioConnection';
import { isImeComposing } from './canvasKeyboard';

export function ConnectionPill({ state, label, onRefresh, icon, title, className }: {
  state: 'checking' | 'online' | 'warn' | 'offline' | 'error';
  label: string;
  onRefresh?: () => void;
  icon: React.ReactNode;
  title?: string;
  className?: string;
}) {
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
        title={title ?? 'Bấm để làm mới'}
        aria-label={title ? `${label} — ${title}` : label}
      >
        {content}
      </button>
    );
  }

  return <div className={`connection-pill ${state} ${className ?? ''}`} title={title} role="status" aria-label={label}>{content}</div>;
}

function accountPillLabel(state: string, email?: string, credits?: number): string {
  if (state === 'CHECKING') return 'Đang kiểm tra tài khoản…';
  if (state === 'CONNECTED') {
    const credText = credits !== undefined ? ` · ⚡ ${credits} cr` : '';
    return (email ?? 'Tài khoản Google') + credText;
  }
  if (state === 'SESSION_EXPIRED') return 'Phiên đã hết hạn';
  if (state === 'DISCONNECTED') return 'Tài khoản đã ngắt kết nối';
  if (state === 'ERROR') return 'Lỗi tài khoản';
  return 'Tài khoản Google';
}

function flowPillLabel(state: string, projectId?: string): string {
  if (state === 'CHECKING') return 'Đang kiểm tra Flow…';
  if (state === 'READY') return `Flow · ${projectId?.slice(0, 8) ?? 'sẵn sàng'}`;
  if (state === 'PROJECT_REQUIRED') return 'Flow · Cần dự án';
  if (state === 'CONNECTED') return 'Flow đã kết nối';
  if (state === 'DISCONNECTED') return 'Flow đã ngắt kết nối';
  if (state === 'ERROR') return 'Lỗi Flow';
  return 'Google Flow';
}

export function ProjectDropdown({ connection, runLocked = false }: { connection: StudioConnection; runLocked?: boolean }) {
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
        title={runLocked ? 'Dừng workflow trước khi đổi dự án' : activeId ? (connection.activeProject?.projectName ?? 'Dự án Flow') : undefined}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => { if (runLocked || busy.current) return; if (isOpen) close(); else { setOpen(true); setActionError(undefined); if (!connection.projects.length && !connection.projectsLoading) void refresh(); } }}
      >
        <FolderKanban size={13} aria-hidden="true" style={{ flexShrink: 0 }} />
        <span className="project-dropdown-active">{activeId ? connection.activeProject?.projectName ?? 'Dự án Flow' : 'Chọn dự án'}</span>
        <ChevronDown size={12} aria-hidden="true" style={{ flexShrink: 0 }} />
      </button>
      {isOpen && (
        <div ref={menu} className="project-dropdown-menu" role="menu" aria-busy={creating}>
          <div className="project-menu-head">
            <strong>DỰ ÁN GOOGLE FLOW</strong>
            <button type="button" className="fg-icon-btn" disabled={creating || connection.projectsLoading} onClick={() => void refresh()} title="Làm mới danh sách dự án" aria-label="Làm mới danh sách dự án"><RefreshCcw size={13} aria-hidden="true" /></button>
          </div>
          {actionError && <p role="alert" style={{ padding: '6px 10px', margin: 0, fontSize: 11, color: 'var(--danger-text)', overflowWrap: 'anywhere' }}>{actionError}</p>}
          <div className="project-menu-list">
            {connection.projectsLoading && connection.projects.length === 0 && (
              <div className="project-menu-note" role="status" aria-live="polite">Đang tải…</div>
            )}
            {!connection.projectsLoading && connection.projects.length === 0 && (
              connection.projectsError
                ? <div className="project-menu-note error" role="alert" style={{ overflowWrap: 'anywhere' }}>{connection.projectsError}</div>
                : <div className="project-menu-note">Chưa có dự án</div>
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
              <Plus size={13} aria-hidden="true" /> {creating ? 'Đang tạo…' : 'Tạo dự án mới'}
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
        <strong>Chưa có dự án</strong>
        <span>Chọn hoặc tạo dự án trên Google Flow để bắt đầu làm việc trên Studio.</span>
        {gateError && <p role="alert" style={{ color: 'var(--danger-text)', marginTop: 8, overflowWrap: 'anywhere' }}>{gateError}</p>}
        <div className="canvas-gate-actions" style={{ marginTop: 14 }}>
          {canQuickCreate && (
            <button
              type="button"
              className="fg-btn fg-btn-primary"
              disabled={gateCreating}
              onClick={() => void handleGateCreate()}
            >
              <Plus size={14} aria-hidden="true" /> {gateCreating ? 'Đang tạo dự án…' : 'Tạo dự án mới'}
            </button>
          )}
          <button type="button" className="fg-btn" onClick={() => { void connection.refreshFlow(); void connection.refreshAccount(); }}>
            Làm mới trạng thái
          </button>
        </div>
      </div>
    );
  }
  const getExplanation = () => {
    if (connection.flow.url?.includes('/404?reason=project')) {
      return 'Dự án Flow không tồn tại hoặc bạn không có quyền truy cập. Hãy chọn dự án khác hoặc kiểm tra tài khoản Google. Workflow đã lưu vẫn được giữ lại.';
    }
    if (connection.account.state === 'CHECKING' || connection.flow.state === 'CHECKING') {
      return 'Đang xác minh tài khoản, tab Flow và dự án hiện tại…';
    }
    if (connection.account.state !== 'CONNECTED') {
      if (connection.account.state === 'SESSION_EXPIRED') {
        return 'Phiên Google Flow đã hết hạn. Hãy làm mới tab Flow và đăng nhập lại.';
      }
      if (connection.account.state === 'ERROR') {
        return connection.account.error || 'Không xác minh được tài khoản Google. Hãy làm mới tab Flow.';
      }
      return 'Hãy kết nối tài khoản Google và mở Google Flow để mở khóa không gian làm việc.';
    }
    if (connection.flow.state === 'ERROR') {
      return connection.flow.error || 'Tab Google Flow đang báo lỗi. Hãy kiểm tra tab Flow và làm mới.';
    }
    if (connection.flow.state === 'DISCONNECTED' || !connection.flow.url) {
      return 'Chưa tìm thấy tab Google Flow. Hãy mở https://flow.google.com/ trong tab khác rồi làm mới trạng thái.';
    }
    if (connection.flow.state === 'PROJECT_REQUIRED' || !connection.flow.projectId) {
      return 'Google Flow đã mở nhưng chưa ở trong dự án. Hãy chọn hoặc tạo một dự án trong Flow.';
    }
    if (block?.code === 'PROJECT_MISMATCH') {
      return block.message;
    }
    if (!connection.activeProject?.projectId) {
      return 'Chọn hoặc tạo dự án Google Flow để mở khóa không gian làm việc.';
    }
    return block?.message || 'Chọn hoặc tạo dự án Google Flow để mở khóa không gian làm việc.';
  };

  const getTitle = () => {
    if (connection.account.state === 'CHECKING' || connection.flow.state === 'CHECKING') {
      return 'ĐANG KIỂM TRA KẾT NỐI…';
    }
    if (connection.account.state !== 'CONNECTED') {
      return 'CẦN KẾT NỐI TÀI KHOẢN';
    }
    if (connection.flow.state === 'DISCONNECTED' || !connection.flow.url) {
      return 'CẦN MỞ TAB FLOW';
    }
    if (connection.flow.state === 'ERROR') {
      return 'LỖI KẾT NỐI';
    }
    if (isMismatch) {
      return 'DỰ ÁN KHÔNG KHỚP';
    }
    return 'CẦN CHỌN DỰ ÁN';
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
                <Plus size={14} aria-hidden="true" /> {gateCreating ? 'Đang tạo dự án…' : 'Tạo dự án mới'}
              </button>
            )}
            <ProjectDropdown connection={connection} />
            <button type="button" className="fg-btn" onClick={() => { void connection.refreshFlow(); void connection.refreshAccount(); }}>
              Làm mới trạng thái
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
  if (accountState !== 'CONNECTED') return null;
  const known = typeof credits?.credits === 'number' && Number.isFinite(credits.credits) && credits.credits >= 0;
  const text = known ? `${credits!.credits!.toLocaleString('vi-VN')} cr` : '— cr';
  const resetText = formatCreditsResetLabel(credits?.resetAt);
  const title = known
    ? [
      `${credits!.credits!.toLocaleString('vi-VN')} tín dụng Google Flow`,
      resetText,
      'Bấm để làm mới',
    ].filter(Boolean).join(' · ')
    : `${credits?.error || 'Chưa đọc được số dư tín dụng'} · Bấm để làm mới`;

  return (
    <button
      type="button"
      className={`connection-pill credits-pill ${known ? (credits!.credits === 0 ? 'zero' : 'known') : 'unknown'}`}
      onClick={onRefresh}
      title={title}
      aria-label={known ? `Số dư: ${credits!.credits!.toLocaleString('vi-VN')} tín dụng Google Flow` : 'Số dư tín dụng chưa xác định'}
    >
      <Coins size={13} aria-hidden="true" />
      <span className="credits-value">{text}</span>
    </button>
  );
}

export { accountPillLabel, flowPillLabel };
export type { ActiveProjectState };
