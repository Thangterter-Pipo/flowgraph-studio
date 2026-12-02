// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  ProjectDropdown,
  ProjectGateOverlay,
  accountPillLabel,
  flowPillLabel,
} from '../../src/ui/studio/ProjectGate';
import type { StudioConnection } from '../../src/ui/studio/useStudioConnection';

// A minimal StudioConnection stub. Only the fields each test touches need to be
// realistic; the rest are inert defaults.
function makeConnection(overrides: Partial<StudioConnection> = {}): StudioConnection {
  return {
    account: { state: 'CONNECTED', email: 'user@example.com', credits: 100 },
    flow: { state: 'READY', url: 'https://flow.google.com/project/abc', projectId: 'abc12345' },
    activeProject: { projectId: 'abc12345', projectName: 'My Project', selectedAt: '2026-01-01T00:00:00.000Z' },
    isCanvasUnlocked: true,
    runBlockReason: undefined,
    projects: [],
    projectsLoading: false,
    projectsError: undefined,
    refreshProjects: vi.fn(),
    refreshFlow: vi.fn(),
    refreshAccount: vi.fn(),
    createProject: vi.fn(),
    selectProject: vi.fn(),
    ...overrides,
  } as unknown as StudioConnection;
}

describe('ProjectGate label helpers', () => {
  it('accountPillLabel reflects connection state', () => {
    expect(accountPillLabel('CHECKING')).toContain('kiểm tra');
    expect(accountPillLabel('CONNECTED', 'a@b.com', 42)).toContain('a@b.com');
    expect(accountPillLabel('CONNECTED', 'a@b.com', 42)).toContain('42');
    expect(accountPillLabel('SESSION_EXPIRED')).toContain('hết hạn');
  });

  it('flowPillLabel shows a truncated project id when ready', () => {
    expect(flowPillLabel('READY', 'abcdefgh-ijkl')).toContain('abcdefgh');
    expect(flowPillLabel('PROJECT_REQUIRED')).toContain('Cần dự án');
  });
});

