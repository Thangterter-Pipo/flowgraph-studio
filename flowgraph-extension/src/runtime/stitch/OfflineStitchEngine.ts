import type { Input, Output } from 'mediabunny';
import type { InputVideoTrack, InputAudioTrack, StreamTargetChunk } from 'mediabunny';
import { chooseDeliveryFormat } from '../post/DeliveryFormat';
import { RuntimeError } from '../RuntimeError';
import type { StitchArtifact } from './StitchArtifactStore';
import { selectStitchClipDurations, planStitchTimeline, stitchFrames } from './StitchTimeline';
import { stitchWait } from './StitchAsync';
import {
  MAX_AUDIO_BYTES,
  STITCH_SAMPLE_RATE,
  computeClipLevelingGain,
  mixStitchPcm,
  parseAudioCrossfadeSeconds,
} from './StitchAudio';
import type { MasterMixOptions, MixMetrics } from '../post/MasterAudioMixer';
import {
  EXTEND_DEDUP_DONE_KEY,
  EXTEND_PRUNED_INDICES_KEY,
  PREFIX_PROBE_HEIGHT,
  PREFIX_PROBE_WIDTH,
  detectMergedExtendParentIndices,
  parseExtendContinuationIndices,
} from './ExtendPrefixDedup';
export type OfflinePostMix={options:MasterMixOptions;onMetrics?:(metrics:MixMetrics)=>void};

const SINGLE_INPUT_CAP = 128 * 1024 * 1024;
const TOTAL_INPUT_CAP = 512 * 1024 * 1024;
const OUTPUT_CAP = 256 * 1024 * 1024;
const FETCH_WAIT_MS = 45_000;
const CODEC_STEP_WAIT_MS = 30_000;
const AUDIO_ENCODE_WAIT_MS = 60_000;
const FINALIZE_WAIT_MS = 90_000;
const CLEANUP_SETTLE_WAIT_MS = 4_000;
// Fixed 50 ms codec audio-priming allowance; never scales with clip length.
const SOURCE_TAIL_ALLOWANCE = 0.05;
// Real Veo 3.1 / upscaled / watermark-removed MP4s commonly end 2–5 frames shy
// on video vs AAC audio (e.g. 7.9167s vs 8.000s = 83ms, or 3.9167s vs 3.998s).
// Duration still clamps to Math.min(videoEnd, audioEnd) with zero padding.
const SOURCE_END_TAIL_ALLOWANCE = 0.25;
// Sub-millisecond MP4 timescale / edit-list rounding tolerance on videoStart.
const VIDEO_START_TOLERANCE = 0.001;
// Arithmetic noise only, expressed in samples; never permits a missing whole sample.
const SAMPLE_EPSILON = 1e-8;
const fail = (reason = 'MEDIA_VALIDATION_FAILED'): never => {
  throw new RuntimeError('MEDIA_FAILED', 'Offline Stitch media validation failed.', { reason });
};
const dimensions = (w: number, h: number) => {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || w > 4096 || h > 4096 || w * h > 4096 * 2304) {
    fail('DIMENSIONS_UNSUPPORTED');
  }
};

function decodeBase64DataUrl(
  source: string,
  singleCap: number,
  remainingCap: number,
  check: () => void,
): Uint8Array<ArrayBuffer> {
  const comma = source.indexOf(',');
  if (comma < 0) fail('INVALID_DATA_URL');
  const header = source.slice(5, comma);
  if (!/;base64$/i.test(header)) fail('INVALID_DATA_URL');
  const raw = source.slice(comma + 1);
  const b64 = /\s/.test(raw) ? raw.replace(/\s+/g, '') : raw;
  if (!b64.length) fail('EMPTY_SOURCE');
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const expectedBytes = Math.floor((b64.length * 3) / 4) - padding;
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0) fail('EMPTY_SOURCE');
  if (expectedBytes > singleCap || expectedBytes > remainingCap) fail('INPUT_SIZE_EXCEEDED');
  const out = new Uint8Array(new ArrayBuffer(expectedBytes));
  const CHAR_CHUNK = 4 * 1024 * 1024;
  let outOffset = 0;
  for (let i = 0; i < b64.length; i += CHAR_CHUNK) {
    check();
    let bin: string;
    try {
      bin = atob(b64.slice(i, i + CHAR_CHUNK));
    } catch {
      fail('INVALID_DATA_URL');
    }
    if (outOffset + bin!.length > out.length) fail('INVALID_DATA_URL');
    for (let j = 0; j < bin!.length; j++) {
      out[outOffset++] = bin!.charCodeAt(j);
    }
  }
  return outOffset === expectedBytes ? out : out.subarray(0, outOffset);
}

