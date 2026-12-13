// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useDirectorFollowScroll, nearChatBottom } from '../../src/ui/studio/useDirectorFollowScroll';
import { DirectorChatContent } from '../../src/ui/studio/DirectorChatContent';
import { DirectorExecutionTrace } from '../../src/ui/studio/DirectorExecutionTrace';
import type { AgentStep } from '../../src/agent/types';
import { FloatingCopilotDock, publicStepDetails, publicStepTitle } from '../../src/ui/studio/FloatingCopilotDock';
import { routeDirectorIntent } from '../../src/agent/router/IntentRouter';
function Harness({ text, visible = true }: { text: string; visible?: boolean }) {
    const { streamRef, flowRef, following, onScroll, onWheel, resume } = useDirectorFollowScroll(visible, 'project');
    return <><div data-testid="stream" hidden={!visible} ref={streamRef} onScroll={onScroll} onWheel={onWheel}><div ref={flowRef}>{text}</div></div>{!following && <button onClick={resume}>Latest</button>}</>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe('Director chat follow & content UX', () => {
    it('follows content growth at the bottom, pauses while reading, and resumes explicitly', async () => {
        let callback: ResizeObserverCallback | undefined;
        vi.stubGlobal('ResizeObserver', class { constructor(cb: ResizeObserverCallback) { callback = cb; } observe() { } disconnect() { } });
        const v = render(<Harness text="initial" />);
        const stream = screen.getByTestId('stream'); let height = 1000, top = 0;
        Object.defineProperties(stream, { scrollHeight: { get: () => height, configurable: true }, clientHeight: { get: () => 200, configurable: true }, scrollTop: { get: () => top, set: (v: number) => { top = Math.max(0, Math.min(height - 200, v)); }, configurable: true } });
        const growth = async (h: number, text: string) => { height = h; v.rerender(<Harness text={text} />); act(() => callback?.([], {} as ResizeObserver)); };
        await growth(1100, 'token one');
        await waitFor(() => expect(top).toBe(900));
        await growth(1300, 'tool result');
        await waitFor(() => expect(top).toBe(1100));
        top = 400; fireEvent.scroll(stream); expect(screen.getByText('Latest')).toBeTruthy();
        await growth(1500, 'more tokens');
        await new Promise(r => setTimeout(r, 50)); expect(top).toBe(400);
        fireEvent.click(screen.getByText('Latest')); await waitFor(() => expect(top).toBe(1300));
        await growth(1600, 'final'); await waitFor(() => expect(top).toBe(1400));
        expect(screen.queryByText('Latest')).toBeNull();
    });
    it('cancels queued follow when the reader wheels upward', async () => {
        let callback: ResizeObserverCallback | undefined; vi.stubGlobal('ResizeObserver', class { constructor(cb: ResizeObserverCallback) { callback = cb; } observe() { } disconnect() { } });
        render(<Harness text="initial" />); const stream = screen.getByTestId('stream'); let top = 800;
        Object.defineProperties(stream, { scrollHeight: { get: () => 1200 }, clientHeight: { get: () => 200 }, scrollTop: { get: () => top, set: (v: number) => { top = v } } });
        act(() => callback?.([], {} as ResizeObserver)); fireEvent.wheel(stream, { deltaY: -100 });
        await new Promise(r => setTimeout(r, 60)); expect(top).toBe(800);
        expect(screen.getByText('Latest')).toBeTruthy();
    });
    it('preserves manual scroll position across panel visibility changes', async () => {
        const v = render(<Harness text="history" />);
        const stream = screen.getByTestId('stream'); let top = 0;
        Object.defineProperties(stream, { scrollHeight: { get: () => 1000 }, clientHeight: { get: () => stream.hidden ? 0 : 200 }, scrollTop: { get: () => top, set: (v: number) => { top = v; } } });
        await waitFor(() => expect(top).toBe(1000));
        top = 300; fireEvent.scroll(stream); expect(screen.getByText('Latest')).toBeTruthy();
        v.rerender(<Harness text="history" visible={false} />); top = 0; fireEvent.scroll(stream);
        v.rerender(<Harness text="new content" visible />);
        expect(top).toBe(300); expect(screen.getByText('Latest')).toBeTruthy();
    });
    it('accepts fractional pixel positions at the bottom', () => { expect(nearChatBottom({ scrollHeight: 1000, clientHeight: 200, scrollTop: 799.3 })).toBe(true); expect(nearChatBottom({ scrollHeight: 1000, clientHeight: 200, scrollTop: 700 })).toBe(false); });
    it('copies exact code including blank lines, not fence or language', async () => {
        const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
        Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
        render(<DirectorChatContent text={'~~~'.replace(/~/g, String.fromCharCode(96)) + 'ts\nconst x=1;\n\n\n  const y=2;\n' + String.fromCharCode(96).repeat(3)} />);
        fireEvent.click(screen.getByRole('button', { name: 'Sao chép mã' }));
        await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith('const x=1;\n\n\n  const y=2;'));
        await waitFor(() => expect(screen.getByText('Đã sao chép')).toBeTruthy());
    });
    it('does not falsely report clipboard success', async () => {
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }, configurable: true });
        render(<DirectorChatContent text={String.fromCharCode(96).repeat(3) + '\nconst x=1;\n' + String.fromCharCode(96).repeat(3)} />);
        fireEvent.click(screen.getByRole('button', { name: 'Sao chép mã' })); await waitFor(() => expect(screen.getByText('Sao chép thất bại')).toBeTruthy());
    });
    it('keeps the tool detail identity through running to finished and shows elapsed duration', () => {
        const call: AgentStep = { id: '1', timestamp: 1000, type: 'tool_call', title: 'tool', toolName: 'validate_graph', toolArgs: { nodeId: '6' } };
        const done: AgentStep = { id: '2', timestamp: 4000, type: 'tool_result', title: 'result', toolName: 'validate_graph', toolResult: { valid: true, errorCount: 0 } };
        const v = render(<DirectorExecutionTrace steps={[call]} status="running" active />);
        const row = v.container.querySelector('details')!; row.open = true; expect(row.open).toBe(true);
        v.rerender(<DirectorExecutionTrace steps={[call, done]} status="success" active />);
        expect(v.container.querySelector('details')).toBe(row); expect(row.open).toBe(true); expect(screen.getByText('3s')).toBeTruthy();
        expect(screen.getByText('Hoàn thành')).toBeTruthy(); expect(row.textContent).toContain('"valid": true'); row.open = false; expect(row.open).toBe(false);
    });
    it('renders live failure diagnostics with redacted secrets', () => {
        const result: AgentStep = { id: 'failure', timestamp: 1000, type: 'tool_result', title: 'result', toolName: 'plan_video_workflow', toolResult: {
            success: false, error: 'PLAN_FAILED', message: 'Repair the plan Bearer fakeBearerToken123',
            fixInstruction: 'Retry the shot apiKey=fakeApiToken123', blockingIssues: ['INVALID_SHOT: missing action'], problems: ['Missing scene'],
        } };
        const { container } = render(<DirectorExecutionTrace steps={[result]} status="error" active />);
        const detail = container.querySelector('details')!;
        detail.open = true;
        const output = detail.querySelector('pre')?.textContent ?? '';
        expect(screen.getByText('Có lỗi')).toBeTruthy();
        expect(JSON.parse(output)).toMatchObject({ message: 'Repair the plan Bearer [REDACTED]', fixInstruction: 'Retry the shot apiKey=[REDACTED]', blockingIssues: ['INVALID_SHOT: missing action'], problems: ['Missing scene'] });
        expect(output).not.toContain('fakeBearerToken123');
        expect(output).not.toContain('fakeApiToken123');
    });
    it('shows actionable diagnostics for a successfully returned but blocked plan', () => {
        const result: AgentStep = { id: 'blocked', timestamp: 1000, type: 'tool_result', title: 'result', toolName: 'plan_video_workflow', toolResult: {
            success: true, buildable: false, blockingIssues: ['INVALID_OBJECT_LEDGER: screenplay.objectLedger.initialObjects[0]'],
            fixInstruction: 'Correct the ledger and replan',
        } };
        const { container } = render(<DirectorExecutionTrace steps={[result]} status="error" active />);
        expect(container.querySelector('pre')?.textContent).toContain('screenplay.objectLedger.initialObjects[0]');
        expect(container.querySelector('pre')?.textContent).toContain('Correct the ledger and replan');
    });
    it('expands once across the single-line wrap threshold without jittering back and forth', () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ font: '', measureText: (text: string) => ({ width: text.length * 8 }) } as unknown as CanvasRenderingContext2D));
        const { container } = render(<FloatingCopilotDock nodes={[]} edges={[]} setNodes={vi.fn()} setEdges={vi.fn()} activeProject={undefined} onFitView={vi.fn()} isCanvasLocked={false} onRunWorkflow={vi.fn()} onCancelRun={vi.fn()} />);
        const footer = container.querySelector('footer.copilot-panel-composer')!;
        const ta = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
        Object.defineProperties(ta, {
            clientWidth: { configurable: true, get: () => footer.classList.contains('composer-expanded') ? 660 : 280 },
            scrollHeight: { configurable: true, get: () => { const w = ta.value.length * 8; const limit = footer.classList.contains('composer-expanded') ? 640 : 270; return w > limit ? 46 : 25; } },
        });
        let expanded = footer.classList.contains('composer-expanded');
        let transitions = 0;
        for (let len = 1; len <= 60; len += 1) {
            fireEvent.change(ta, { target: { value: 'a'.repeat(len) } });
            expect(ta.style.overflowY).toBe('hidden');
            const now = footer.classList.contains('composer-expanded');
            if (now !== expanded) { transitions += 1; expanded = now; }
        }
        expect(transitions).toBe(1);
        expect(footer.classList.contains('composer-expanded')).toBe(true);
        // Still stays expanded near the boundary (33*8=264 >= 280-32)
        fireEvent.change(ta, { target: { value: 'a'.repeat(33) } });
        expect(footer.classList.contains('composer-expanded')).toBe(true);
        // Collapses smoothly once well below single-line width - 32px hysteresis
        fireEvent.change(ta, { target: { value: 'a'.repeat(25) } });
        expect(footer.classList.contains('composer-expanded')).toBe(false);
        fireEvent.change(ta, { target: { value: '' } });
        expect(footer.classList.contains('composer-expanded')).toBe(false);
    });
    it('opens slash skill autocomplete on /, filters by query, inserts on Enter without sending, and closes on Escape', () => {
        render(<FloatingCopilotDock nodes={[]} edges={[]} setNodes={vi.fn()} setEdges={vi.fn()} activeProject={{ projectId: 'proj-1', projectName: 'Test' }} onFitView={vi.fn()} isCanvasLocked={false} onRunWorkflow={vi.fn()} onCancelRun={vi.fn()} />);
        const ta = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
        fireEvent.change(ta, { target: { value: '/', selectionStart: 1 } });
        const listbox = screen.getByRole('listbox', { name: 'Chọn kỹ năng AI' });
        expect(listbox).toBeTruthy();
        expect(ta.getAttribute('aria-expanded')).toBe('true');

        fireEvent.change(ta, { target: { value: '/cinematog', selectionStart: 10 } });
        const options = screen.getAllByRole('option');
        expect(options).toHaveLength(1);
        expect(options[0].textContent).toContain('/cinematography');

        fireEvent.keyDown(ta, { key: 'Enter' });
        expect(ta.value).toBe('/cinematography ');
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(ta.getAttribute('aria-expanded')).toBe('false');

        fireEvent.change(ta, { target: { value: '/', selectionStart: 1 } });
        expect(screen.getByRole('listbox', { name: 'Chọn kỹ năng AI' })).toBeTruthy();
        fireEvent.keyDown(ta, { key: 'Escape' });
        expect(screen.queryByRole('listbox')).toBeNull();
    });

    it('preserves trailing space when flowgraph:director-prompt inserts a slash skill without reopening the popup', () => {
        render(<FloatingCopilotDock nodes={[]} edges={[]} setNodes={vi.fn()} setEdges={vi.fn()} activeProject={{ projectId: 'proj-1', projectName: 'Test' }} onFitView={vi.fn()} isCanvasLocked={false} onRunWorkflow={vi.fn()} onCancelRun={vi.fn()} />);
        const ta = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
        act(() => {
            window.dispatchEvent(new CustomEvent('flowgraph:director-prompt', { detail: { prompt: '/cinematography ', autoSend: false } }));
        });
        expect(ta.value).toBe('/cinematography ');
        expect(screen.queryByRole('listbox', { name: 'Chọn kỹ năng AI' })).toBeNull();
    });

 it('renders sticky-ready scrollable table with row-count meta when table exceeds 4 data rows',()=>{
  const makeTable=(rows:number)=>[
   '| Shot | Prompt |',
   '| --- | --- |',
   ...Array.from({length:rows},(_,i)=>`| #${i+1} | Cảnh ${i+1} |`),
  ].join('\n');

  const {container,rerender}=render(<DirectorChatContent text={makeTable(4)}/>);
  expect(container.querySelector('.director-chat-table-card')).toBeTruthy();
  const wrap=container.querySelector('.director-chat-table-wrap') as HTMLElement;
  expect(wrap).toBeTruthy();
  expect(wrap.getAttribute('tabindex')).toBe('0');
  expect(wrap.getAttribute('role')).toBe('region');
  const headers=[...container.querySelectorAll('.director-chat-table thead th')];
  expect(headers).toHaveLength(2);
  expect(headers.every((th)=>th.getAttribute('scope')==='col')).toBe(true);
  expect(container.querySelector('.director-table-toolbar-meta')).toBeNull();

  rerender(<DirectorChatContent text={makeTable(8)}/>);
  const meta=container.querySelector('.director-table-toolbar-meta');
  expect(meta).toBeTruthy();
  expect(meta?.textContent).toBe('8 dòng · 2 cột');
 });

 it('renders responsive wide table attributes and opens/closes expanded table modal', () => {
  const wideTable = [
   '| Shot | Góc máy | Thời lượng | Hành động | Chế độ |',
   '| --- | --- | --- | --- | --- |',
   '| 01 | Close-up | 4s | Tay mở cửa | keyframe_i2v |',
   '| 02 | Wide | 6s | Nhân vật bước vào | t2v |',
  ].join('\n');

  const { container } = render(<DirectorChatContent text={wideTable} />);
  const table = container.querySelector('.director-chat-table')!;
  expect(table.getAttribute('data-wide-table')).toBe('true');
  const firstCell = container.querySelector('.director-chat-table tbody td')!;
  expect(firstCell.getAttribute('data-col-label')).toBe('Shot');

  const expandBtn = screen.getByRole('button', { name: 'Mở rộng bảng' });
  fireEvent.click(expandBtn);
  const dialog = screen.getByRole('dialog', { name: 'Bảng phân cảnh chi tiết' });
  expect(dialog).toBeTruthy();

  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Bảng phân cảnh chi tiết' })).toBeNull();
 });

 it('shows contextual empty starter chips, slash button trigger, locked banner, 2-step clear confirmation, and message actions', async () => {
  const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  localStorage.setItem(
   'flowgraph.director.chat.v1.proj-ux-1',
   JSON.stringify([
    { id: 'u1', role: 'user', text: 'Tạo 3 cảnh phim' },
    { id: 'a1', role: 'assistant', text: 'Đã tạo xong 3 cảnh.' },
   ]),
  );

  const { container, rerender } = render(
   <div className="copilot-workspace">
    <FloatingCopilotDock
     nodes={[]}
     edges={[]}
     activeProject={{ projectId: 'proj-ux-1' }}
     isCanvasLocked={false}
    />
   </div>,
  );

  // Permanently docked at bottom with chat toggle visible and no side/collapse controls
  expect(container.querySelector('.copilot-workspace')?.getAttribute('data-copilot-dock')).toBe('bottom');
  expect(screen.queryByRole('button', { name: 'Vị trí khung AI Director' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Thu gọn khung AI Director' })).toBeNull();
  expect(container.querySelector('.director-chat-toggle')).toBeTruthy();

  // Per-message copy & reuse actions
  fireEvent.click(screen.getByRole('button', { name: 'Sao chép tin nhắn' }));
  await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith('Tạo 3 cảnh phim'));
  fireEvent.click(screen.getByRole('button', { name: 'Dùng lại tin nhắn' }));
  const ta = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
  expect(ta.value).toBe('Tạo 3 cảnh phim');

  // "/" skill button inserts slash cleanly and opens listbox
  fireEvent.change(ta, { target: { value: '', selectionStart: 0 } });
  fireEvent.click(screen.getByRole('button', { name: 'Mở danh sách kỹ năng AI' }));
  expect(ta.value).toBe('/');
  expect(screen.getByRole('listbox', { name: 'Chọn kỹ năng AI' })).toBeTruthy();
  fireEvent.keyDown(ta, { key: 'Escape' });

  // 2-step clear confirmation prevents accidental wipe on single click
  fireEvent.click(screen.getByRole('button', { name: 'Xóa hội thoại' }));
  expect(screen.getByText('Tạo 3 cảnh phim')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xóa hội thoại' }));
  expect(screen.queryByText('Tạo 3 cảnh phim')).toBeNull();

  // Empty state stays clean without quick-suggestion starter chips
  expect(container.querySelector('.director-empty-suggestions')).toBeNull();
  expect(container.querySelector('.director-starter-chip')).toBeNull();

  // Locked banner renders clearly when canvas is locked
  rerender(
   <div className="copilot-workspace">
    <FloatingCopilotDock
     nodes={[]}
     edges={[]}
     activeProject={{ projectId: 'proj-ux-1' }}
     isCanvasLocked
    />
   </div>,
  );
  expect(container.querySelector('.copilot-locked-banner')).toBeTruthy();
 });

 it('maps live status labels accurately to actual route and tool instead of claiming image/workflow building during Q&A chat', () => {
  const recipeRoute = routeDirectorIntent('hướng dẫn làm món gà kho xả ớt');
  expect(recipeRoute.route).toBe('chat');

  const mkStep = (overrides: Partial<AgentStep>): AgentStep => ({
   id: 's1',
   timestamp: 1000,
   type: 'thought',
   title: '',
   ...overrides,
  });

  expect(publicStepDetails(mkStep({ title: 'Khởi động Đạo diễn AI' }))).toBe('');
  expect(publicStepDetails(mkStep({ title: `Director OS · ${recipeRoute.route}` }))).toBe('Đang suy luận');
  expect(publicStepDetails(mkStep({ title: '⚡ Full Autopilot đang bật' }))).toBe('');
  expect(publicStepDetails(mkStep({ title: 'Director OS · production' }))).toBe('Đang lên kịch bản & cấu trúc workflow');
  expect(publicStepDetails(mkStep({ title: 'Director OS · repair' }))).toBe('Đang chẩn đoán lỗi workflow');
  expect(publicStepTitle(mkStep({ type: 'tool_call', toolName: 'plan_video_workflow' }))).toBe('Đang lập kế hoạch video');
  expect(publicStepTitle(mkStep({ type: 'tool_call', toolName: 'build_planned_video' }))).toBe('Đang dựng workflow theo kế hoạch');
 });
});