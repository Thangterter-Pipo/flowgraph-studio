import { afterEach, describe, expect, it, vi } from 'vitest';
import { stitchInBrowser } from '../../src/runtime/stitch/BrowserStitchEngine';
import { renderOfflineStitch } from '../../src/runtime/stitch/OfflineStitchEngine';
import { RuntimeError } from '../../src/runtime/RuntimeError';
import type { StitchArtifact } from '../../src/runtime/stitch/StitchArtifactStore';

vi.mock('../../src/runtime/stitch/OfflineStitchEngine', () => ({ renderOfflineStitch: vi.fn() }));
const render = vi.mocked(renderOfflineStitch);
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

// Synthetic EBML only: these bytes are timing fixtures, NOT live/decodable media.
const id = (n: number) => {
  const hex = n.toString(16).padStart(n.toString(16).length + n.toString(16).length % 2, '0');
  return Array.from(Buffer.from(hex, 'hex'));
};
export const uint = (n: number): number[] => {
  const out = [n % 256];
  while ((n = Math.floor(n / 256)) > 0) out.unshift(n % 256);
  return out;
};
export const el = (tag: number, data: number[], unknown = false): number[] => {
  let width = 1;
  while (data.length >= 2 ** (7 * width) - 1) width++;
  const size = Array(width).fill(0) as number[];
  let n = data.length;
  for (let i = width - 1; i >= 0; i--) { size[i] = n % 256; n = Math.floor(n / 256); }
  size[0] |= 1 << (8 - width);
  return [...id(tag), ...(unknown ? [0xff] : size), ...data];
};
export const text = (s: string) => Array.from(new TextEncoder().encode(s));
export const block = (track: number, ms: number, flags = 0x80, payload = [0x80, 1]) =>
  [0x80 | track, (ms >> 8) & 255, ms & 255, flags, ...payload];
export const track = (number: number, type: number, codec: string, duration = 40_000_000) => el(0xae, [
  ...el(0xd7, uint(number)), ...el(0x83, uint(type)), ...el(0x86, text(codec)),
  ...(duration ? el(0x23e383, uint(duration)) : []),
]);
export const header = el(0x1a45dfa3, el(0x4282, text('webm')));
export const info = (scale = 1_000_000) => {
  const duration = new Uint8Array(8);
  new DataView(duration.buffer).setFloat64(0, 7564);
  return el(0x1549a966, [...el(0x2ad7b1, uint(scale)), ...el(0x4489, [...duration])]);
};
export const tracks = () => el(0x1654ae6b, [...track(1, 1, 'V_VP8'), ...track(2, 2, 'A_OPUS', 0)]);
export const cluster = (data: number[], unknown = false, time = 0) =>
  el(0x1f43b675, [...el(0xe7, uint(time)), ...data], unknown);
export const webm = (data: number[], unknown = false) => new Uint8Array([...header, ...el(0x18538067, data, unknown)]);
export const fixture = (videoEnd = 7560) => {
  const packets: number[] = [];
  for (let t = 0; t <= 7520; t += 40) {
    if (t < videoEnd) packets.push(...el(0xa3, block(1, Math.min(t, videoEnd - 40))));
    packets.push(...el(0xa3, block(2, t, 0x80, [0x10, 1]))); // Opus code 0, 40ms
  }
  return webm([...info(), ...tracks(), ...cluster(packets)]);
};


const artifact = (bytes = fixture()): StitchArtifact => ({
  blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'video/webm' }),
  duration: 7.564, width: 320, height: 180,
});
const sources = ['https://example.test/a.mp4', 'https://example.test/b.mp4'];
const config = { fps: 24, transition: 'crossfade' };

