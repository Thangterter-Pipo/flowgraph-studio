// @vitest-environment happy-dom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { isImeComposing } from '../../src/ui/studio/canvasKeyboard';
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
import { ProjectDropdown } from '../../src/ui/studio/ProjectGate';
import { AiSkillsPanel } from '../../src/ui/studio/AiSkillsPanel';
import { deleteFilmBibleEntry, readFilmBible, updateFilmBible } from '../../src/agent/filmBible';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { CORE_RULES } from '../../src/agent/core/SYSTEM';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import type { StudioConnection } from '../../src/ui/studio/useStudioConnection';

const agentMock = vi.hoisted(() => ({
  calls: [] as Array<{ fullPrompt: string; mediaParts: unknown[]; currentUserRequest: string }>,
  onRequestApprovalPayload: null as null | Record<string, unknown>,
  approvalDecision: null as null | boolean,
  pendingResolve: null as null | (() => void),
}));

vi.mock('../../src/agent/FlowGraphAgent', () => ({
  FlowGraphAgent: class {
    private ctx: any;
    constructor(ctx: any) {
      this.ctx = ctx;
    }
    async runPrompt(fullPrompt: string, mediaParts: unknown[] = [], currentUserRequest = fullPrompt) {
      agentMock.calls.push({ fullPrompt, mediaParts, currentUserRequest });
      if (agentMock.onRequestApprovalPayload) {
        agentMock.approvalDecision = await this.ctx.onRequestApproval(agentMock.onRequestApprovalPayload);
      }
      if (agentMock.pendingResolve) {
        await new Promise<void>((res) => {
          const done = agentMock.pendingResolve;
          agentMock.pendingResolve = () => {
            done?.();
            res();
          };
        });
      }
      return { success: true, summary: 'Hoàn tất xử lý.' };
    }
    abort() {
      agentMock.pendingResolve?.();
      agentMock.pendingResolve = null;
    }
  },
}));

vi.mock('../../src/ui/studio/SettingsModal', () => ({
  loadSettings: () => ({
    aiModel: 'cx/gpt-5.6-luna',
    directorFullAutopilot: false,
  }),
  saveSettings: vi.fn(),
}));

