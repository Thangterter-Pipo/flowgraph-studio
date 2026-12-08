// Regression for #101 (`tpl-pro-dialogue-two-shot-16s` / `dlg-stitch`,
// diagnostic `fg-invalid-input-61uzj4wc`): Flow's SceneBuilder Extend (`fZytfe`,
// `macaron_cookie_extend_4s` / `models/omni_1p5_pro_flow`) returns an already-merged
// 12.0s MP4 (8.0s source prefix + 4.0s continuation). Unconditionally expanding
// `segments: [source, extend]` duplicated the 8.0s source into a 20.0s timeline.
// These tests prove that:
//  1. Merged Extend outputs prune their proven parent prefix (no duplication).
//  2. Standalone continuations (same-length or longer, distinct frames) keep both.
//  3. Genuine duration shortfalls / truncation STILL fail closed (`INVALID_INPUT`).
//  4. Non-lineage (explicitly user-wired) clips are NEVER pruned even if similar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXTEND_LINEAGE_CONFIG_KEY,
  EXTEND_PRUNED_INDICES_KEY,
  PREFIX_PROBE_HEIGHT,
  PREFIX_PROBE_WIDTH,
  compareSampleFrames,
  expandStitchLineage,
  isPrefixMatch,
} from '../../src/runtime/stitch/ExtendPrefixDedup';
import { renderOfflineStitch } from '../../src/runtime/stitch/OfflineStitchEngine';
import { VideoConcatExecutor } from '../../src/runtime/executors/VideoConcatExecutor';
import { mediaValue, type RuntimeMediaRef } from '../../src/runtime/RuntimeValue';
import { RuntimeError } from '../../src/runtime/RuntimeError';
import * as browserEngine from '../../src/runtime/stitch/BrowserStitchEngine';
import * as artifactStore from '../../src/runtime/stitch/StitchArtifactStore';

interface MockClipSpec {
  duration: number;
  width?: number;
  height?: number;
  /** Deterministic RGB frame generator for a given timestamp in seconds. */
  frameAt: (t: number) => Uint8ClampedArray;
}

const mockClips = vi.hoisted(() => ({
  bySource: new Map<string, MockClipSpec>(),
  encodedFrames: [] as number[],
  disposedInputs: 0,
}));

