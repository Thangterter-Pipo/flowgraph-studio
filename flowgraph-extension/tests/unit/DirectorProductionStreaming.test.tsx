// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
import { MAX_DIRECTOR_TEXT_BYTES } from '../../src/agent/directorContextBudget';
import { parseChatSSE } from '../../src/agent/directorStreaming';
import { node } from '../../src/ui/studio/model';
vi.mock('../../src/ui/studio/SettingsModal', () => ({ loadSettings: () => ({ aiGatewayUrl: 'http://127.0.0.1:10100/v1', aiApiKey: 'fixture-local-key', aiModel: 'fixture' }), saveSettings: vi.fn() }));
const enc = new TextEncoder();
const event = (delta: unknown, finish_reason: unknown = null) => enc.encode('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\r\n\r\n');
type Connection = { controller: ReadableStreamDefaultController<Uint8Array>; signal: AbortSignal; closed: boolean; body: any };
const connections: Connection[] = [];
const dispatch = vi.fn();
const wait = () => new Promise(r => setTimeout(r, 35));
function append(c: Connection, d: unknown, finish: unknown = null) { c.controller.enqueue(event(d, finish)); }
function finish(c: Connection, reason = 'stop') { append(c, {}, reason); c.controller.enqueue(enc.encode('data: [DONE]\r\n\r\n')); c.controller.close(); c.closed = true; }
function renderDock() { return render(<FloatingCopilotDock nodes={[node('p', 'prompt', 0, 0, { config: { prompt: 'fixture' } })]} edges={[]} activeProject={{ projectId: 'sse-isolated' }} onRunWorkflow={dispatch} />); }
async function send(text: string) { const before = connections.length; fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), { target: { value: text } }); fireEvent.click(screen.getByTitle('Gửi')); await waitFor(() => expect(connections.length).toBe(before + 1)); expect((screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement).value).toBe(''); return connections.at(-1)!; }
beforeEach(() => {
    localStorage.clear(); connections.length = 0; dispatch.mockClear(); vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
        const signal = options.signal as AbortSignal; const body = JSON.parse(options.body as string); expect(body.stream).toBe(true);
        let c: Connection; const stream = new ReadableStream<Uint8Array>({ start(controller) { c = { controller, signal, closed: false, body }; connections.push(c); signal.addEventListener('abort', () => { if (!c.closed) { c.closed = true; try { controller.error(Error('aborted')); } catch { } } }, { once: true }); } });
        return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
    }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('Production Director SSE lifecycle', () => {
    it('renders actual partial text and tool tokens before execution, then final Markdown', async () => {
        renderDock(); const c = await send('Chỉ đọc canvas và kiểm tra, không render.');
        await act(async () => { append(c, { content: 'Đang đọc ' }); await wait(); }); await screen.findByLabelText('Phản hồi đang truyền'); expect(screen.getByLabelText('Phản hồi đang truyền').textContent).toContain('Đang đọc');
        await act(async () => { append(c, { content: 'canvas.' }); append(c, { tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'get_current_graph', arguments: '{' } }] }); await wait(); });
        await waitFor(() => expect(document.querySelector('.director-tool-partial')).toBeTruthy()); expect(document.querySelector('.director-tool-partial')?.textContent).toContain('1 ký tự'); expect(document.querySelector('.director-tool-row:not(.director-tool-partial)')).toBeNull();
        await act(async () => { append(c, { tool_calls: [{ index: 0, function: { arguments: '}' } }] }); append(c, {}, 'tool_calls'); c.controller.close(); c.closed = true; });
        await waitFor(() => expect(connections.length).toBe(2)); expect(document.querySelector('.director-tool-row:not(.director-tool-partial)')).toBeTruthy();
        const next = connections[1]; await act(async () => { append(next, { content: '**Hoàn tất**' }); await wait(); finish(next); });
        await waitFor(() => expect(screen.getByText('Hoàn tất', { selector: '.director-chat-formatted strong' })).toBeTruthy());
        expect(document.querySelector('.director-chat-draft')).toBeNull(); expect(dispatch).not.toHaveBeenCalled();
    });
    it('Stop aborts HTTP and ignores late completion; allows a new turn exactly once', async () => {
        renderDock(); const c = await send('Trả lời ngắn'); await act(async () => { append(c, { content: 'Đang gửi' }); await wait(); }); fireEvent.click(screen.getByTitle('Dừng AI suy nghĩ')); await waitFor(() => expect(c.signal.aborted).toBe(true)); expect(screen.getAllByText('Đã dừng yêu cầu.')).toHaveLength(1); expect(document.querySelector('.director-chat-draft')).toBeNull(); expect((screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement).value).toBe('');
        const next = await send('Yêu cầu mới'); await act(async () => { append(next, { content: 'Kết quả mới' }); finish(next); }); await screen.findByText('Kết quả mới'); expect(screen.getAllByText('Đã dừng yêu cầu.')).toHaveLength(1); expect(document.querySelector('.director-chat-draft')).toBeNull();
    });
    it('never executes unfinished or invalid tool JSON', async () => {
        renderDock(); const c = await send('Chỉ đọc'); await act(async () => { append(c, { tool_calls: [{ index: 0, id: 'bad', function: { name: 'clear_canvas', arguments: '{' } }] }); finish(c, 'tool_calls'); });
        await waitFor(() => expect(screen.getByTitle('Gửi')).toBeTruthy()); expect((screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement).value).toBe(''); expect(document.querySelector('.director-tool-row:not(.director-tool-partial) .director-tool-name code')).toBeNull(); expect(dispatch).not.toHaveBeenCalled();
    });
    it('shows approval only after a complete tool call; rejecting never dispatches render', async () => {
        renderDock(); const c = await send('Yêu cầu duyệt render, không tự khởi chạy.');
        const payload = { title: 'Fixture 100 credits', summary: 'Chi phí fixture 100 credit, yêu cầu xác nhận.', scenes: [], estimatedCredits: '100 fixture credits', mode: 'restart' };
        await act(async () => { append(c, { tool_calls: [{ index: 0, id: 'approve', function: { name: 'request_render_approval', arguments: JSON.stringify(payload).slice(0, 30) } }] }); await wait(); });
        expect(screen.queryByRole('dialog')).toBeNull(); await act(async () => { append(c, { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(payload).slice(30) } }] }); finish(c, 'tool_calls'); });
        const reject = await screen.findByRole('button', { name: 'Chỉnh sửa' }); expect(screen.getByRole('dialog')).toBeTruthy(); fireEvent.click(reject);
        await waitFor(() => expect(connections.length).toBe(2)); const next = connections[1]; await act(async () => { append(next, { content: 'Không render.' }); finish(next); }); await waitFor(() => expect(screen.getByTitle('Gửi')).toBeTruthy()); expect(dispatch).not.toHaveBeenCalled();
    });
    it('transmits the entire long prompt and preserves its history', async () => {
        const v = renderDock(); const text = 'Chỉ đọc, không render. ' + 'Nội dung kỹ thuật kiểm thử. '.repeat(1800) + ' END_LONG_PROMPT_123';
        expect(text.length).toBeGreaterThan(30000); const c = await send(text); expect(c.body.messages.find((m: any) => m.role === 'user').content).toBe(text);
        await act(async () => { append(c, { content: 'Đã nhận.' }); finish(c); }); await screen.findByText('Đã nhận.');
        const stored = JSON.parse(localStorage.getItem('flowgraph.director.chat.v1.sse-isolated') || '[]'); expect(stored[0].text).toBe(text);
        v.unmount(); renderDock(); expect(document.body.textContent).toContain('END_LONG_PROMPT_123'); expect(connections).toHaveLength(1);
    });
    it('rejects oversized input before dispatch without losing the draft', async () => {
        renderDock(); const text = 'x'.repeat(MAX_DIRECTOR_TEXT_BYTES + 1); const field = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement; fireEvent.change(field, { target: { value: text } }); fireEvent.click(screen.getByTitle('Gửi')); await wait(); expect(connections).toHaveLength(0); expect(field.value).toBe(text);
    });
    it('partial argument previews never reveal prompt or token values', async () => {
        const bytes = ['data: ' + JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'add_node', arguments: JSON.stringify({ kind: 'prompt', config: { prompt: 'PRIVATE PROMPT', token: 'PRIVATE TOKEN' } }) } }] }, finish_reason: 'tool_calls' }] }) + '\n\n', 'data: [DONE]\n\n']; const seen: any[] = [];
        const stream = new ReadableStream<Uint8Array>({ start(c) { bytes.forEach(x => c.enqueue(enc.encode(x))); c.close(); } }); await parseChatSSE(stream, undefined, x => seen.push(x)); expect(JSON.stringify(seen)).not.toContain('PRIVATE'); expect(seen.at(-1).tools[0].fields.kind).toBe('prompt');
    });
    it('keeps streamed prose visible across completion-gate continuation rounds and preserves partial streamed text on turn error', async () => {
        renderDock();
        const c1 = await send('Tạo video 8 giây cảnh bình minh trên biển.');
        await act(async () => { append(c1, { content: 'Kịch bản mở đầu: ánh nắng bình minh chiếu qua mặt biển.' }); await wait(); });
        expect(document.querySelector('.director-chat-draft')?.textContent).toContain('Kịch bản mở đầu');
        // Finish round 1 without tool calls so CompletionGate triggers round 2; streamed prose must NOT vanish!
        await act(async () => { finish(c1, 'stop'); });
        await waitFor(() => expect(connections.length).toBe(2));
        await act(async () => { await wait(); });
        expect(document.querySelector('.director-chat-draft')?.textContent).toContain('Kịch bản mở đầu');
        // Fail round 2 with an unrecoverable mid-stream error; previously streamed text must remain readable in chat history!
        const c2 = connections[1];
        await act(async () => {
            c2.controller.enqueue(enc.encode('data: {"error":{"message":"Quota exceeded"}}\r\n\r\n'));
            c2.controller.enqueue(enc.encode('data: [DONE]\r\n\r\n'));
            c2.controller.close();
            c2.closed = true;
            await wait();
        });
        await waitFor(() => expect(document.querySelector('.director-chat-draft')).toBeNull());
        expect(document.body.textContent).toContain('Kịch bản mở đầu: ánh nắng bình minh chiếu qua mặt biển.');
        expect(document.body.textContent).toContain('Quota exceeded');
    });
});
