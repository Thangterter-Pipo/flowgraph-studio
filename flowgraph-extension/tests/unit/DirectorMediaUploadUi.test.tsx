// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AgentContentPart } from '../../src/agent/types';

const calls = vi.hoisted(() => ({
  requests: [] as { text: string; parts: any[] }[],
  prepared: [] as any[],
  reject: false,
}));
vi.mock('../../src/agent/FlowGraphAgent', () => ({
  FlowGraphAgent: class {
    async runPrompt(text: string, parts: any[] = []) {
      calls.requests.push({ text, parts });
      return { success: true, summary: 'Đã nhận hình ảnh thực tế.' };
    }
    abort() { }
  },
}));
vi.mock('../../src/ui/studio/SettingsModal', () => ({
  loadSettings: () => ({ aiModel: 'cx/gpt-6-astra' }), saveSettings: vi.fn(),
}));
vi.mock('../../src/agent/directorMedia', async importOriginal => {
  const actual = await importOriginal<typeof import('../../src/agent/directorMedia')>();
  return {
    ...actual, prepareDirectorMedia: vi.fn(async (input: any[]) => {
      calls.prepared.push(...input);
      if (calls.reject) throw Error('VIDEO_LOAD_FAILED - không giải mã được clip');
      return [{ type: 'text', text: 'Ảnh người dùng car.png' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/2Q==', detail: 'low' } }] as AgentContentPart[];
    })
  };
});
vi.mock('../../src/agent/docxText', async importOriginal => {
  const actual = await importOriginal<typeof import('../../src/agent/docxText')>();
  return {
    ...actual,
    extractDocxText: vi.fn(async () => 'Nội dung kịch bản'),
    extractDocxContent: vi.fn(async () => ({ text: 'Nội dung kịch bản', images: [] })),
  };
});
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
import { extractDocxContent } from '../../src/agent/docxText';
import { prepareDirectorMedia } from '../../src/agent/directorMedia';

const props = { activeProject: { projectId: 'multimodal-ui-smoke-project' } };
beforeEach(() => {
  localStorage.clear(); calls.requests.length = 0; calls.prepared.length = 0; calls.reject = false;
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:smoke');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => { });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe('Director media picker and actual send path', () => {
  it('uploads image File to AI and never persists base64 media in chat history', async () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File([new Uint8Array(64)], 'car.png', { type: 'image/png' });
    const picker = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(picker, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText('car.png')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), {
      target: { value: 'Phân tích màu sắc trong ảnh, không sửa graph' },
    });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    expect(calls.prepared[0].file).toBe(file);
    expect(calls.prepared[0].kind).toBe('image');
    expect(calls.requests[0].parts.some(x => x.type === 'image_url')).toBe(true);
    // The gateway mock can receive the request before the React effect
    // persists history and releases the temporary preview. Wait for those
    // observable completion conditions without weakening the privacy checks.
    await waitFor(() => {
      const transcript = localStorage.getItem('flowgraph.director.chat.v1.multimodal-ui-smoke-project') || '';
      expect(transcript).toContain('car.png');
      expect(transcript).toContain('Đã nhận hình ảnh thực tế.');
      expect(transcript).not.toContain('data:image');
      expect(transcript).not.toContain('/9j/2Q==');
      expect(URL.revokeObjectURL).toHaveBeenCalled();
    });
  });
  it('allows file-only image request with safe default and no graph mutation', async () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File([new Uint8Array(32)], 'car.png', { type: 'image/png' });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    expect(calls.requests[0].text).toContain('Không tự ý chỉnh workflow');
    expect(calls.requests[0].parts.some(p => p.type === 'image_url')).toBe(true);
  });
  it('can accept a video from file input as an AI-bound attachment', async () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File([new Uint8Array(64)], 'sample.mp4', { type: 'video/mp4' });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
    expect(screen.getByText('sample.mp4')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    expect(calls.prepared[0].kind).toBe('video');
  });
  it('can receive audio from user directly', async () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File([new Uint8Array(64)], 'voice.mp3', { type: 'audio/mpeg' });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
    expect(screen.getByText('voice.mp3')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    expect(calls.prepared[0].kind).toBe('audio');
  });
  it('keeps media attached and displays decoding error, never invoking AI', async () => {
    calls.reject = true;
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File([new Uint8Array(64)], 'bad.mp4', { type: 'video/mp4' });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('VIDEO_LOAD_FAILED'));
    expect(calls.requests).toHaveLength(0);
    expect(screen.getByText('bad.mp4')).toBeTruthy();
  });
  it('accepts a pasted screenshot from the clipboard for AI', async () => {
    render(React.createElement(FloatingCopilotDock, props));
    const file = new File([new Uint8Array(32)], 'pasted.png', { type: 'image/png' });
    const textarea = screen.getByLabelText('Nhập yêu cầu cho AI Director');
    fireEvent.paste(textarea, { clipboardData: { files: [file] } });
    await waitFor(() => expect(screen.getByText('pasted.png')).toBeTruthy());
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    expect(calls.prepared[0].file).toBe(file);
  });
  it('Stop cancels pending media preparation and never submits the media after cancellation', async () => {
    const pending = vi.mocked(prepareDirectorMedia);
    pending.mockImplementationOnce(async (_input, signal) => {
      await new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true }));
      return [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/2Q==' } }];
    });
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File([new Uint8Array(32)], 'slow.png', { type: 'image/png' });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(screen.getByTitle('Dừng AI suy nghĩ')).toBeTruthy());
    fireEvent.click(screen.getByTitle('Dừng AI suy nghĩ'));
    await new Promise(resolve => setTimeout(resolve, 40));
    expect(calls.requests).toHaveLength(0);
  });
  it('renders a video preview player using the original temporary blob URL', () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: {
        files: [
          new File([new Uint8Array(56)], 'street.mp4', { type: 'video/mp4' }),
        ]
      }
    });
    const player = screen.getByLabelText('Xem trước video street.mp4') as HTMLVideoElement;
    expect(player.src).toContain('blob:smoke');
    expect(player.getAttribute('controls')).not.toBeNull();
    expect(localStorage.getItem('flowgraph.director.chat.v1.multimodal-ui-smoke-project') || '')
      .not.toContain('blob:smoke');
  });
  it('offers audio preview and revokes URL on removal', () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: {
        files: [
          new File([new Uint8Array(56)], 'voice.wav', { type: 'audio/wav' }),
        ]
      }
    });
    expect((screen.getByLabelText('Nghe thử audio voice.wav') as HTMLAudioElement).src)
      .toContain('blob:smoke');
    fireEvent.click(screen.getByTitle('Xóa tệp'));
    expect(screen.queryByLabelText('Nghe thử audio voice.wav')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:smoke');
  });
  it('revokes blob URLs on unmount without writing video bytes into history', () => {
    const { container, unmount } = render(React.createElement(FloatingCopilotDock, props));
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: {
        files: [
          new File([new Uint8Array(128)], 'unsent.mp4', { type: 'video/mp4' }),
        ]
      }
    });
    expect(screen.getByLabelText('Xem trước video unsent.mp4')).toBeTruthy();
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:smoke');
    expect(JSON.stringify(localStorage)).not.toContain('blob:smoke');
  });
  it('cleans unsent media when switching projects', () => {
    const { container, rerender } = render(React.createElement(FloatingCopilotDock, props));
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: {
        files: [
          new File([new Uint8Array(32)], 'private.mp4', { type: 'video/mp4' }),
        ]
      }
    });
    expect(screen.getByLabelText('Xem trước video private.mp4')).toBeTruthy();
    rerender(React.createElement(FloatingCopilotDock, {
      activeProject: { projectId: 'different-project' },
    }));
    expect(screen.queryByText('private.mp4')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:smoke');
  });
  it('rejects oversized video before allocating a preview URL', () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const f = new File([new Uint8Array(32)], 'huge.mp4', { type: 'video/mp4' });
    Object.defineProperty(f, 'size', { value: 101 * 1024 * 1024 });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [f] } });
    expect(screen.getByRole('alert').textContent).toContain('100 MB');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect((screen.getByTitle('Gửi') as HTMLButtonElement).disabled).toBe(true);
  });
  it('rejects unsupported executable and shows a user-facing explanation', () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: {
        files: [new File([new Uint8Array(5)], 'setup.exe', { type: 'application/octet-stream' })],
      }
    });
    expect(screen.getByRole('alert').textContent).toContain('Định dạng không hỗ trợ');
    expect((screen.getByTitle('Gửi') as HTMLButtonElement).disabled).toBe(true);
  });
  it('accepts a Word .docx document and sends extracted text without unsupported error', async () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File(
      [new Uint8Array(32)],
      'Promt.docx',
      { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    );
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: { files: [file] },
    });
    expect(screen.getByText('Promt.docx')).toBeTruthy();
    expect(screen.queryByText(/Không hỗ trợ:/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect((screen.getByTitle('Gửi') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    expect(calls.requests[0].text).toContain('--- Tài liệu đính kèm: Promt.docx ---');
    expect(calls.requests[0].text).toContain('Nội dung kịch bản');
    expect(screen.queryByText(/Định dạng không hỗ trợ/)).toBeNull();
  });
  it('retains attached document full text across follow-up turns in the same conversation', async () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File(
      [new Uint8Array(32)],
      'Promt.docx',
      { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    );
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: { files: [file] },
    });
    await waitFor(() => expect(screen.getByText('Promt.docx')).toBeTruthy());
    await waitFor(() => expect((screen.getByTitle('Gửi') as HTMLButtonElement).disabled).toBe(false));

    fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), {
      target: { value: 'Tóm tắt kịch bản' },
    });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTitle('Xóa tệp')).toBeNull());
    await waitFor(() => expect(screen.getByText(/AI đang nhớ/)).toBeTruthy());

    fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), {
      target: { value: 'trình bày chi tiết kịch bản' },
    });
    await waitFor(() => expect((screen.getByTitle('Gửi') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(2));

    expect(calls.requests[1].text).toContain('Nội dung kịch bản');
    expect(calls.requests[1].text).toContain('Tài liệu người dùng đã đính kèm trước đó');
    expect(calls.requests[1].text).toContain('[Yêu cầu hiện tại]');
    expect(calls.requests[1].text).toContain('trình bày chi tiết kịch bản');
  });
  it('passes full prior assistant reply without 700-char truncation', async () => {
    localStorage.setItem(
      'flowgraph.director.chat.v1.multimodal-ui-smoke-project',
      JSON.stringify([
        { id: 'u1', role: 'user', text: 'kịch bản' },
        { id: 'a1', role: 'assistant', text: 'X'.repeat(1500) + 'END_MARKER' },
      ]),
    );
    render(React.createElement(FloatingCopilotDock, props));
    fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), {
      target: { value: 'tiếp tục' },
    });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    expect(calls.requests[0].text).toContain('END_MARKER');
  });
  it('stops injecting remembered document after clicking Forget', async () => {
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File(
      [new Uint8Array(32)],
      'Promt.docx',
      { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    );
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: { files: [file] },
    });
    await waitFor(() => expect(screen.getByText('Promt.docx')).toBeTruthy());
    await waitFor(() => expect((screen.getByTitle('Gửi') as HTMLButtonElement).disabled).toBe(false));

    fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), {
      target: { value: 'Đọc kịch bản' },
    });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    await waitFor(() => expect(screen.getByTitle('Quên tài liệu đã nhớ')).toBeTruthy());

    fireEvent.click(screen.getByTitle('Quên tài liệu đã nhớ'));
    expect(screen.queryByTitle('Quên tài liệu đã nhớ')).toBeNull();

    fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'), {
      target: { value: 'Hỏi tiếp' },
    });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(2));
    expect(calls.requests[1].text).not.toContain('Nội dung kịch bản');
  });
  it('auto-triggers build-only workflow intent when user drops a multi-scene script .docx with embedded images without typing', async () => {
    vi.mocked(extractDocxContent).mockResolvedValueOnce({
      text: [
        'Phân cảnh 1: Ba bát không qua đồi',
        '- Nhân vật: Võ Tòng; Chủ quán',
        '[Ảnh: image1.jpeg] [Ảnh: image2.jpeg]',
        'Promt: Video ngang 16:9 dài 8 giây.',
        'Phân cảnh 2: Rời quán tiến lên chân núi',
        '- Nhân vật: Võ Tòng; Chủ quán',
        '[Ảnh: image1.jpeg] [Ảnh: image2.jpeg]',
        'Promt: Video ngang 16:9 dài 8 giây.',
      ].join('\n'),
      images: [
        { name: 'image1.jpeg', mimeType: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) },
        { name: 'image2.jpeg', mimeType: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe1]) },
      ],
    });
    const { container } = render(React.createElement(FloatingCopilotDock, props));
    const file = new File(
      [new Uint8Array(64)],
      'Promt Vo TOng.docx',
      { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    );
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText('image1.jpeg')).toBeTruthy());
    await waitFor(() => expect((screen.getByTitle('Gửi') as HTMLButtonElement).disabled).toBe(false));

    // Send with empty textarea (user just dropped the Word file!)
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(calls.requests).toHaveLength(1));
    expect(calls.requests[0].text).toContain('Tạo và dựng workflow video hoàn chỉnh trên canvas');
    expect(calls.requests[0].text).toContain('không render');
    expect(calls.requests[0].text).toContain('import_chat_image');
    expect(calls.requests[0].text).toContain('[Ảnh: image1.jpeg] [Ảnh: image2.jpeg]');
    expect(calls.requests[0].text).toContain('image1.jpeg');
  });
});
