import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// E2E 2026-10-30 redundancy audit:
//  - findFlowTab() fired ensureFlowContentScript() on every call (26 callers) and the
//    700ms readiness ping timed out on a busy/background tab, so executeScript re-ran
//    ~306 times in one run.
//  - ensureSession() had no negative cache: every caller re-probed the dead
//    /fx/api/auth/session endpoint (HTTP 410) via the tab AND directly.
const FLOW_URL = 'https://flow.google.com/project/11111111-2222-3333-4444-555555555555';
const flush = (ms = 30) => new Promise((r) => setTimeout(r, ms));

function installChrome(pingDelayMs = 0) {
  const updated: Array<(tabId: number, info: any) => void> = [];
  const removed: Array<(tabId: number) => void> = [];
  const sendMessage = vi.fn((_tabId: number, msg: any) => {
    if (msg?.type === 'FLOWGRAPH_PING_FLOW') {
      return new Promise((res) => setTimeout(() => res({ ok: true, url: FLOW_URL, projectId: '11111111-2222-3333-4444-555555555555' }), pingDelayMs));
    }
    if (msg?.type === 'GET_FX_SESSION') return Promise.resolve({ ok: false, message: 'Session fetch failed: HTTP 410' });
    return Promise.resolve({ ok: true });
  });
  const executeScript = vi.fn().mockResolvedValue([]);
  (globalThis as any).chrome = {
    tabs: {
      query: vi.fn().mockResolvedValue([{ id: 7, url: FLOW_URL, active: false, autoDiscardable: false }]),
      update: vi.fn().mockResolvedValue({}),
      sendMessage,
      onUpdated: { addListener: (fn: any) => updated.push(fn) },
      onRemoved: { addListener: (fn: any) => removed.push(fn) },
    },
    scripting: { executeScript },
    runtime: { sendMessage: vi.fn().mockResolvedValue(undefined) },
  };
  return { sendMessage, executeScript, updated, removed };
}
const pings = (m: any) => m.mock.calls.filter((c: any[]) => c[1]?.type === 'FLOWGRAPH_PING_FLOW').length;

async function newBridge() {
  const mod = await import('../../src/background/swSession');
  return new (mod as any).FlowSessionBridge();
}

describe('Flow tab readiness cache', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('prefers the active project tab over a previously remembered project', async () => {
    installChrome();
    const current = 'https://flow.google.com/project/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    (chrome.tabs.query as any).mockResolvedValue([
      { id: 7, url: FLOW_URL, active: false, autoDiscardable: false },
      { id: 8, url: current, active: true, autoDiscardable: false },
    ]);
    const bridge = await newBridge();
    bridge.activeProjectId = '11111111-2222-3333-4444-555555555555';
    expect((await bridge.findFlowTab())?.id).toBe(8);
    expect((await bridge.pingFlowTab()).projectId).toBe('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  });

  it('trusts the live tab URL, not a stale content-script project ID', async () => {
    const c = installChrome();
    const current = 'https://flow.google.com/project/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    (chrome.tabs.query as any).mockResolvedValue([
      { id: 7, url: current, active: true, autoDiscardable: false },
    ]);
    c.sendMessage.mockImplementation(async () => ({
      url: FLOW_URL,
      projectId: '11111111-2222-3333-4444-555555555555',
      title: 'Previous project',
    }));
    const bridge = await newBridge();
    expect(await bridge.pingFlowTab()).toMatchObject({
      state: 'READY', url: current,
      projectId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    });
    (chrome.tabs.query as any).mockResolvedValue([
      { id: 7, url: 'https://flow.google.com/', active: true, autoDiscardable: false },
    ]);
    expect(await bridge.pingFlowTab()).toMatchObject({
      state: 'PROJECT_REQUIRED', projectId: undefined,
    });
  });
  it('does not re-ping or re-inject on every findFlowTab call once the bridge is ready', async () => {
    const c = installChrome();
    const bridge = await newBridge();
    for (let i = 0; i < 5; i += 1) { await bridge.findFlowTab(); await flush(); }
    expect(pings(c.sendMessage)).toBe(1);
    expect(c.executeScript).not.toHaveBeenCalled();
  });

  it('accepts a slow (~1.2s) readiness reply instead of re-injecting', async () => {
    const c = installChrome(1200);
    const bridge = await newBridge();
    await bridge.ensureFlowContentScript(7);
    expect(c.executeScript).not.toHaveBeenCalled();
  });

  it('re-checks readiness after the tab navigates or is removed', async () => {
    const c = installChrome();
    const bridge = await newBridge();
    await bridge.ensureFlowContentScript(7);
    expect(pings(c.sendMessage)).toBe(1);
    c.updated.forEach((fn) => fn(7, { status: 'loading' }));
    await bridge.ensureFlowContentScript(7);
    expect(pings(c.sendMessage)).toBe(2);
    c.removed.forEach((fn) => fn(7));
    await bridge.ensureFlowContentScript(7);
    expect(pings(c.sendMessage)).toBe(3);
  });

  it('fails closed with ERROR instead of READY when pingFlowTab fails', async () => {
    const c = installChrome();
    c.sendMessage.mockRejectedValue(new Error('Receiving end does not exist'));
    const bridge = await newBridge();
    const status = await bridge.pingFlowTab();
    expect(status.state).toBe('ERROR');
    expect(status.state).not.toBe('READY');
    expect(status.projectId).toBe('11111111-2222-3333-4444-555555555555');
    expect(status.error).toMatch(/did not respond to ping/i);
  });
});

describe('Flow session negative cache', () => {
  let fetchMock: any;
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 410, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('does not re-probe a dead session endpoint for several minutes', async () => {
    const c = installChrome();
    const bridge = await newBridge();
    await expect(bridge.ensureSession()).rejects.toMatchObject({ code: 'AUTH_EXPIRED' });
    const sessionMsgs = () => c.sendMessage.mock.calls.filter((x: any[]) => x[1]?.type === 'GET_FX_SESSION').length;
    expect(sessionMsgs()).toBe(1);
    // 2026-10-31: no direct labs.google probe from a flow.google.com tab (CORS/410 noise).
    expect(fetchMock).toHaveBeenCalledTimes(0);
    await expect(bridge.ensureSession()).rejects.toMatchObject({ code: 'AUTH_EXPIRED' });
    await expect(bridge.ensureSession()).rejects.toMatchObject({ code: 'AUTH_EXPIRED' });
    expect(sessionMsgs()).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });

  it('probes again after the negative cache expires or the session is cleared', async () => {
    const c = installChrome();
    const bridge = await newBridge();
    const t0 = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await expect(bridge.ensureSession()).rejects.toBeTruthy();
    const sessionMsgs = () => c.sendMessage.mock.calls.filter((x: any[]) => x[1]?.type === 'GET_FX_SESSION').length;
    expect(sessionMsgs()).toBe(1);
    now.mockReturnValue(t0 + 11 * 60_000);
    await expect(bridge.ensureSession()).rejects.toBeTruthy();
    expect(sessionMsgs()).toBe(2);
    bridge.clearSession();
    await expect(bridge.ensureSession()).rejects.toBeTruthy();
    expect(sessionMsgs()).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(0);
    expect(c.sendMessage).toHaveBeenCalled();
  });
});