function patternedFrame(seed: number, noise = 0): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(PREFIX_PROBE_WIDTH * PREFIX_PROBE_HEIGHT * 4);
  for (let y = 0; y < PREFIX_PROBE_HEIGHT; y += 1) {
    for (let x = 0; x < PREFIX_PROBE_WIDTH; x += 1) {
      const idx = (y * PREFIX_PROBE_WIDTH + x) * 4;
      const baseR = (x * 7 + y * 11 + seed * 37) % 230;
      const baseG = (x * 13 + y * 5 + seed * 53) % 230;
      const baseB = (x * 3 + y * 17 + seed * 71) % 230;
      buf[idx] = Math.min(255, Math.max(0, baseR + noise));
      buf[idx + 1] = Math.min(255, Math.max(0, baseG - noise));
      buf[idx + 2] = Math.min(255, Math.max(0, baseB + noise));
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

function solidFrame(value: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(PREFIX_PROBE_WIDTH * PREFIX_PROBE_HEIGHT * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = value;
    buf[i + 1] = value;
    buf[i + 2] = value;
    buf[i + 3] = 255;
  }
  return buf;
}

vi.mock('mediabunny', () => {
  const Mp4OutputFormat = class {};
  const BlobSource = class {
    blob: Blob;
    constructor(blob: Blob) { this.blob = blob; }
  };
  return {
    MP4: {},
    WEBM: {},
    BlobSource,
    Quality: class {},
    WebMOutputFormat: class {},
    Mp4OutputFormat,
    canEncodeVideo: async () => true,
    canEncodeAudio: async () => true,
    Input: class {
      spec: MockClipSpec;
      constructor(opts: { source: InstanceType<typeof BlobSource> }) {
        const key = (opts.source.blob as unknown as { __srcKey?: string }).__srcKey ?? '';
        const spec = mockClips.bySource.get(key);
        if (!spec) throw new Error(`Missing mock clip spec for ${key}`);
        this.spec = spec;
      }
      getPrimaryVideoTrack = async () => ({
        __spec: this.spec,
        canDecode: async () => true,
        computeDuration: async () => this.spec.duration,
        getFirstTimestamp: async () => 0,
        getDisplayWidth: async () => this.spec.width ?? 1280,
        getDisplayHeight: async () => this.spec.height ?? 720,
        getCodedWidth: async () => this.spec.width ?? 1280,
        getCodedHeight: async () => this.spec.height ?? 720,
      });
      getPrimaryAudioTrack = async () => ({
        __spec: this.spec,
        canDecode: async () => true,
        computeDuration: async () => this.spec.duration,
        getFirstTimestamp: async () => 0,
        getSampleRate: async () => 48000,
        getNumberOfChannels: async () => 1,
        getCodec: async () => 'aac',
      });
      dispose() { mockClips.disposedInputs += 1; }
    },
    StreamTarget: class {
      writer: WritableStreamDefaultWriter;
      listener = (_range: { start: number; end: number }) => {};
      constructor(stream: WritableStream) { this.writer = stream.getWriter(); }
      on(_event: string, listener: typeof this.listener) { this.listener = listener; }
    },
    Output: class {
      target: { listener: (range: { start: number; end: number }) => void; writer: WritableStreamDefaultWriter };
      constructor(opts: { target: { listener: (range: { start: number; end: number }) => void; writer: WritableStreamDefaultWriter } }) {
        this.target = opts.target;
      }
      addVideoTrack() {}
      addAudioTrack() {}
      async start() {}
      async cancel() {}
      async finalize() {
        const bytes = Uint8Array.of(0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70);
        this.target.listener({ start: 0, end: bytes.length });
        await this.target.writer.write({ type: 'write', position: 0, data: bytes });
        await this.target.writer.close();
      }
    },
    AudioBufferSink: class {
      track: { __spec: MockClipSpec };
      constructor(track: { __spec: MockClipSpec }) { this.track = track; }
      async *buffers() {
        const len = Math.round(this.track.__spec.duration * 48000);
        yield {
          timestamp: 0,
          duration: this.track.__spec.duration,
          buffer: new AudioBuffer({ numberOfChannels: 1, length: len, sampleRate: 48000 }),
        };
      }
    },
    VideoSampleSink: class {
      track: { __spec: MockClipSpec };
      constructor(track: { __spec: MockClipSpec }) { this.track = track; }
      async *samplesAtTimestamps(times: Iterable<number>) {
        const spec = this.track.__spec;
        for (const t of times) {
          const rgba = spec.frameAt(t);
          yield {
            timestamp: t,
            duration: 1 / 24,
            displayWidth: spec.width ?? 1280,
            displayHeight: spec.height ?? 720,
            draw(ctx: { __buffer?: Uint8ClampedArray }) {
              if (ctx.__buffer) ctx.__buffer.set(rgba);
            },
            close() {},
          };
        }
      }
    },
    CanvasSource: class {
      opts: { onEncodedPacket: (packet: { data: Uint8Array }) => void };
      constructor(_canvas: unknown, opts: { onEncodedPacket: (packet: { data: Uint8Array }) => void }) { this.opts = opts; }
      async add(t: number) {
        mockClips.encodedFrames.push(t);
        this.opts.onEncodedPacket({ data: new Uint8Array(2) });
      }
      close() {}
    },
    AudioBufferSource: class {
      opts: { onEncodedPacket: (packet: { data: Uint8Array }) => void };
      constructor(opts: { onEncodedPacket: (packet: { data: Uint8Array }) => void }) { this.opts = opts; }
      async add() { this.opts.onEncodedPacket({ data: new Uint8Array(2) }); }
      close() {}
    },
  };
});

function stubBrowserMedia() {
  const OriginalBlob = globalThis.Blob;
  vi.stubGlobal('Blob', class extends OriginalBlob {
    __srcKey?: string;
    constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
      super(parts, options);
      if (parts && parts.length === 1 && parts[0] instanceof Uint8Array) {
        this.__srcKey = new TextDecoder().decode(parts[0]);
      }
    }
  });
  vi.stubGlobal('AudioBuffer', class {
    sampleRate: number;
    length: number;
    numberOfChannels: number;
    data: Float32Array[];
    constructor(o: { sampleRate: number; length: number; numberOfChannels: number }) {
      this.sampleRate = o.sampleRate;
      this.length = o.length;
      this.numberOfChannels = o.numberOfChannels;
      this.data = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
    }
    getChannelData(i: number) { return this.data[i]; }
  });
  vi.stubGlobal('OffscreenCanvas', class {
    width: number;
    height: number;
    buffer: Uint8ClampedArray;
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
      this.buffer = new Uint8ClampedArray(Math.max(1, w * h * 4));
    }
    addEventListener() {}
    removeEventListener() {}
    getContext() {
      const buffer = this.buffer;
      return {
        __buffer: buffer,
        globalAlpha: 1,
        fillStyle: 'black',
        fillRect() { buffer.fill(0); },
        getImageData(_x: number, _y: number, w: number, h: number) {
          return { data: new Uint8ClampedArray(buffer.subarray(0, w * h * 4)), width: w, height: h };
        },
      };
    }
  });
  for (const name of ['VideoEncoder', 'AudioEncoder', 'VideoDecoder', 'AudioDecoder']) {
    vi.stubGlobal(name, class {});
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(new TextEncoder().encode(url))));
}

