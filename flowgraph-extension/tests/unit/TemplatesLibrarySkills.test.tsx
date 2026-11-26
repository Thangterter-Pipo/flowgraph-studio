// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { AiSkillsPanel } from '../../src/ui/studio/AiSkillsPanel';
import { skillRegistry } from '../../src/agent/skills/registry';
import {
  MAX_CUSTOM_SKILL_CHARS,
  loadCustomSkills,
  saveCustomSkill,
  selectMatchingCustomSkills,
} from '../../src/agent/skills/CustomSkillStore';

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('Library & AI Skills redesign', () => {
  it('renders strictly 2 tabs without Story DNA or aria-controls, and hides template buttons on Skills tab via keyboard navigation', () => {
    const { container, getByRole, queryByRole } = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />,
    );

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs).toHaveLength(2);
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Mẫu quy trình', 'Kỹ năng AI']);
    for (const tab of tabs) {
      expect(tab.hasAttribute('aria-controls')).toBe(false);
    }

    expect(queryByRole('tab', { name: /Story DNA/i })).toBeNull();
    expect(getByRole('button', { name: /Lưu canvas thành mẫu/i })).toBeTruthy();

    const tablist = getByRole('tablist');
    fireEvent.keyDown(tablist, { key: 'ArrowRight' });

    expect(tabs[0].getAttribute('aria-selected')).toBe('false');
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(queryByRole('button', { name: /Lưu canvas thành mẫu/i })).toBeNull();
    expect(queryByRole('button', { name: /Tạo kỹ năng/i })).not.toBeNull();

    fireEvent.keyDown(tablist, { key: 'ArrowLeft' });
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('aria-selected')).toBe('false');
    expect(getByRole('button', { name: /Lưu canvas thành mẫu/i })).toBeTruthy();
  });

  it('lists all 18 core skills, shows full instruction on click, and dispatches flowgraph:director-prompt when Dùng trong chat is clicked', () => {
    const closeModal = vi.fn();
    const events: Array<{ prompt: string; autoSend: boolean }> = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent).detail);
    };
    window.addEventListener('flowgraph:director-prompt', listener);

    try {
      const { container, getByRole } = render(<AiSkillsPanel onCloseModal={closeModal} />);
      const coreIds = Object.keys(skillRegistry) as Array<keyof typeof skillRegistry>;
      expect(coreIds).toHaveLength(18);

      const rows = [...container.querySelectorAll<HTMLButtonElement>('.sk-row')];
      expect(rows).toHaveLength(18);

      const cineRow = rows.find((row) => row.querySelector('.sk-row-cmd')?.textContent === '/cinematography');
      expect(cineRow).toBeDefined();
      fireEvent.click(cineRow!);

      const inspector = container.querySelector('.sk-inspector');
      expect(inspector?.textContent).toContain('/cinematography');
      expect(inspector?.textContent).toContain(skillRegistry.cinematography.instruction);

      fireEvent.click(getByRole('button', { name: 'Dùng trong chat' }));
      expect(events).toEqual([{ prompt: '/cinematography ', autoSend: false }]);
      expect(closeModal).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener('flowgraph:director-prompt', listener);
    }
  });

  it('keeps the GitHub import drawer collapsed by default and opens it on click', () => {
    const { getByRole, queryByLabelText } = render(<AiSkillsPanel />);
    expect(queryByLabelText('Link GitHub skill')).toBeNull();

    const toggleBtn = getByRole('button', { name: /Nhập GitHub/i });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggleBtn);

    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(queryByLabelText('Link GitHub skill')).not.toBeNull();
  });

  it('supports creating, toggling, and inline-confirm deleting custom skills without window.confirm', () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true);
    try {
      const { getByLabelText, getByRole, queryByRole } = render(<AiSkillsPanel />);

      fireEvent.click(getByRole('button', { name: /Tạo kỹ năng/i }));
      fireEvent.change(getByLabelText('Tên kỹ năng'), { target: { value: 'Quay món ăn macro' } });
      fireEvent.change(getByLabelText('Từ khóa tự kích hoạt'), { target: { value: 'món ăn, ẩm thực' } });
      fireEvent.change(getByLabelText('Hướng dẫn kỹ thuật cho AI'), {
        target: { value: 'Dùng ống kính 85mm macro, ánh sáng chếch sau để thấy hơi khói.' },
      });
      fireEvent.click(getByRole('button', { name: 'Lưu kỹ năng' }));

      expect(loadCustomSkills()).toHaveLength(1);
      const useBtn = getByRole('button', { name: 'Dùng trong chat' }) as HTMLButtonElement;
      expect(useBtn.disabled).toBe(false);

      fireEvent.click(getByRole('button', { name: 'Tắt' }));
      expect(loadCustomSkills()[0].enabled).toBe(false);
      expect((getByRole('button', { name: 'Dùng trong chat' }) as HTMLButtonElement).disabled).toBe(true);

      fireEvent.click(getByRole('button', { name: 'Bật' }));
      expect(loadCustomSkills()[0].enabled).toBe(true);

      fireEvent.click(getByRole('button', { name: 'Xóa' }));
      expect(getByRole('alertdialog', { name: 'Xác nhận xóa kỹ năng' })).toBeTruthy();
      fireEvent.click(getByRole('button', { name: 'Xác nhận xóa' }));

      expect(loadCustomSkills()).toHaveLength(0);
      expect(queryByRole('alertdialog', { name: 'Xác nhận xóa kỹ năng' })).toBeNull();
      expect(confirmSpy).not.toHaveBeenCalled();
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it('enforces MAX_CUSTOM_SKILL_CHARS=1200 and ranks multi-trigger skills higher', () => {
    expect(MAX_CUSTOM_SKILL_CHARS).toBe(1200);

    expect(() =>
      saveCustomSkill({
        title: 'Skill 1200',
        instruction: 'x'.repeat(1200),
      }),
    ).not.toThrow();

    expect(() =>
      saveCustomSkill({
        title: 'Skill 1201',
        instruction: 'x'.repeat(1201),
      }),
    ).toThrow('CUSTOM_SKILL_TOO_LONG');

    saveCustomSkill({
      slug: 'single-hit',
      title: 'Single Hit',
      triggers: ['cyberpunk', 'underwater'],
      instruction: 'Single trigger skill instruction.',
    });
    saveCustomSkill({
      slug: 'multi-hit',
      title: 'Multi Hit',
      triggers: ['cyberpunk', 'neon', 'rain'],
      instruction: 'Multi trigger skill instruction.',
    });

    const selected = selectMatchingCustomSkills(
      'Quay cảnh cyberpunk dưới trời mưa neon đêm',
      [],
    );
    expect(selected.ids[0]).toBe('custom:multi-hit');
    expect(selected.ids[1]).toBe('custom:single-hit');
  });
});