describe('ProjectGateOverlay — fail-closed canvas lock', () => {
  it('renders children directly when the canvas is unlocked', () => {
    const connection = makeConnection({ isCanvasUnlocked: true });
    render(
      <ProjectGateOverlay connection={connection}>
        <div data-testid="canvas">CANVAS</div>
      </ProjectGateOverlay>,
    );
    expect(screen.getByTestId('canvas')).toBeInTheDocument();
    // No gate overlay dialog when unlocked.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a minimal lock screen when no project is active without local offline bypass', () => {
    const connection = makeConnection({ isCanvasUnlocked: false, activeProject: undefined });
    render(
      <ProjectGateOverlay connection={connection}>
        <div data-testid="canvas">CANVAS</div>
      </ProjectGateOverlay>,
    );
    expect(screen.getByText('Chưa có dự án')).toBeInTheDocument();
    // The real canvas must not render behind the minimal lock screen.
    expect(screen.queryByTestId('canvas')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Làm việc Cục bộ/i })).not.toBeInTheDocument();
  });

  it('shows the gate dialog with a project selector when locked but a project exists', () => {
    const connection = makeConnection({
      isCanvasUnlocked: false,
      account: { state: 'CONNECTED', email: 'u@e.com', credits: 5 } as StudioConnection['account'],
      flow: { state: 'READY', url: 'https://flow.google.com/x', projectId: 'abc12345' } as StudioConnection['flow'],
      activeProject: { projectId: 'abc12345', projectName: 'P', selectedAt: '2026-01-01T00:00:00.000Z' },
    });
    render(
      <ProjectGateOverlay connection={connection}>
        <div data-testid="canvas">CANVAS</div>
      </ProjectGateOverlay>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('CẦN CHỌN DỰ ÁN')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Làm việc Cục bộ/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đóng' })).not.toBeInTheDocument();
  });

  it('never allows bypassing DỰ ÁN KHÔNG KHỚP mismatch gate via close or offline button', () => {
    const connection = makeConnection({
      isCanvasUnlocked: false,
      account: { state: 'CONNECTED', email: 'u@e.com', credits: 5 } as StudioConnection['account'],
      flow: { state: 'READY', url: 'https://flow.google.com/project/live-proj', projectId: 'live-proj' } as StudioConnection['flow'],
      activeProject: { projectId: 'studio-proj', projectName: 'Studio Project', selectedAt: '2026-01-01T00:00:00.000Z' },
      runBlockReason: {
        code: 'PROJECT_MISMATCH',
        message: 'Dự án Studio studio-p… không khớp dự án Flow đang mở live-pro….',
      },
    });
    render(
      <ProjectGateOverlay connection={connection}>
        <div data-testid="canvas">CANVAS</div>
      </ProjectGateOverlay>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('DỰ ÁN KHÔNG KHỚP')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Làm việc Cục bộ/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đóng' })).not.toBeInTheDocument();
  });

  it('keeps gate fail-closed on Escape and never renders offline bypass when disconnected', () => {
    const disconnected = makeConnection({
      isCanvasUnlocked: false,
      account: { state: 'DISCONNECTED' } as StudioConnection['account'],
      flow: { state: 'DISCONNECTED' } as StudioConnection['flow'],
      activeProject: { projectId: 'studio-proj', projectName: 'Studio Project', selectedAt: '2026-01-01T00:00:00.000Z' },
      runBlockReason: { code: 'ACCOUNT_DISCONNECTED', message: 'Chưa kết nối.' },
    });
    const { rerender } = render(
      <ProjectGateOverlay connection={disconnected}>
        <div data-testid="canvas">CANVAS</div>
      </ProjectGateOverlay>,
    );
    const dialog = screen.getByRole('dialog');
    expect(screen.queryByRole('button', { name: /Làm việc Cục bộ/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đóng' })).not.toBeInTheDocument();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    const mismatched = makeConnection({
      isCanvasUnlocked: false,
      account: { state: 'CONNECTED', email: 'u@e.com', credits: 5 } as StudioConnection['account'],
      flow: { state: 'READY', url: 'https://flow.google.com/project/other-proj', projectId: 'other-proj' } as StudioConnection['flow'],
      activeProject: { projectId: 'studio-proj', projectName: 'Studio Project', selectedAt: '2026-01-01T00:00:00.000Z' },
      runBlockReason: { code: 'PROJECT_MISMATCH', message: 'Không khớp dự án.' },
    });
    rerender(
      <ProjectGateOverlay connection={mismatched}>
        <div data-testid="canvas">CANVAS</div>
      </ProjectGateOverlay>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('DỰ ÁN KHÔNG KHỚP')).toBeInTheDocument();
  });
});

describe('ProjectDropdown — create flow', () => {
  it('creates a new project in 1 click without requiring a title input', () => {
    const createProject = vi.fn();
    const connection = makeConnection({ createProject });
    render(<ProjectDropdown connection={connection} />);

    // Open the dropdown.
    fireEvent.click(screen.getByText('My Project'));

    expect(screen.queryByPlaceholderText(/Nhập tên dự án/i)).not.toBeInTheDocument();
    const createBtn = screen.getByRole('button', { name: /Tạo dự án mới/i });
    expect(createBtn).not.toBeDisabled();

    fireEvent.click(createBtn);
    expect(createProject).toHaveBeenCalledWith('');
  });

  it('exposes 1-click Tạo dự án mới directly on ProjectGateOverlay when Flow is connected', () => {
    const createProject = vi.fn();
    render(
      <ProjectGateOverlay
        connection={makeConnection({
          isCanvasUnlocked: false,
          flow: { state: 'PROJECT_REQUIRED', url: 'https://flow.google.com/' } as StudioConnection['flow'],
          createProject,
        })}
      >
        <div />
      </ProjectGateOverlay>,
    );

    const createBtn = screen.getByRole('button', { name: /Tạo dự án mới/i });
    fireEvent.click(createBtn);
    expect(createProject).toHaveBeenCalledWith('');
  });

  it('does not open the menu while a run is locked', () => {
    const connection = makeConnection();
    render(<ProjectDropdown connection={connection} runLocked />);
    const trigger = screen.getByRole('button', { name: /My Project/i });
    fireEvent.click(trigger);
    // Trigger is disabled and the menu never opens.
    expect(trigger).toBeDisabled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('shows only project items without red partial/error banner, truncated IDs, or redundant close button when projects exist', () => {
    const connection = makeConnection({
      projects: [
        { projectId: 'be520186-1234-5678-90ab-cdef12345678', projectTitle: 'Tháng 12 02 - 15:55' },
      ],
      projectsError: 'Danh sách chỉ bao gồm các dự án đang hiển thị ở trang Google Flow.',
    });
    render(<ProjectDropdown connection={connection} />);

    fireEvent.click(screen.getByRole('button', { name: /My Project/i }));

    expect(screen.getByText('Tháng 12 02 - 15:55')).toBeInTheDocument();
    expect(screen.queryByText(/Danh sách chỉ bao gồm/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/be520186/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Chưa có dự án/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đóng danh sách dự án/i })).not.toBeInTheDocument();
  });

  it('shows "Chưa có dự án" only when no projects exist and closes when clicking outside', () => {
    const connection = makeConnection({
      projects: [],
      projectsLoading: false,
      projectsError: undefined,
    });
    render(
      <div>
        <button type="button">Outside</button>
        <ProjectDropdown connection={connection} />
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: /My Project/i }));
    expect(screen.getByText('Chưa có dự án')).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
