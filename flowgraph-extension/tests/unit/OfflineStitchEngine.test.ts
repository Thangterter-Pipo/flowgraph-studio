import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stitchWait } from '../../src/runtime/stitch/StitchAsync';
import { createStitchOutputCollector, renderOfflineStitch } from '../../src/runtime/stitch/OfflineStitchEngine';

const state = vi.hoisted(() => ({ disposed: false, cancelled: false, cancelMode: 'ok' as 'ok' | 'reject' | 'hang', finalizeDelayMs: 0, onCancel: undefined as undefined | (() => void), onFinalize: undefined as undefined | (() => void), frames: [] as number[][], close: vi.fn(), phase: '', controller: undefined as AbortController | undefined, videoOptions: undefined as any, audioOptions: undefined as any, target: undefined as any,canvas:undefined as any,contextListener:undefined as undefined|(()=>void) }));
const media = vi.hoisted(() => ({ videoEnd: 1, audioEnd: 1, videoStart: 0, audioStart: 0, decodedStart: 0, rate: 48000, codec: 'opus', missing: '', width: 64, height: 32, codedWidth: 64, codedHeight: 32, cleanupAbort: false, chunks: undefined as { timestamp: number; samples: number }[] | undefined, mixed: undefined as AudioBuffer | undefined }));
vi.mock('mediabunny', () => {
  const track = { canDecode: async () => true, computeDuration: async () => 1, getFirstTimestamp: async () => 0, getDisplayWidth: async () => media.width, getDisplayHeight: async () => media.height, getCodedWidth: async () => media.codedWidth, getCodedHeight: async () => media.codedHeight, getSampleRate: async () => media.rate, getNumberOfChannels: async () => 1 };
  const phase = (name: string) => { if (state.phase === name) state.controller?.abort(); };
  const Mp4OutputFormat = class {};
  return {
    MP4: {}, WEBM: {}, BlobSource: class {}, Quality: class {}, WebMOutputFormat: class {}, Mp4OutputFormat, canEncodeVideo:async()=>true, canEncodeAudio:async()=>true,
    Input: class { getPrimaryVideoTrack = async () => media.missing === 'video' ? null : { ...track, computeDuration: async () => media.videoEnd, getFirstTimestamp: async () => media.videoStart }; getPrimaryAudioTrack = async () => media.missing === 'audio' ? null : { ...track, computeDuration: async () => media.audioEnd, getFirstTimestamp: async () => media.audioStart, getCodec: async () => media.codec }; dispose() { state.disposed = true; if (media.cleanupAbort) state.controller?.abort(); } },
    StreamTarget: class { writer: WritableStreamDefaultWriter; listener = (_range: { start: number; end: number }) => {}; constructor(stream: WritableStream) { this.writer = stream.getWriter(); state.target = this; } on(_event: string, listener: typeof this.listener) { this.listener = listener; } },
    Output: class { format: unknown; constructor(opts: { format?: unknown } = {}) { this.format = opts.format; } addVideoTrack() {} addAudioTrack() {} async start() {} async cancel() { state.cancelled = true; state.onCancel?.(); if (state.cancelMode === 'reject') throw new DOMException('already errored', 'InvalidStateError'); if (state.cancelMode === 'hang') await new Promise<void>(() => {}); } async finalize() { phase('finalize'); state.onFinalize?.(); if (state.finalizeDelayMs > 0) await new Promise<void>(r => setTimeout(r, state.finalizeDelayMs)); expect(state.disposed).toBe(false); const bytes = this.format instanceof Mp4OutputFormat ? Uint8Array.of(0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70) : Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3); state.target.listener({ start: 0, end: bytes.length }); await state.target.writer.write({ type: 'write', position: 0, data: bytes }); await state.target.writer.close(); } },
    AudioBufferSink: class { async *buffers() {
      if (media.chunks) {
        for (const chunk of media.chunks) {
          const buffer = new AudioBuffer({ numberOfChannels: 1, length: chunk.samples, sampleRate: media.rate });
          buffer.getChannelData(0).set(Float32Array.from({ length: chunk.samples }, (_, j) => (Math.round(chunk.timestamp * media.rate) + j + 1) / 8192));
          yield { timestamp: chunk.timestamp, duration: chunk.samples / media.rate, buffer };
        }
      } else yield { timestamp: media.decodedStart, duration: media.audioEnd, buffer: new AudioBuffer({ numberOfChannels: 1, length: Math.round(media.audioEnd * media.rate), sampleRate: media.rate }) };
    } },
    VideoSampleSink: class { async *samplesAtTimestamps(times: Iterable<number>) { for (const timestamp of times) { phase('decode'); yield { timestamp, duration: 1 / 24, displayWidth: 64, displayHeight: 32, draw() { expect(state.disposed).toBe(false); }, close: state.close }; } } },
    CanvasSource: class { constructor(_canvas: unknown, options: unknown) { state.videoOptions = options; } async add(t: number, d: number) { if(state.phase==='contextlost')state.contextListener?.();if(state.phase==='codecerror')throw new DOMException('codec error','EncodingError');phase('encode'); state.frames.push([t, d]); state.videoOptions.onEncodedPacket({ data: new Uint8Array(2) }); } close() {} },
    AudioBufferSource: class { constructor(options: unknown) { state.audioOptions = options; } async add(buffer: AudioBuffer) { media.mixed = buffer; state.audioOptions.onEncodedPacket({ data: new Uint8Array(2) }); } close() {} },
  };
});
beforeEach(() => {
  Object.assign(media, { videoEnd: 1, audioEnd: 1, videoStart: 0, audioStart: 0, decodedStart: 0, rate: 48000, codec: 'opus', missing: '', width: 64, height: 32, codedWidth: 64, codedHeight: 32, cleanupAbort: false, chunks: undefined, mixed: undefined });
  state.disposed = false; state.cancelled = false; state.cancelMode = 'ok'; state.finalizeDelayMs = 0; state.onCancel = undefined; state.onFinalize = undefined; state.frames = []; state.close.mockClear(); state.phase = ''; state.controller = undefined;
  vi.stubGlobal('AudioBuffer', class { sampleRate: number; length: number; numberOfChannels: number; data: Float32Array[]; constructor(o: any) { this.sampleRate = o.sampleRate; this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.data = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length)); } getChannelData(i: number) { return this.data[i]; } });
  vi.stubGlobal('OffscreenCanvas', class { width:number;height:number;constructor(w:number,h:number){this.width=w;this.height=h;state.canvas=this;}addEventListener(_event:string,listener:()=>void){state.contextListener=listener;}removeEventListener(){state.contextListener=undefined;}getContext() { return { fillRect() {} }; } });
  for (const name of ['VideoEncoder', 'AudioEncoder', 'VideoDecoder', 'AudioDecoder']) vi.stubGlobal(name, class {});
  vi.stubGlobal('fetch', vi.fn(async () => new Response(Uint8Array.of(1, 2))));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe('offline engine mocked browser boundaries (not encoded fixture evidence)', () => {
  // All artifacts in this block contain only synthetic four-byte EBML: orchestration, not decode acceptance.
  it.each([[4, 1], [1, 4]])('rejects gross source divergence video=%s audio=%s even with explicit trim', async (videoEnd, audioEnd) => {
    Object.assign(media, { videoEnd, audioEnd });
    await expect(renderOfflineStitch(['test'], { clipDurationsSeconds: [1] })).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it('accepts synthetic 4/4.032 codec tail and uses common end', async () => {
    Object.assign(media, { videoEnd: 4, audioEnd: 4.032 });
    expect((await renderOfflineStitch(['test'], {})).duration).toBe(4);
  });
  it.each([-0.1, 0.1])('rejects synthetic negative/late video packet start %s', async videoStart => {
    media.videoStart = videoStart;
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it.each(['opus', 'aac'])('accepts synthetic %s priming only with decoded zero coverage', async codec => {
    Object.assign(media, { codec, audioStart: -0.02 });
    expect((await renderOfflineStitch(['test'], {})).duration).toBe(1);
  });
  it.each([-0.051, 0.02])('rejects excessive negative/late decoded audio start %s despite priming packet', async decodedStart => {
    Object.assign(media, { audioStart: -0.02, decodedStart });
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it.each(['opus', 'aac'])('crops bounded negative %s PCM covering zero without shifting later chunks', async codec => {
    Object.assign(media, { codec, audioStart: -0.007, videoEnd: 0.093, audioEnd: 0.093,
      chunks: [{ timestamp: -0.0005, samples: 648 }, ...[0.013, 0.033, 0.053, 0.073].map(timestamp => ({ timestamp, samples: 960 }))] });
    expect((await renderOfflineStitch(['test'], {})).duration).toBe(0.093);
    const expected = Float32Array.from({ length: media.mixed!.length }, (_, j) => (j + 1) / 8192);
    expect(media.mixed!.getChannelData(0)).toEqual(expected);
    expect(media.mixed!.getChannelData(1)).toEqual(expected);
  });
  it.each([{ timestamp: -0.02, samples: 480 }, { timestamp: -0.02, samples: 960 }, { timestamp: 0.02, samples: 960 }])('rejects first chunk without zero coverage: %j', async first => {
    Object.assign(media, { audioStart: -0.007, chunks: [first, { timestamp: 0, samples: 48000 }] });
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it.each([0.0135, 0.0125])('rejects subsequent gap/overlap at %s instead of normalizing', async timestamp => {
    Object.assign(media, { audioStart: -0.007, chunks: [{ timestamp: -0.0005, samples: 648 }, { timestamp, samples: 48000 }] });
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it.each([{ codec: 'flac', audioStart: -0.007 }, { codec: 'opus', audioStart: 0 }, { codec: 'opus', audioStart: -0.051 }])('rejects negative PCM without bounded codec raw priming: %j', async candidate => {
    Object.assign(media, candidate, { decodedStart: -0.0005 });
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it.each([1, 2])('rejects a %s-sample positive raw audio start even when decoded PCM starts at zero', async samples => {
    media.audioStart = samples / 48000;
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(media.mixed).toBeUndefined();
  });
  it.each([1, 2])('rejects a %s-sample decoded leading hole rather than inserting zero PCM', async samples => {
    media.chunks = [{ timestamp: samples / 48000, samples: 48000 - samples }];
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(media.mixed).toBeUndefined();
  });
  it.each([1, 2])('rejects a %s-sample decoded short tail despite complete metadata', async samples => {
    media.chunks = [{ timestamp: 0, samples: 48000 - samples }];
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(media.mixed).toBeUndefined();
  });
  it.each([-1, 1])('rejects a %s-sample interior overlap/hole rather than overwriting or inserting PCM', async shift => {
    media.chunks = [{ timestamp: 0, samples: 24000 }, { timestamp: (24000 + shift) / 48000, samples: 24000 - shift }];
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(media.mixed).toBeUndefined();
  });
  it('preserves sample-grid continuity with negligible timestamp arithmetic noise', async () => {
    media.audioStart = 1e-15;
    media.chunks = [{ timestamp: 1e-15, samples: 24000 }, { timestamp: 0.5 + 1e-14, samples: 24000 }];
    await renderOfflineStitch(['test'], {});
    expect(media.mixed!.getChannelData(0)).toEqual(Float32Array.from({ length: 48000 }, (_, j) => (j + 1) / 8192));
  });
  it('resamples the final actual sample interval without reading preallocated zero padding', async () => {
    const duration = 1001 / 8000;
    Object.assign(media, { rate: 8000, videoEnd: duration, audioEnd: duration, chunks: [{ timestamp: 0, samples: 1001 }] });
    await renderOfflineStitch(['test'], {});
    const pcm = media.mixed!.getChannelData(0);
    expect(pcm.length).toBe(6006);
    expect(Array.from(pcm.slice(-6))).toEqual(Array(6).fill(1001 / 8192));
  });
  it('retains a real interpolation neighbour beyond an explicit trim', async () => {
    Object.assign(media, { rate: 8000, chunks: [{ timestamp: 0, samples: 4002 }] });
    await renderOfflineStitch(['test'], { clipDurationsSeconds: [4001 / 8000] });
    expect(media.mixed!.getChannelData(0).at(-1)).toBeCloseTo((4001 + 5 / 6) / 8192, 7);
  });
  it('rejects a missing interpolation neighbour before the actual source end', async () => {
    Object.assign(media, { rate: 8000, chunks: [{ timestamp: 0, samples: 4001 }] });
    await expect(renderOfflineStitch(['test'], { clipDurationsSeconds: [4001 / 8000] })).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(media.mixed).toBeUndefined();
  });
  it.each(['video', 'audio'])('requires %s track', async missing => {
    media.missing = missing;
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it('does not publish on cancellation during cleanup', async () => {
    media.cleanupAbort = true; state.controller = new AbortController();
    await expect(renderOfflineStitch(['test'], {}, state.controller.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
  });
  it('cancels source read and releases reader lock', async () => {
    const c = new AbortController(); let cancelled = false;
    const body = new ReadableStream<Uint8Array>({ pull() { c.abort(); }, cancel() { cancelled = true; } }, { highWaterMark: 0 });
    vi.mocked(fetch).mockResolvedValue(new Response(body));
    await expect(renderOfflineStitch(['test'], {}, c.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(cancelled).toBe(true); expect(body.locked).toBe(false);
  });
  it('finalizes exact frame timestamps and keeps inputs alive through finalize', async () => {
    const artifact = await renderOfflineStitch(['test'], { fps: 24, outputFormat: 'webm' });
    expect(artifact.duration).toBe(1); expect(artifact.blob.type).toBe('video/webm');
    expect(state.frames).toHaveLength(24); expect(state.frames[23][0]).toBe(23 / 24);
    expect(state.close).toHaveBeenCalledTimes(24); expect(state.disposed).toBe(true);
    expect(state.videoOptions.codec).toBe('vp9'); expect(state.audioOptions.codec).toBe('opus');
    expect(state.canvas.width).toBe(0);expect(state.canvas.height).toBe(0);
  });
  it('defaults to playable mp4 (avc/aac) when browser encoders are available', async () => {
    const artifact = await renderOfflineStitch(['test'], { fps: 24 });
    expect(artifact.duration).toBe(1); expect(artifact.blob.type).toBe('video/mp4');
    expect(state.videoOptions.codec).toBe('avc'); expect(state.audioOptions.codec).toBe('aac');
  });
  it.each(['decode', 'encode', 'finalize'])('never publishes after abort during %s (decode includes late sample reclamation)', async phase => {
    state.phase = phase; state.controller = new AbortController();
    await expect(renderOfflineStitch(['test'], { fps: 24 }, state.controller.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(state.cancelled).toBe(true); expect(state.disposed).toBe(true);
    if (phase === 'decode') expect(state.close).toHaveBeenCalledOnce();
  });
  it.each(['contextlost','codecerror'])('cleans frame, muxer, decoder and canvas on %s',async phase=>{
    state.phase=phase;
    await expect(renderOfflineStitch(['test'],{fps:24})).rejects.toMatchObject({code:'MEDIA_FAILED',reason:'RENDER_CONTEXT_OR_CODEC_LOST'});
    expect(state.close).toHaveBeenCalledOnce();expect(state.cancelled).toBe(true);expect(state.disposed).toBe(true);expect(state.canvas.width).toBe(0);expect(state.canvas.height).toBe(0);expect(state.contextListener).toBeUndefined();
  });
  it('preserves RENDER_CONTEXT_OR_CODEC_LOST when output.cancel rejects on an already-errored encoder so software recovery can run', async () => {
    state.phase = 'codecerror';
    state.cancelMode = 'reject';
    await expect(renderOfflineStitch(['test'], { fps: 24 })).rejects.toMatchObject({
      code: 'MEDIA_FAILED',
      reason: 'RENDER_CONTEXT_OR_CODEC_LOST',
    });
    expect(state.cancelled).toBe(true);
    expect(state.disposed).toBe(true);
  });
  it('still fails closed with RENDER_CLEANUP_UNCONFIRMED (with stage) when teardown genuinely hangs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    state.phase = 'codecerror';
    state.cancelMode = 'hang';
    const cancelEntered = new Promise<void>(resolve => { state.onCancel = resolve; });
    const pending = renderOfflineStitch(['test'], { fps: 24 });
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'MEDIA_FAILED',
      reason: 'RENDER_CLEANUP_UNCONFIRMED',
      message: expect.stringContaining('VIDEO_DECODE_ENCODE'),
    });
    await cancelEntered;
    await vi.advanceTimersByTimeAsync(5_000);
    await assertion;
  });
  it('allows multi-clip output.finalize() past the old 15s cap without premature timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    state.finalizeDelayMs = 20_000;
    const finalizeEntered = new Promise<void>(resolve => { state.onFinalize = resolve; });
    const pending = renderOfflineStitch(['test'], { fps: 24 });
    await finalizeEntered;
    await vi.advanceTimersByTimeAsync(25_000);
    const artifact = await pending;
    expect(artifact.duration).toBe(1);
    expect(artifact.blob.type).toBe('video/mp4');
  });
  it('preabort never fetches', async () => {
    const c = new AbortController(); c.abort();
    await expect(renderOfflineStitch(['test'], {}, c.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([{ sources: [] }, { sources: Array(33).fill('test') }])('rejects source counts', async ({ sources }) => {
    await expect(renderOfflineStitch(sources, {})).rejects.toMatchObject({ code: 'INVALID_INPUT' }); expect(fetch).not.toHaveBeenCalled();
  });
  it('rejects unsupported APIs and does not fallback', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it('enforces actual source end rather than old 120ms tolerance', async () => {
    await expect(renderOfflineStitch(['test'], { clipDurationsSeconds: [1.1] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('clamps nominal Veo 8s rounding (7.9167s decoded) without padding beyond source coverage', async () => {
    Object.assign(media, { videoEnd: 190 / 24, audioEnd: 7.93 });
    const artifact = await renderOfflineStitch(['test'], { fps: 24, clipDurationsSeconds: [8], expectedDurationSeconds: 8 });
    expect(artifact.duration).toBeCloseTo(190 / 24, 5);
  });
  it('accepts Veo 2-frame-shy A/V end tail (e.g. 3.9167s video vs 3.998s audio) and clamps to common end', async () => {
    Object.assign(media, { videoEnd: 94 / 24, audioEnd: 3.998 });
    const artifact = await renderOfflineStitch(['test'], { fps: 24 });
    expect(artifact.duration).toBeCloseTo(94 / 24, 5);
  });
  it('decodes base64 data:video/mp4 URIs directly without calling fetch', async () => {
    const dataUrl = 'data:video/mp4;base64,' + Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]).toString('base64');
    const artifact = await renderOfflineStitch([dataUrl], { fps: 24 });
    expect(artifact.duration).toBe(1);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('accepts sub-millisecond MP4 timescale videoStart rounding and DCI 4K coded dimensions', async () => {
    Object.assign(media, { videoStart: 1 / 90000, width: 3840, height: 2160, codedWidth: 4096, codedHeight: 2160 });
    const artifact = await renderOfflineStitch(['test'], { fps: 24 });
    expect(artifact.width).toBe(3840);
    expect(artifact.height).toBe(2160);
  });
  it('surfaces safe static SOURCE_PROBE validation reasons without leaking URLs', async () => {
    media.missing = 'audio';
    await expect(renderOfflineStitch(['https://secret?token=xyz'], {})).rejects.toMatchObject({
      code: 'MEDIA_FAILED',
      reason: 'MISSING_AUDIO_TRACK',
      message: 'Offline Stitch failed at SOURCE_PROBE (MISSING_AUDIO_TRACK).',
    });
  });
  it('rejects oversized content length and aborts stream', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(Uint8Array.of(1), { headers: { 'Content-Length': '134217729' } }));
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it('sanitizes signed URLs in errors', async () => {
    vi.mocked(fetch).mockRejectedValue(Error('https://secret?signature=abc'));
    await expect(renderOfflineStitch(['test'], {})).rejects.toMatchObject({ code: 'MEDIA_FAILED', message: 'Offline Stitch failed at SOURCE_PROBE.' });
  });
});
describe('stitchWait ownership', () => {
  it('rejects mux write events beyond cap before stream flush', () => {
    const collector = createStitchOutputCollector(8);
    expect(() => collector.range(0, 9)).toThrow();
    expect(() => collector.blob()).toThrow();
  });
  it('installed Mediabunny StreamTarget mux/finalize preserves bytes (synthetic packet, not decodable evidence)', async () => {
    const real = await vi.importActual<typeof import('mediabunny')>('mediabunny');
    const collector = createStitchOutputCollector(65536);
    const target = new real.StreamTarget(collector.writable, { chunked: false });
    target.on('write', ({ start, end }) => collector.range(start, end));
    const output = new real.Output({ format: new real.WebMOutputFormat(), target });
    const source = new real.EncodedVideoPacketSource('vp9');
    output.addVideoTrack(source);
    await output.start();
    await source.add(new real.EncodedPacket(Uint8Array.of(1, 2, 3), 'key', 0, 1), { decoderConfig: { codec: 'vp09.00.10.08', codedWidth: 64, codedHeight: 32 } });
    source.close();
    await output.finalize();
    const blob = collector.blob();
    expect(blob.size).toBeGreaterThan(4);
    expect(Array.from(new Uint8Array(await blob.slice(0, 4).arrayBuffer()))).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
  });
  it('installed Mediabunny finalizing cancel does not stop work but revoked collector rejects its writes', async () => {
    const real = await vi.importActual<typeof import('mediabunny')>('mediabunny');
    const collector = createStitchOutputCollector(65536);
    const output = new real.Output({ format: new real.WebMOutputFormat(), target: new real.StreamTarget(collector.writable) });
    const source = new real.EncodedVideoPacketSource('vp9');
    output.addVideoTrack(source);
    await output.start();
    await source.add(new real.EncodedPacket(Uint8Array.of(1), 'key', 0, 1), { decoderConfig: { codec: 'vp09.00.10.08', codedWidth: 64, codedHeight: 32 } });
    source.close();
    const finalizing = output.finalize();
    const assertion = expect(finalizing).rejects.toThrow();
    collector.discard();
    await output.cancel();
    await assertion;
    expect(() => collector.blob()).toThrow();
  });
  it('caps positioned mux writes including finalize growth and preserves overwrite bytes', async () => {
    const collector = createStitchOutputCollector(8);
    const writer = collector.writable.getWriter();
    await writer.write({ type: 'write', position: 0, data: Uint8Array.of(1, 2, 3, 4) });
    await writer.write({ type: 'write', position: 2, data: Uint8Array.of(9) });
    await writer.write({ type: 'write', position: 7, data: Uint8Array.of(8) });
    expect(Array.from(new Uint8Array(await collector.blob().arrayBuffer()))).toEqual([1, 2, 9, 4, 0, 0, 0, 8]);
    await expect(writer.write({ type: 'write', position: 8, data: Uint8Array.of(1) })).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(() => collector.blob()).toThrow();
  });
  it('revokes target writes and final copy on cancellation', async () => {
    const collector = createStitchOutputCollector(8);
    const writer = collector.writable.getWriter();
    collector.discard();
    await expect(writer.write({ type: 'write', position: 0, data: Uint8Array.of(1) })).rejects.toThrow();
    expect(() => collector.blob()).toThrow();
  });
  it('observes an already rejected promise on preabort', async () => {
    const c = new AbortController(); c.abort();
    await expect(stitchWait(Promise.reject(Error('late')), c.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
  });
  it('reclaims late sample after timeout exactly once', async () => {
    vi.useFakeTimers(); let resolve!: (value: number) => void; const late = vi.fn();
    const pending = stitchWait(new Promise<number>(r => { resolve = r; }), undefined, 10, late);
    const assertion = expect(pending).rejects.toMatchObject({ code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(10); await assertion; resolve(7); await Promise.resolve();
    expect(late).toHaveBeenCalledTimes(1); expect(late).toHaveBeenCalledWith(7);
  });
});
