import { afterEach, describe, expect, it, vi } from 'vitest';
import { mixStitchPcm } from '../../src/runtime/stitch/StitchAudio';
import { stitchYield } from '../../src/runtime/stitch/StitchAsync';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('stitch task yield native compatibility', () => {
  it('prefers the scheduler namespace with its receiver and never calls timers', async () => {
    const scheduler = { yield: vi.fn(function (this: unknown) { expect(this).toBe(scheduler); return Promise.resolve(); }) };
    vi.stubGlobal('scheduler', scheduler);
    const timer = vi.spyOn(globalThis, 'setTimeout');
    const channel = vi.fn(); vi.stubGlobal('MessageChannel', channel);
    await stitchYield();
    expect(scheduler.yield).toHaveBeenCalledOnce();
    expect(timer).not.toHaveBeenCalled(); expect(channel).not.toHaveBeenCalled();
  });
  it.each(['resolve', 'reject'])('settles external abort before a late scheduler %s', async result => {
    vi.useFakeTimers();
    let resolve!: () => void; let reject!: (error: Error) => void;
    vi.stubGlobal('scheduler', { yield: () => new Promise<void>((r, j) => { resolve = r; reject = j; }) });
    const c = new AbortController(); const remove = vi.spyOn(c.signal, 'removeEventListener');
    const pending = stitchYield(c.signal); const assertion = expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
    c.abort();
    await assertion;
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    if (result === 'resolve') resolve(); else reject(Error('late scheduler failure'));
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each([false, true])('closes both MessageChannel ports and removes abort listener, cancelled=%s', async cancelled => {
    vi.useFakeTimers(); vi.stubGlobal('scheduler', {});
    const port1 = { onmessage: null as (() => void) | null, close: vi.fn() };
    const port2 = { postMessage: vi.fn(), close: vi.fn() };
    vi.stubGlobal('MessageChannel', class { port1 = port1; port2 = port2; });
    const c = new AbortController(); const remove = vi.spyOn(c.signal, 'removeEventListener');
    let settled = false;
    const pending = stitchYield(c.signal); pending.then(() => { settled = true; }, () => { settled = true; });
    const assertion = cancelled ? expect(pending).rejects.toMatchObject({ code: 'CANCELLED' }) : expect(pending).resolves.toBeUndefined();
    await Promise.resolve(); expect(settled).toBe(false);
    expect(port2.postMessage).toHaveBeenCalledOnce();
    const late = port1.onmessage;
    if (cancelled) c.abort(); else port1.onmessage!();
    await assertion; late?.();
    expect(port1.close).toHaveBeenCalledOnce(); expect(port2.close).toHaveBeenCalledOnce();
    expect(port1.onmessage).toBeNull(); expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each([false, true])('uses cancellable timer only without native task APIs, cancelled=%s', async cancelled => {
    vi.useFakeTimers(); vi.stubGlobal('scheduler', undefined); vi.stubGlobal('MessageChannel', undefined);
    const c = new AbortController();
    const pending = stitchYield(c.signal);
    const assertion = cancelled ? expect(pending).rejects.toMatchObject({ code: 'CANCELLED' }) : expect(pending).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(1);
    if (cancelled) c.abort(); else await vi.runAllTimersAsync();
    await assertion; expect(vi.getTimerCount()).toBe(0);
  });
  it('cleans up ports if posting the task throws', async () => {
    vi.stubGlobal('scheduler', undefined);
    const close1 = vi.fn(), close2 = vi.fn();
    vi.stubGlobal('MessageChannel', class {
      port1 = { onmessage: null, close: close1 };
      port2 = { postMessage() { throw Error('post failed'); }, close: close2 };
    });
    const c = new AbortController(); const remove = vi.spyOn(c.signal, 'removeEventListener');
    await expect(stitchYield(c.signal)).rejects.toThrow('post failed');
    expect(close1).toHaveBeenCalledOnce(); expect(close2).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });
  it('preabort does not schedule native work', async () => {
    const yieldTask = vi.fn(); vi.stubGlobal('scheduler', { yield: yieldTask });
    const c = new AbortController(); c.abort();
    await expect(stitchYield(c.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(yieldTask).not.toHaveBeenCalled();
  });
});

describe('offline PCM sample clock', () => {
  it.each([44100, 48000])('resamples %i Hz mono to stereo by destination index', async (rate) => {
    const pcm = new Float32Array(rate).fill(0.25);
    const out = [new Float32Array(48000), new Float32Array(48000)];
    await mixStitchPcm(out, [pcm], rate, 0, 1, 0, false, false);
    expect(out[0][12345]).toBeCloseTo(0.25);
    expect(out[1][47999]).toBeCloseTo(0.25);
  });
  it('uses minimum of fade in/out and preserves stereo', async () => {
    const out = [new Float32Array(96000), new Float32Array(96000)];
    await mixStitchPcm(out, [new Float32Array(48000).fill(1), new Float32Array(48000).fill(0.5)], 48000, 0.5, 1, 0.5, true, true);
    expect(out[0][24000]).toBe(0);
    expect(out[0][36000]).toBeCloseTo(0.5);
    expect(out[1][36000]).toBeCloseTo(0.25);
    expect(out[0][60000]).toBeCloseTo(0.5);
    expect(out[0][72000]).toBe(0);
  });
  it('interpolates rather than rounding source indices', async () => {
    const out = [new Float32Array(4), new Float32Array(4)];
    await mixStitchPcm(out, [Float32Array.of(0, 1, 0, 1)], 24000, 0, 4 / 48000, 0, false, false);
    expect(out[0][0]).toBeCloseTo(0);
    expect(out[0][1]).toBeCloseTo(0.5);
    expect(out[0][2]).toBeCloseTo(1);
    expect(out[0][3]).toBeCloseTo(0.5);
  });
  it('checks pre-cancellation', async () => {
    const c = new AbortController(); c.abort();
    await expect(Promise.resolve().then(() => mixStitchPcm([new Float32Array(8), new Float32Array(8)], [new Float32Array(8)], 48000, 0, 8 / 48000, 0, false, false, c.signal))).rejects.toThrow(/cancel/i);
  });
  it('yields to an in-progress user cancellation before finishing PCM', async () => {
    const c = new AbortController();
    const out = [new Float32Array(16384), new Float32Array(16384)];
    setTimeout(() => c.abort(), 0);
    await expect(Promise.resolve().then(() => mixStitchPcm(out, [new Float32Array(16384).fill(1)], 48000, 0, 16384 / 48000, 0, false, false, c.signal))).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(out[0][0]).toBe(1);
    expect(out[0][16383]).toBe(0);
  });
});
