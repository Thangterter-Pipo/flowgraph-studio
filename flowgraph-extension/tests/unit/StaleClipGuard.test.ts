import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isPostSubmitClipId } from '../../src/background/videoTileDetection';

// Live bug 2026-10-30: I2V capture accepted an OLD clip from an earlier run with
// the same prompt. A clip is only this node's result when its id was NOT on the
// page before Generate was pressed and it was never claimed before (claims must
// survive an extension reload).
function fakeStorage() {
  const data: Record<string, unknown> = {};
  return {
    data,
    area: {
      get: vi.fn(async (key: string) => (key in data ? { [key]: data[key] } : {})),
      set: vi.fn(async (items: Record<string, unknown>) => { Object.assign(data, items); }),
    },
  };
}
const ID_A = 'b391e109-a26e-4b8f-a619-98e9bedf0752';
const ID_B = 'c391e109-a26e-4b8f-a619-98e9bedf0752';

describe('stale clip guard: pre-submit snapshot', () => {
  it('rejects a clip id that was already on the page before submit (case-insensitive)', () => {
    expect(isPostSubmitClipId(ID_A, [ID_A.toUpperCase()])).toBe(false);
    expect(isPostSubmitClipId(ID_B, [ID_A])).toBe(true);
    expect(isPostSubmitClipId('', [])).toBe(false);
  });
  it('service worker checks opened tiles against the pre-submit ids', () => {
    const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    expect(sw).toMatch(/if\s*\(!isPostSubmitClipId\(opened\.mediaId,\s*beforeIds\)\)/);
  });

  it.each([
    { name: 'accepts one fresh unclaimed response id', captured: [ID_A, ID_B], hints: [], before: [ID_A], claimed: [], editor: false, expected: ID_B },
    { name: 'rejects old response ids', captured: [ID_A], hints: [], before: [ID_A.toUpperCase()], claimed: [], editor: false, expected: undefined },
    { name: 'rejects already claimed ids', captured: [ID_B], hints: [], before: [], claimed: [ID_B], editor: false, expected: undefined },
    { name: 'rejects ambiguous fresh ids', captured: [ID_A, ID_B], hints: [], before: [], claimed: [], editor: false, expected: undefined },
    { name: 'does not infer completion in the editor', captured: [ID_B], hints: [], before: [], claimed: [], editor: true, expected: undefined },
    { name: 'accepts one fresh response hint when capture is empty', captured: [], hints: [ID_A, ID_B], before: [ID_A], claimed: [], editor: false, expected: ID_B },
    { name: 'does not replace an old captured id with a fresh hint', captured: [ID_A], hints: [ID_B], before: [ID_A], claimed: [], editor: false, expected: undefined },
    { name: 'rejects an empty response', captured: [], hints: [], before: [], claimed: [], editor: false, expected: undefined },
  ])('$name', async ({ captured, hints, before, claimed, editor, expected }) => {
    const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    const start = sw.indexOf('const idPool =');
    const end = sw.indexOf('if (responseId)', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    // Execute the actual selection boundary rather than requiring the old
    // inline guard shape. Both freshness and claim checks must affect the id.
    const select = new Function(
      'onEditor', 'capturedMediaIds', 'responseHintIds', 'beforeIds',
      'isPostSubmitClipId', 'isVideoIdClaimed', 'payload',
      `return (async () => { ${sw.slice(start, end)} return responseId; })();`,
    );
    const isClaimed = vi.fn(async (projectId: string, mediaId: string) => {
      expect(projectId).toBe('p1');
      return new Set<string>(claimed).has(mediaId);
    });
    await expect(select(editor, captured, hints, before, isPostSubmitClipId, isClaimed, { projectId: 'p1' })).resolves.toBe(expected);
  });
});

describe('stale clip guard: persisted used-clip ids', () => {
  beforeEach(() => vi.resetModules());
  it('a claim made after reload (without a prior read) keeps earlier persisted claims', async () => {
    const local = fakeStorage();
    (globalThis as unknown as { chrome: unknown }).chrome = { storage: { local: local.area } };
    const first = await import('../../src/background/swClaimedMedia');
    await first.markVideoIdClaimed('p1', ID_A);
    vi.resetModules();
    const second = await import('../../src/background/swClaimedMedia');
    await second.markVideoIdClaimed('p1', ID_B);
    vi.resetModules();
    const third = await import('../../src/background/swClaimedMedia');
    expect(await third.isVideoIdClaimed('p1', ID_A)).toBe(true);
    expect(await third.isVideoIdClaimed('p1', ID_B)).toBe(true);
  });
  it('keeps only the most recent 500 claims per media type', async () => {
    const local = fakeStorage();
    (globalThis as unknown as { chrome: unknown }).chrome = { storage: { local: local.area } };
    const mod = await import('../../src/background/swClaimedMedia');
    for (let i = 0; i < 520; i += 1) await mod.markVideoIdClaimed('p1', `id-${i}`);
    const stored = local.data.flowgraph_claimed_video_ids as string[];
    expect(stored.length).toBe(500);
    expect(stored).toContain('p1:id-519');
    expect(stored).not.toContain('p1:id-0');
  });
});