/** Output-byte cap, NOT process peak RAM: library staging and Blob snapshots are additional. */
export function createStitchOutputCollector(cap = OUTPUT_CAP, signal?: AbortSignal) {
  if (!Number.isSafeInteger(cap) || cap <= 0 || cap > OUTPUT_CAP) fail();
  const pageSize = Math.min(64 * 1024, cap);
  const pages: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  let discarded = false;
  const discard = () => { discarded = true; pages.length = 0; };
  const range = (start: number, end: number) => {
    if (discarded || signal?.aborted || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || start < 0 || end < start || end > cap) { discard(); fail(); }
  };
  const writable = new WritableStream<StreamTargetChunk>({
    write({ position, data }) {
      range(position, position + data.byteLength);
      const end = position + data.byteLength;
      while (pages.length * pageSize < end) pages.push(new Uint8Array(Math.min(pageSize, cap - pages.length * pageSize)));
      for (let offset = 0; offset < data.length;) {
        const index = Math.floor((position + offset) / pageSize);
        const local = (position + offset) % pageSize;
        const count = Math.min(data.length - offset, pages[index].length - local);
        pages[index].set(data.subarray(offset, offset + count), local);
        offset += count;
      }
      size = Math.max(size, end);
    },
    abort: discard,
  });
  return { writable, range, discard, blob(mimeType = 'video/webm') {
    range(0, size);
    const blob = new Blob(pages.map((page, i) => page.subarray(0, Math.min(page.length, size - i * pageSize))), { type: mimeType });
    if (blob.size !== size || blob.size > cap) { discard(); fail(); }
    return blob;
  } };
}

