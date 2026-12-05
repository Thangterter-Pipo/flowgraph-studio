import { describe, expect, it } from 'vitest';
import {
  loadAllTemplates,
  saveCustomTemplate,
  updateCustomTemplate,
  cloneAsCustomTemplate,
  deleteCustomTemplate,
  BUILTIN_TEMPLATES,
} from '../../src/ui/studio/workflowTemplates';

describe('WorkflowTemplates CRUD — Add, Edit, Clone, Delete Custom Templates', () => {
  const createMockStorage = () => {
    const memory = new Map<string, string>();
    return {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, val: string) => { memory.set(key, val); },
    };
  };

  it('returns exactly the professional built-ins when custom storage is empty', () => {
    const storage = createMockStorage();
    const list = loadAllTemplates(storage);
    expect(BUILTIN_TEMPLATES.length).toBeGreaterThanOrEqual(11);
    expect(list).toEqual(BUILTIN_TEMPLATES);
    expect(list.some((t) => t.id.startsWith('custom-tpl-'))).toBe(false);
  });

  it('keeps built-ins first and appends custom templates after them', () => {
    const storage = createMockStorage();
    const created = saveCustomTemplate(
      { title: 'Order Probe', description: 'd', category: 'custom', tags: [], nodes: [], edges: [] },
      storage,
    );
    const list = loadAllTemplates(storage);
    expect(list.slice(0, BUILTIN_TEMPLATES.length)).toEqual(BUILTIN_TEMPLATES);
    expect(list.at(-1)?.id).toBe(created.id);
  });

  it('adds a new custom template (THÊM)', () => {
    const storage = createMockStorage();
    const created = saveCustomTemplate(
      {
        title: 'Cyberpunk Drone Chase',
        description: 'High speed chase with neon lighting',
        category: 'custom',
        tags: ['Cyberpunk', 'Drone', 'Action'],
        nodes: [],
        edges: [],
      },
      storage,
    );

    expect(created.id).toMatch(/^custom-tpl-/);
    expect(created.title).toBe('Cyberpunk Drone Chase');
    expect(created.tags).toEqual(['Cyberpunk', 'Drone', 'Action']);

    const list = loadAllTemplates(storage);
    const found = list.find((t) => t.id === created.id);
    expect(found).toBeDefined();
    expect(found?.title).toBe('Cyberpunk Drone Chase');
  });

  it('edits an existing custom template (SỬA)', () => {
    const storage = createMockStorage();
    const created = saveCustomTemplate(
      {
        title: 'Original Title',
        description: 'Original Description',
        category: 'custom',
        tags: ['Original'],
        nodes: [],
        edges: [],
      },
      storage,
    );

    const updated = updateCustomTemplate(
      created.id,
      {
        title: 'Updated Title Pro',
        description: 'Updated Description with more drama',
        tags: ['Updated', 'Pro', 'Cinematic'],
      },
      storage,
    );

    expect(updated).not.toBeNull();
    expect(updated?.id).toBe(created.id);
    expect(updated?.title).toBe('Updated Title Pro');
    expect(updated?.description).toBe('Updated Description with more drama');
    expect(updated?.tags).toEqual(['Updated', 'Pro', 'Cinematic']);

    const list = loadAllTemplates(storage);
    const found = list.find((t) => t.id === created.id);
    expect(found?.title).toBe('Updated Title Pro');
  });

  it('clones an existing template into a new custom template (NHÂN BẢN)', () => {
    const storage = createMockStorage();
    const source = saveCustomTemplate(
      {
        title: 'Base Film Pipeline',
        description: 'Reusable base template',
        category: 'custom',
        tags: ['Film'],
        nodes: [],
        edges: [],
      },
      storage,
    );

    const cloned = cloneAsCustomTemplate(source, 'Custom Clone of ' + source.title, storage);
    expect(cloned.id).toMatch(/^custom-tpl-/);
    expect(cloned.title).toBe('Custom Clone of ' + source.title);
    expect(cloned.category).toBe('custom');
    expect(cloned.nodes.length).toBe(source.nodes.length);
    expect(cloned.edges.length).toBe(source.edges.length);

    const list = loadAllTemplates(storage);
    expect(list.some((t) => t.id === cloned.id)).toBe(true);
  });

  it('deletes an existing custom template (XÓA)', () => {
    const storage = createMockStorage();
    const created = saveCustomTemplate(
      {
        title: 'To Be Deleted',
        description: 'Temp',
        category: 'custom',
        tags: [],
        nodes: [],
        edges: [],
      },
      storage,
    );

    expect(loadAllTemplates(storage).some((t) => t.id === created.id)).toBe(true);

    const deleted = deleteCustomTemplate(created.id, storage);
    expect(deleted).toBe(true);

    expect(loadAllTemplates(storage).some((t) => t.id === created.id)).toBe(false);
  });
});