describe('Stitch offline facade coverage boundary', () => {
  it('returns the identical offline artifact only after real encoded coverage validation', async () => {
    const output = artifact(); const controller = new AbortController();
    render.mockResolvedValue(output);
    await expect(stitchInBrowser(sources, config, controller.signal)).resolves.toBe(output);
    expect(render).toHaveBeenCalledWith(sources, config, controller.signal);
  });
  it('rejects metadata 7.564s with video ending 5.562s before publication', async () => {
    render.mockResolvedValue(artifact(fixture(5562))); const publish = vi.fn();
    await expect(stitchInBrowser(sources, config).then(publish)).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(render).toHaveBeenCalledOnce(); expect(publish).not.toHaveBeenCalled();
  });
  it('does not start rendering when pre-aborted', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(stitchInBrowser(sources, config, controller.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(render).not.toHaveBeenCalled();
  });
  it('rechecks cancellation immediately after render resolves', async () => {
    const controller = new AbortController(); const output = artifact();
    const stream = vi.spyOn(output.blob, 'stream'); const publish = vi.fn();
    render.mockImplementation(async () => { controller.abort(); return output; });
    await expect(stitchInBrowser(sources, config, controller.signal).then(publish)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(stream).not.toHaveBeenCalled(); expect(publish).not.toHaveBeenCalled();
  });
  it('cancels and releases a pending validation reader without publication', async () => {
    const controller = new AbortController(); const cancel = vi.fn(); const publish = vi.fn();
    let started!: () => void;
    const pending = new Promise<void>(resolve => { started = resolve; });
    const stream = new ReadableStream<Uint8Array>({ pull() { started(); }, cancel }, { highWaterMark: 0 });
    render.mockResolvedValue({ ...artifact(), blob: { size: 1, type: 'video/webm', stream: () => stream } as Blob });
    const result = stitchInBrowser(sources, config, controller.signal).then(publish);
    const rejected = expect(result).rejects.toMatchObject({ code: 'CANCELLED' });
    // The old facade never invokes the renderer; fail instead of waiting forever.
    await Promise.resolve(); expect(render).toHaveBeenCalledOnce();
    await pending; controller.abort(); await rejected;
    await Promise.resolve(); await Promise.resolve();
    expect(cancel).toHaveBeenCalled(); expect(stream.locked).toBe(false);
    expect(publish).not.toHaveBeenCalled();
  });
  it.each([
    { duration: NaN }, { duration: 0 }, { width: 0 }, { height: 0 }, { width: 1.5 },
    { height: Infinity },
  ])('rejects invalid output metadata %j without reading or publishing', async invalid => {
    const output = { ...artifact(), ...invalid }; const publish = vi.fn();
    const stream = vi.spyOn(output.blob, 'stream'); render.mockResolvedValue(output);
    await expect(stitchInBrowser(sources, config).then(publish)).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(stream).not.toHaveBeenCalled(); expect(publish).not.toHaveBeenCalled();
  });
  it.each(['video/mp4', '', 'video/webm-invalid'])('rejects wrong output MIME %j before reading', async type => {
    const output = { ...artifact(), blob: new Blob([fixture() as Uint8Array<ArrayBuffer>], { type }) };
    const stream = vi.spyOn(output.blob, 'stream'); render.mockResolvedValue(output);
    await expect(stitchInBrowser(sources, config)).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(stream).not.toHaveBeenCalled();
  });
  it('rejects oversize before opening the validation stream', async () => {
    const stream = vi.fn();
    render.mockResolvedValue({ ...artifact(), blob: { size: 256 * 1024 * 1024 + 1, type: 'video/webm', stream } as unknown as Blob });
    await expect(stitchInBrowser(sources, config)).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(stream).not.toHaveBeenCalled();
  });
  it('times out and cancels a stuck validation stream', async () => {
    vi.useFakeTimers(); const cancel = vi.fn(); const publish = vi.fn();
    const stream = new ReadableStream<Uint8Array>({ pull() {}, cancel }, { highWaterMark: 0 });
    render.mockResolvedValue({ ...artifact(), blob: { size: 1, type: 'video/webm', stream: () => stream } as Blob });
    const result = stitchInBrowser(sources, config).then(publish);
    const rejected = expect(result).rejects.toMatchObject({ code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(15_001); await rejected;
    expect(cancel).toHaveBeenCalled(); expect(stream.locked).toBe(false);
    expect(publish).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it('sanitizes unexpected renderer errors', async () => {
    render.mockRejectedValue(new Error('private signed URL must not escape'));
    await expect(stitchInBrowser(sources, config)).rejects.toMatchObject({ code: 'MEDIA_FAILED', message: 'Stitch failed to render or validate its offline output.' });
  });
  it('preserves renderer errors and never attempts a recorder fallback', async () => {
    const recorder = vi.fn(); vi.stubGlobal('MediaRecorder', recorder);
    const error = new RuntimeError('TIMEOUT', 'Stitch media operation timed out.');
    render.mockRejectedValue(error);
    await expect(stitchInBrowser(sources, config)).rejects.toBe(error);
    expect(recorder).not.toHaveBeenCalled();
  });
});