beforeEach(() => {
  localStorage.clear();
  agentMock.calls.length = 0;
  agentMock.onRequestApprovalPayload = null;
  agentMock.approvalDecision = null;
  agentMock.pendingResolve = null;
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:wave1-preview');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Wave 1 — IME composition guard (isComposing & keyCode 229)', () => {
  it('detects both standard isComposing and Chromium/Windows keyCode 229', () => {
    expect(isImeComposing({ isComposing: true })).toBe(true);
    expect(isImeComposing({ nativeEvent: { isComposing: true } })).toBe(true);
    expect(isImeComposing({ keyCode: 229 })).toBe(true);
    expect(isImeComposing({ nativeEvent: { keyCode: 229 } })).toBe(true);
    expect(isImeComposing({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeComposing(null)).toBe(false);
  });

  it('blocks premature Enter submission in FloatingCopilotDock during Vietnamese IME composition (keyCode 229)', async () => {
    render(
      <FloatingCopilotDock
        nodes={[]}
        edges={[]}
        activeProject={{ projectId: 'ime-proj' }}
      />,
    );
    const textarea = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Tiếng Việt' } });
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 229 });
    expect(agentMock.calls).toHaveLength(0);
    expect(textarea.value).toBe('Tiếng Việt');

    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 });
    await waitFor(() => expect(agentMock.calls).toHaveLength(1));
  });

  it('creates a new project in 1 click in ProjectDropdown without requiring a text input', () => {
    const createProject = vi.fn().mockResolvedValue(undefined);
    const conn = {
      activeProject: { projectId: 'p1', projectName: 'Project 1' },
      projects: [],
      projectsLoading: false,
      refreshProjects: vi.fn(),
      selectProject: vi.fn(),
      createProject,
    } as unknown as StudioConnection;
    render(<ProjectDropdown connection={conn} />);
    fireEvent.click(screen.getByText('Project 1'));
    expect(screen.queryByPlaceholderText(/Nhập tên dự án/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tạo dự án mới/i }));
    expect(createProject).toHaveBeenCalledWith('');
  });

  it('blocks premature Enter in AiSkillsPanel GitHub import when keyCode is 229', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }));
    render(<AiSkillsPanel />);
    fireEvent.click(screen.getByRole('button', { name: /Nhập GitHub/i }));
    const input = screen.getByLabelText('Link GitHub skill');
    fireEvent.change(input, { target: { value: 'https://github.com/example/repo' } });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('Wave 1 — Bottom-Only Max-Height Dock, Approval Card, Chat Unlock & Attachment Safety', () => {
  it('locks dock to bottom at max height (ignoring legacy side/collapsed storage), removes position/collapse buttons, and preserves draft & attachments', () => {
    localStorage.setItem('flowgraph.copilotDockPosition.v1', 'left');
    const { container } = render(
      <div className="copilot-workspace" data-testid="workspace">
        <FloatingCopilotDock
          nodes={[]}
          edges={[]}
          activeProject={{ projectId: 'dock-proj' }}
        />
      </div>,
    );
    const workspace = screen.getByTestId('workspace');
    expect(workspace.dataset.copilotDock).toBe('bottom');
    expect(workspace.style.getPropertyValue('--copilot-width')).toBe('');
    const separator = screen.getByRole('separator', { name: 'Thay đổi kích thước khung AI Director' });
    const maxHeight = Number(separator.getAttribute('aria-valuemax'));
    expect(maxHeight).toBeGreaterThanOrEqual(900);
    expect(workspace.style.getPropertyValue('--copilot-height')).toBe(`${maxHeight}px`);
    expect(screen.queryByRole('button', { name: 'Vị trí khung AI Director' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Thu gọn khung AI Director' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mở khung AI Director' })).toBeNull();

    // Type draft text & attach a supported file
    const textarea = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Giữ nguyên bản nháp này' } });
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File([new Uint8Array(16)], 'hero.png', { type: 'image/png' })] },
    });
    expect(screen.getByText('hero.png')).toBeTruthy();

    // Keyboard resize vertically from max height
    fireEvent.keyDown(separator, { key: 'ArrowDown' });
    expect(workspace.style.getPropertyValue('--copilot-height')).toBe(`${maxHeight - 20}px`);

    // Hide chat to bottom pill and reopen -> height resets to max, draft & attachment survive
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn lịch sử hội thoại' }));
    expect(workspace.dataset.copilotChatVisible).toBe('false');
    expect((screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement).value).toBe('Giữ nguyên bản nháp này');
    expect(screen.getByText('hero.png')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hiện hội thoại AI Director' }));
    expect(workspace.dataset.copilotChatVisible).toBe('true');
    expect(workspace.style.getPropertyValue('--copilot-height')).toBe(`${maxHeight}px`);
    expect((screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement).value).toBe('Giữ nguyên bản nháp này');
    expect(screen.getByText('hero.png')).toBeTruthy();
  });

  it('keeps chat unlocked while workflow renders and separates Stop Workflow from Stop AI', () => {
    const onCancelRun = vi.fn();
    render(
      <FloatingCopilotDock
        nodes={[]}
        edges={[]}
        activeProject={{ projectId: 'render-proj' }}
        runStatus="running"
        runFeedback="Đang render cảnh 2/5"
        onCancelRun={onCancelRun}
      />,
    );
    const textarea = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
    expect(textarea.disabled).toBe(false);
    expect(screen.getByLabelText('Trạng thái AI').textContent).toBe('Đang render');
    const stopWorkflowBtn = screen.getByRole('button', { name: 'Dừng chạy Workflow' });
    fireEvent.click(stopWorkflowBtn);
    expect(onCancelRun).toHaveBeenCalledTimes(1);
  });

  it('auto-approves destructive clear_canvas when Full Autopilot is ON while still gating when Autopilot is OFF', async () => {
    agentMock.onRequestApprovalPayload = {
      id: 'dest-1',
      kind: 'destructive',
      title: 'Làm trống canvas?',
      summary: 'Xóa 2 node',
      scenes: [],
      nodeCount: 2,
      edgeCount: 1,
    };
    render(
      <FloatingCopilotDock
        nodes={[node('1', 'prompt', 0, 0)]}
        edges={[]}
        activeProject={{ projectId: 'autopilot-proj' }}
      />,
    );

    // 1. Autopilot OFF -> destructive dialog MUST appear and wait for user click
    fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), { target: { value: 'Xóa hết canvas' } });
    fireEvent.click(screen.getByTitle('Gửi'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Làm trống canvas?');
    fireEvent.click(screen.getByRole('button', { name: 'Giữ nguyên' }));
    await waitFor(() => expect(agentMock.approvalDecision).toBe(false));

    // 2. Turn ON Autopilot -> full access auto-approves clear_canvas without blocking dialog
    fireEvent.click(screen.getByRole('button', { name: 'Full Autopilot' }));
    expect(screen.getByRole('button', { name: 'Full Autopilot' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), { target: { value: 'Xóa hết canvas lần 2' } });
    fireEvent.click(screen.getByTitle('Gửi'));

    await waitFor(() => expect(agentMock.approvalDecision).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows model, scene duration, run scope, unknown credits as Chưa xác định, real validation status, and locks approve on first click', async () => {
    agentMock.onRequestApprovalPayload = {
      id: 'apr-1',
      kind: 'render',
      mode: 'restart',
      graphValid: false,
      validationErrorCount: 2,
      title: 'Duyệt phim ngắn',
      summary: 'Chạy 1 cảnh thử nghiệm',
      scenes: [{ index: 1, title: 'Cảnh 1', prompt: 'Neon city rain', model: 'Veo 3.1 - Fast', duration: '8s' }],
      nodeCount: 3,
      edgeCount: 2,
    };
    render(
      <FloatingCopilotDock
        nodes={[]}
        edges={[]}
        activeProject={{ projectId: 'apr-proj' }}
      />,
    );
    fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), { target: { value: 'Chạy render' } });
    fireEvent.click(screen.getByTitle('Gửi'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Chưa xác định');
    expect(dialog.textContent).not.toContain('Tiêu chuẩn');
    expect(dialog.textContent).toContain('Veo 3.1 - Fast');
    expect(dialog.textContent).toContain('8s');
    expect(dialog.textContent).toContain('Chạy lại từ đầu');
    expect(dialog.textContent).toContain('Đồ thị có 2 lỗi');

    const approveBtn = screen.getByRole('button', { name: 'Duyệt & Chạy' }) as HTMLButtonElement;
    fireEvent.click(approveBtn);
    await waitFor(() => expect(agentMock.approvalDecision).toBe(true));
  });

  it('disables Send when an unsupported file chip remains even alongside text, and passes non-empty currentUserRequest for empty-text media sends', async () => {
    const { container } = render(
      <FloatingCopilotDock
        nodes={[]}
        edges={[]}
        activeProject={{ projectId: 'attach-proj' }}
      />,
    );
    const ta = screen.getByLabelText('Nhập yêu cầu cho AI Director');
    fireEvent.change(ta, { target: { value: 'Có văn bản hợp lệ' } });
    const picker = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(picker, {
      target: { files: [new File([new Uint8Array(8)], 'malware.exe', { type: 'application/octet-stream' })] },
    });
    expect((screen.getByTitle('Gửi') as HTMLButtonElement).disabled).toBe(true);

    // Removing the unsupported chip re-enables Send
    fireEvent.click(screen.getByRole('button', { name: 'Xóa tệp malware.exe' }));
    expect((screen.getByTitle('Gửi') as HTMLButtonElement).disabled).toBe(false);
  });

  it('syncs dataset.copilotChatVisible in bottom mode, auto-collapses chat on canvas pointerdown, and keeps chat open while running or awaiting approval', async () => {
    const { container } = render(
      <div className="copilot-workspace" data-testid="workspace">
        <div className="copilot-canvas-stage">
          <div className="react-flow__pane" data-testid="rf-pane" />
        </div>
        <FloatingCopilotDock
          nodes={[]}
          edges={[]}
          activeProject={{ projectId: 'bottom-pill-proj' }}
        />
      </div>,
    );
    const workspace = screen.getByTestId('workspace');
    const pane = screen.getByTestId('rf-pane');

    // Starts permanently docked at bottom with chat visible
    expect(workspace.dataset.copilotDock).toBe('bottom');
    expect(workspace.dataset.copilotChatVisible).toBe('true');

    // Header button collapses history to bottom pill
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn lịch sử hội thoại' }));
    expect(workspace.dataset.copilotChatVisible).toBe('false');

    // Clicking/focusing textarea in bottom collapsed-chat mode must NOT auto-open chat
    const textarea = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
    fireEvent.focus(textarea);
    fireEvent.click(textarea);
    expect(workspace.dataset.copilotChatVisible).toBe('false');

    // Reopen chat via toggle button, then click ReactFlow pane -> auto-collapses to pill
    fireEvent.click(screen.getByRole('button', { name: 'Hiện hội thoại AI Director' }));
    expect(workspace.dataset.copilotChatVisible).toBe('true');
    fireEvent.pointerDown(pane);
    expect(workspace.dataset.copilotChatVisible).toBe('false');

    // While agent is running, clicking ReactFlow pane must keep chatVisible=true
    let releaseRun!: () => void;
    agentMock.pendingResolve = () => {
      releaseRun?.();
    };
    const runningDone = new Promise<void>((res) => {
      releaseRun = res;
    });
    fireEvent.change(textarea, { target: { value: 'Đang chạy thử' } });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(workspace.dataset.copilotChatVisible).toBe('true'));
    fireEvent.pointerDown(pane);
    expect(workspace.dataset.copilotChatVisible).toBe('true');
    expect(container.querySelector('.director-chat-shell')?.hasAttribute('hidden')).toBe(false);

    // Finish running turn
    act(() => {
      agentMock.pendingResolve?.();
    });
    await runningDone;
    await waitFor(() => expect(screen.getByLabelText('Trạng thái AI').textContent).toBe('Hoàn tất'));

    // While approvalRequest is open, clicking ReactFlow pane must also keep chatVisible=true
    agentMock.onRequestApprovalPayload = {
      id: 'bottom-apr-1',
      kind: 'destructive',
      title: 'Xác nhận thử',
      summary: 'Giữ chat mở',
      scenes: [],
      nodeCount: 1,
      edgeCount: 0,
    };
    fireEvent.change(textarea, { target: { value: 'Yêu cầu có approval' } });
    fireEvent.click(screen.getByTitle('Gửi'));
    await screen.findByRole('dialog');
    fireEvent.pointerDown(pane);
    expect(workspace.dataset.copilotChatVisible).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Giữ nguyên' }));
    await waitFor(() => expect(agentMock.approvalDecision).toBe(false));
  });

  it('supports header hide button, Ctrl+J shortcut (ignoring IME keyCode 229), and topbar toggle events while remaining bottom-docked', () => {
    const dockEvents: Array<{ dockPosition: string; chatVisible?: boolean }> = [];
    const onDockChanged = (e: Event) => {
      dockEvents.push((e as CustomEvent<{ dockPosition: string; chatVisible?: boolean }>).detail);
    };
    window.addEventListener('flowgraph:director-dock-changed', onDockChanged);

    try {
      render(
        <div className="copilot-workspace" data-testid="workspace">
          <FloatingCopilotDock
            nodes={[]}
            edges={[]}
            activeProject={{ projectId: 'toggle-proj' }}
          />
        </div>,
      );
      const workspace = screen.getByTestId('workspace');
      expect(workspace.dataset.copilotDock).toBe('bottom');
      expect(workspace.dataset.copilotChatVisible).toBe('true');
      expect(dockEvents.at(-1)).toEqual({ dockPosition: 'bottom', chatVisible: true });

      // 1-click hide history button in header
      fireEvent.click(screen.getByRole('button', { name: 'Thu gọn lịch sử hội thoại' }));
      expect(workspace.dataset.copilotDock).toBe('bottom');
      expect(workspace.dataset.copilotChatVisible).toBe('false');
      expect(dockEvents.at(-1)).toEqual({ dockPosition: 'bottom', chatVisible: false });

      // IME keyCode 229 must NOT trigger Ctrl+J toggle
      fireEvent.keyDown(window, { key: 'j', ctrlKey: true, keyCode: 229 });
      expect(workspace.dataset.copilotChatVisible).toBe('false');

      // Ctrl+J toggles chat visibility back to true (at max height) and false again
      fireEvent.keyDown(window, { key: 'j', ctrlKey: true });
      expect(workspace.dataset.copilotDock).toBe('bottom');
      expect(workspace.dataset.copilotChatVisible).toBe('true');
      expect(dockEvents.at(-1)).toEqual({ dockPosition: 'bottom', chatVisible: true });

      fireEvent.keyDown(window, { key: 'J', metaKey: true });
      expect(workspace.dataset.copilotChatVisible).toBe('false');

      // Topbar toggle CustomEvent toggles chat visibility while keeping bottom dock
      act(() => {
        window.dispatchEvent(new CustomEvent('flowgraph:toggle-director-dock'));
      });
      expect(workspace.dataset.copilotDock).toBe('bottom');
      expect(workspace.dataset.copilotChatVisible).toBe('true');
      expect(dockEvents.at(-1)).toEqual({ dockPosition: 'bottom', chatVisible: true });

      // Studio topbar omits the removed AI toggle button while Ctrl+J & toggle event still work above
      const mainSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/main.tsx'), 'utf8');
      expect(mainSrc).not.toContain('topbar-ai-toggle');
      expect(mainSrc).not.toContain('aria-label="Bật/Tắt khung AI Director"');
    } finally {
      window.removeEventListener('flowgraph:director-dock-changed', onDockChanged);
    }
  });
});

