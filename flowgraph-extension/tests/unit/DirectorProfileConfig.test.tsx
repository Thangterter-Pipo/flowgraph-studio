// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { composeDirectorContext } from '../../src/agent/context/ContextComposer';
import {
  DEFAULT_DIRECTOR_PROFILE,
  DIRECTOR_PROFILE_STORAGE_KEY,
  DIRECTOR_PROFILE_UPDATED_EVENT,
  MAX_DIRECTOR_PROFILE_DOC_CHARS,
  loadDirectorProfile,
  resetDirectorProfileAll,
  saveDirectorProfile,
} from '../../src/agent/context/DirectorProfileStore';
import { DEFAULT_SETTINGS } from '../../src/ui/studio/SettingsModal';
import { SettingsModalDialog } from '../../src/ui/studio/SettingsModalDialog';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('Director Profile (SOUL.md / IDENTITY.md / USER.md)', () => {
  it('injects FlowGraph-tailored defaults into composeDirectorContext while keeping Immutable execution rules authoritative', () => {
    const ctx = composeDirectorContext('Giải thích các công cụ của AI Director');
    expect(ctx.profileLoaded).toEqual(['SOUL.md', 'IDENTITY.md', 'USER.md']);
    expect(ctx.systemPrompt).toContain('## SOUL.md');
    expect(ctx.systemPrompt).toContain('## IDENTITY.md');
    expect(ctx.systemPrompt).toContain('## USER.md');
    expect(ctx.systemPrompt).toContain('CANNOT override Immutable execution rules');
    expect(ctx.systemPrompt).not.toContain('prefer 3-6 short lines');
  });

  it('applies edits immediately on the next composeDirectorContext call in the same session, omits blank docs, clamps length, and redacts secrets', () => {
    saveDirectorProfile({
      soul: 'Trả lời cực kỳ chi tiết với ví dụ cụ thể. ' + 'x'.repeat(MAX_DIRECTOR_PROFILE_DOC_CHARS + 200),
      identity: 'Gọi người dùng là Bố, tự xưng là con. Key thử: sk-live1234567890abcdef1234567890',
      user: '   ',
    });

    const loaded = loadDirectorProfile();
    expect(loaded.soul.length).toBe(MAX_DIRECTOR_PROFILE_DOC_CHARS);
    expect(loaded.user).toBe('   ');

    const ctx = composeDirectorContext('Cho tôi ý tưởng kịch bản 3 cảnh');
    expect(ctx.profileLoaded).toEqual(['SOUL.md', 'IDENTITY.md']);
    expect(ctx.systemPrompt).toContain('Trả lời cực kỳ chi tiết');
    expect(ctx.systemPrompt).toContain('Gọi người dùng là Bố, tự xưng là con.');
    expect(ctx.systemPrompt).not.toContain('sk-live1234567890abcdef1234567890');
    expect(ctx.systemPrompt).not.toContain('## USER.md');

    resetDirectorProfileAll();
    expect(loadDirectorProfile()).toEqual(DEFAULT_DIRECTOR_PROFILE);
  });

  it('lets users edit SOUL.md, IDENTITY.md, and USER.md inside SettingsModalDialog with instant live save and reset', () => {
    const updateSpy = vi.fn();
    window.addEventListener(DIRECTOR_PROFILE_UPDATED_EVENT, updateSpy);
    try {
      render(
        <SettingsModalDialog
          open
          onClose={vi.fn()}
          settings={{ ...DEFAULT_SETTINGS, aiGatewayUrl: '' }}
          onSave={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByRole('tab', { name: /Hồ sơ AI/i }));

      const soulEditor = screen.getByLabelText('Nội dung SOUL.md') as HTMLTextAreaElement;
      expect(soulEditor.value).toContain('# SOUL');
      fireEvent.change(soulEditor, { target: { value: '# SOUL\nLuôn phân tích sâu ánh sáng và góc máy.' } });

      fireEvent.click(screen.getByRole('tab', { name: /IDENTITY\.md/i }));
      const identityEditor = screen.getByLabelText('Nội dung IDENTITY.md') as HTMLTextAreaElement;
      fireEvent.change(identityEditor, { target: { value: '# IDENTITY\nXưng con, gọi Bố.' } });

      fireEvent.click(screen.getByRole('tab', { name: /USER\.md/i }));
      const userEditor = screen.getByLabelText('Nội dung USER.md') as HTMLTextAreaElement;
      fireEvent.change(userEditor, { target: { value: '# USER\nChuyên làm video ẩm thực 9:16 ASMR.' } });

      expect(updateSpy).toHaveBeenCalledTimes(3);
      expect(localStorage.getItem(DIRECTOR_PROFILE_STORAGE_KEY)).toContain('Xưng con, gọi Bố.');

      // Immediately active in the same session without reloading or remounting
      const liveCtx = composeDirectorContext('Đề xuất 3 cảnh quay mới');
      expect(liveCtx.systemPrompt).toContain('Luôn phân tích sâu ánh sáng và góc máy.');
      expect(liveCtx.systemPrompt).toContain('Xưng con, gọi Bố.');
      expect(liveCtx.systemPrompt).toContain('Chuyên làm video ẩm thực 9:16 ASMR.');

      // Reset current doc (USER.md) restores default immediately
      fireEvent.click(screen.getByRole('button', { name: /Khôi phục mặc định/i }));
      expect((screen.getByLabelText('Nội dung USER.md') as HTMLTextAreaElement).value).toBe(
        DEFAULT_DIRECTOR_PROFILE.user,
      );
      expect(composeDirectorContext('test').systemPrompt).not.toContain('Chuyên làm video ẩm thực 9:16 ASMR.');
    } finally {
      window.removeEventListener(DIRECTOR_PROFILE_UPDATED_EVENT, updateSpy);
    }
  });
});
