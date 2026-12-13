import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FlowGeneratePacer,
  HARD_HOLD_MS,
  PACE_CALM_MS,
  PACE_JITTER_CALM_MS,
  PACE_JITTER_MOLASSES_MS,
  PACE_MOLASSES_MS,
  POST_COMPLETE_CALM_MS,
  POST_COMPLETE_MOLASSES_MS,
  SOFT_DOWNSHIFT_TTL_MS,
} from '../../src/background/flowGeneratePacer';
import {
  acquireFlowDebuggerSession,
  isFlowDebuggerSessionOwned,
  markFlowFocusEmulationEnabled,
  randomClickHoldMs,
  randomPauseMs,
  releaseFlowDebuggerSession,
  resetOwnedDebuggerSessions,
} from '../../src/background/handlers/cdpDebugger';

describe('FlowGeneratePacer velocity & adaptive cooldown', () => {
  it('enforces Calm spacing by default and downshifts to Molasses after 429', async () => {
    let clock = 1_000;
    const sleeps: number[] = [];
    const pacer = new FlowGeneratePacer({
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });

    // First request fires immediately without waiting
    expect(await pacer.waitTurn()).toBe(0);

    // Second request 500ms later waits remaining Calm gap
    clock += 500;
    expect(await pacer.waitTurn()).toBe(PACE_CALM_MS - 500);
    expect(sleeps.reduce((a, b) => a + b, 0)).toBe(PACE_CALM_MS - 500);

    // Soft throttle downshifts; hard refusal is covered separately.
    pacer.observeError(new Error('HTTP429'));
    expect(pacer.currentGapMs()).toBe(PACE_MOLASSES_MS);

    sleeps.length = 0;
    clock += 1_000;
    expect(await pacer.waitTurn()).toBe(PACE_MOLASSES_MS - 1_000);

    // Aborting during sleep stops promptly without hanging
    const abortCheck = vi.fn(() => {
      throw new Error('Aborted');
    });
    await expect(pacer.waitTurn(abortCheck)).rejects.toThrow('Aborted');
  });

  it('rejects pending and new submissions after a hard refusal; never replays queued work', async () => {
    let clock = 1_000;
    const pacer = new FlowGeneratePacer({ now: () => clock, downshiftTtlMs: 10_000, hardHoldMs: 10_000 });
    const queued = pacer.admissionCheck();
    const waiting = pacer.waitTurn();
    pacer.observeError(new Error('PUBLIC_ERROR_UNUSUAL_ACTIVITY'));
    await expect(waiting).rejects.toMatchObject({ code: 'USER_ACTION_REQUIRED', retryable: false });
    expect(queued).toThrow('local generation hold');
    await expect(pacer.waitTurn()).rejects.toMatchObject({ retryable: false });
    clock += 10_001;
    expect(queued).toThrow('local generation hold');
    expect(await pacer.waitTurn()).toBe(0);
  });
  it('hydrates a persisted hard refusal and cooldown once across worker restarts', async () => {
    let clock = 1_000;
    const saved: Record<string, unknown> = {};
    const storage = {
      get: vi.fn(async (key: string) => ({ [key]: saved[key] })),
      set: vi.fn(async (items: Record<string, unknown>) => { Object.assign(saved, items); }),
    };
    const options = { storage, now: () => clock, downshiftTtlMs: 10_000, hardHoldMs: 10_000 };
    const first = new FlowGeneratePacer(options);
    await first.waitTurn();
    await first.observeError(new Error('PUBLIC_ERROR_UNUSUAL_ACTIVITY'));
    expect(saved).toEqual({ flowgraph_generate_pacer_v1: {
      lastSubmitAt: 1_000, downshiftedUntil: 11_000, blockedUntil: 11_000, refusalEpoch: 1,
    } });

    const restarted = new FlowGeneratePacer(options);
    await Promise.all([restarted.ensureReady(), restarted.ensureReady()]);
    expect(storage.get).toHaveBeenCalledTimes(2);
    expect(restarted.currentGapMs()).toBe(PACE_MOLASSES_MS);
    const queued = restarted.admissionCheck();
    expect(queued).toThrow('local generation hold');
    await expect(restarted.waitTurn()).rejects.toMatchObject({ retryable: false });
    clock = 11_001;
    expect(await restarted.waitTurn()).toBe(0);
    expect(restarted.currentGapMs()).toBe(PACE_CALM_MS);
    await restarted.reset();
    expect(saved).toEqual({ flowgraph_generate_pacer_v1: {
      lastSubmitAt: 0, downshiftedUntil: 0, blockedUntil: 0, refusalEpoch: 2,
    } });
  });

  it('spaces the next turn from the actual submit after slow preparation', async () => {
    let clock = 1_000;
    const pacer = new FlowGeneratePacer({
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
    });
    expect(await pacer.waitTurn()).toBe(0);
    clock += 20_000;
    await pacer.recordSubmit();
    clock += 500;
    expect(await pacer.waitTurn()).toBe(PACE_CALM_MS - 500);
  });

  it('does not erase a stored refusal if a submit timestamp arrives before hydration', async () => {
    const saved: Record<string, unknown> = {
      flowgraph_generate_pacer_v1: {
        lastSubmitAt: 1_000, downshiftedUntil: 11_000, blockedUntil: 11_000, refusalEpoch: 1,
      },
    };
    const storage = {
      get: async (key: string) => ({ [key]: saved[key] }),
      set: async (items: Record<string, unknown>) => { Object.assign(saved, items); },
    };
    const pacer = new FlowGeneratePacer({ storage, now: () => 2_000 });
    await pacer.recordSubmit();
    expect(saved).toEqual({ flowgraph_generate_pacer_v1: {
      lastSubmitAt: 2_000, downshiftedUntil: 11_000, blockedUntil: 11_000, refusalEpoch: 1,
    } });
    await expect(pacer.waitTurn()).rejects.toMatchObject({ retryable: false });
  });

  it('keeps in-memory refusal state even when session storage rejects', async () => {
    const storage = {
      get: vi.fn(async () => { throw new Error('unavailable'); }),
      set: vi.fn(async () => { throw new Error('unavailable'); }),
    };
    const pacer = new FlowGeneratePacer({ storage, now: () => 1_000, hardHoldMs: 60_000 });
    expect(await pacer.waitTurn()).toBe(0);
    await pacer.observeError(new Error('PUBLIC_ERROR_UNUSUAL_ACTIVITY'));
    await expect(pacer.waitTurn()).rejects.toMatchObject({ retryable: false });
    await pacer.reset();
    expect(await pacer.waitTurn()).toBe(0);
  });

  it('does not lock new user-initiated runs by default after a refusal, rejects work queued before it, and keeps 10-minute Molasses spacing', async () => {
    let clock = 10_000;
    const pacer = new FlowGeneratePacer({ now: () => clock });
    expect(HARD_HOLD_MS).toBe(0);
    const queuedBeforeRefusal = pacer.admissionCheck();
    await pacer.observeError(new Error('PUBLIC_ERROR_UNUSUAL_ACTIVITY'));

    // Work admitted before the refusal must never be replayed.
    let holdError: unknown;
    try {
      queuedBeforeRefusal();
    } catch (err) {
      holdError = err;
    }
    expect(holdError).toMatchObject({
      code: 'USER_ACTION_REQUIRED',
      reason: 'LOCAL_GENERATION_HOLD',
      retryable: false,
    });

    // Feeding the local-hold rejection back into observeError must NOT change state.
    await pacer.observeError(holdError);

    // A fresh user-initiated run is admitted immediately, at Molasses spacing.
    expect(() => pacer.admissionCheck()()).not.toThrow();
    expect(pacer.currentGapMs()).toBe(PACE_MOLASSES_MS);
    expect(await pacer.waitTurn()).toBe(0);

    // After full 10-minute downshift TTL: returns to Calm spacing.
    clock = 10_000 + SOFT_DOWNSHIFT_TTL_MS + 1;
    expect(pacer.currentGapMs()).toBe(PACE_CALM_MS);
  });

  it('enforces post-completion breathing room plus bounded jitter between sequential nodes, with 0ms wait after long idle', async () => {
    let clock = 10_000;
    const pacer = new FlowGeneratePacer({
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
      calmJitterMs: PACE_JITTER_CALM_MS,
      molassesJitterMs: PACE_JITTER_MOLASSES_MS,
      random: () => 0.5,
    });

    // Node 1 starts immediately, submits at +2.5s, finishes 12s later (longer than PACE_CALM_MS).
    expect(await pacer.waitTurn()).toBe(0);
    clock += 2_500;
    await pacer.recordSubmit();
    clock += 12_000;
    await pacer.recordComplete();

    // Node 2 starts right away: submit gap already elapsed (12s > 4.5s), but post-complete
    // cooldown (3.5s + 1.0s jitter = 4.5s) still gives Flow breathing room!
    const waitedCalm = await pacer.waitTurn();
    expect(waitedCalm).toBe(POST_COMPLETE_CALM_MS + Math.floor(0.5 * PACE_JITTER_CALM_MS));

    // Downshift to Molasses after soft 429: post-complete cooldown jumps to 8s + 1.5s jitter.
    await pacer.observeError(new Error('HTTP429'));
    clock += 15_000;
    await pacer.recordComplete();
    const waitedMolasses = await pacer.waitTurn();
    expect(waitedMolasses).toBe(POST_COMPLETE_MOLASSES_MS + Math.floor(0.5 * PACE_JITTER_MOLASSES_MS));

    // After a long idle pause (5 minutes), no artificial delay is added.
    clock += 5 * 60_000;
    expect(await pacer.waitTurn()).toBe(0);
  });
});

