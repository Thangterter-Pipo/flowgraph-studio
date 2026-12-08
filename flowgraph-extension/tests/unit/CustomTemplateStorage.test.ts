import { afterEach, describe, expect, it, vi } from 'vitest';
import * as templatePreviewMedia from '../../src/ui/studio/templatePreviewMedia';
import {
  TEMPLATE_STORAGE_KEY,
  deleteCustomTemplate,
  saveCustomTemplate,
  updateCustomTemplate,
  type WorkflowTemplate,
} from '../../src/ui/studio/customTemplateStorage';
import { loadAllTemplates } from '../../src/ui/studio/workflowTemplates';
import { node } from '../../src/ui/studio/model';

function memoryStorage(throwOnSet = false): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (throwOnSet) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      map.set(key, value);
    },
  };
}

describe('customTemplateStorage persistence, cleanup & quota safety', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('persists custom templates, strips transient config keys, and reloads cleanly', () => {
    const storage = memoryStorage();
    const n1 = node('n1', 't2i', 0, 0, {
      config: {
        prompt: 'Golden temple at dawn',
        mediaId: 'transient-media-123',
        projectId: 'proj-secret',
        previewUrl: 'https://signed.example/secret.png',
        signedPreviewUrl: 'https://signed.example/secret2.png',
      },
    });

    const saved = saveCustomTemplate(
      {
        title: 'Temple Scene',
        description: 'Reusable scene',
        category: 'custom',
        tags: ['temple'],
        nodes: [n1],
        edges: [],
        preview: { kind: 'image', src: 'data:image/png;base64,AAA', alt: 'Preview', aspect: '16/9' },
      },
      storage,
    );

    expect(saved.category).toBe('custom');
    expect(saved.nodes[0].data.config.prompt).toBe('Golden temple at dawn');
    expect(saved.nodes[0].data.config).not.toHaveProperty('mediaId');
    expect(saved.nodes[0].data.config).not.toHaveProperty('projectId');
    expect(saved.nodes[0].data.config).not.toHaveProperty('previewUrl');
    expect(saved.nodes[0].data.config).not.toHaveProperty('signedPreviewUrl');

    const rawStored = JSON.parse(storage.getItem(TEMPLATE_STORAGE_KEY) ?? '[]') as WorkflowTemplate[];
    expect(rawStored).toHaveLength(1);
    expect(rawStored[0].id).toBe(saved.id);
    expect(rawStored[0].title).toBe('Temple Scene');
    const customLoaded = loadAllTemplates(storage).filter((t) => t.id === saved.id);
    expect(customLoaded).toHaveLength(1);
  });

  it('cleans up replaced or deleted idb: preview media when updating or deleting templates', () => {
    const cleanupSpy = vi.spyOn(templatePreviewMedia, 'cleanupTemplatePreviewMedia').mockResolvedValue();
    const storage = memoryStorage();
    const firstPreview = {
      kind: 'image' as const,
      src: 'idb:tpl-preview:first',
      poster: 'idb:tpl-preview:first:poster',
      alt: 'First',
      aspect: '16/9' as const,
    };
    const secondPreview = {
      kind: 'image' as const,
      src: 'idb:tpl-preview:second',
      alt: 'Second',
      aspect: '16/9' as const,
    };

    const saved = saveCustomTemplate(
      {
        title: 'Template One',
        description: 'desc',
        category: 'custom',
        tags: [],
        nodes: [node('n1', 'prompt', 0, 0, { config: { prompt: 'Hi' } })],
        edges: [],
        preview: firstPreview,
      },
      storage,
    );

    const updated = updateCustomTemplate(saved.id, { preview: secondPreview }, storage);
    expect(updated?.preview?.src).toBe('idb:tpl-preview:second');
    expect(cleanupSpy).toHaveBeenCalledWith(firstPreview);

    expect(deleteCustomTemplate(saved.id, storage)).toBe(true);
    expect(cleanupSpy).toHaveBeenCalledWith(secondPreview);
    expect(JSON.parse(storage.getItem(TEMPLATE_STORAGE_KEY) ?? '[]')).toEqual([]);
  });

  it('surfaces QuotaExceededError and skips orphan captureAndPersistCanvasPreview when localStorage.setItem fails', async () => {
    const captureSpy = vi
      .spyOn(templatePreviewMedia, 'captureAndPersistCanvasPreview')
      .mockResolvedValue({ kind: 'image', src: 'idb:orphan-key', alt: 'Orphan', aspect: '16/9' });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = memoryStorage(true);

    const n1 = node('n1', 't2i', 0, 0, { config: { prompt: 'Sunset' } });
    expect(() =>
      saveCustomTemplate(
        {
          title: 'Quota Template',
          description: 'Should not write orphan idb preview',
          category: 'custom',
          tags: [],
          nodes: [n1],
          edges: [],
        },
        storage,
      ),
    ).toThrow(/Quota/i);

    expect(warnSpy).toHaveBeenCalled();
    expect(captureSpy).not.toHaveBeenCalled();
    expect(storage.getItem(TEMPLATE_STORAGE_KEY)).toBeNull();
  });
});
