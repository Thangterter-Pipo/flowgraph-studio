// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  DEFAULT_SETTINGS,
  THEME_SETTINGS_STORAGE_KEY,
  loadSettings,
  saveSettings,
  type FlowGraphSettings,
} from '../../src/ui/studio/SettingsModal';
import { SettingsModalDialog } from '../../src/ui/studio/SettingsModalDialog';
import { resetSecretsForTest } from '../../src/shared/secretStore';
import { studioIsOpen } from '../../src/ui/sidepanel/navigation';
import { persistWorkflow } from '../../src/ui/studio/workflowPersistence';
import { copySelectedGraph, pasteGraph, FLOWGRAPH_NODES_CLIP } from '../../src/ui/studio/studioClipboard';
import { ConfirmDialog } from '../../src/ui/studio/ConfirmDialog';
import { DebugLogDrawer } from '../../src/ui/studio/DebugLogDrawer';
import { RUN_HISTORY_CHANGED, RUN_HISTORY_KEY } from '../../src/ui/studio/workflowLog';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { saveCustomSkill } from '../../src/agent/skills/CustomSkillStore';
import * as customTemplateStorage from '../../src/ui/studio/customTemplateStorage';
import { resolveSpawnConnection } from '../../src/ui/studio/spawnAndConnect';
import { RunModeControl } from '../../src/ui/studio/RunModeControl';
import { saveMediaToDisk } from '../../src/ui/studio/mediaDownload';
import { SafeImage } from '../../src/ui/studio/media/SafeImage';
import {
  readCachedProviderMediaUrl,
  resetProviderMediaCacheForTests,
  saveCachedProviderMedia,
} from '../../src/runtime/assets/ProviderMediaCache';
import {
  getMediaBlob,
  pruneUnreferencedLocalMediaBlobs,
  resetMediaDbForTest,
  setMediaBlob,
} from '../../src/ui/studio/mediaStorage';
import { ProjectFolderControl } from '../../src/ui/studio/ProjectFolderControl';
import * as projectFolderSync from '../../src/ui/studio/projectFolderSync';
import type { FileSystemDirectoryHandleLike, SyncFolderResult } from '../../src/ui/studio/projectFolderSync';
import type { FlowEdge, FlowNode } from '../../src/ui/studio/model';

function makeNode(id: string, kind = 't2i', overrides: Partial<FlowNode['data']> = {}): FlowNode {
  return {
    id,
    type: 'flowNode',
    position: { x: 10, y: 20 },
    selected: true,
    data: {
      kind,
      title: id,
      subtitle: '',
      tone: 'blue',
      status: 'idle',
      maturity: 'RUNTIME_VERIFIED',
      capabilityLabel: '',
      capabilitySummary: '',
      config: { model: 'Banana 2' },
      ...overrides,
    },
  };
}

