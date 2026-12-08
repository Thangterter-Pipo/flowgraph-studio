// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// Align happy-dom's global Blob with Node's structuredClone Blob used by fake-indexeddb.
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import * as templatePreviewMedia from '../../src/ui/studio/templatePreviewMedia';
import {
  TEMPLATE_STORAGE_KEY,
  saveCustomTemplate,
  type WorkflowTemplate,
} from '../../src/ui/studio/customTemplateStorage';
import { getMediaBlob } from '../../src/ui/studio/mediaStorage';
import {
  persistWorkflow,
  readSavedWorkflow,
} from '../../src/ui/studio/workflowPersistence';
import {
  imageArtifactUrl,
  imageAssetLifecycle,
  saveImageArtifact,
} from '../../src/runtime/image/ImageArtifactStore';
import {
  saveStitchArtifact,
  stitchArtifactUrl,
  stitchAssetLifecycle,
} from '../../src/runtime/stitch/StitchArtifactStore';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { node, paletteSpecForKind, type FlowNode } from '../../src/ui/studio/model';
import type { StudioConnection } from '../../src/ui/studio/useStudioConnection';

const mockConnectionState = vi.hoisted(() => ({
  current: {
    account: { state: 'CONNECTED', email: 'director@example.com' },
    flow: { state: 'READY', projectId: 'proj-a', url: 'https://labs.google/fx/tools/flow/project/proj-a' },
    activeProject: {
      projectId: 'proj-a',
      projectName: 'Project Alpha',
      selectedAt: '2026-12-08T00:00:00.000Z',
    },
    projects: [],
    credits: { credits: 500, serviceTier: 'SERVICE_TIER_INTERMEDIATE' },
    isCanvasUnlocked: true,
    canRun: true,
    runBlockReason: undefined,
    refreshAccount: vi.fn(async () => undefined),
    openFlow: vi.fn(async () => undefined),
    selectProject: vi.fn(async () => undefined),
    createProject: vi.fn(async () => undefined),
  } as unknown as StudioConnection,
}));

vi.mock('../../src/ui/studio/useStudioConnection', () => ({
  useStudioConnection: () => mockConnectionState.current,
}));

vi.mock('../../src/ui/studio/FloatingCopilotDock', () => ({
  FloatingCopilotDock: () => null,
}));

import { App } from '../../src/ui/studio/main';

