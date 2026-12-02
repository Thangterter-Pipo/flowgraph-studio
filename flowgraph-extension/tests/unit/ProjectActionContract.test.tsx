// @vitest-environment happy-dom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectDropdown, ProjectGateOverlay } from '../../src/ui/studio/ProjectGate';
import { useStudioConnection, type StudioConnection } from '../../src/ui/studio/useStudioConnection';
import { CreateProjectDialog, SidepanelView } from '../../src/ui/sidepanel/Sidepanel';
import { createSidepanelController } from '../../src/ui/sidepanel/controller';
const mocks = vi.hoisted(() => ({ healthCheck: vi.fn(), listProjects: vi.fn(), selectProject: vi.fn(), createProject: vi.fn(), openStudio: vi.fn() }));
vi.mock('../../src/adapters/google-flow/GoogleFlowAdapter', () => ({ RealGoogleFlowAdapter: class {
  healthCheck = mocks.healthCheck; listProjects = mocks.listProjects; selectProject = mocks.selectProject; createProject = mocks.createProject;
} }));
vi.mock('../../src/ui/sidepanel/navigation', () => ({ openStudio: mocks.openStudio, openFlow: vi.fn(), studioIsOpen: vi.fn() }));
const old = { projectId: 'old', projectName: 'Old', selectedAt: 'before' };
const health = { account: { state: 'CONNECTED' as const }, flow: { state: 'READY' as const, projectId: 'old', url: 'https://flow.google.com/project/old' } };
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: Error) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); localStorage.setItem('flowgraph.activeProject', JSON.stringify(old)); mocks.healthCheck.mockResolvedValue(health); mocks.openStudio.mockResolvedValue(undefined); });
describe('explicit project action contract', () => {
  it('does not publish a stale URL project over the last successful selection', async () => {
    window.history.replaceState(null, '', '?projectId=stale&title=Stale');
    const { result, unmount } = renderHook(useStudioConnection);
    await waitFor(() => expect(result.current.flow.state).toBe('READY'));
    expect(result.current.activeProject).toEqual(old);
    expect(JSON.parse(localStorage.getItem('flowgraph.activeProject')!)).toEqual(old);
    unmount(); window.history.replaceState(null, '', '/');
  });
  it('observes Flow events without selecting or changing saved workflows', async () => {
    let listener!: (message: unknown) => void;
    vi.stubGlobal('chrome', { runtime: { onMessage: { addListener: (fn: typeof listener) => { listener = fn; }, removeListener: vi.fn() } } });
    localStorage.setItem('flowgraph.workflow.v1.old.main', 'saved graph');
    const { result, unmount } = renderHook(useStudioConnection);
    await waitFor(() => expect(result.current.flow.state).toBe('READY'));
    mocks.healthCheck.mockResolvedValue({ ...health, flow: { ...health.flow, projectId: 'other' } });
    await act(async () => listener({ type: 'FLOWGRAPH_EVENT', payload: { flow: { ...health.flow, projectId: 'other' } } }));
    expect(result.current.flow.projectId).toBe('other');
    expect(result.current.activeProject).toEqual(old);
    expect(JSON.parse(localStorage.getItem('flowgraph.activeProject')!)).toEqual(old);
    expect(localStorage.getItem('flowgraph.workflow.v1.old.main')).toBe('saved graph');
    unmount(); vi.unstubAllGlobals();
  });
  it('propagates select rejection and preserves the old project', async () => {
    mocks.selectProject.mockRejectedValue(new Error('select failed'));
    const { result } = renderHook(useStudioConnection);
    await act(async () => { await expect(result.current.selectProject('other')).rejects.toThrow('select failed'); });
    expect(result.current.activeProject).toEqual(old);
    expect(JSON.parse(localStorage.getItem('flowgraph.activeProject')!)).toEqual(old);
  });
  it('rejects a successful response confirming the wrong project', async () => {
    mocks.selectProject.mockResolvedValue({ projectId: 'different', selectedAt: 'now' });
    const { result } = renderHook(useStudioConnection);
    await act(async () => { await expect(result.current.selectProject('other')).rejects.toThrow(/khớp/i); });
    expect(result.current.activeProject).toEqual(old);
    expect(JSON.parse(localStorage.getItem('flowgraph.activeProject')!)).toEqual(old);
  });
  it('publishes selection only after adapter success', async () => {
    const pending = deferred<{ projectId: string; selectedAt: string }>(); mocks.selectProject.mockReturnValue(pending.promise);
    const { result } = renderHook(useStudioConnection);
    let work!: Promise<unknown>;
    act(() => { work = result.current.selectProject('other'); });
    expect(result.current.activeProject).toEqual(old);
    await act(async () => { pending.resolve({ projectId: 'other', selectedAt: 'now' }); await work; });
    expect(result.current.activeProject?.projectId).toBe('other');
  });
  it('does not treat partial DOM project listings as a red projectsError', async () => {
    mocks.listProjects.mockResolvedValue({
      projects: [{ projectId: 'be520186-aaaa', projectTitle: 'Tháng 12 02 - 15:55' }],
      partial: true,
      source: 'flow-dom',
    });
    const { result } = renderHook(useStudioConnection);
    await act(async () => { await result.current.refreshProjects(); });
    expect(result.current.projects).toHaveLength(1);
    expect(result.current.projectsError).toBeUndefined();
  });
});
function connection(overrides: Partial<StudioConnection> = {}): StudioConnection { return { ...health, activeProject: old, projects: [{ projectId: 'other', projectTitle: 'Other' }], projectsLoading: false, refreshing: false, refreshProjects: vi.fn().mockResolvedValue(undefined), refreshFlow: vi.fn(), refreshAccount: vi.fn(), selectProject: vi.fn(), createProject: vi.fn(), isCanvasUnlocked: false, runBlockReason: null, ...overrides }; }
describe('project UI async boundaries', () => {
  it('keeps a rejected create dialog open, isolates keys and releases busy for retry', async () => {
    const pending = deferred<void>(); const onCreate = vi.fn().mockReturnValue(pending.promise); const onClose = vi.fn(); const outer = vi.fn();
    render(<div onKeyDown={outer}><CreateProjectDialog busy={false} locked={false} onCreate={onCreate} onClose={onClose} /></div>);
    const dialog = screen.getByRole('dialog'); const form = dialog.querySelector('form')!;
    fireEvent.submit(form); fireEvent.submit(form);
    expect(onCreate).toHaveBeenCalledTimes(1); expect(form).toHaveAttribute('aria-busy', 'true');
    fireEvent.keyDown(dialog, { key: 'Escape' }); expect(onClose).not.toHaveBeenCalled(); expect(outer).not.toHaveBeenCalled();
    await act(async () => pending.reject(new Error('create failed')));
    expect(screen.getByRole('alert')).toHaveTextContent('create failed'); expect(form).toHaveAttribute('aria-busy', 'false');
    fireEvent.keyDown(dialog, { key: 'Escape' }); expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('retries opening the created project without creating another one on 1-click Tạo mới', async () => {
    const createProject = vi.fn().mockResolvedValue({ projectId: 'created', projectTitle: 'New film' });
    const selectProject = vi.fn().mockResolvedValue({ projectId: 'created', selectedAt: 'now' });
    const controller = createSidepanelController({ healthCheck: mocks.healthCheck, listProjects: async () => ({ projects: [], source: 'runtime' }), createProject, selectProject }, async () => false);
    await controller.refresh(); await controller.loadProjects();
    render(<SidepanelView state={controller.getSnapshot()} controller={controller} lastRun={null} />);
    mocks.healthCheck.mockResolvedValue({ ...health, flow: { ...health.flow, projectId: 'created' } });
    mocks.openStudio.mockRejectedValueOnce(new Error('window opening failed')).mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo mới' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('window opening failed'));
    fireEvent.click(screen.getByRole('button', { name: 'Tạo mới' }));
    await waitFor(() => expect(mocks.openStudio).toHaveBeenCalledTimes(2));
    expect(createProject).toHaveBeenCalledTimes(1);
    expect(mocks.openStudio).toHaveBeenLastCalledWith('created', 'New film');
  });
  it('opens Studio once only after the selected project is confirmed', async () => {
    const pending = deferred<{ projectId: string; selectedAt: string }>(); const selectProject = vi.fn().mockReturnValue(pending.promise);
    const controller = createSidepanelController({ healthCheck: mocks.healthCheck, listProjects: async () => ({ projects: [{ projectId: 'other', projectTitle: 'Other' }], source: 'runtime' }), selectProject }, async () => false);
    await controller.refresh(); await controller.loadProjects();
    render(<SidepanelView state={controller.getSnapshot()} controller={controller} lastRun={null} />);
    const button = screen.getByRole('button', { name: 'Chọn dự án Other' }); fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(selectProject).toHaveBeenCalledTimes(1)); expect(mocks.openStudio).not.toHaveBeenCalled();
    mocks.healthCheck.mockResolvedValue({ ...health, flow: { ...health.flow, projectId: 'other' } });
    await act(async () => pending.resolve({ projectId: 'other', selectedAt: 'now' }));
    expect(mocks.openStudio).toHaveBeenCalledTimes(1);
    expect(mocks.openStudio).toHaveBeenCalledWith('other', 'Other');
  });
  it('keeps dropdown open on failure, blocks duplicates and restores focus on Escape', async () => {
    const pending = deferred<typeof old>(); const selectProject = vi.fn().mockReturnValue(pending.promise);
    render(<ProjectDropdown connection={connection({ selectProject })} />);
    const trigger = screen.getByRole('button', { name: 'Old' }); fireEvent.click(trigger);
    const item = screen.getByRole('button', { name: /Other/ }); fireEvent.click(item); fireEvent.click(item);
    expect(selectProject).toHaveBeenCalledTimes(1); expect(screen.getByRole('menu')).toHaveAttribute('aria-busy', 'true');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }); expect(screen.getByRole('menu')).toBeInTheDocument();
    await act(async () => pending.reject(new Error('selection denied')));
    expect(screen.getByRole('alert')).toHaveTextContent('selection denied');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument(); expect(trigger).toHaveFocus();
  });
  it('catches create failure and prevents duplicate 1-click submission', async () => {
    const pending = deferred<typeof old>(); const createProject = vi.fn().mockReturnValue(pending.promise);
    render(<ProjectDropdown connection={connection({ createProject })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Old' }));
    const btn = screen.getByRole('button', { name: /Tạo dự án mới/i });
    fireEvent.click(btn); fireEvent.click(btn);
    expect(createProject).toHaveBeenCalledTimes(1);
    await act(async () => pending.reject(new Error('creation denied')));
    expect(screen.getByRole('alert')).toHaveTextContent('creation denied');
  });
  it('explains a Flow project 404 without claiming workflow loss', () => {
    render(<ProjectGateOverlay connection={connection({ flow: { state: 'PROJECT_REQUIRED', url: 'https://flow.google.com/404?reason=project' } })}><div /></ProjectGateOverlay>);
    expect(screen.getByText(/không tồn tại hoặc bạn không có quyền/i)).toBeInTheDocument();
  });
  it('does not open Studio on observed project changes or before selection succeeds', async () => {
    const pending = deferred<{ projectId: string; selectedAt: string }>();
    const controller = createSidepanelController({ healthCheck: mocks.healthCheck, listProjects: async () => ({ projects: [{ projectId: 'other', projectTitle: 'Other' }], source: 'runtime' }), selectProject: vi.fn().mockReturnValue(pending.promise) }, async () => false);
    await controller.refresh(); await controller.loadProjects();
    const view = render(<SidepanelView state={controller.getSnapshot()} controller={controller} lastRun={null} />);
    view.rerender(<SidepanelView state={{ ...controller.getSnapshot(), flow: { ...health.flow, projectId: 'observed' } }} controller={controller} lastRun={null} />);
    expect(mocks.openStudio).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Chọn dự án Other' }));
    expect(mocks.openStudio).not.toHaveBeenCalled();
    await act(async () => pending.reject(new Error('navigation failed')));
    expect(mocks.openStudio).not.toHaveBeenCalled(); expect(screen.getByRole('alert')).toHaveTextContent('navigation failed');
  });
});
