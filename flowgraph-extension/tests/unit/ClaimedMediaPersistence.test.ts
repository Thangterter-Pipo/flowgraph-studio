import { beforeEach, describe, expect, it, vi } from 'vitest';

// Live bug 2026-10-30: the used-clip set lived in chrome.storage.session, which
// an extension reload wipes, so an older same-prompt clip was claimed again.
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

describe('claimed media survives an extension reload', () => {
  beforeEach(() => vi.resetModules());
  it('persists claims in chrome.storage.local and reads them back after reload', async () => {
    const local = fakeStorage();
    const session = fakeStorage();
    (globalThis as unknown as { chrome: unknown }).chrome = { storage: { local: local.area, session: session.area } };
    const first = await import('../../src/background/swClaimedMedia');
    await first.markVideoIdClaimed('p1', 'b391e109-a26e-4b8f-a619-98e9bedf0752');
    expect(local.area.set).toHaveBeenCalled();
    vi.resetModules();
    const afterReload = await import('../../src/background/swClaimedMedia');
    expect(await afterReload.isVideoIdClaimed('p1', 'b391e109-a26e-4b8f-a619-98e9bedf0752')).toBe(true);
    expect(await afterReload.isVideoIdClaimed('p1', 'ffffffff-a26e-4b8f-a619-98e9bedf0752')).toBe(false);
  });
});