describe('Ponytail Studio UI Fixes (#6, #7, #18)', () => {
  beforeEach(() => {
    localStorage.clear();
    if (typeof globalThis.ResizeObserver === 'undefined') {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
    }
    mockConnectionState.current = {
      ...mockConnectionState.current,
      flow: {
        state: 'READY',
        projectId: 'proj-a',
        url: 'https://labs.google/fx/tools/flow/project/proj-a',
      },
      activeProject: {
        projectId: 'proj-a',
        projectName: 'Project Alpha',
        selectedAt: '2026-12-08T00:00:00.000Z',
      },
      isCanvasUnlocked: true,
      canRun: true,
    } as unknown as StudioConnection;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('clears Undo/Redo stacks on project switch (#6) and revokes $legacy artifact blob URLs on project switch & canvas clear (#18)', async () => {
    const nodesA: FlowNode[] = [
      node('alpha-node-1', 'prompt', 40, 60, {
        title: 'Alpha Shot 1',
        config: { prompt: 'Project Alpha exclusive prompt' },
      }),
    ];
    const nodesB: FlowNode[] = [
      node('beta-node-1', 'prompt', 80, 120, {
        title: 'Beta Shot 1',
        config: { prompt: 'Project Beta exclusive prompt' },
      }),
    ];
    persistWorkflow(nodesA, [], 'main', 'Alpha Workflow', {
      projectId: 'proj-a',
      projectName: 'Project Alpha',
    });
    persistWorkflow(nodesB, [], 'main', 'Beta Workflow', {
      projectId: 'proj-b',
      projectName: 'Project Beta',
    });

    // Pin $legacy blob URLs for Project A in both ImageArtifactStore and StitchArtifactStore.
    const imgIdA = await saveImageArtifact(
      'proj-a',
      new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
    );
    const stitchIdA = await saveStitchArtifact('proj-a', {
      blob: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: 'video/webm' }),
      duration: 4,
      width: 1280,
      height: 720,
    });
    await imageArtifactUrl(imgIdA, 'proj-a');
    await stitchArtifactUrl(stitchIdA, 'proj-a');
    expect(imageAssetLifecycle.refCount(imgIdA, 'proj-a')).toBe(1);
    expect(stitchAssetLifecycle.refCount(stitchIdA, 'proj-a')).toBe(1);

    const view = render(React.createElement(App));

    const undoBtn = () => screen.getByRole('button', { name: 'Hoàn tác' }) as HTMLButtonElement;
    const redoBtn = () => screen.getByRole('button', { name: 'Làm lại' }) as HTMLButtonElement;

    await waitFor(() => {
      expect(undoBtn().disabled).toBe(true);
      expect(redoBtn().disabled).toBe(true);
    });

    // Perform 2 edits on Project A and 1 Undo so BOTH history and redoStack are populated!
    const promptSpec = paletteSpecForKind('prompt')!;
    act(() => {
      window.dispatchEvent(new CustomEvent('flowgraph:add-node-click', { detail: promptSpec }));
    });
    await waitFor(() => expect(undoBtn().disabled).toBe(false));

    act(() => {
      window.dispatchEvent(new CustomEvent('flowgraph:add-node-click', { detail: promptSpec }));
    });
    fireEvent.click(undoBtn());

    await waitFor(() => {
      expect(undoBtn().disabled).toBe(false);
      expect(redoBtn().disabled).toBe(false);
    });

    // Switch active project from Project A -> Project B.
    mockConnectionState.current = {
      ...mockConnectionState.current,
      flow: {
        state: 'READY',
        projectId: 'proj-b',
        url: 'https://labs.google/fx/tools/flow/project/proj-b',
      },
      activeProject: {
        projectId: 'proj-b',
        projectName: 'Project Beta',
        selectedAt: '2026-12-08T00:05:00.000Z',
      },
    } as unknown as StudioConnection;
    view.rerender(React.createElement(App));

    // 1. Both Undo and Redo stacks must be cleared immediately on project switch (#6).
    await waitFor(() => {
      expect(undoBtn().disabled).toBe(true);
      expect(redoBtn().disabled).toBe(true);
    });

    // 2. Project A's $legacy blob URLs must be released immediately on project switch (#18).
    expect(imageAssetLifecycle.refCount(imgIdA, 'proj-a')).toBe(0);
    expect(stitchAssetLifecycle.refCount(stitchIdA, 'proj-a')).toBe(0);

    // 3. Pressing Ctrl+Z and Ctrl+Y must NOT leak Project A's nodes onto Project B!
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });

    const savedB = readSavedWorkflow('proj-b', 'main');
    expect(savedB?.nodes.map((n) => n.id)).toEqual(['beta-node-1']);
    expect(savedB?.nodes[0].data.config.prompt).toBe('Project Beta exclusive prompt');

    // 4. Pin a $legacy artifact on Project B, clear Project B's canvas, and verify release (#18).
    const imgIdB = await saveImageArtifact(
      'proj-b',
      new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
    );
    await imageArtifactUrl(imgIdB, 'proj-b');
    expect(imageAssetLifecycle.refCount(imgIdB, 'proj-b')).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Làm trống canvas' }));
    const confirmButtons = await screen.findAllByRole('button', { name: 'Làm trống canvas' });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(imageAssetLifecycle.refCount(imgIdB, 'proj-b')).toBe(0);
    });
  });

  it('deletes extractSafeCanvasPreview and routes multi-MB data:image previews (including character templates) to IndexedDB without bloating localStorage (#7)', async () => {
    expect('extractSafeCanvasPreview' in templatePreviewMedia).toBe(false);

    // Stub Image + canvas downscaling so a 3 MB data:image PNG is downscaled to compact JPEG.
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tag, options);
      if (tag.toLowerCase() === 'canvas') {
        const canvasEl = el as HTMLCanvasElement;
        vi.spyOn(canvasEl, 'getContext').mockReturnValue({
          drawImage: vi.fn(),
        } as unknown as CanvasRenderingContext2D);
        vi.spyOn(canvasEl, 'toDataURL').mockReturnValue('data:image/jpeg;base64,/9j/DOWNSCALED_960');
      }
      return el;
    }) as typeof document.createElement);

    class FakeLargeImage {
      naturalWidth = 3840;
      naturalHeight = 2160;
      width = 3840;
      height = 2160;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', FakeLargeImage);

    const threeMbBase64 = `data:image/png;base64,${'A'.repeat(3 * 1024 * 1024)}`;
    const heroNode = node('char-t2i', 't2i', 0, 0, {
      title: '4K Character Sheet',
      config: { prompt: ' Studio character sheet ', aspectRatio: '16:9' },
      result: { type: 'image', previewUrl: threeMbBase64 },
    });

    const savedChar = saveCustomTemplate({
      title: '4K Hero Character',
      description: 'Character sheet template',
      category: 'custom',
      templateKind: 'character',
      tags: ['CharacterSheet'],
      nodes: [heroNode],
      edges: [],
    });

    // Synchronous write must NOT stuff multi-MB base64 into localStorage!
    const syncRaw = localStorage.getItem(TEMPLATE_STORAGE_KEY) ?? '';
    expect(syncRaw.length).toBeLessThan(15_000);
    expect(savedChar.preview?.src).toBe('');
    expect(savedChar.sampleCharacterOutput?.preview.src).toBe('');

    // Wait for async downscaled IndexedDB capture + template update.
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem(TEMPLATE_STORAGE_KEY) ?? '[]') as WorkflowTemplate[];
      expect(stored[0]?.preview?.src).toMatch(/^idb:tpl-preview:/);
      expect(stored[0]?.sampleCharacterOutput?.preview.src).toBe(stored[0]?.preview?.src);
    });

    const finalRaw = localStorage.getItem(TEMPLATE_STORAGE_KEY) ?? '';
    expect(finalRaw.length).toBeLessThan(15_000);
    const persisted = JSON.parse(finalRaw) as WorkflowTemplate[];
    const idbKey = persisted[0].preview!.src.slice(4);
    expect(await getMediaBlob(idbKey)).toBe('data:image/jpeg;base64,/9j/DOWNSCALED_960');
  });

  it('propagates QuotaExceededError from saveCustomTemplate and shows an error toast instead of false success in TemplatesModal (#7)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const quotaStorage: Pick<Storage, 'getItem' | 'setItem'> = {
      getItem: () => '[]',
      setItem: () => {
        throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
      },
    };

    expect(() =>
      saveCustomTemplate(
        {
          title: 'Overflow Template',
          description: 'Must fail loudly',
          category: 'custom',
          tags: ['Custom'],
          nodes: [node('p1', 'prompt', 0, 0, { config: { prompt: 'Test' } })],
          edges: [],
        },
        quotaStorage,
      ),
    ).toThrow(/quota/i);

    // Also verify TemplatesModal UI shows an honest error message instead of "Đã tạo template mới".
    const origSetItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === TEMPLATE_STORAGE_KEY) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return origSetItem(key, value);
    });

    render(
      React.createElement(TemplatesModal, {
        isOpen: true,
        onClose: vi.fn(),
        onApplyTemplate: vi.fn(() => true),
        currentNodes: [node('c1', 'prompt', 0, 0, { config: { prompt: 'Canvas prompt' } })],
        currentEdges: [],
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /^Tạo mẫu$/i }));
    const editorDialog = screen.getByRole('dialog', { name: /TẠO TEMPLATE MỚI/i });
    const titleInput = within(editorDialog).getByLabelText(/Tên Template/i);
    fireEvent.change(titleInput, { target: { value: 'Mẫu Tràn Bộ Nhớ' } });
    fireEvent.click(within(editorDialog).getByRole('button', { name: /Tạo Mẫu/i }));

    await waitFor(() => {
      expect(screen.getByText(/Không thể lưu template: bộ nhớ cục bộ đã đầy/i)).toBeTruthy();
    });
    expect(screen.queryByText(/Đã tạo template mới “Mẫu Tràn Bộ Nhớ”/i)).toBeNull();
  });
});
