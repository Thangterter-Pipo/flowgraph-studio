import { describe, expect, it, vi } from 'vitest';
import {
  classifyFlowTabHealth,
  flowTabLostError,
  watchFlowTab,
  FLOW_TAB_MAX_BAD_SAMPLES,
} from '../../src/background/swFlowTabWatchdog';
import {
  markGenerationTabLost,
  throwIfGenerationAborted,
  isGenerationAborted,
  endGeneration,
  clearGenerationTabLost,
} from '../../src/shared/generationAbort';
import { friendlyError } from '../../src/ui/studio/errorCopy';

// Live e2e 2026-10-31 02:07 (UTC+7): the Flow tab renderer died right after the
// Extend submit (tab status "unloaded", CDP evaluate hung). The Extend node stayed
// "Đang tạo video…" for ~18 minutes until the bridge ceiling fired.
describe('Flow tab crash / unload / discard during generation', () => {
  it('classifies tab health', () => {
    expect(classifyFlowTabHealth(undefined, 0)).toBe('REMOVED');
    expect(classifyFlowTabHealth({ discarded: true, status: 'complete' }, 0)).toBe('DISCARDED');
    expect(classifyFlowTabHealth({ discarded: false, status: 'unloaded' }, 0)).toBe('SUSPECT');
    expect(classifyFlowTabHealth({ discarded: false, status: 'unloaded' }, FLOW_TAB_MAX_BAD_SAMPLES)).toBe('CRASHED');
    expect(classifyFlowTabHealth({ discarded: false, status: 'complete' }, FLOW_TAB_MAX_BAD_SAMPLES)).toBe('UNRESPONSIVE');
    // Normal navigation (/edit/<id>, composer reload) must not fail the node.
    expect(classifyFlowTabHealth({ discarded: false, status: 'loading' }, 0)).toBe('OK');
    expect(classifyFlowTabHealth({ discarded: false, status: 'complete' }, 1)).toBe('SUSPECT');
  });

  it('builds a retryable FLOW_TAB_LOST error with Vietnamese copy and Thử lại', () => {
    const err = flowTabLostError('CRASHED');
    expect(err.code).toBe('FLOW_TAB_LOST');
    expect(err.retryable).toBe(true);
    const copy = friendlyError(err.message, err.code);
    expect(copy.message).toMatch(/tab Google Flow/i);
    expect(copy.message).toMatch(/kiểm tra/);
    expect(copy.actionLabel).toBe('Thử lại');
  });

  it('rejects immediately when the tab is removed', async () => {
    let removed: ((id: number) => void) | undefined;
    const w = watchFlowTab(5, {
      getTab: async () => ({ status: 'complete', discarded: false }),
      ping: async () => true,
      addRemovedListener: (fn) => { removed = fn; },
      removeRemovedListener: () => undefined,
      intervalMs: 1_000_000,
    });
    removed?.(5);
    await expect(w.lost).rejects.toMatchObject({ code: 'FLOW_TAB_LOST' });
    w.stop();
  });

  it('rejects after consecutive failed pings, but not after a single blip', async () => {
    vi.useFakeTimers();
    let pings = 0;
    const w = watchFlowTab(5, {
      getTab: async () => ({ status: 'complete', discarded: false }),
      ping: async () => { pings += 1; return pings === 1 ? false : pings < 3 ? true : false; },
      intervalMs: 1000,
    });
    let rejected: unknown;
    w.lost.catch((e) => { rejected = e; });
    await vi.advanceTimersByTimeAsync(3500);
    expect(rejected).toBeUndefined();
    await vi.advanceTimersByTimeAsync(FLOW_TAB_MAX_BAD_SAMPLES * 1000 + 500);
    expect(rejected).toMatchObject({ code: 'FLOW_TAB_LOST' });
    w.stop();
    vi.useRealTimers();
  });

  it('tab-lost stops the generation loop without marking it Stop/cancelled (no media cancel/delete)', () => {
    markGenerationTabLost('req-1', flowTabLostError('CRASHED'));
    expect(() => throwIfGenerationAborted('req-1')).toThrow(/FLOW_TAB_LOST/);
    expect(isGenerationAborted('req-1')).toBe(false);
    // The bridge reply ends the generation, but the abandoned worker must keep
    // stopping at its checkpoints until it has settled itself.
    endGeneration('req-1');
    expect(() => throwIfGenerationAborted('req-1')).toThrow(/FLOW_TAB_LOST/);
    clearGenerationTabLost('req-1');
    expect(() => throwIfGenerationAborted('req-1')).not.toThrow();
  });

  it('invokes onSuspect wake hook on transient failed ping and recovers when tab responds again', async () => {
    vi.useFakeTimers();
    const onSuspect = vi.fn();
    let pingCount = 0;
    const w = watchFlowTab(9, {
      getTab: async () => ({ status: 'complete', discarded: false }),
      ping: async () => {
        pingCount += 1;
        return pingCount !== 1;
      },
      onSuspect,
      intervalMs: 1000,
    });
    let rejected: unknown;
    w.lost.catch((e) => { rejected = e; });
    await vi.advanceTimersByTimeAsync(1100);
    expect(onSuspect).toHaveBeenCalledWith(9, 1);
    expect(rejected).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2500);
    expect(rejected).toBeUndefined();
    expect(onSuspect).toHaveBeenCalledTimes(1);
    w.stop();
    vi.useRealTimers();
  });
});
