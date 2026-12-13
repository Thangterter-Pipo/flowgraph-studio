// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  LANGUAGE_UPDATED_EVENT,
  LanguageToggle,
  applyDocumentLanguage,
  formatNumber,
  getLanguage,
  getLocale,
  normalizeLanguage,
  setLanguage,
  subscribeLanguage,
  t,
  useLanguage,
} from '../../src/ui/i18n';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
} from '../../src/ui/studio/SettingsModal';
import { SettingsModalDialog } from '../../src/ui/studio/SettingsModalDialog';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { NodeLibrary } from '../../src/ui/studio/NodeLibrary';
import { RunModeControl } from '../../src/ui/studio/RunModeControl';
import { ConfirmDialog } from '../../src/ui/studio/ConfirmDialog';
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
import { DirectorChatContent } from '../../src/ui/studio/DirectorChatContent';
import { DirectorExecutionTrace } from '../../src/ui/studio/DirectorExecutionTrace';
import { MediaLibrary } from '../../src/ui/studio/MediaLibrary';
import { CreditsPill } from '../../src/ui/studio/ProjectGate';
import { friendlyError } from '../../src/ui/studio/errorCopy';
import { node } from '../../src/ui/studio/model';
import { SidepanelView } from '../../src/ui/sidepanel/Sidepanel';
import { createSidepanelController } from '../../src/ui/sidepanel/controller';

vi.mock('@xyflow/react', async () => {
  const ReactMod = await import('react');
  return {
    BaseEdge: () => null,
    getBezierPath: () => ['M0 0'],
    Handle: ({ id, type }: { id?: string; type: string }) =>
      ReactMod.createElement('div', { 'data-testid': `handle-${type}-${id}` }),
    Position: { Left: 'left', Right: 'right' },
    useUpdateNodeInternals: () => () => {},
    useReactFlow: () => ({ getNodes: () => [], getEdges: () => [] }),
  };
});

import WorkflowNode from '../../src/ui/studio/WorkflowNode';

const VI_DIACRITIC_RE = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđĐ]/;

function LanguageHookProbe() {
  const { lang, locale, isEnglish, t: tr } = useLanguage();
  return (
    <div data-testid="lang-probe" data-lang={lang} data-locale={locale} data-en={String(isEnglish)}>
      {tr('Xin chào {name}', 'Hello {name}', { name: 'Studio' })}
    </div>
  );
}