/** Offline sample-clock compositor. No artifact escapes before finalization. */
export async function renderOfflineStitch(sources: string[], config: Record<string, unknown>, signal?: AbortSignal,postMix?:OfflinePostMix): Promise<StitchArtifact> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  let contextLost=false;
  let codecPhase=false;
  let stage='SOURCE_PROBE';
  let probeStep='INIT';
  let probeClipIndex=-1;
  let probeMetrics:Record<string,number|string|boolean>={};
  const loseContext=()=>{contextLost=true;controller.abort();};
  const check = () => { if (controller.signal.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.'); };
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  const inputs: Input[] = [];
  const iterators: AsyncGenerator<unknown, void, unknown>[] = [];
  let output: Output | undefined;
  let canvas: OffscreenCanvas | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let finished = false;
  let artifact: StitchArtifact | undefined;
  let failure: RuntimeError | undefined;
  let collector: ReturnType<typeof createStitchOutputCollector> | undefined;
  const pendingOperations=new Set<Promise<unknown>>();
  const wait = async <T>(promise: Promise<T>, late?: (value: T) => void, timeoutMs = 15_000): Promise<T> => {
    pendingOperations.add(promise);
    void promise.then(()=>pendingOperations.delete(promise),()=>pendingOperations.delete(promise));
    const value = await stitchWait(promise, controller.signal, timeoutMs, late);
    if (controller.signal.aborted) { try { late?.(value); } catch { /* reclaim resource */ } }
    check();
    return value;
  };
  try {
    check();
    const fps = Number(config.fps ?? 30);
    if (!sources.length || sources.length > 32 || sources.some(s => typeof s !== 'string' || !s.trim()) || ![24, 25, 30, 60].includes(fps)) {
      throw new RuntimeError('INVALID_INPUT', 'Invalid Offline Stitch sources or frame rate.');
    }
    // Validate transition & audio-fade syntax before fetching; real durations are checked below.
    planStitchTimeline(sources.map(() => 4), config);
    const audioEdgeFade = parseAudioCrossfadeSeconds(config);
    const normalizeLoudness = config.normalizeAudioLoudness === true || config.normalizeAudioLoudness === 'true';
    if (typeof OffscreenCanvas === 'undefined' || typeof AudioBuffer === 'undefined'
      || !['VideoEncoder', 'AudioEncoder', 'VideoDecoder', 'AudioDecoder'].every(name => typeof (globalThis as unknown as Record<string, unknown>)[name] === 'function')) fail('API_UNAVAILABLE');
    const {Input,BlobSource,MP4,WEBM,VideoSampleSink,AudioBufferSink,Output,WebMOutputFormat,Mp4OutputFormat,canEncodeVideo,canEncodeAudio,StreamTarget,CanvasSource,AudioBufferSource,Quality}=await import('mediabunny');
    check();
    let bytes = 0;
    const tracks: { video: InputVideoTrack; audio: InputAudioTrack; duration: number; audioEnd: number; rate: number; channels: number; width: number; height: number; priming: boolean }[] = [];
    for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
      const source = sources[sourceIndex];
      probeClipIndex = sourceIndex;
      probeMetrics = { clipIndex: sourceIndex, sourceCount: sources.length, totalBytesSoFar: bytes };
      check();
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      let sourceBytes = 0;
      if (source.startsWith('data:')) {
        probeStep = 'DECODE_DATA_URL';
        const decoded = decodeBase64DataUrl(source, SINGLE_INPUT_CAP, TOTAL_INPUT_CAP - bytes, check);
        sourceBytes = decoded.byteLength;
        bytes += sourceBytes;
        chunks.push(decoded);
      } else {
        probeStep = 'FETCH';
        const response = await wait(fetch(source, { signal: controller.signal }), response => { void response.body?.cancel().catch(() => undefined); }, FETCH_WAIT_MS);
        if (!response.ok || !response.body) {
          probeMetrics.httpStatus = response.status;
          fail('FETCH_HTTP_ERROR');
        }
        probeStep = 'READ_STREAM';
        reader = response.body!.getReader();
        const declared = response.headers.get('content-length');
        if (declared !== null) {
          if (!/^\d+$/.test(declared)) fail('INVALID_CONTENT_LENGTH');
          const declaredBytes = Number(declared);
          probeMetrics.declaredBytes = declaredBytes;
          if (declaredBytes > SINGLE_INPUT_CAP || declaredBytes > TOTAL_INPUT_CAP - bytes) fail('INPUT_SIZE_EXCEEDED');
        }
        for (;;) {
          const next = await wait(reader.read(), undefined, FETCH_WAIT_MS);
          if (next.done) break;
          if (sourceBytes + next.value.byteLength > SINGLE_INPUT_CAP || next.value.byteLength > TOTAL_INPUT_CAP - bytes) {
            probeMetrics.sourceBytes = sourceBytes + next.value.byteLength;
            fail('INPUT_SIZE_EXCEEDED');
          }
          bytes += next.value.byteLength;
          sourceBytes += next.value.byteLength;
          chunks.push(new Uint8Array(next.value));
        }
        reader.releaseLock(); reader = undefined;
      }
      probeMetrics.sourceBytes = sourceBytes;
      if (!sourceBytes) fail('EMPTY_SOURCE');
      probeStep = 'PARSE_CONTAINER';
      const input = new Input({ formats: [MP4, WEBM], source: new BlobSource(new Blob(chunks)) });
      inputs.push(input);
      const video = await wait(input.getPrimaryVideoTrack(), undefined, CODEC_STEP_WAIT_MS);
      const audio = await wait(input.getPrimaryAudioTrack(), undefined, CODEC_STEP_WAIT_MS);
      if (!video) fail('MISSING_VIDEO_TRACK');
      if (!audio) fail('MISSING_AUDIO_TRACK');
      probeStep = 'DECODER_CHECK';
      if (!await wait(video!.canDecode(), undefined, CODEC_STEP_WAIT_MS)) fail('VIDEO_CANNOT_DECODE');
      if (!await wait(audio!.canDecode(), undefined, CODEC_STEP_WAIT_MS)) fail('AUDIO_CANNOT_DECODE');
      probeStep = 'DURATION_PROBE';
      const videoEnd = await wait(video!.computeDuration(), undefined, CODEC_STEP_WAIT_MS);
      const audioEnd = await wait(audio!.computeDuration(), undefined, CODEC_STEP_WAIT_MS);
      probeMetrics.videoEnd = videoEnd;
      probeMetrics.audioEnd = audioEnd;
      if (![videoEnd, audioEnd].every(n => Number.isFinite(n) && n > 0)) fail('INVALID_DURATION');
      if (Math.abs(videoEnd - audioEnd) > SOURCE_END_TAIL_ALLOWANCE + 1e-6) fail('AV_DURATION_MISMATCH');
      probeStep = 'AUDIO_META';
      const rate = await wait(audio!.getSampleRate());
      const channels = await wait(audio!.getNumberOfChannels());
      probeMetrics.rate = rate;
      probeMetrics.channels = channels;
      if (!Number.isInteger(rate) || rate < 8000 || rate > 192000 || ![1, 2].includes(channels)) fail('UNSUPPORTED_AUDIO_FORMAT');
      probeStep = 'TIMESTAMP_PROBE';
      const videoStart = await wait(video!.getFirstTimestamp());
      const audioStart = await wait(audio!.getFirstTimestamp());
      probeMetrics.videoStart = videoStart;
      probeMetrics.audioStart = audioStart;
      if (!Number.isFinite(videoStart) || !Number.isFinite(audioStart) || Math.abs(videoStart) > VIDEO_START_TOLERANCE) fail('VIDEO_START_OFFSET');
      // Bounded AAC/Opus preroll is only a candidate: decoded first PCM must cover zero below.
      const codec = await wait(audio!.getCodec());
      if (codec) probeMetrics.audioCodec = codec;
      if (audioStart > SAMPLE_EPSILON / rate || audioStart < -SOURCE_TAIL_ALLOWANCE
        || audioStart < -2 / rate && codec !== 'opus' && codec !== 'aac') fail('AUDIO_START_OFFSET');
      probeStep = 'DIMENSIONS_PROBE';
      const width = await wait(video!.getDisplayWidth());
      const height = await wait(video!.getDisplayHeight());
      const codedWidth = await wait(video!.getCodedWidth());
      const codedHeight = await wait(video!.getCodedHeight());
      probeMetrics.width = width;
      probeMetrics.height = height;
      probeMetrics.codedWidth = codedWidth;
      probeMetrics.codedHeight = codedHeight;
      dimensions(width, height);
      dimensions(codedWidth, codedHeight);
      tracks.push({ video: video!, audio: audio!, duration: Math.min(videoEnd, audioEnd), audioEnd, rate, channels, width, height, priming: audioStart < 0 && (codec === 'opus' || codec === 'aac') });
    }
    const extendContinuations = parseExtendContinuationIndices(config, tracks.length);
    if (extendContinuations.length > 0) {
      stage = 'EXTEND_DEDUP';
      const probeAccel = config.preferSoftware === true ? 'prefer-software' as const : 'no-preference' as const;
      const probeCanvas = new OffscreenCanvas(PREFIX_PROBE_WIDTH, PREFIX_PROBE_HEIGHT);
      try {
        const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true }) as
          | (OffscreenCanvasRenderingContext2D & { getImageData?: OffscreenCanvasRenderingContext2D['getImageData'] })
          | null;
        if (probeCtx && typeof probeCtx.getImageData === 'function') {
          const sampleTrackFrames = async (trackIndex: number, timestamps: number[]): Promise<Array<Uint8ClampedArray | null>> => {
            const out: Array<Uint8ClampedArray | null> = [];
            const iterator = new VideoSampleSink(tracks[trackIndex].video, { hardwareAcceleration: probeAccel })
              .samplesAtTimestamps(timestamps);
            try {
              for (let k = 0; k < timestamps.length; k += 1) {
                check();
                const next = await wait(
                  iterator.next(),
                  (result) => { if (!result.done) result.value?.close(); },
                  CODEC_STEP_WAIT_MS,
                );
                const sample = next.value;
                if (next.done || !sample) {
                  out.push(null);
                  break;
                }
                try {
                  if (!Number.isFinite(sample.timestamp) || !Number.isFinite(sample.duration) || sample.duration <= 0) {
                    out.push(null);
                    continue;
                  }
                  probeCtx.globalAlpha = 1;
                  probeCtx.fillStyle = 'black';
                  probeCtx.fillRect(0, 0, PREFIX_PROBE_WIDTH, PREFIX_PROBE_HEIGHT);
                  sample.draw(probeCtx, 0, 0, PREFIX_PROBE_WIDTH, PREFIX_PROBE_HEIGHT);
                  const imageData = probeCtx.getImageData(0, 0, PREFIX_PROBE_WIDTH, PREFIX_PROBE_HEIGHT);
                  out.push(imageData?.data ? new Uint8ClampedArray(imageData.data) : null);
                } finally {
                  sample.close();
                }
              }
            } finally {
              try {
                await stitchWait(iterator.return(undefined), undefined, CLEANUP_SETTLE_WAIT_MS);
              } catch { /* best-effort probe iterator teardown */ }
            }
            return out;
          };
          const prunedParents = await detectMergedExtendParentIndices(tracks, extendContinuations, sampleTrackFrames);
          if (prunedParents.size > 0) {
            const sortedPruned = [...prunedParents].sort((a, b) => a - b);
            const sink = config[EXTEND_PRUNED_INDICES_KEY];
            if (Array.isArray(sink)) {
              sink.length = 0;
              sink.push(...sortedPruned);
            }
            for (let i = sortedPruned.length - 1; i >= 0; i -= 1) {
              tracks.splice(sortedPruned[i], 1);
            }
            console.info('[FlowGraph][OfflineStitch] deduplicated merged extend parent tracks', {
              prunedCount: sortedPruned.length,
              remainingCount: tracks.length,
              remainingDurations: tracks.map((t) => Number(t.duration.toFixed(2))),
            });
          }
          const onExtendDedupCompleted = config[EXTEND_DEDUP_DONE_KEY];
          if (typeof onExtendDedupCompleted === 'function') {
            (onExtendDedupCompleted as () => void)();
          }
        }
      } finally {
        probeCanvas.width = 0;
        probeCanvas.height = 0;
      }
    }
    stage='TIMELINE_VALIDATION';
    const rawDurations = selectStitchClipDurations(tracks.map(t => t.duration), config);
    // Veo 3.1 nominal integer clip lengths (4s/6s/8s) commonly decode 2 frames
    // shy (e.g. 190/24 = 7.9167s for 8s). Clamp only tiny nominal container
    // rounding on >=3.5s clips down to actual decoded coverage (zero padding),
    // while still failing closed on real overruns (e.g. 1.1s on a 1.0s clip).
    const durations = rawDurations.map((d, i) => {
      const actual = tracks[i].duration;
      if (actual >= 3.5 && d > actual && d - actual <= 0.095) return actual;
      return d;
    });
    if (durations.some((d, i) => d > tracks[i].duration + 1e-6)) throw new RuntimeError('INVALID_INPUT', 'Stitch cannot pad beyond decoded source coverage.');
    const timeline = planStitchTimeline(durations, config);
    if (timeline.duration > 180) throw new RuntimeError('INVALID_INPUT', 'Stitch timeline exceeds 180 seconds.');
    if (config.expectedDurationSeconds !== undefined) {
      const expected = Number(config.expectedDurationSeconds);
      if (!Number.isFinite(expected) || expected <= 0 || Math.abs(timeline.duration - expected) > Math.max(0.75, expected * 0.015)) {
        throw new RuntimeError('INVALID_INPUT', 'Stitch cannot deliver the requested target duration.');
      }
    }
    const samples = Math.ceil(timeline.duration * STITCH_SAMPLE_RATE - SAMPLE_EPSILON);
    // Application PCM admission only, not library/decoder/process peak memory.
    const outputBytes = samples * 2 * 4;
    const sourceBytes = Math.max(...tracks.map((t, i) => (Math.ceil(durations[i] * t.rate) + 2) * t.channels * 4));
    if (outputBytes + sourceBytes + 8 * 1024 * 1024 > MAX_AUDIO_BYTES) fail();
    stage='AUDIO_DECODE';
    const mixed = new AudioBuffer({ numberOfChannels: 2, length: samples, sampleRate: STITCH_SAMPLE_RATE });
    const pcm = [mixed.getChannelData(0), mixed.getChannelData(1)];
    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];
      const required = Math.ceil(durations[i] * track.rate - SAMPLE_EPSILON);
      const length = required + 2;
      const sourcePcm = Array.from({ length: track.channels }, () => new Float32Array(length));
      const iterator = new AudioBufferSink(track.audio).buffers(0, Math.min(track.audioEnd, durations[i] + 1 / track.rate));
      iterators.push(iterator);
      let end = 0;
      let first = true;
      for (;;) {
        const next = await wait(iterator.next());
        if (next.done) break;
        const item = next.value;
        const buffer = item.buffer;
        // Sample-grid continuity tolerates decoder timestamp quantization, not holes or overwrites.
        const offset = Math.round(item.timestamp * track.rate);
        const nextEnd = offset + buffer.length;
        const continuous = first
          ? item.timestamp < 0
            ? track.priming && item.timestamp >= -SOURCE_TAIL_ALLOWANCE && offset <= 0 && nextEnd > 0
            : item.timestamp <= SAMPLE_EPSILON / track.rate && offset === 0
          : offset === end;
        if (!Number.isFinite(item.timestamp) || !Number.isFinite(item.duration) || item.duration <= 0
          || !continuous || buffer.sampleRate !== track.rate
          || buffer.numberOfChannels !== track.channels || buffer.length * track.channels * 4 > 8 * 1024 * 1024
          || Math.abs(buffer.length / track.rate - item.duration) > 2 / track.rate) fail();
        const startSample = Math.max(0, -offset);
        for (let channel = 0; channel < track.channels; channel++) {
          const data = buffer.getChannelData(channel);
          const copyEnd = Math.min(data.length, length - offset);
          for (let j = startSample; j < copyEnd; j++) {
            if (!Number.isFinite(data[j])) fail();
          }
          if (copyEnd > startSample) {
            sourcePcm[channel].set(data.subarray(startSample, copyEnd), offset + startSample);
          }
        }
        check();
        end = nextEnd;
        first = false;
      }
      if (first || end < required) fail();
      const available = Math.min(length, end);
      const lastDestination = Math.min(samples, Math.ceil((timeline.starts[i] + durations[i]) * STITCH_SAMPLE_RATE - SAMPLE_EPSILON)) - 1;
      const lastPosition = Math.max(0, lastDestination / STITCH_SAMPLE_RATE - timeline.starts[i]) * track.rate;
      // A trim before the real end needs its real interpolation neighbour. Only the actual
      // final sample may be held within its own sample interval, never preallocated zero padding.
      if (Math.ceil(lastPosition - SAMPLE_EPSILON) >= available
        && available < Math.ceil(track.audioEnd * track.rate - SAMPLE_EPSILON)) fail();
      const clipPcm = sourcePcm.map(channel => channel.subarray(0, available));
      const clipGain = normalizeLoudness && tracks.length > 1 ? computeClipLevelingGain(clipPcm) : 1;
      await mixStitchPcm(
        pcm,
        clipPcm,
        track.rate,
        timeline.starts[i],
        durations[i],
        timeline.overlap,
        i > 0,
        i < tracks.length - 1,
        controller.signal,
        audioEdgeFade,
        clipGain,
      );
    }
    if(postMix){const {mixMasterAudio}=await import('../post/MasterAudioMixer');check();const metrics=await mixMasterAudio(mixed,postMix.options,controller.signal);postMix.onMetrics?.(metrics);}
    else if(normalizeLoudness){
      const {normalizeMasterLoudness}=await import('../post/MasterLoudness');
      check();
      try {
        await normalizeMasterLoudness(mixed,controller.signal);
      } catch (loudnessError) {
        if (!(loudnessError instanceof Error) || loudnessError.message !== 'MASTER_LOUDNESS_SILENT_OR_TOO_SHORT') {
          throw loudnessError;
        }
      }
    }
    const { width, height } = tracks[0];
    stage='CANVAS_SETUP';
    canvas = new OffscreenCanvas(width, height);
    canvas.addEventListener?.('contextlost',loseContext);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {contextLost=true;throw new RuntimeError('MEDIA_FAILED','Canvas context is unavailable.');}
    codecPhase=true;
    collector = createStitchOutputCollector(OUTPUT_CAP, controller.signal);
    const target = new StreamTarget(collector.writable, { chunked: false });
    // Public event is after library staging, before flush: caps extent, not staging allocation peak.
    target.on('write', ({ start, end }) => collector!.range(start, end));
    const requestedFormat =
      config.outputFormat === 'webm'
      || (config.outputFormat !== 'mp4'
        && typeof config.outputName === 'string'
        && /\.webm$/i.test(config.outputName.trim()))
        ? 'webm'
        : 'mp4';
    const format=await chooseDeliveryFormat(requestedFormat,async()=>
      await wait(canEncodeVideo('avc',{width,height,frameRate:fps,bitrate:8_000_000})) &&
      await wait(canEncodeAudio('aac',{numberOfChannels:2,sampleRate:48000,bitrate:192_000})));
    check();
    output = new Output({ format: format==='mp4'?new Mp4OutputFormat({fastStart:false}):new WebMOutputFormat(), target });
    let encodedBytes = 0;
    let videoPackets = 0;
    let audioPackets = 0;
    const budget = (size: number) => {
      check();
      // Early packet heuristic only; positioned mux writes (including final metadata) are capped above.
      if (!Number.isSafeInteger(size) || size < 0 || encodedBytes + size + 128 > OUTPUT_CAP - 16 * 1024 * 1024) fail();
      encodedBytes += size + 128;
    };
    const hardwareAcceleration=config.preferSoftware===true?'prefer-software' as const:'no-preference' as const;
    const videoSource = new CanvasSource(canvas, { hardwareAcceleration, codec: format==='mp4'?'avc':'vp9', quality: new Quality({ bitrate: 8_000_000 }), alpha: 'discard', onEncodedPacket: packet => { budget(packet.data.byteLength); videoPackets++; } });
    const audioSource = new AudioBufferSource({ codec: format==='mp4'?'aac':'opus', quality: new Quality({ bitrate: 192_000 }), onEncodedPacket: packet => { budget(packet.data.byteLength); audioPackets++; } });
    output.addVideoTrack(videoSource);
    output.addAudioTrack(audioSource);
    stage='ENCODER_START';
    await wait(output.start(), undefined, CODEC_STEP_WAIT_MS);
    await wait(audioSource.add(mixed), undefined, AUDIO_ENCODE_WAIT_MS);
    audioSource.close();
    const videoIterators = tracks.map((track, index) => {
      function* requests() {
        for (const frame of stitchFrames(durations, config)) {
          for (const layer of frame.layers) if (layer.index === index) yield layer.sourceTime;
        }
      }
      const iterator = new VideoSampleSink(track.video,{hardwareAcceleration}).samplesAtTimestamps(requests());
      iterators.push(iterator);
      return iterator;
    });
    stage='VIDEO_DECODE_ENCODE';
    let frameCount = 0;
    for (const frame of stitchFrames(durations, config)) {
      check();
      if(ctx!.isContextLost?.()){loseContext();check();}
      ctx!.globalAlpha = 1; ctx!.fillStyle = 'black'; ctx!.fillRect(0, 0, width, height);
      for (const layer of frame.layers) {
        const next = await wait(videoIterators[layer.index].next(), result => { if (!result.done) result.value?.close(); }, CODEC_STEP_WAIT_MS);
        const sample = next.value;
        if (next.done || !sample) fail();
        try {
          if (!Number.isFinite(sample!.timestamp) || !Number.isFinite(sample!.duration) || sample!.duration <= 0
            || sample!.timestamp > layer.sourceTime + 1e-6 || sample!.timestamp + sample!.duration < layer.sourceTime - 1e-6) fail();
          dimensions(sample!.displayWidth, sample!.displayHeight);
          const scale = Math.min(width / sample!.displayWidth, height / sample!.displayHeight);
          const w = sample!.displayWidth * scale, h = sample!.displayHeight * scale;
          ctx!.globalAlpha = layer.opacity;
          sample!.draw(ctx!, (width - w) / 2, (height - h) / 2, w, h);
        } finally { sample!.close(); }
      }
      await wait(videoSource.add(frame.timestamp, frame.duration), undefined, CODEC_STEP_WAIT_MS);
      frameCount++;
    }
    videoSource.close();
    stage='MUXER_FINALIZE';
    await wait(output.finalize(), undefined, FINALIZE_WAIT_MS);
    check();
    codecPhase=false;
    stage='OUTPUT_VALIDATION';
    const blob = collector.blob('video/'+format);
    if (!blob.size || blob.size > OUTPUT_CAP || !audioPackets || videoPackets !== frameCount) fail();
    const header = new Uint8Array(await wait(blob.slice(0, format==='mp4'?8:4).arrayBuffer()));
    if(format==='mp4'){
      if(header.length!==8||String.fromCharCode(...header.slice(4))!=='ftyp')fail();
    }else if (header.length !== 4 || header[0] !== 0x1a || header[1] !== 0x45 || header[2] !== 0xdf || header[3] !== 0xa3) fail();
    artifact = { blob, duration: timeline.duration, width, height };
    check();
    finished = true;
  } catch (error) {
    const codecErrorNames = ['EncodingError', 'OperationError', 'NotSupportedError', 'InvalidStateError', 'QuotaExceededError'];
    const cause = error && typeof error === 'object' && 'cause' in error ? (error as { cause?: unknown }).cause : undefined;
    const isCodecDomError = (err: unknown): boolean => {
      if (!err || typeof err !== 'object') return false;
      const name = typeof (err as { name?: unknown }).name === 'string' ? (err as { name: string }).name : '';
      const message = typeof (err as { message?: unknown }).message === 'string' ? (err as { message: string }).message : '';
      return codecErrorNames.includes(name)
        || /EncodingError|VideoEncoder|AudioEncoder|VideoDecoder|AudioDecoder|codec.*(?:closed|lost|unavailable|reclaimed)/i.test(message);
    };
    const codecFailure = codecPhase && (isCodecDomError(error) || isCodecDomError(cause));
    const validationReason = error instanceof RuntimeError && error.code === 'MEDIA_FAILED' && error.reason && error.reason !== 'MEDIA_VALIDATION_FAILED'
      ? error.reason
      : stage === 'SOURCE_PROBE' && probeStep !== 'INIT' && probeStep !== 'FETCH' && !(error instanceof RuntimeError)
        ? probeStep
        : undefined;
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    if (!signal?.aborted && !(error instanceof RuntimeError && error.code === 'CANCELLED')) {
      console.warn('[FlowGraph][OfflineStitch] failed', {
        stage,
        probeStep,
        validationReason,
        errorName,
        clipIndex: probeClipIndex,
        ...probeMetrics,
      });
    }
    failure = signal?.aborted
      ? new RuntimeError('CANCELLED', 'Stitch was cancelled.')
      : contextLost || codecFailure
        ? new RuntimeError('MEDIA_FAILED','Render context or codec is unavailable; local recovery may be attempted.',{reason:'RENDER_CONTEXT_OR_CODEC_LOST'})
      : error instanceof RuntimeError && error.code === 'CANCELLED'
        ? new RuntimeError('CANCELLED','Stitch was cancelled.')
      : error instanceof RuntimeError && error.code === 'INVALID_INPUT'
        ? new RuntimeError('INVALID_INPUT', 'Invalid Offline Stitch configuration or source coverage.')
        : new RuntimeError(error instanceof RuntimeError && error.code==='TIMEOUT'?'TIMEOUT':'MEDIA_FAILED',
          validationReason ? `Offline Stitch failed at ${stage} (${validationReason}).` : `Offline Stitch failed at ${stage}.`,
          {reason:error instanceof RuntimeError&&error.code==='TIMEOUT'?'TIMEOUT':
            error instanceof RangeError?'OUT_OF_MEMORY':validationReason ?? (stage==='MUXER_FINALIZE'?'MUXER_ERROR':
            stage==='AUDIO_DECODE'||stage==='VIDEO_DECODE_ENCODE'?'DECODE_ERROR':stage)});
  } finally {
    controller.abort();
    // finalize may outlive cancel in 1.65.0. Revoke its writes before bounded cleanup;
    // this contains publication, but does not prove underlying library tasks have stopped.
    collector?.discard();
    const cleanup: Promise<unknown>[] = [];
    let cleanupStarted=true;
    if (reader) {
      const ownedReader = reader;
      try { cleanup.push(ownedReader.cancel()); } catch { /* closed */ }
      // cancel settles pending reads synchronously, even if the source cancel promise hangs.
      try { ownedReader.releaseLock(); } catch { /* already released */ }
    }
    if (output && !finished) { try { cleanup.push(output.cancel()); } catch { cleanupStarted=false; } }
    // Disposing first interrupts pending decoder work; return() must not wait on it indefinitely.
    for (const input of inputs) { try { input.dispose(); } catch { cleanupStarted=false; } }
    for (const iterator of iterators) { try { cleanup.push(iterator.return(undefined)); } catch { cleanupStarted=false; } }
    // A settled (fulfilled or already-errored/aborted) teardown call confirms the
    // codec/muxer operation terminated rather than hanging in the background;
    // also wait boundedly for any in-flight pendingOperations to finish settling.
    const cleanupSettled = await stitchWait(
      Promise.allSettled([...cleanup, ...pendingOperations]),
      undefined,
      CLEANUP_SETTLE_WAIT_MS,
    ).then(() => true, () => false);
    if(canvas){canvas.removeEventListener?.('contextlost',loseContext);canvas.width=0;canvas.height=0;}
    if(failure&&(!cleanupStarted||!cleanupSettled||pendingOperations.size))failure=new RuntimeError('MEDIA_FAILED',`Render interrupted at ${stage}; previous codec cleanup could not be confirmed. Retry manually after closing the preview.`,{reason:'RENDER_CLEANUP_UNCONFIRMED'});
    signal?.removeEventListener('abort', cancel);
  }
  if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
  if (failure) throw failure;
  if (!artifact) return fail();
  return artifact;
}