describe('shared debugger session ref-counting, click jitter, and service-worker race guards', () => {
  afterEach(() => {
    resetOwnedDebuggerSessions();
    vi.unstubAllGlobals();
  });

  it('reuses one chrome.debugger.attach across nested preflight helpers and detaches once on outermost release', async () => {
    const attach = vi.fn(async () => undefined);
    const detach = vi.fn(async () => undefined);
    const sendCommand = vi.fn(async () => undefined);
    vi.stubGlobal('chrome', { debugger: { attach, detach, sendCommand } });

    const target = { tabId: 77 };
    const outer = await acquireFlowDebuggerSession(target);
    expect(outer).toEqual({ owned: true, reused: false });
    expect(isFlowDebuggerSessionOwned(77)).toBe(true);
    markFlowFocusEmulationEnabled(77);

    const innerMode = await acquireFlowDebuggerSession(target);
    const innerModel = await acquireFlowDebuggerSession(target);
    expect(innerMode).toEqual({ owned: false, reused: true });
    expect(innerModel).toEqual({ owned: false, reused: true });
    expect(attach).toHaveBeenCalledTimes(1);

    await releaseFlowDebuggerSession(target, innerModel.owned);
    await releaseFlowDebuggerSession(target, innerMode.owned);
    expect(detach).not.toHaveBeenCalled();
    expect(sendCommand).not.toHaveBeenCalled();
    expect(isFlowDebuggerSessionOwned(77)).toBe(true);

    await releaseFlowDebuggerSession(target, outer.owned);
    expect(sendCommand).toHaveBeenCalledWith(target, 'Emulation.setFocusEmulationEnabled', { enabled: false });
    expect(detach).toHaveBeenCalledTimes(1);
    expect(isFlowDebuggerSessionOwned(77)).toBe(false);

    // Visible focused Flow tab: when focus emulation was never enabled, release
    // detaches cleanly without issuing a spurious Emulation.setFocusEmulationEnabled.
    sendCommand.mockClear();
    const visibleTarget = { tabId: 88 };
    const visibleSession = await acquireFlowDebuggerSession(visibleTarget);
    await releaseFlowDebuggerSession(visibleTarget, visibleSession.owned);
    expect(sendCommand).not.toHaveBeenCalled();
    expect(detach).toHaveBeenCalledTimes(2);
  });

  it('bounds click hold and pause jitter deterministically', () => {
    expect(randomClickHoldMs(68, 132, () => 0)).toBe(68);
    expect(randomClickHoldMs(68, 132, () => 0.999)).toBe(132);
    expect(randomPauseMs(950, 1_550, () => 0)).toBe(950);
    expect(randomPauseMs(950, 1_550, () => 0.999)).toBe(1_550);
  });

  it('wires pacer into batch generate, awaits pending hasPostData checks, and preserves Flow UI hygiene in service-worker.ts', () => {
    const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    expect(sw).toContain('pacer: flowGeneratePacer');
    expect(sw).toContain('await flowGeneratePacer.recordComplete()');
    expect(sw).toContain('pendingPostDataChecks');
    expect(sw).toMatch(/if \(\/UNUSUAL_ACTIVITY\|TOO_MUCH_TRAFFIC\/i\.test\(code\)\) \{\s*flowNetworkErrorCode = flowNetworkErrorCode \?\? code;/);
    expect(sw).toMatch(/const recheckedKind = classifyFlowFailure\(cardRaw, flowNetworkErrorCode\)/);
    expect(sw).toMatch(/await flowGeneratePacer\.waitTurn\(\(\) => throwIfGenerationAborted\(requestId\)\);\s*throwIfGenerationAborted\(requestId\);/);
    expect(sw).toContain('const deferPromptToCdp = options?.deferPromptToCdp ?? isFlowDebuggerSessionOwned(tab.id);');
    expect(sw).toContain('PROJECT_MEDIA_INDEX_CACHE_TTL_MS');
    expect(sw).toContain('rememberProjectMediaBaseline');
    const leaseStart = sw.indexOf('async function handleGenerateWithLease(');
    const leaseEnd = sw.indexOf('async function executeGenerateWithLease(', leaseStart);
    const leaseBody = sw.slice(leaseStart, leaseEnd);
    expect(leaseBody).toContain('await flowGeneratePacer.waitTurn(');
    const reachableStart = sw.indexOf('async function ensureInputReachable(');
    const reachableEnd = sw.indexOf('async function ensureFlowProjectComposerReady(', reachableStart);
    const reachableBody = sw.slice(reachableStart, reachableEnd);
    expect(reachableBody).toContain('markFlowFocusEmulationEnabled(target.tabId)');
    expect(reachableBody).not.toContain('Page.setWebLifecycleState');
    const composerReadyEnd = sw.indexOf('async function tryResolveVideoOnGalleryViaDebugger(', reachableEnd);
    const composerReadyBody = sw.slice(reachableEnd, composerReadyEnd);
    expect(composerReadyBody).not.toContain("world: 'MAIN'");
    const scalarAssertStart = sw.indexOf('const assertScalarReadyToSubmit = async () => {');
    const scalarAssertEnd = sw.indexOf('return { limitations, assertScalarReadyToSubmit };', scalarAssertStart);
    const scalarAssertBody = sw.slice(scalarAssertStart, scalarAssertEnd);
    expect(scalarAssertBody).toContain('scalarFixedByModel[write.field]');
    expect(sw).not.toContain("document.execCommand('insertText'");
  });
});