function vid(mediaId: string, segments?: RuntimeMediaRef[]): RuntimeMediaRef {
  return {
    provider: 'GOOGLE_FLOW',
    type: 'VIDEO',
    mediaId,
    projectId: 'proj-1',
    previewUrl: `https://cdn.test/${mediaId}.mp4`,
    ...(segments ? { segments } : {}),
  };
}

beforeEach(() => {
  mockClips.bySource.clear();
  mockClips.encodedFrames = [];
  mockClips.disposedInputs = 0;
  stubBrowserMedia();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('expandStitchLineage provenance tracking', () => {
  it('marks only Extend segment boundaries, never user-wired multi-clip boundaries', () => {
    expect(expandStitchLineage([vid('a'), vid('b')])).toEqual({
      videos: [vid('a'), vid('b')],
      extendContinuationIndices: [],
    });

    const single = expandStitchLineage([vid('ext-1', [vid('src-1'), vid('ext-1')])]);
    expect(single.videos.map((v) => v.mediaId)).toEqual(['src-1', 'ext-1']);
    expect(single.extendContinuationIndices).toEqual([1]);

    const chained = expandStitchLineage([vid('ext-2', [vid('src-1'), vid('ext-1'), vid('ext-2')])]);
    expect(chained.videos.map((v) => v.mediaId)).toEqual(['src-1', 'ext-1', 'ext-2']);
    expect(chained.extendContinuationIndices).toEqual([1, 2]);

    const mixed = expandStitchLineage([vid('intro'), vid('ext-1', [vid('src-1'), vid('ext-1')]), vid('outro')]);
    expect(mixed.videos.map((v) => v.mediaId)).toEqual(['intro', 'src-1', 'ext-1', 'outro']);
    expect(mixed.extendContinuationIndices).toEqual([2]);

    const twoIndependent = expandStitchLineage([
      vid('a1', [vid('a0'), vid('a1')]),
      vid('b1', [vid('b0'), vid('b1')]),
    ]);
    expect(twoIndependent.videos.map((v) => v.mediaId)).toEqual(['a0', 'a1', 'b0', 'b1']);
    expect(twoIndependent.extendContinuationIndices).toEqual([1, 3]);

    // User wired both source AND extend output into Stitch: dedup preserves lineage edge.
    const bothWired = expandStitchLineage([vid('src-1'), vid('ext-1', [vid('src-1'), vid('ext-1')])]);
    expect(bothWired.videos.map((v) => v.mediaId)).toEqual(['src-1', 'ext-1']);
    expect(bothWired.extendContinuationIndices).toEqual([1]);
  });
});

describe('frame similarity prefix verifier thresholds', () => {
  it('accepts re-encoded matching frames and rejects distinct or blank frames', () => {
    const matched = [1, 2, 3].map((seed) => compareSampleFrames(patternedFrame(seed, 0), patternedFrame(seed, 2)));
    expect(isPrefixMatch(matched)).toBe(true);

    const different = [1, 2, 3].map((seed) => compareSampleFrames(patternedFrame(seed), patternedFrame(seed + 10)));
    expect(isPrefixMatch(different)).toBe(false);

    // Solid black/blank frames must never pass as a visual match.
    const blank = [0, 0, 0].map(() => compareSampleFrames(solidFrame(0), solidFrame(0)));
    expect(isPrefixMatch(blank)).toBe(false);
  });
});

describe('OfflineStitchEngine merged Extend deduplication', () => {
  const scene1Frame = (t: number) => patternedFrame(Math.floor(t) + 1, 0);
  const mergedExtendFrame = (t: number) => t < 8 ? patternedFrame(Math.floor(t) + 1, 2) : patternedFrame(100 + Math.floor(t), 0);
  const standaloneContinuationFrame = (t: number) => patternedFrame(200 + Math.floor(t), 0);

  it('prunes the redundant 8s source when Flow Extend returned an already-merged 12s MP4 (no 20s duplicate)', async () => {
    mockClips.bySource.set('https://cdn.test/src.mp4', { duration: 8, frameAt: scene1Frame });
    mockClips.bySource.set('https://cdn.test/ext.mp4', { duration: 12, frameAt: mergedExtendFrame });
    const prunedSink: number[] = [];

    const artifact = await renderOfflineStitch(
      ['https://cdn.test/src.mp4', 'https://cdn.test/ext.mp4'],
      {
        fps: 24,
        transition: 'cut',
        expectedDurationSeconds: '12',
        [EXTEND_LINEAGE_CONFIG_KEY]: [1],
        [EXTEND_PRUNED_INDICES_KEY]: prunedSink,
      },
    );

    expect(artifact.duration).toBe(12);
    expect(prunedSink).toEqual([0]);
    expect(mockClips.encodedFrames).toHaveLength(12 * 24);
    expect(mockClips.disposedInputs).toBe(2);
  });

  it('still fails closed with INVALID_INPUT when a 12s merged Extend cannot meet explicit expectedDurationSeconds=16', async () => {
    mockClips.bySource.set('https://cdn.test/src.mp4', { duration: 8, frameAt: scene1Frame });
    mockClips.bySource.set('https://cdn.test/ext.mp4', { duration: 12, frameAt: mergedExtendFrame });

    await expect(renderOfflineStitch(
      ['https://cdn.test/src.mp4', 'https://cdn.test/ext.mp4'],
      {
        fps: 24,
        transition: 'cut',
        expectedDurationSeconds: '16',
        [EXTEND_LINEAGE_CONFIG_KEY]: [1],
      },
    )).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('never drops parent on genuine truncation (5s child vs 8s parent) and fails closed on expectedDurationSeconds', async () => {
    mockClips.bySource.set('https://cdn.test/src.mp4', { duration: 8, frameAt: scene1Frame });
    mockClips.bySource.set('https://cdn.test/trunc.mp4', { duration: 5, frameAt: (t) => patternedFrame(Math.floor(t) + 1, 2) });

    await expect(renderOfflineStitch(
      ['https://cdn.test/src.mp4', 'https://cdn.test/trunc.mp4'],
      {
        fps: 24,
        transition: 'cut',
        expectedDurationSeconds: '16',
        [EXTEND_LINEAGE_CONFIG_KEY]: [1],
      },
    )).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('keeps BOTH clips for a standalone 8s+8s Extend continuation (legacy Veo Lite behavior)', async () => {
    mockClips.bySource.set('https://cdn.test/src.mp4', { duration: 8, frameAt: scene1Frame });
    mockClips.bySource.set('https://cdn.test/ext-tail.mp4', { duration: 8, frameAt: standaloneContinuationFrame });

    const artifact = await renderOfflineStitch(
      ['https://cdn.test/src.mp4', 'https://cdn.test/ext-tail.mp4'],
      {
        fps: 24,
        transition: 'cut',
        expectedDurationSeconds: '16',
        [EXTEND_LINEAGE_CONFIG_KEY]: [1],
      },
    );

    expect(artifact.duration).toBe(16);
    expect(mockClips.encodedFrames).toHaveLength(16 * 24);
  });

  it('keeps BOTH clips when child is longer (4s -> 8s) but visually a standalone continuation (not merged)', async () => {
    mockClips.bySource.set('https://cdn.test/src4.mp4', { duration: 4, frameAt: scene1Frame });
    mockClips.bySource.set('https://cdn.test/ext8.mp4', { duration: 8, frameAt: standaloneContinuationFrame });

    const artifact = await renderOfflineStitch(
      ['https://cdn.test/src4.mp4', 'https://cdn.test/ext8.mp4'],
      {
        fps: 24,
        transition: 'cut',
        expectedDurationSeconds: '12',
        [EXTEND_LINEAGE_CONFIG_KEY]: [1],
      },
    );

    expect(artifact.duration).toBe(12);
  });

  it('never prunes explicitly user-wired clips (no extendContinuationIndices) even if prefixes match', async () => {
    mockClips.bySource.set('https://cdn.test/src.mp4', { duration: 8, frameAt: scene1Frame });
    mockClips.bySource.set('https://cdn.test/ext.mp4', { duration: 12, frameAt: mergedExtendFrame });

    const artifact = await renderOfflineStitch(
      ['https://cdn.test/src.mp4', 'https://cdn.test/ext.mp4'],
      { fps: 24, transition: 'cut' },
    );

    expect(artifact.duration).toBe(20);
  });

  it('handles chained 2x merged Extend (8s -> 12s -> 16s) and mixed [intro, src, merged, outro]', async () => {
    mockClips.bySource.set('https://cdn.test/intro.mp4', { duration: 4, frameAt: (t) => patternedFrame(300 + Math.floor(t)) });
    mockClips.bySource.set('https://cdn.test/src.mp4', { duration: 8, frameAt: scene1Frame });
    mockClips.bySource.set('https://cdn.test/ext1.mp4', { duration: 12, frameAt: mergedExtendFrame });
    mockClips.bySource.set('https://cdn.test/ext2.mp4', {
      duration: 16,
      frameAt: (t) => t < 12 ? mergedExtendFrame(t) : patternedFrame(400 + Math.floor(t)),
    });
    mockClips.bySource.set('https://cdn.test/outro.mp4', { duration: 4, frameAt: (t) => patternedFrame(500 + Math.floor(t)) });

    const chained = await renderOfflineStitch(
      ['https://cdn.test/src.mp4', 'https://cdn.test/ext1.mp4', 'https://cdn.test/ext2.mp4'],
      { fps: 24, transition: 'cut', expectedDurationSeconds: '16', [EXTEND_LINEAGE_CONFIG_KEY]: [1, 2] },
    );
    expect(chained.duration).toBe(16);

    const mixed = await renderOfflineStitch(
      ['https://cdn.test/intro.mp4', 'https://cdn.test/src.mp4', 'https://cdn.test/ext1.mp4', 'https://cdn.test/outro.mp4'],
      { fps: 24, transition: 'cut', expectedDurationSeconds: '20', [EXTEND_LINEAGE_CONFIG_KEY]: [2] },
    );
    expect(mixed.duration).toBe(20);
  });
});

describe('VideoConcatExecutor wires Extend lineage indices and protects native fallback', () => {
  it('passes extendContinuationIndices to stitchInBrowser only for Extend lineage inputs', async () => {
    const configs: Array<Record<string, unknown>> = [];
    vi.spyOn(browserEngine, 'stitchInBrowser').mockImplementation(async (_srcs, cfg) => {
      configs.push(cfg);
      return { blob: new Blob(['x'], { type: 'video/mp4' }), duration: 12, width: 1280, height: 720 };
    });
    vi.spyOn(artifactStore, 'saveStitchArtifact').mockResolvedValue('stitch-idb:ok');
    vi.spyOn(artifactStore, 'stitchArtifactUrl').mockResolvedValue('blob:ok');

    const exec = new VideoConcatExecutor();
    const projectCtx = { activeProject: { projectId: 'proj-1' } } as unknown as Parameters<VideoConcatExecutor['execute']>[0]['context'];
    await exec.execute({
      runId: 'r',
      nodeId: 'dlg-stitch',
      context: projectCtx,
      inputs: { videos: [mediaValue(vid('ext-1', [vid('src-1'), vid('ext-1')]))] },
      config: { transition: 'cut', fps: '24', expectedClipCount: '1', expectedDurationSeconds: '12' },
    });
    expect(configs[0][EXTEND_LINEAGE_CONFIG_KEY]).toEqual([1]);

    // Plain multi-clip stitch does not attach internal extend keys.
    const plainCfg = { transition: 'cut', fps: '24' };
    await exec.execute({
      runId: 'r',
      nodeId: 'plain-stitch',
      context: projectCtx,
      inputs: { videos: [mediaValue(vid('a')), mediaValue(vid('b'))] },
      config: plainCfg,
    });
    expect(configs[1]).toBe(plainCfg);
  });

  it('refuses multi-clip native fallback when Extend dedup pruned the lineage down to 1 clip', async () => {
    const nativeConcat = vi.fn();
    const mp4DataUrl = 'data:video/mp4;base64,AAAAIGZ0eXA=';
    const captureStitchVideo = vi.fn(async (mediaId: string, projectId: string) => ({
      mediaId,
      projectId,
      mimeType: 'video/mp4',
      dataUrl: `${mp4DataUrl}${mediaId === 'src-1' ? 'AA==' : 'BB=='}`,
    }));
    const exec = new VideoConcatExecutor({
      adapter: { captureStitchVideo } as unknown as NonNullable<ConstructorParameters<typeof VideoConcatExecutor>[0]>['adapter'],
      nativeBridge: { executeConcat: nativeConcat },
      browserStitch: async (_srcs, cfg) => {
        const sink = cfg[EXTEND_PRUNED_INDICES_KEY];
        if (Array.isArray(sink)) sink.push(0);
        throw new RuntimeError('MEDIA_FAILED', 'Simulated encode failure after dedup');
      },
    });
    const projectCtx = { activeProject: { projectId: 'proj-1' } } as unknown as Parameters<VideoConcatExecutor['execute']>[0]['context'];

    await expect(exec.execute({
      runId: 'r',
      nodeId: 'dlg-stitch',
      context: projectCtx,
      inputs: { videos: [mediaValue(vid('ext-1', [vid('src-1'), vid('ext-1')]))] },
      config: { transition: 'cut', fps: '24' },
    })).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(nativeConcat).not.toHaveBeenCalled();
  });
});
