import { describe, expect, it, vi } from 'vitest';

// Live e2e 2026-10-30: the background Flow tab was discarded by Chrome memory
// saver. Restoring it changed its tab id ("No tab with id: …" in earlier runs)
// and executeScript failed with "Cannot access contents of the page" until the
// tab was focused. The tab FlowGraph drives must opt out of auto-discard.
describe('Flow tab discard protection', () => {
  it('marks the chosen Flow tab as not auto-discardable', async () => {
    const update = vi.fn().mockResolvedValue({});
    const flowTab = { id: 7, url: 'https://flow.google.com/project/11111111-2222-3333-4444-555555555555', active: false, autoDiscardable: true, discarded: false };
    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn().mockResolvedValue([flowTab]),
        update,
        sendMessage: vi.fn().mockResolvedValue({ ok: true }),
      },
      scripting: { executeScript: vi.fn().mockResolvedValue([]) },
      runtime: { sendMessage: vi.fn().mockResolvedValue(undefined) },
    };
    const mod = await import('../../src/background/swSession');
    const Bridge = (mod as any).FlowSessionBridge;
    const bridge = new Bridge();
    const tab = await bridge.findFlowTab();
    expect(tab?.id).toBe(7);
    expect(update).toHaveBeenCalledWith(7, { autoDiscardable: false });
  });
});