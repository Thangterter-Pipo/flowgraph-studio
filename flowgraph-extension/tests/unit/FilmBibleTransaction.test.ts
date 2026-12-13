import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { FlowGraphAgent } from '../../src/agent/FlowGraphAgent';
import { readFilmBible, updateFilmBible } from '../../src/agent/filmBible';

const ctx = {
  getNodes: () => [], setNodes: vi.fn(), getEdges: () => [], setEdges: vi.fn(),
  getActiveProject: () => ({ projectId: 'bible-tx' }),
  onRequestApproval: vi.fn().mockResolvedValue(false),
};
beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    clear: () => values.clear(),
  });
});
describe('Film Bible transaction runtime', () => {
  it('serializes same-revision independent writes, including concurrent dispatch', async () => {
    const runner = new FlowGraphAgentToolRunner(ctx);
    await runner.executeTool('get_film_bible', {});
    const results = await Promise.all([
      runner.executeTool('update_film_bible', { section: 'characters', id: 'cat_chef', expectedRevision: 0, fields: { name: 'Mèo đầu bếp', description: 'Orange cat' } }),
      runner.executeTool('update_film_bible', { section: 'locations', id: 'kitchen', expectedRevision: 0, fields: { name: 'Bếp Nhật', description: 'Warm kitchen' } }),
      runner.executeTool('update_film_bible', { section: 'style', expectedRevision: 0, fields: { visual: 'Japanese anime' } }),
    ]);
    expect(results.map(r => r.success)).toEqual([true, true, true]);
    expect(results[1].recovery).toBe('FILM_BIBLE_SAFE_REBASE');
    expect(results[2].revision).toBe(3);
    expect(readFilmBible('bible-tx').characters[0].name).toBe('Mèo đầu bếp');
  });
  it('rejects overlapping writes even from the same director turn', async () => {
    const runner = new FlowGraphAgentToolRunner(ctx);
    await runner.executeTool('get_film_bible', {});
    await runner.executeTool('update_film_bible', { section: 'style', expectedRevision: 0, fields: { visual: 'Anime' } });
    const conflict = await runner.executeTool('update_film_bible', { section: 'style', expectedRevision: 0, fields: { visual: 'Realistic' } });
    expect(conflict).toMatchObject({ success: false, error: 'STALE_FILM_BIBLE_REVISION' });
    expect(readFilmBible('bible-tx').style.visual).toBe('Anime');
  });
  it('invalidates journal when external writes are observed', async () => {
    const runner = new FlowGraphAgentToolRunner(ctx);
    await runner.executeTool('get_film_bible', {});
    await runner.executeTool('update_film_bible', { section: 'style', expectedRevision: 0, fields: { visual: 'Anime' } });
    updateFilmBible('bible-tx', { section: 'style', expectedRevision: 1, fields: { camera: 'External edit' } });
    const conflict = await runner.executeTool('update_film_bible', { section: 'project', expectedRevision: 0, fields: { title: 'Cat' } });
    expect(conflict.success).toBe(false);
    expect(readFilmBible('bible-tx').revision).toBe(2);
  });
  it('does not accept invalid or unseen revisions', async () => {
    const runner = new FlowGraphAgentToolRunner(ctx);
    await runner.executeTool('get_film_bible', {});
    for (const revision of [undefined, -1, 10, '0']) {
      const result = await runner.executeTool('update_film_bible', { section: 'style', expectedRevision: revision, fields: { visual: 'Anime' } });
      expect(result.success).toBe(false);
    }
    expect(readFilmBible('bible-tx').revision).toBe(0);
  });
  it('repairs a localized new ID and remembers the alias within the transaction', async () => {
    const runner = new FlowGraphAgentToolRunner(ctx);
    const result = await runner.executeTool('update_film_bible', { section: 'characters', id: 'Mèo đầu bếp', expectedRevision: 0, fields: { name: 'Mèo đầu bếp', description: 'Cat' } });
    expect(result).toMatchObject({ success: true, idRecovery: 'FILM_BIBLE_SAFE_ID' });
    expect(result.canonicalId).toMatch(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/);
    expect(readFilmBible('bible-tx').characters[0].name).toBe('Mèo đầu bếp');
    const next = await runner.executeTool('update_film_bible', { section: 'characters', id: 'Mèo đầu bếp', expectedRevision: 1, fields: { description: 'Orange cat' } });
    expect(next).toMatchObject({ success: true, canonicalId: result.canonicalId });
    expect(readFilmBible('bible-tx').characters).toHaveLength(1);
  });
  it('generates a missing ID only for a complete and unambiguous new entry', async () => {
    const runner = new FlowGraphAgentToolRunner(ctx);
    const result = await runner.executeTool('update_film_bible', { section: 'locations', expectedRevision: 0, fields: { name: 'Bếp Nhật', description: 'Warm kitchen' } });
    expect(result).toMatchObject({ success: true, idRecovery: 'FILM_BIBLE_SAFE_ID' });
    const ambiguous = await runner.executeTool('update_film_bible', { section: 'locations', expectedRevision: 1, fields: { name: 'Bếp Nhật', description: 'Other kitchen' } });
    expect(ambiguous).toMatchObject({ success: false, error: 'INVALID_FILM_BIBLE_ENTRY_ID' });
    const incomplete = await runner.executeTool('update_film_bible', { section: 'characters', id: 'Mèo', expectedRevision: 1, fields: { description: 'Cat' } });
    expect(incomplete).toMatchObject({ success: false, error: 'INVALID_FILM_BIBLE_ENTRY_ID' });
    expect(readFilmBible('bible-tx').revision).toBe(1);
  });
  it('normalizes JSON fields and records recovery without changing the revision guard', async () => {
    const runner = new FlowGraphAgentToolRunner(ctx);
    const result = await runner.executeTool('update_film_bible', { section: 'style', expectedRevision: 0, fields: JSON.stringify({ visual: 'Anime' }) });
    expect(result).toMatchObject({ success: true, normalizedCount: 1, recovery: 'TOOL_ARGUMENT_JSON_NORMALIZED' });
    const malformed = await runner.executeTool('update_film_bible', { section: 'style', expectedRevision: 1, fields: 'bad JSON' });
    expect(malformed).toMatchObject({ success: false, error: 'INVALID_TOOL_ARGUMENT_TYPE', argumentPath: 'arguments.fields' });
    expect(readFilmBible('bible-tx').revision).toBe(1);
  });
  it('stops repeated malformed planner intent after four attempts', async () => {
    const agent = new FlowGraphAgent(ctx);
    const spy = vi.spyOn((agent as any).client, 'chat').mockResolvedValue({ message: { role: 'assistant', tool_calls: [{
      id: 'bad-plan', type: 'function', function: { name: 'plan_video_workflow', arguments: JSON.stringify({ intent: 'not JSON' }) },
    }] } });
    const result = await agent.runPrompt('Tạo workflow mèo nấu ăn');
    expect(result.success).toBe(false);
    expect(result.error).toContain('PLANNER_RECOVERY_EXHAUSTED');
    expect(spy).toHaveBeenCalledTimes(4);
    spy.mockRestore();
  });
  it('stops a repeated failing model after four Bible writes', async () => {
    const agent = new FlowGraphAgent(ctx);
    const spy = vi.spyOn((agent as any).client, 'chat').mockResolvedValue({ message: { role: 'assistant', tool_calls: [{
      id: 'bad-bible', type: 'function', function: { name: 'update_film_bible', arguments: JSON.stringify({ section: 'style', expectedRevision: 999, fields: { visual: 'Anime' } }) },
    }] } });
    const result = await agent.runPrompt('Nhớ phong cách anime cho phim này');
    expect(result.success).toBe(false);
    expect(result.error).toContain('FILM_BIBLE_RECOVERY_EXHAUSTED');
    expect(spy).toHaveBeenCalledTimes(4);
    expect(readFilmBible('bible-tx').revision).toBe(0);
    spy.mockRestore();
  });
});
