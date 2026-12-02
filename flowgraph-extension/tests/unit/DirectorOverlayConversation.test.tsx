// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const calls = vi.hoisted(() => ({ prompts: [] as string[] }));
vi.mock('../../src/agent/FlowGraphAgent', () => ({
  FlowGraphAgent: class {
    async runPrompt(prompt: string) {
      calls.prompts.push(prompt);
      return { success: true, summary: 'Đã xử lý: ' + (calls.prompts.length === 1 ? 'yêu cầu đầu' : 'yêu cầu tiếp theo') };
    }
    abort() {}
  },
}));
vi.mock('../../src/ui/studio/SettingsModal', () => ({
  loadSettings: () => ({ aiModel: 'cx/gpt-6-astra' }),
  saveSettings: vi.fn(),
}));
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';

beforeEach(() => {
  localStorage.clear();
  calls.prompts.length = 0;
  vi.stubGlobal('crypto', { randomUUID: vi.fn()
    .mockReturnValueOnce('11111111-1111-4111-8111-111111111111')
    .mockReturnValueOnce('22222222-2222-4222-8222-222222222222') });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AI Director conversation on canvas', () => {
  it('shows multiple exchanges, reuses context, and toggles history without hiding input', async () => {
    render(React.createElement(FloatingCopilotDock, {
      activeProject: { projectId: '9952965e-0f72-465c-be42-1bdf0a383bb7' },
    }));
    const input = screen.getByLabelText('Nhập yêu cầu cho AI Director') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'Lập workflow xe thể thao' } });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(screen.getByText('Đã xử lý: yêu cầu đầu')).toBeTruthy());
    expect(screen.getByText('Lập workflow xe thể thao')).toBeTruthy();

    fireEvent.change(input, { target: { value: 'Giữ phong cách neon cho bước tiếp theo' } });
    fireEvent.click(screen.getByTitle('Gửi'));
    await waitFor(() => expect(screen.getByText('Đã xử lý: yêu cầu tiếp theo')).toBeTruthy());
    expect(calls.prompts).toHaveLength(2);
    expect(calls.prompts[1]).toContain('Lập workflow xe thể thao');
    expect(calls.prompts[1]).toContain('Đã xử lý: yêu cầu đầu');
    expect(calls.prompts[1]).toContain('Giữ phong cách neon cho bước tiếp theo');

    expect(screen.queryByLabelText('Vị trí khung AI Director')).toBeNull();
    expect(screen.queryByLabelText('Thu gọn khung AI Director')).toBeNull();
    fireEvent.click(screen.getByLabelText('Ẩn hội thoại AI Director'));
    expect(screen.getByText('Đã xử lý: yêu cầu tiếp theo').closest('section')?.hidden).toBe(true);
    expect(screen.getByLabelText('Nhập yêu cầu cho AI Director')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Hiện hội thoại AI Director'));
    expect(screen.getByText('Đã xử lý: yêu cầu tiếp theo')).toBeTruthy();
    expect(localStorage.getItem('flowgraph.director.chat.v1.9952965e-0f72-465c-be42-1bdf0a383bb7'))
      .toContain('Giữ phong cách neon');
  });
});
