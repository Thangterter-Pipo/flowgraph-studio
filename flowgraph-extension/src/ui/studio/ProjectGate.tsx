// ProjectGate (FG-0205) — full canvas lock overlay + project dropdown/create UI.
// When the canvas is locked the user sees PROJECT REQUIRED and can select or
// create a real Google Flow project before the runtime will accept a Run.
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Coins, FolderKanban, Plus, RefreshCcw, X } from 'lucide-react';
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
    <span className={`fg-status-dot ${state}`} />
    {icon}
    <span className="connection-label">{label}</span>
    {onRefresh && <RefreshCcw size={11} className="connection-refresh" />}
  </>;

  if (onRefresh) {
    return (
      <button
        type="button"
        className={`connection-pill ${state} ${className ?? ''}`}
        onClick={onRefresh}
        title={title ?? 'Bấm để làm mới'}
      >
        {content}
      </button>
    );
  }

  return <div className={`connection-pill ${state} ${className ?? ''}`} title={title} role="status">{content}</div>;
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
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus(); };

  const isOpen = open && !runLocked;

  useEffect(() => { if (isOpen) menu.current?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)')?.focus(); }, [isOpen]);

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
    <div className="project-dropdown" onKeyDown={event => {
      event.stopPropagation();
      if (isImeComposing(event)) return;
      if (event.key === 'Escape' && isOpen) { event.preventDefault(); if (!busy.current) close(); }
    }} onKeyUp={event => event.stopPropagation()}>
      <button
        ref={trigger}
        className="fg-btn project-dropdown-trigger"
        disabled={runLocked}
        title={runLocked ? 'Dừng workflow trước khi đổi dự án' : undefined}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => { if (runLocked || busy.current) return; if (isOpen) close(); else { setOpen(true); setActionError(undefined); if (!connection.projects.length && !connection.projectsLoading) void refresh(); } }}
      >
        <FolderKanban size={13} />
        <span className="project-dropdown-active">{activeId ? connection.activeProject?.projectName ?? 'Dự án Flow' : 'Chọn dự án'}</span>
        <ChevronDown size={12} />
      </button>
      {isOpen && (
        <div ref={menu} className="project-dropdown-menu" role="menu" aria-busy={creating}>
          <div className="project-menu-head">
            <strong>DỰ ÁN GOOGLE FLOW</strong>
            <button className="fg-icon-btn" disabled={creating || connection.projectsLoading} onClick={() => void refresh()} title="Làm mới danh sách dự án" aria-label="Làm mới danh sách dự án"><RefreshCcw size={12} /></button>
            <button className="fg-icon-btn" disabled={creating} onClick={close} aria-label="Đóng danh sách dự án"><X size={12} /></button>
          </div>
          {actionError && <p role="alert">{actionError}</p>}
          <div className="project-menu-list">
            {connection.projectsLoading && <div className="project-menu-note" role="status" aria-live="polite">Đang tải danh sách dự án…</div>}
            {!connection.projectsLoading && connection.projectsError && <div className="project-menu-note error">{connection.projectsError}</div>}
            {!connection.projectsLoading && !connection.projectsError && connection.projects.length === 0 && <div className="project-menu-note">Chưa có dự án — tạo một dự án bên dưới.</div>}
            {connection.projects.map((project: ProjectInfo) => (
              <button
                className={`project-menu-item ${project.projectId === activeId ? 'active' : ''}`}
                key={project.projectId}
                onClick={() => void select(project.projectId)}
                disabled={runLocked || creating}
              >
                <span className="project-menu-item-name">{project.projectTitle}</span>
                <span className="project-menu-item-id">{project.projectId.slice(0, 8)}…</span>
                {project.projectId === activeId && <Check size={12} className="project-menu-item-check" />}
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
              <Plus size={13} /> {creating ? 'Đang tạo…' : 'Tạo dự án mới'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ProjectGateOverlay({ connection, onOfflineBypassChange, children }: {
  connection: StudioConnection;
  onOfflineBypassChange?: (active: boolean) => void;
  children: React.ReactNode;
}) {
  const [localBypass, setLocalBypass] = useState(false);
  const [gateCreating, setGateCreating] = useState(false);
  const [gateError, setGateError] = useState<string>();
  const block = connection.runBlockReason;
  const isMismatch = block?.code === 'PROJECT_MISMATCH';
  const effectiveOfflineBypass = localBypass && !isMismatch && !connection.isCanvasUnlocked;
  const canQuickCreate =
    connection.account.state === 'CONNECTED'
    && connection.flow.state !== 'DISCONNECTED'
    && connection.flow.state !== 'ERROR'
    && Boolean(connection.flow.url)
    && !isMismatch;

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

  useEffect(() => {
    onOfflineBypassChange?.(effectiveOfflineBypass);
  }, [effectiveOfflineBypass, onOfflineBypassChange]);

  // Fail-closed: PROJECT KHÔNG KHỚP mismatch gate must never be bypassed by offline mode.
  if (connection.isCanvasUnlocked || effectiveOfflineBypass) return <>{children}</>;
  // Studio chỉ được mở từ lịch sử hoặc sau khi tạo Project trong Sidepanel.
  // Nếu người dùng mở trực tiếp studio.html, không dựng canvas/gate card giả;
  // giữ một màn hình khóa tối giản cho tới khi có Project được chọn thật, hoặc cho phép chuyển sang chế độ cục bộ.
  if (!connection.activeProject?.projectId) {
    return (
      <div className="canvas-project-required" role="status" aria-live="polite">
        <FolderKanban size={32} style={{ opacity: 0.6, marginBottom: 8 }} />
        <strong>Chưa có dự án</strong>
        <span>Chọn hoặc tạo dự án trên Google Flow, hoặc làm việc ở chế độ Cục bộ để tạo đồ thị và dùng Thư viện Media máy tính.</span>
        {gateError && <p role="alert" style={{ color: 'var(--danger-text)', marginTop: 8 }}>{gateError}</p>}
        <div style={{ marginTop: 14, display: 'flex', gap: 8 }}>
          {canQuickCreate && (
            <button
              type="button"
              className="fg-btn fg-btn-primary"
              disabled={gateCreating}
              onClick={() => void handleGateCreate()}
            >
              <Plus size={14} /> {gateCreating ? 'Đang tạo dự án…' : 'Tạo dự án mới'}
            </button>
          )}
          <button
            type="button"
            className={canQuickCreate ? 'fg-btn' : 'fg-btn fg-btn-primary'}
            onClick={() => setLocalBypass(true)}
          >
            Làm việc Cục bộ (Offline)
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
      return 'Hãy kết nối tài khoản Google và mở Google Flow để mở khóa không gian làm việc, hoặc tiếp tục làm việc độc lập ở chế độ Cục bộ.';
    }
    if (connection.flow.state === 'ERROR') {
      return connection.flow.error || 'Tab Google Flow đang báo lỗi. Hãy kiểm tra tab Flow và làm mới.';
    }
    if (connection.flow.state === 'DISCONNECTED' || !connection.flow.url) {
      return 'Chưa tìm thấy tab Google Flow. Hãy mở https://flow.google.com/ trong tab khác hoặc làm việc Cục bộ.';
    }
    if (connection.flow.state === 'PROJECT_REQUIRED' || !connection.flow.projectId) {
      return 'Google Flow đã mở nhưng chưa ở trong dự án. Hãy mở một dự án trong Flow hoặc làm việc Cục bộ.';
    }
    if (block?.code === 'PROJECT_MISMATCH') {
      return block.message;
    }
    if (!connection.activeProject?.projectId) {
      return 'Chọn hoặc tạo dự án Google Flow để mở khóa không gian làm việc, hoặc bấm làm việc Cục bộ.';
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
      {children}
      <div className="canvas-gate-overlay" role="dialog" aria-modal="true" aria-labelledby="canvas-gate-title" aria-describedby="canvas-gate-description" aria-busy={connection.account.state === 'CHECKING' || connection.flow.state === 'CHECKING'}>
        <div className="canvas-gate-card">
          {!isMismatch && (
            <button
              type="button"
              className="canvas-gate-close-btn"
              onClick={() => setLocalBypass(true)}
              title="Bỏ qua & Làm việc Cục bộ"
              aria-label="Đóng"
            >
              <X size={15} />
            </button>
          )}
          <FolderKanban size={30} />
          <h2 id="canvas-gate-title">{getTitle()}</h2>
          <p id="canvas-gate-description" role="status" aria-live="polite">{getExplanation()}</p>
          {gateError && <p role="alert" style={{ color: 'var(--danger-text)', marginTop: 8 }}>{gateError}</p>}
          <div className="canvas-gate-actions">
            {canQuickCreate && (
              <button
                type="button"
                className="fg-btn fg-btn-primary"
                disabled={gateCreating}
                onClick={() => void handleGateCreate()}
              >
                <Plus size={14} /> {gateCreating ? 'Đang tạo dự án…' : 'Tạo dự án mới'}
              </button>
            )}
            <ProjectDropdown connection={connection} />
            <button type="button" className="fg-btn" onClick={() => { void connection.refreshFlow(); void connection.refreshAccount(); }}>
              Làm mới trạng thái
            </button>
            {!isMismatch && (
              <button type="button" className={canQuickCreate ? 'fg-btn' : 'fg-btn fg-btn-primary'} onClick={() => setLocalBypass(true)}>
                Làm việc Cục bộ (Offline)
              </button>
            )}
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