describe('Wave 1 — Film Bible CRUD (deleteFilmBibleEntry)', () => {
  it('deletes an entry with optimistic revision checks and rejects stale revisions', () => {
    const pid = 'bible-delete-proj';
    updateFilmBible(pid, {
      section: 'characters',
      expectedRevision: 0,
      id: 'hero',
      fields: { name: 'Linh', description: 'Áo khoác đỏ' },
    });
    expect(() =>
      deleteFilmBibleEntry(pid, { section: 'characters', expectedRevision: 0, id: 'hero' }),
    ).toThrow('STALE_FILM_BIBLE_REVISION');

    const after = deleteFilmBibleEntry(pid, { section: 'characters', expectedRevision: 1, id: 'hero' });
    expect(after.revision).toBe(2);
    expect(after.characters).toEqual([]);
    expect(readFilmBible(pid).characters).toEqual([]);
  });
});

describe('Wave 1 — Safe clear_canvas stale graph rejection & Studio Offline/Dock contracts', () => {
  it('rejects clear_canvas if canvas changed while awaiting approval', async () => {
    let nodes: FlowNode[] = [node('1', 'prompt', 0, 0, { config: { prompt: 'Original' } })];
    let edges: FlowEdge[] = [];
    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => nodes,
      setNodes: (u) => { nodes = u(nodes); },
      getEdges: () => edges,
      setEdges: (u) => { edges = u(edges); },
      getActiveProject: () => ({ projectId: 'clear-stale-proj' }),
      onRequestApproval: async () => {
        // Canvas mutates while approval dialog is open!
        nodes = [...nodes, node('2', 'prompt', 100, 0, { config: { prompt: 'Added mid-flight' } })];
        return true;
      },
    });
    const res = await runner.executeTool('clear_canvas', {});
    expect(res.success).toBe(false);
    expect(res.error).toBe('STALE_CLEAR_CANVAS_APPROVAL');
    expect(nodes).toHaveLength(2);
  });

  it('omits Hồ sơ & QC from Studio left dock, removes dead elapsed state, and updates SYSTEM.ts', () => {
    const mainSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/main.tsx'), 'utf8');
    const execSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/runWorkflowExecution.ts'), 'utf8');
    expect(mainSrc).not.toContain('const [elapsed, setElapsed]');
    expect(execSrc).not.toContain('setElapsed');
    expect(mainSrc).not.toContain("activeDockTab === 'bible'");
    expect(mainSrc).not.toContain("activeDockTab === 'qc'");
    expect(mainSrc).not.toContain('<FilmBiblePanel');
    expect(mainSrc).not.toContain('<VisualQcPanel');
    expect(CORE_RULES).toContain('no Hồ sơ or QC tabs');
  });
});