describe('i18n foundation & live VI <-> EN switching', () => {
  beforeEach(() => {
    localStorage.clear();
    setLanguage('vi');
    localStorage.clear();
    document.documentElement.lang = '';
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    setLanguage('vi');
    localStorage.clear();
    document.documentElement.lang = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('1) Core i18n storage, document.lang, settings sync & cross-tab events', () => {
    it('defaults to vi, normalizes language variants, and updates document.documentElement.lang cleanly', () => {
      expect(DEFAULT_LANGUAGE).toBe('vi');
      expect(getLanguage()).toBe('vi');
      expect(getLocale()).toBe('vi-VN');
      expect(normalizeLanguage('en-US')).toBe('en');
      expect(normalizeLanguage('EN_gb')).toBe('en');
      expect(normalizeLanguage('vi-VN')).toBe('vi');
      expect(normalizeLanguage('fr-FR')).toBe('vi');
      expect(normalizeLanguage(null)).toBe('vi');

      expect(applyDocumentLanguage()).toBe('vi');
      expect(document.documentElement.lang).toBe('vi');

      setLanguage('en');
      expect(getLanguage()).toBe('en');
      expect(getLocale()).toBe('en-US');
      expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
      expect(document.documentElement.lang).toBe('en');
      expect(t('Xin chào {count}', 'Hello {count}', { count: 3 })).toBe('Hello 3');
      expect(t('Giữ {missing}', 'Keep {missing}', { other: 1 })).toBe('Keep {missing}');
      expect(formatNumber(1050, 'en')).toBe('1,050');
      expect(formatNumber(1050, 'vi')).toBe('1.050');

      setLanguage('vi');
      expect(getLanguage()).toBe('vi');
      expect(getLocale()).toBe('vi-VN');
      expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('vi');
      expect(document.documentElement.lang).toBe('vi');
      expect(t('Xin chào {count}', 'Hello {count}', { count: 3 })).toBe('Xin chào 3');
    });

    it('syncs language bidirectionally with loadSettings() and saveSettings()', () => {
      expect(loadSettings().language).toBe('vi');

      expect(saveSettings({ ...DEFAULT_SETTINGS, language: 'en' })).toBe(true);
      expect(getLanguage()).toBe('en');
      expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
      expect(document.documentElement.lang).toBe('en');
      expect(loadSettings().language).toBe('en');

      // Direct setLanguage() overrides previously saved settings JSON cleanly.
      setLanguage('vi');
      expect(loadSettings().language).toBe('vi');
      expect(document.documentElement.lang).toBe('vi');

      // Saving unrelated settings after setLanguage('en') preserves 'en'.
      setLanguage('en');
      const current = loadSettings();
      expect(current.language).toBe('en');
      expect(saveSettings({ ...current, gridSize: 30 })).toBe(true);
      expect(getLanguage()).toBe('en');
      expect(loadSettings().language).toBe('en');
      expect(loadSettings().gridSize).toBe(30);
    });

    it('dispatches live events and reacts to cross-tab storage events & best-effort chrome.storage sync', () => {
      const chromeSet = vi.fn(() => Promise.resolve());
      const chromeListeners = new Set<
        (changes: Record<string, { newValue?: unknown }>, areaName: string) => void
      >();
      vi.stubGlobal('chrome', {
        storage: {
          local: { set: chromeSet },
          onChanged: {
            addListener: (fn: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void) => {
              chromeListeners.add(fn);
            },
            removeListener: (fn: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void) => {
              chromeListeners.delete(fn);
            },
          },
        },
      });

      const subSpy = vi.fn();
      const customEventSpy = vi.fn();
      const unsub = subscribeLanguage(subSpy);
      window.addEventListener(LANGUAGE_UPDATED_EVENT, customEventSpy);

      render(<LanguageHookProbe />);
      expect(screen.getByTestId('lang-probe')).toHaveTextContent('Xin chào Studio');
      expect(screen.getByTestId('lang-probe')).toHaveAttribute('data-lang', 'vi');
      expect(screen.getByTestId('lang-probe')).toHaveAttribute('data-locale', 'vi-VN');

      // Live update via setLanguage
      act(() => {
        setLanguage('en');
      });
      expect(subSpy).toHaveBeenCalledTimes(1);
      expect(customEventSpy).toHaveBeenCalledTimes(1);
      expect((customEventSpy.mock.calls[0][0] as CustomEvent<{ language: string }>).detail).toEqual({
        language: 'en',
      });
      expect(chromeSet).toHaveBeenCalledWith({ [LANGUAGE_STORAGE_KEY]: 'en' });
      expect(screen.getByTestId('lang-probe')).toHaveTextContent('Hello Studio');
      expect(screen.getByTestId('lang-probe')).toHaveAttribute('data-locale', 'en-US');

      // Cross-tab storage event switching back to 'vi'
      act(() => {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, 'vi');
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: LANGUAGE_STORAGE_KEY,
            oldValue: 'en',
            newValue: 'vi',
          }),
        );
      });
      expect(document.documentElement.lang).toBe('vi');
      expect(screen.getByTestId('lang-probe')).toHaveTextContent('Xin chào Studio');
      expect(screen.getByTestId('lang-probe')).toHaveAttribute('data-lang', 'vi');

      // Cross-extension chrome.storage.onChanged switching to 'en'
      act(() => {
        for (const listener of chromeListeners) {
          listener({ [LANGUAGE_STORAGE_KEY]: { newValue: 'en' } }, 'local');
        }
      });
      expect(document.documentElement.lang).toBe('en');
      expect(screen.getByTestId('lang-probe')).toHaveTextContent('Hello Studio');

      unsub();
      window.removeEventListener(LANGUAGE_UPDATED_EVENT, customEventSpy);
    });
  });

  describe('2) Live UI switching across Studio & Sidepanel surfaces', () => {
    it('switches LanguageToggle VI <-> EN and updates aria-pressed, group aria-label, and document.lang', () => {
      const onChange = vi.fn();
      render(<LanguageToggle compact onChange={onChange} />);

      const group = screen.getByRole('group', { name: 'Ngôn ngữ giao diện' });
      const viBtn = within(group).getByRole('button', { name: 'VI' });
      const enBtn = within(group).getByRole('button', { name: 'EN' });
      expect(viBtn).toHaveAttribute('aria-pressed', 'true');
      expect(enBtn).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(enBtn);
      expect(onChange).toHaveBeenCalledWith('en');
      expect(getLanguage()).toBe('en');
      expect(document.documentElement.lang).toBe('en');
      expect(screen.getByRole('group', { name: 'Interface language' })).toBeInTheDocument();
      expect(viBtn).toHaveAttribute('aria-pressed', 'false');
      expect(enBtn).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(viBtn);
      expect(onChange).toHaveBeenCalledWith('vi');
      expect(getLanguage()).toBe('vi');
      expect(document.documentElement.lang).toBe('vi');
      expect(screen.getByRole('group', { name: 'Ngôn ngữ giao diện' })).toBeInTheDocument();
      expect(viBtn).toHaveAttribute('aria-pressed', 'true');
      expect(enBtn).toHaveAttribute('aria-pressed', 'false');
    });

    it('switches SettingsModalDialog live between VI and EN via its Appearance language toggle', () => {
      const onSave = vi.fn();
      render(
        <SettingsModalDialog
          open
          onClose={vi.fn()}
          settings={{ ...DEFAULT_SETTINGS, aiGatewayUrl: '' }}
          onSave={onSave}
        />,
      );

      expect(screen.getByText('Cài đặt FlowGraph Studio')).toBeInTheDocument();
      expect(screen.getByText('Thay đổi được lưu tự động.')).toBeInTheDocument();

      // Open Canvas & Theme tab where the LanguageToggle lives
      fireEvent.click(screen.getByRole('tab', { name: /Canvas & Theme/i }));
      expect(screen.getByText('Ngôn ngữ giao diện')).toBeInTheDocument();

      const langGroup = screen.getByRole('group', { name: 'Ngôn ngữ giao diện' });
      fireEvent.click(within(langGroup).getByRole('button', { name: 'EN' }));

      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ language: 'en' }));
      expect(screen.getByText('FlowGraph Studio Settings')).toBeInTheDocument();
      expect(screen.getByText('Interface Language')).toBeInTheDocument();
      expect(screen.getByText('Canvas Appearance, Language & Theme')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /AI Profile/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /System & Logs/i })).toBeInTheDocument();
      expect(screen.getByText('Changes are saved automatically.')).toBeInTheDocument();

      // Verify Runtime tab in English has no Vietnamese copy leakage
      fireEvent.click(screen.getByRole('tab', { name: /System & Logs/i }));
      expect(screen.getByText('System, Storage & Diagnostics')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Clear run history/i })).toBeInTheDocument();

      // Switch back to Canvas tab & revert to Vietnamese
      fireEvent.click(screen.getByRole('tab', { name: /Canvas & Appearance/i }));
      fireEvent.click(within(screen.getByRole('group', { name: 'Interface language' })).getByRole('button', { name: 'VI' }));

      expect(screen.getByText('Cài đặt FlowGraph Studio')).toBeInTheDocument();
      expect(screen.getByText('Thay đổi được lưu tự động.')).toBeInTheDocument();
    });

    it('switches TemplatesModal and AI Skills tab live between VI and EN', () => {
      render(
        <TemplatesModal
          isOpen
          onClose={vi.fn()}
          onApplyTemplate={() => true}
        />,
      );

      expect(screen.getByRole('heading', { name: 'THƯ VIỆN' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Mẫu quy trình/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Kỹ năng AI/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Tạo mẫu/i })).toBeInTheDocument();

      act(() => {
        setLanguage('en');
      });

      expect(screen.getByRole('heading', { name: 'LIBRARY' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Templates/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /AI Skills/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /New template/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^All/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Characters/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Video Clips/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Workflows/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Mine/i })).toBeInTheDocument();

      // Switch to AI Skills tab in English
      fireEvent.click(screen.getByRole('tab', { name: /AI Skills/i }));
      expect(screen.getByRole('button', { name: /New skill/i })).toBeInTheDocument();

      act(() => {
        setLanguage('vi');
      });

      expect(screen.getByRole('heading', { name: 'THƯ VIỆN' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Kỹ năng AI/i })).toBeInTheDocument();
    });

    it('switches NodeLibrary live between VI and EN including search clear, filter pills, and empty state', () => {
      function Wrapper() {
        const [search, setSearch] = React.useState('zzz-no-match');
        return <NodeLibrary search={search} setSearch={setSearch} locked={false} />;
      }

      render(<Wrapper />);

      expect(screen.getByPlaceholderText('Tìm kiếm node...')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Xóa tìm kiếm node' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tất cả' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Ảnh' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tiện ích' })).toBeInTheDocument();
      expect(screen.getByText('Không tìm thấy node phù hợp.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Xóa bộ lọc' })).toBeInTheDocument();

      act(() => {
        setLanguage('en');
      });

      expect(screen.getByPlaceholderText('Search nodes...')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Clear node search' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'All' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Image' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Utility' })).toBeInTheDocument();
      expect(screen.getByText('No matching nodes found.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();

      // Clear filter in EN and verify categories render without Vietnamese diacritics
      fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
      const aside = screen.getByRole('complementary', { name: 'Node Library' });
      expect(VI_DIACRITIC_RE.test(aside.textContent ?? '')).toBe(false);

      act(() => {
        setLanguage('vi');
      });
      expect(screen.getByPlaceholderText('Tìm kiếm node...')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tất cả' })).toBeInTheDocument();
    });

    it('switches RunModeControl buttons, portaled menu items, and stop button live between VI and EN', () => {
      const { rerender } = render(
        <RunModeControl
          running={false}
          disabled={false}
          menuOpen
          onMenuChange={vi.fn()}
          onContinue={vi.fn()}
          onRunKeyframes={vi.fn()}
          onRestart={vi.fn()}
          onStop={vi.fn()}
        />,
      );

      expect(screen.getByRole('button', { name: 'Chạy' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tùy chọn chạy' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /Tạo ảnh Keyframe trước/i })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /Chạy lại từ đầu/i })).toBeInTheDocument();

      act(() => {
        setLanguage('en');
      });

      expect(screen.getByRole('button', { name: 'Run' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Run options' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /Create Keyframe images first/i })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: /Restart from beginning/i })).toBeInTheDocument();

      rerender(
        <RunModeControl
          running
          disabled={false}
          menuOpen={false}
          onMenuChange={vi.fn()}
          onContinue={vi.fn()}
          onRestart={vi.fn()}
          onStop={vi.fn()}
        />,
      );
      expect(screen.getByRole('button', { name: 'Stop workflow' })).toBeInTheDocument();

      act(() => {
        setLanguage('vi');
      });
      expect(screen.getByRole('button', { name: 'Dừng workflow' })).toBeInTheDocument();
    });

    it('switches ConfirmDialog default labels live between VI and EN', () => {
      render(
        <ConfirmDialog
          spec={{
            title: 'Reset Canvas',
            description: 'Are you sure?',
            onConfirm: vi.fn(),
          }}
          onCancel={vi.fn()}
        />,
      );

      expect(screen.getByRole('button', { name: 'Hủy' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Xác nhận' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Đóng hộp thoại xác nhận' })).toBeInTheDocument();

      act(() => {
        setLanguage('en');
      });

      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Close confirmation dialog' })).toBeInTheDocument();

      act(() => {
        setLanguage('vi');
      });

      expect(screen.getByRole('button', { name: 'Hủy' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Xác nhận' })).toBeInTheDocument();
    });

    it('switches FloatingCopilotDock, DirectorChatContent, and DirectorExecutionTrace live between VI and EN', () => {
      const { container } = render(
        <div className="copilot-workspace">
          <FloatingCopilotDock nodes={[]} edges={[]} activeProject={{ projectId: 'proj-i18n-dock' }} />
        </div>,
      );

      expect(screen.getByRole('separator', { name: 'Thay đổi kích thước khung AI Director' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Thu gọn lịch sử hội thoại' })).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/Hỏi AI Director/i)).toBeInTheDocument();

      act(() => {
        setLanguage('en');
      });

      expect(screen.getByRole('separator', { name: 'Resize AI Director panel' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Collapse conversation history' })).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/Ask AI Director/i)).toBeInTheDocument();
      expect(VI_DIACRITIC_RE.test(container.textContent ?? '')).toBe(false);

      act(() => {
        setLanguage('vi');
      });

      expect(screen.getByRole('separator', { name: 'Thay đổi kích thước khung AI Director' })).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/Hỏi AI Director/i)).toBeInTheDocument();

      cleanup();

      render(
        <>
          <DirectorChatContent text={'```ts\nconst ok = true;\n```'} />
          <DirectorExecutionTrace
            status="success"
            active={false}
            steps={[
              { id: 't1', type: 'tool_call', timestamp: 1000, title: 'Call', details: '', toolName: 'validate_graph', toolArgs: {} },
              { id: 't2', type: 'tool_result', timestamp: 2000, title: 'Result', details: '', toolName: 'validate_graph', toolResult: { valid: true } },
            ]}
          />
        </>,
      );

      expect(screen.getByRole('button', { name: 'Sao chép mã' })).toBeInTheDocument();
      expect(screen.getByText('1/1 tool đã phản hồi')).toBeInTheDocument();

      act(() => {
        setLanguage('en');
      });

      expect(screen.getByRole('button', { name: 'Copy code' })).toBeInTheDocument();
      expect(screen.getByText('1/1 tools responded')).toBeInTheDocument();

      act(() => {
        setLanguage('vi');
      });

      expect(screen.getByRole('button', { name: 'Sao chép mã' })).toBeInTheDocument();
      expect(screen.getByText('1/1 tool đã phản hồi')).toBeInTheDocument();
    });

    it('switches Sidepanel (welcome & connected screens) live via its header LanguageToggle', async () => {
      const welcomeController = createSidepanelController(
        {
          healthCheck: async () => ({
            account: { state: 'DISCONNECTED' },
            flow: { state: 'DISCONNECTED' },
          }),
          listProjects: async () => ({ projects: [], source: 'runtime' }),
          selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
        },
        async () => false,
      );
      await welcomeController.refresh();

      const welcomeRender = render(
        <SidepanelView state={welcomeController.getSnapshot()} controller={welcomeController} lastRun={null} />,
      );

      expect(screen.getByText('Chờ kết nối Google Flow')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Mở Google Flow' })).toBeInTheDocument();
      expect(screen.getByText('Bắt đầu trong 3 bước')).toBeInTheDocument();

      // Click EN directly inside Sidepanel header LanguageToggle
      fireEvent.click(screen.getByRole('button', { name: 'EN' }));

      expect(screen.getByText('Waiting for Google Flow connection')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open Google Flow' })).toBeInTheDocument();
      expect(screen.getByText('Get started in 3 steps')).toBeInTheDocument();
      expect(VI_DIACRITIC_RE.test(welcomeRender.container.textContent ?? '')).toBe(false);

      fireEvent.click(screen.getByRole('button', { name: 'VI' }));
      expect(screen.getByText('Chờ kết nối Google Flow')).toBeInTheDocument();

      cleanup();

      const connectedController = createSidepanelController(
        {
          healthCheck: async () => ({
            account: { state: 'CONNECTED', email: 'director@example.com' },
            flow: { state: 'READY', projectId: 'p-1' },
          }),
          listProjects: async () => ({
            projects: [
              { projectId: 'p-1', projectTitle: 'Cinematic Film', creationTime: '2026-11-26T00:00:00Z' },
            ],
            source: 'runtime',
          }),
          selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
        },
        async () => false,
      );
      await connectedController.refresh();
      await connectedController.loadProjects();

      const connectedRender = render(
        <SidepanelView state={connectedController.getSnapshot()} controller={connectedController} lastRun={null} />,
      );

      expect(screen.getByText('Dự án của bạn')).toBeInTheDocument();
      expect(screen.getByText('Đã kết nối')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tạo mới' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'EN' }));

      expect(screen.getByText('Your projects')).toBeInTheDocument();
      expect(screen.getByText('Connected')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'New project' })).toBeInTheDocument();
      expect(VI_DIACRITIC_RE.test(connectedRender.container.textContent ?? '')).toBe(false);

      fireEvent.click(screen.getByRole('button', { name: 'VI' }));
      expect(screen.getByText('Dự án của bạn')).toBeInTheDocument();
    });

    it('switches WorkflowNode, CreditsPill, and MediaLibrary live between VI and EN', () => {
      const delayNode = node('delay-i18n', 'delay', 0, 0, {
        status: 'success',
        config: { delaySeconds: '3' },
      });

      const { container } = render(
        <>
          <WorkflowNode
            {...({ id: delayNode.id, data: delayNode.data, selected: false } as React.ComponentProps<typeof WorkflowNode>)}
          />
          <CreditsPill accountState="CONNECTED" credits={{ credits: 1050 }} onRefresh={vi.fn()} />
          <MediaLibrary
            enabled
            state="idle"
            recent={[]}
            projectId="not-a-uuid"
            onSelect={vi.fn()}
            onPickImageFile={vi.fn()}
            onDropFiles={vi.fn()}
          />
        </>,
      );

      const viMediaFilters = screen.getByRole('group', { name: 'Lọc loại media' });
      expect(screen.getByLabelText('Thời gian chờ (giây)')).toBeInTheDocument();
      expect(screen.getByText('Hoàn tất')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /1\.050 tín dụng/i })).toBeInTheDocument();
      expect(within(viMediaFilters).getByRole('button', { name: 'Tất cả' })).toBeInTheDocument();
      expect(within(viMediaFilters).getByRole('button', { name: 'Ảnh' })).toBeInTheDocument();
      expect(within(viMediaFilters).getByRole('button', { name: 'Âm thanh' })).toBeInTheDocument();

      act(() => {
        setLanguage('en');
      });

      const enMediaFilters = screen.getByRole('group', { name: 'Filter media type' });
      expect(screen.getByLabelText('Delay duration (seconds)')).toBeInTheDocument();
      expect(screen.getByText('Done')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /1,050 Google Flow credits/i })).toBeInTheDocument();
      expect(within(enMediaFilters).getByRole('button', { name: 'All' })).toBeInTheDocument();
      expect(within(enMediaFilters).getByRole('button', { name: 'Images' })).toBeInTheDocument();
      expect(within(enMediaFilters).getByRole('button', { name: 'Audio' })).toBeInTheDocument();
      expect(VI_DIACRITIC_RE.test(container.textContent ?? '')).toBe(false);

      act(() => {
        setLanguage('vi');
      });

      expect(screen.getByLabelText('Thời gian chờ (giây)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /1\.050 tín dụng/i })).toBeInTheDocument();
    });
  });

  describe('3) friendlyError (errorCopy.ts) VI <-> EN localization', () => {
    it('localizes error messages, cooldown copy, and actions via active language and explicit override while keeping raw verbatim', () => {
      const holdRaw = 'LOCAL_GENERATION_HOLD: local generation hold (95s remaining)';
      const viHold = friendlyError(holdRaw, 'USER_ACTION_REQUIRED');
      expect(viHold.message).toContain('1 phút 35 giây');
      expect(viHold.actionLabel).toBe('Mở tab Flow');
      expect(viHold.secondaryActionLabel).toBe('Thử lại riêng node này');
      expect(viHold.raw).toBe(holdRaw);

      setLanguage('en');

      const enHold = friendlyError(holdRaw, 'USER_ACTION_REQUIRED');
      expect(enHold.message).toContain('1m 35s remaining');
      expect(enHold.actionLabel).toBe('Open Flow tab');
      expect(enHold.secondaryActionLabel).toBe('Retry this node');
      expect(enHold.raw).toBe(holdRaw);
      expect(VI_DIACRITIC_RE.test(enHold.message)).toBe(false);

      const enTimeout = friendlyError('Timed out waiting for generated media. Trace a0 | undefined', 'TIMEOUT');
      expect(enTimeout.message).toContain('Timed out');
      expect(enTimeout.actionLabel).toBe('Retry');
      expect(VI_DIACRITIC_RE.test(enTimeout.message)).toBe(false);

      const enCaptcha = friendlyError('', 'CAPTCHA_REQUIRED');
      expect(enCaptcha.message).toContain('reCAPTCHA');
      expect(enCaptcha.action?.kind).toBe('REFRESH_FLOW');
      expect(VI_DIACRITIC_RE.test(enCaptcha.message)).toBe(false);

      const enNoTab = friendlyError('', 'NO_FLOW_TAB');
      expect(enNoTab.action?.kind).toBe('OPEN_FLOW');
      expect(VI_DIACRITIC_RE.test(enNoTab.message)).toBe(false);

      const enCredits = friendlyError('', 'CREDIT_EXHAUSTED');
      expect(enCredits.message.toLowerCase()).toContain('credit');
      expect(VI_DIACRITIC_RE.test(enCredits.message)).toBe(false);

      const enEmpty = friendlyError('', undefined);
      expect(enEmpty.message).toBe('An error occurred while running this node.');

      // Explicit override returns Vietnamese even while global language is 'en'
      const overrideVi = friendlyError('', undefined, 'vi');
      expect(overrideVi.message).toBe('Đã xảy ra lỗi khi chạy node này.');

      // Switching global language back restores default Vietnamese
      setLanguage('vi');
      expect(friendlyError('', undefined).message).toBe('Đã xảy ra lỗi khi chạy node này.');
    });
  });
});