describe('Ponytail UI/UX Audit Fixes — Wave 1–5 Behavioral Regressions', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSecretsForTest();
    resetProviderMediaCacheForTests();
    resetMediaDbForTest();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    resetSecretsForTest();
    resetProviderMediaCacheForTests();
    resetMediaDbForTest();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('Wave 1 — SettingsModalDialog, secrets & Sidepanel navigation', () => {
    it('scrubs legacy aiApiKey & mcpAuthToken on loadSettings() and returns false on storage quota errors', () => {
      localStorage.setItem(
        THEME_SETTINGS_STORAGE_KEY,
        JSON.stringify({
          theme: 'modern-minimal-dark',
          aiApiKey: 'sk-legacy-leak',
          mcpAuthToken: 'fgmcp_legacy_leak',
        }),
      );

      const loaded = loadSettings();
      expect(loaded.aiApiKey).toBe('sk-legacy-leak');
      expect(loaded.mcpAuthToken).toBe('fgmcp_legacy_leak');

      const scrubbed = localStorage.getItem(THEME_SETTINGS_STORAGE_KEY) || '';
      expect(scrubbed).not.toContain('sk-legacy-leak');
      expect(scrubbed).not.toContain('fgmcp_legacy_leak');
      expect(scrubbed).not.toContain('aiApiKey');
      expect(scrubbed).not.toContain('mcpAuthToken');

      const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      });
      expect(saveSettings({ ...DEFAULT_SETTINGS, theme: 'modern-minimal-light' })).toBe(false);
      setItemSpy.mockRestore();
    });

    it('keeps aiRefImageSource=ai_gateway on first select, keeps API key revealed while typing without refetch storm, and dispatches RUN_HISTORY_CHANGED on clear cache', () => {
      const fetchSpy = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
      vi.stubGlobal('fetch', fetchSpy);

      function StatefulSettingsHarness() {
        const [settings, setSettings] = useState<FlowGraphSettings>(() => ({
          ...DEFAULT_SETTINGS,
          aiApiKey: 'sk-initial-key',
          aiBaseUrl: 'https://api.example.test/v1',
          aiRefImageSource: 'google_flow',
        }));
        return (
          <SettingsModalDialog
            open
            onClose={vi.fn()}
            settings={settings}
            onSave={setSettings}
          />
        );
      }

      render(<StatefulSettingsHarness />);
      const initialFetchCalls = fetchSpy.mock.calls.length;

      // 1. Switching reference image source dropdown to ai_gateway must stick on first change
      const refSelect = document.getElementById('settings-ref-image-source') as HTMLSelectElement;
      expect(refSelect).toBeTruthy();
      expect(refSelect.value).toBe('google_flow');
      fireEvent.change(refSelect, { target: { value: 'ai_gateway' } });
      expect(refSelect.value).toBe('ai_gateway');

      // 2. Revealing API key and typing must NOT reset showKey back to password or trigger extra /models fetches
      const apiKeyInput = document.getElementById('settings-ai-api-key') as HTMLInputElement;
      expect(apiKeyInput).toBeTruthy();
      expect(apiKeyInput.type).toBe('password');
      const revealBtn = screen.getByRole('button', { name: /Hiện API key/i });
      fireEvent.click(revealBtn);
      expect(apiKeyInput.type).toBe('text');

      fireEvent.change(apiKeyInput, { target: { value: 'sk-typed-1' } });
      fireEvent.change(apiKeyInput, { target: { value: 'sk-typed-12' } });
      fireEvent.change(apiKeyInput, { target: { value: 'sk-typed-123' } });
      expect(apiKeyInput.type).toBe('text');
      expect(fetchSpy.mock.calls.length).toBe(initialFetchCalls);

      // 3. Clearing run history on the runtime tab must dispatch RUN_HISTORY_CHANGED
      const historyEventSpy = vi.fn();
      window.addEventListener(RUN_HISTORY_CHANGED, historyEventSpy);
      try {
        fireEvent.click(document.getElementById('settings-tab-runtime')!);
        fireEvent.click(screen.getByRole('button', { name: /Xóa lịch sử chạy/i }));
        fireEvent.click(screen.getByRole('button', { name: /^Xóa$/i }));
        expect(historyEventSpy).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener(RUN_HISTORY_CHANGED, historyEventSpy);
      }
    });

    it('detects Studio tab across normal windows in studioIsOpen() even when falling back to windows.getAll', async () => {
      const studioUrl = 'chrome-extension://ours/studio.html';
      vi.stubGlobal('chrome', {
        runtime: { getURL: () => studioUrl },
        windows: {
          getAll: vi.fn().mockResolvedValue([
            { type: 'normal', tabs: [{ id: 9, url: `${studioUrl}?project=abc` }] },
          ]),
        },
      });
      expect(await studioIsOpen()).toBe(true);
    });
  });

  describe('Wave 2 — Persistence, Clipboard & ProjectFolderControl queue', () => {
    it('strips runReceipt on QuotaExceededError retry and returns false when retry also fails', () => {
      const nodeWithReceipt = makeNode('n1', 't2i', {
        runReceipt: { schemaVersion: 1, runId: 'r1', outputs: { huge: 'x'.repeat(200) } } as unknown as FlowNode['data']['runReceipt'],
      });
      let attempts = 0;
      const failOnceStorage = {
        getItem: () => null,
        setItem: vi.fn((_key: string, value: string) => {
          attempts += 1;
          if (attempts === 1) {
            throw new DOMException('Quota exceeded', 'QuotaExceededError');
          }
          expect(value).not.toContain('runReceipt');
        }),
      };
      expect(
        persistWorkflow([nodeWithReceipt], [], 'wf-1', 'Test', { projectId: 'proj-1', projectName: 'Test' }, failOnceStorage),
      ).toBe(true);
      expect(attempts).toBe(2);

      const alwaysFailStorage = {
        getItem: () => null,
        setItem: vi.fn(() => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }),
      };
      expect(
        persistWorkflow([nodeWithReceipt], [], 'wf-1', 'Test', { projectId: 'proj-1', projectName: 'Test' }, alwaysFailStorage),
      ).toBe(false);
    });

    it('sanitizes runtime provenance/signed URLs on copy/paste and rejects malformed clipboard payloads', () => {
      const dirtyNode = makeNode('src-1', 'i2v', {
        status: 'success',
        cacheHit: true,
        errorCode: 'OLD_ERR',
        errorMessage: 'old',
        config: {
          prompt: 'cinematic shot',
          projectId: 'proj-secret-1',
          mediaId: 'media-secret-1',
          flowStartImageMediaId: 'img-1',
          flowEndImageMediaId: 'img-2',
          flowReferenceMediaIds: 'ref-1,ref-2',
          signedPreviewUrl: 'https://signed.example/token=secret',
          localDataUrl: 'data:image/png;base64,AAAA',
        },
        result: {
          type: 'video',
          mediaId: 'vid-1',
          projectId: 'proj-secret-1',
          previewUrl: 'https://signed.example/video.mp4?token=secret',
        },
        runReceipt: { runId: 'r-secret' } as unknown as FlowNode['data']['runReceipt'],
      });

      const clip = copySelectedGraph([dirtyNode], []);
      expect(clip).not.toBeNull();
      const copied = clip!.nodes[0];
      expect(copied.data.status).toBe('idle');
      expect(copied.data.result).toBeUndefined();
      expect(copied.data.runReceipt).toBeUndefined();
      expect(copied.data.cacheHit).toBe(false);
      expect(copied.data.errorCode).toBeUndefined();
      expect(copied.data.config.projectId).toBeUndefined();
      expect(copied.data.config.mediaId).toBeUndefined();
      expect(copied.data.config.signedPreviewUrl).toBeUndefined();
      expect(copied.data.config.localDataUrl).toBeUndefined();
      expect(copied.data.config.prompt).toBe('cinematic shot');

      const pasted = pasteGraph(clip!, 'paste1');
      expect(pasted?.nodes[0].data.status).toBe('idle');
      expect(pasted?.nodes[0].data.result).toBeUndefined();

      expect(pasteGraph({ type: FLOWGRAPH_NODES_CLIP, nodes: [{ bad: true }] as unknown as FlowNode[], edges: [] }, 'p')).toBeNull();
      expect(pasteGraph(null as unknown as NonNullable<typeof clip>, 'p')).toBeNull();
    });

    it('queues a complete checkpoint instead of dropping it while keyframes auto-sync is in flight', async () => {
      let resolveFirst!: () => void;
      let callCount = 0;
      const mockDir: FileSystemDirectoryHandleLike = {
        kind: 'directory',
        name: 'TestProject',
        queryPermission: vi.fn(async () => 'granted' as const),
        requestPermission: vi.fn(async () => 'granted' as const),
        getDirectoryHandle: vi.fn(),
        getFileHandle: vi.fn(),
      };
      const fakeResult: SyncFolderResult = {
        folderName: 'TestProject',
        manifestPath: 'project.flowgraph.json',
        imagesSaved: 1,
        videosSaved: 0,
        charactersSaved: 0,
        mastersSaved: 0,
        skippedAssets: 0,
      };

      vi.spyOn(projectFolderSync, 'isDirectoryPickerSupported').mockReturnValue(true);
      vi.spyOn(projectFolderSync, 'getProjectDirectoryHandle').mockResolvedValue(mockDir);
      vi.spyOn(projectFolderSync, 'checkOrRequestFolderPermission').mockResolvedValue(true);
      vi.spyOn(projectFolderSync, 'syncProjectToDirectory').mockImplementation(async () => {
        callCount += 1;
        if (callCount === 1) {
          await new Promise<void>((resolve) => { resolveFirst = resolve; });
        }
        return fakeResult;
      });

      const feedbackSpy = vi.fn();
      render(
        <ProjectFolderControl
          projectId="proj-queue-1"
          projectName="Queue Test"
          workflowId="wf-1"
          workflowName="Main"
          nodes={[] as FlowNode[]}
          edges={[] as FlowEdge[]}
          isGraphEditable
          runStatus="ready"
          onApplyHandoff={vi.fn()}
          onFeedback={feedbackSpy}
        />,
      );
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /TestProject/i })).toBeTruthy();
      });

      window.dispatchEvent(
        new CustomEvent('flowgraph:project-autosync-checkpoint', {
          detail: { projectId: 'proj-queue-1', checkpoint: 'keyframes' },
        }),
      );
      await waitFor(() => expect(callCount).toBe(1));

      window.dispatchEvent(
        new CustomEvent('flowgraph:project-autosync-checkpoint', {
          detail: { projectId: 'proj-queue-1', checkpoint: 'complete' },
        }),
      );

      resolveFirst();
      await waitFor(() => expect(callCount).toBe(2));
      await waitFor(() => {
        expect(feedbackSpy).toHaveBeenCalledWith(expect.stringContaining('TestProject'));
      });
    });
  });

  describe('Wave 3 — ConfirmDialog, DebugLogDrawer, AiSkillsPanel, TemplatesModal & Spawn', () => {
    it('ConfirmDialog respects IME Escape, traps Tab focus, and catches async onConfirm rejection', async () => {
      const onCancel = vi.fn();
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const onConfirm = vi.fn(async () => {
        throw new Error('async confirm boom');
      });

      render(
        <ConfirmDialog
          spec={{
            title: 'Xóa mục này?',
            description: 'Hành động không thể hoàn tác.',
            tone: 'danger',
            onConfirm,
          }}
          onCancel={onCancel}
        />,
      );

      // IME composing Escape must NOT close
      fireEvent.keyDown(window, { key: 'Escape', isComposing: true });
      expect(onCancel).not.toHaveBeenCalled();

      // Tab trap keeps focus inside dialog
      const dialog = screen.getByRole('alertdialog');
      const buttons = Array.from(dialog.querySelectorAll('button'));
      buttons[buttons.length - 1]!.focus();
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(document.activeElement).toBe(buttons[0]);

      // Clicking confirm triggers async rejection safely caught
      fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
      expect(onCancel).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(errSpy).toHaveBeenCalled());
    });

    it('DebugLogDrawer syncs live RUN_HISTORY_CHANGED and does not show Đã chép when clipboard write rejects', async () => {
      vi.stubGlobal('navigator', {
        ...navigator,
        clipboard: {
          writeText: vi.fn().mockRejectedValue(new Error('Clipboard denied')),
        },
      });

      render(
        <DebugLogDrawer
          open
          projectId="proj-log-1"
          workflowId="wf-log-1"
          onClose={vi.fn()}
          activeLiveEvents={[{ timestamp: Date.now(), nodeId: 'n1', kind: 'node', message: 'hello' }]}
        />,
      );

      expect(screen.getByText(/Lịch sử \(0\)/)).toBeTruthy();

      // Clicking copy when clipboard rejects must NOT display "Đã chép"
      fireEvent.click(screen.getByRole('button', { name: /Sao chép log/i }));
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByText(/Đã chép/)).toBeNull();

      // Dispatching RUN_HISTORY_CHANGED updates count live
      localStorage.setItem(
        RUN_HISTORY_KEY,
        JSON.stringify([
          {
            runId: 'run-1',
            workflowId: 'wf-log-1',
            workflowName: 'WF',
            status: 'success',
            projectId: 'proj-log-1',
            projectName: 'P1',
            startedAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
            nodeRuns: [],
          },
        ]),
      );
      fireEvent(window, new Event(RUN_HISTORY_CHANGED));
      await waitFor(() => expect(screen.getByText(/Lịch sử \(1\)/)).toBeTruthy());
    });

    it('Escape inside AiSkillsPanel editor closes only the editor without closing TemplatesModal, and blocks duplicate slug overwrite', () => {
      saveCustomSkill({
        title: 'Ánh sáng món ăn',
        instruction: 'Dùng đèn rim light ấm áp phía sau.',
        source: 'user',
      });

      const onCloseModal = vi.fn();
      render(<TemplatesModal isOpen onClose={onCloseModal} onApplyTemplate={vi.fn(() => true)} />);

      // Switch to AI Skills tab
      fireEvent.click(screen.getByRole('tab', { name: /Kỹ năng AI/i }));
      fireEvent.click(screen.getByRole('button', { name: /Tạo kỹ năng/i }));

      // Duplicate slug check blocks silent overwrite
      fireEvent.change(screen.getByLabelText('Tên kỹ năng'), { target: { value: 'Ánh sáng món ăn' } });
      fireEvent.change(screen.getByLabelText('Hướng dẫn kỹ thuật cho AI'), { target: { value: 'Hướng dẫn mới đè lên.' } });
      fireEvent.click(screen.getByRole('button', { name: /Lưu kỹ năng/i }));
      expect(screen.getByRole('alert').textContent).toContain('Đã tồn tại kỹ năng tùy biến');

      // Escape closes skill editor ONLY, keeping TemplatesModal open
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onCloseModal).not.toHaveBeenCalled();
      expect(screen.queryByLabelText('Tên kỹ năng')).toBeNull();
    });

    it('TemplatesModal shows error feedback instead of success toast when deleteCustomTemplate returns false', () => {
      const created = customTemplateStorage.saveCustomTemplate({
        title: 'Template Xóa Thất Bại',
        description: 'Desc',
        category: 'custom',
        templateKind: 'workflow',
        tags: ['Custom'],
        nodes: [],
        edges: [],
      });
      vi.spyOn(customTemplateStorage, 'deleteCustomTemplate').mockReturnValue(false);

      render(<TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />);
      fireEvent.click(screen.getByRole('button', { name: /Của tôi/i }));
      fireEvent.click(screen.getAllByText(created.title)[0]!);
      fireEvent.click(screen.getByTitle('Xóa template'));
      const confirmDialog = screen.getByRole('alertdialog');
      const confirmDeleteBtn = confirmDialog.querySelector('button.fg-btn-danger') as HTMLButtonElement;
      expect(confirmDeleteBtn).toBeTruthy();
      fireEvent.click(confirmDeleteBtn);

      expect(screen.queryByText(/Đã xóa template/i)).toBeNull();
      expect(screen.getByText(/Không thể xóa template/i)).toBeTruthy();
    });

    it('spawnAndConnect enforces 3-reference cap and respects explicit occupied targetHandle without fallback', () => {
      const refTarget = makeNode('ref-vid', 'reference');
      const threeRefs: FlowEdge[] = [
        { id: 'e1', source: 'img1', sourceHandle: 'image', target: 'ref-vid', targetHandle: 'references' },
        { id: 'e2', source: 'img2', sourceHandle: 'image', target: 'ref-vid', targetHandle: 'references' },
        { id: 'e3', source: 'img3', sourceHandle: 'image', target: 'ref-vid', targetHandle: 'references' },
      ];
      expect(
        resolveSpawnConnection({
          kind: 't2i',
          newId: 'img4',
          targetNode: refTarget,
          targetHandle: 'references',
          edges: threeRefs,
        }),
      ).toBeNull();

      const interpTarget = makeNode('interp-1', 'interpolation');
      const occupiedStart: FlowEdge[] = [
        { id: 'e-start', source: 'img1', sourceHandle: 'image', target: 'interp-1', targetHandle: 'startImage' },
      ];
      expect(
        resolveSpawnConnection({
          kind: 't2i',
          newId: 'img2',
          targetNode: interpTarget,
          targetHandle: 'startImage',
          edges: occupiedStart,
        }),
      ).toBeNull();
    });
  });

  describe('Wave 4 — RunModeControl portal, mediaDownload, SafeImage, ProviderMediaCache & mediaStorage', () => {
    it('RunModeControl portals menu into document.body with fixed positioning and closes when disabled', () => {
      const onMenuChange = vi.fn();
      const { container, rerender } = render(
        <RunModeControl
          running={false}
          disabled={false}
          menuOpen
          onMenuChange={onMenuChange}
          onContinue={vi.fn()}
          onRunKeyframes={vi.fn()}
          onRestart={vi.fn()}
          onStop={vi.fn()}
        />,
      );

      // Menu is portaled out of the component container directly into document.body
      expect(container.querySelector('.run-mode-menu')).toBeNull();
      const menu = document.body.querySelector('.run-mode-menu') as HTMLElement | null;
      expect(menu).not.toBeNull();
      expect(menu!.style.position).toBe('fixed');

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onMenuChange).toHaveBeenCalledWith(false);

      onMenuChange.mockClear();
      rerender(
        <RunModeControl
          running={false}
          disabled
          menuOpen
          onMenuChange={onMenuChange}
          onContinue={vi.fn()}
          onRestart={vi.fn()}
          onStop={vi.fn()}
        />,
      );
      expect(onMenuChange).toHaveBeenCalledWith(false);
    });

    it('mediaDownload preserves .webm/.jpg/.webp extensions with projectName and blocks unsafe URL schemes', async () => {
      const downloaded: string[] = [];
      const mockApi = {
        download: vi.fn(async (opts: { filename: string }) => {
          downloaded.push(opts.filename);
          return downloaded.length;
        }),
        search: vi.fn(async ({ id }: { id: number }) => [{ id, state: 'complete', filename: downloaded[id - 1] }]),
      };

      const webmRes = await saveMediaToDisk(
        { url: 'https://cdn.example.test/clip.webm', filename: 'master.webm', projectName: 'My Film', category: 'master' },
        mockApi,
        5,
      );
      expect(webmRes.ok).toBe(true);
      expect(downloaded[0]).toBe('FlowGraph/My Film/master/master.webm');

      const webpRes = await saveMediaToDisk(
        { url: 'https://cdn.example.test/hero.webp', filename: 'hero.webp', projectName: 'My Film', category: 'keyframes' },
        mockApi,
        5,
      );
      expect(webpRes.ok).toBe(true);
      expect(downloaded[1]).toBe('FlowGraph/My Film/keyframes/hero.webp');

      expect(await saveMediaToDisk({ url: 'file:///etc/passwd', filename: 'x.mp4' }, mockApi, 5)).toEqual({
        ok: false,
        error: 'Unsupported or unsafe media download URL.',
      });
      expect(await saveMediaToDisk({ url: 'javascript:alert(1)', filename: 'x.mp4' }, mockApi, 5)).toEqual({
        ok: false,
        error: 'Unsupported or unsafe media download URL.',
      });
      expect(await saveMediaToDisk({ url: 'http://insecure.test/a.mp4', filename: 'x.mp4' }, mockApi, 5)).toEqual({
        ok: false,
        error: 'Unsupported or unsafe media download URL.',
      });
    });

    it('SafeImage blocks unsafe fallback URLs and switches to retry placeholder on img error', () => {
      const { container, rerender } = render(
        <SafeImage src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="unsafe" />,
      );
      expect(container.querySelector('img')).toBeNull();

      rerender(<SafeImage src="http://insecure.test/a.png" alt="http" />);
      expect(container.querySelector('img')).toBeNull();

      rerender(
        <SafeImage
          src="blob:valid-test-image"
          alt="valid"
          mediaId="real-media-id"
          projectId="proj-1"
        />,
      );
      const img = container.querySelector('img');
      expect(img).not.toBeNull();
      fireEvent.error(img!);
      expect(screen.getByRole('button', { name: /Thử tải lại bản xem trước ảnh đã tạo/i })).toBeTruthy();
    });

    it('ProviderMediaCache deduplicates concurrent reads and mediaStorage prunes only unreferenced local blobs', async () => {
      let createCount = 0;
      const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:dedup-${++createCount}`);

      await saveCachedProviderMedia('proj-dedup', 'm-dedup', new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
      const [u1, u2, u3] = await Promise.all([
        readCachedProviderMediaUrl('proj-dedup', 'm-dedup'),
        readCachedProviderMediaUrl('proj-dedup', 'm-dedup'),
        readCachedProviderMediaUrl('proj-dedup', 'm-dedup'),
      ]);
      expect(u1).toBe('blob:dedup-1');
      expect(u2).toBe(u1);
      expect(u3).toBe(u1);
      expect(createCount).toBe(1);
      expect(revokeSpy).not.toHaveBeenCalled();

      await setMediaBlob('local-orphan-1', 'data:image/png;base64,AAAA');
      await setMediaBlob('dropped-keep-1', 'data:image/png;base64,BBBB');
      await setMediaBlob('tpl-preview-keep', 'data:image/png;base64,CCCC');

      const deleted = await pruneUnreferencedLocalMediaBlobs(['dropped-keep-1']);
      expect(deleted).toBe(1);
      expect(await getMediaBlob('local-orphan-1')).toBeNull();
      expect(await getMediaBlob('dropped-keep-1')).toBe('data:image/png;base64,BBBB');
      expect(await getMediaBlob('tpl-preview-keep')).toBe('data:image/png;base64,CCCC');
    });
  });
});
