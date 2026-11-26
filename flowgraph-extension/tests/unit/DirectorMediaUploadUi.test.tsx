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
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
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
});
