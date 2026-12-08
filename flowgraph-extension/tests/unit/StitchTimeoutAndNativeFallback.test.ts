// Regression for #125/#126 (`tpl-professional-cooking-shorts-ga-xao-sa-ot-10shot`,
// `cook-ga-xao-sa-ot-10shot-edit`, diagnostic `fg-media-failed-rbv2tsx8`):
// 10-clip / 70s smart-trimmed + 200ms audio crossfade + LUFS loudness stitch
// exceeded the old hardcoded 180s Browser Stitch deadline, fell back to the
// stream-copy NativeStitchBridge (which does not support trims/crossfades/LUFS),
// and failed at NativeStitchBridge.ts:48 ("Native Stitch rejected input or failed validation.").
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  VideoConcatExecutor,
  computeBrowserStitchTimeoutMs,
} from '../../src/runtime/executors/VideoConcatExecutor';
import {
  NativeStitchBridge,
  nativeCompatible,
} from '../../src/runtime/stitch/NativeStitchBridge';
import { mediaValue, type RuntimeMediaRef } from '../../src/runtime/RuntimeValue';
import { RuntimeError } from '../../src/runtime/RuntimeError';
import * as artifactStore from '../../src/runtime/stitch/StitchArtifactStore';

const GA_XAO_CONFIG: Record<string, unknown> = {
  transition: 'cut',
  fps: '24',
  audioCrossfadeSeconds: '0.2',
  normalizeAudioLoudness: 'true',
  clipDurationsSeconds: JSON.stringify([6, 6, 8, 6, 8, 8, 8, 6, 8, 6]),
  expectedClipCount: '10',
  expectedDurationSeconds: '70',
  outputName: 'ga-xao-sa-ot-10shot-roughcut.webm',
};

function mockVideo(index: number): RuntimeMediaRef {
  return {
    provider: 'GOOGLE_FLOW',
    type: 'VIDEO',
    mediaId: `clip-${index + 1}`,
    projectId: 'proj-cook',
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('computeBrowserStitchTimeoutMs dynamic scaling (#126)', () => {
  it('preserves the 180s floor for short 2-clip stitches', () => {
    expect(computeBrowserStitchTimeoutMs(2, { expectedDurationSeconds: '16' })).toBe(180_000);
    expect(computeBrowserStitchTimeoutMs(2, {})).toBe(180_000);
  });

  it('scales above 180s for 10-clip 70s cooking shorts with LUFS + audio crossfade, within the 600s cap', () => {
    const ms = computeBrowserStitchTimeoutMs(10, GA_XAO_CONFIG);
    // 60s base + 70*4.5s (315s) + 10*12s (120s) + 60s audio mastering = 555s
    expect(ms).toBe(555_000);
    expect(ms).toBeGreaterThan(360_000);
    expect(ms).toBeLessThanOrEqual(600_000);
  });

  it('derives duration from clipDurationsSeconds when expectedDurationSeconds is absent and caps huge timelines at 600s', () => {
    const fromDurations = computeBrowserStitchTimeoutMs(9, {
      clipDurationsSeconds: JSON.stringify(Array(9).fill(8)),
    });
    // 60 + 72*4.5 (324) + 9*12 (108) = 492s
    expect(fromDurations).toBe(492_000);

    const capped = computeBrowserStitchTimeoutMs(24, {
      expectedDurationSeconds: '180',
      normalizeAudioLoudness: 'true',
    });
    expect(capped).toBe(600_000);
  });

  it('honors explicit browserStitchTimeoutMs overrides with safe [1s, 900s] clamping', () => {
    expect(computeBrowserStitchTimeoutMs(10, { ...GA_XAO_CONFIG, browserStitchTimeoutMs: 2500 })).toBe(2500);
    expect(computeBrowserStitchTimeoutMs(10, { browserStitchTimeoutMs: 100 })).toBe(1_000);
    expect(computeBrowserStitchTimeoutMs(10, { browserStitchTimeoutMs: 9_999_999 })).toBe(900_000);
  });
});

describe('nativeCompatible and NativeStitchBridge validation (#126)', () => {
  it('accepts plain cut-only MP4 stitches and rejects trims, audio crossfades, and LUFS normalization', () => {
    expect(nativeCompatible({ transition: 'cut', fps: '24' })).toBe(true);
    expect(nativeCompatible({ transition: 'cut', fps: '60' })).toBe(false);
    expect(nativeCompatible({ transition: 'cut', fps: 24, outputFormat: 'mp4', audioCrossfadeSeconds: '0', normalizeAudioLoudness: 'false' })).toBe(true);
    expect(nativeCompatible({ transition: 'cut', fps: '24', audioCrossfadeSeconds: '0ms' })).toBe(true);

    expect(nativeCompatible(GA_XAO_CONFIG)).toBe(false);
    expect(nativeCompatible({ transition: 'cut', fps: '24', clipDurationsSeconds: '[6,6]' })).toBe(false);
    expect(nativeCompatible({ transition: 'cut', fps: '24', audioCrossfadeSeconds: '0.2' })).toBe(false);
    expect(nativeCompatible({ transition: 'cut', fps: '24', audioCrossfadeSeconds: '200ms' })).toBe(false);
    expect(nativeCompatible({ transition: 'cut', fps: '24', normalizeAudioLoudness: 'true' })).toBe(false);
    expect(nativeCompatible({ transition: 'crossfade', fps: '24' })).toBe(false);
    expect(nativeCompatible({ transition: 'cut', fps: '24', outputFormat: 'webm' })).toBe(false);
  });

  it('normalizes expectedDurationSeconds in start message and surfaces safe host error code', async () => {
    const sent: Array<Record<string, unknown>> = [];
    let onMessage: ((msg: Record<string, unknown>) => void) | undefined;
    const port = {
      postMessage: vi.fn((msg: Record<string, unknown>) => {
        sent.push(msg);
        if (msg.op === 'start') {
          queueMicrotask(() => onMessage?.({ op: 'error', code: 'NATIVE_STITCH_FAILED' }));
        }
      }),
      disconnect: vi.fn(),
      onMessage: { addListener: (fn: (msg: Record<string, unknown>) => void) => { onMessage = fn; } },
      onDisconnect: { addListener: vi.fn() },
    };
    vi.stubGlobal('chrome', { runtime: { connectNative: vi.fn(() => port) } });

    const bridge = new NativeStitchBridge();
    const clips = [
      { mediaId: 'c1', source: 'data:video/mp4;base64,AAAA' },
      { mediaId: 'c2', source: 'data:video/mp4;base64,BBBB' },
    ];
    await expect(bridge.executeConcat(clips, { transition: 'cut', fps: '24', expectedDurationSeconds: '16' }))
      .rejects.toThrow(/Native Stitch rejected input or failed validation \(NATIVE_STITCH_FAILED\)\./);

    expect(sent[0]).toEqual({
      op: 'start',
      count: 2,
      fps: 24,
      clipDurationsSeconds: null,
      expectedDurationSeconds: 16,
    });
  });
});

describe('VideoConcatExecutor dynamic timeout, abort responsiveness, and safe native fallback', () => {
  const mp4For = (id: string) => `data:video/mp4;base64,${Buffer.from(id).toString('base64')}`;

  it('allows a 10-clip 70s cooking stitch to finish past the old 180s cutoff without timing out', async () => {
    vi.useFakeTimers();
    const nativeConcat = vi.fn();
    vi.spyOn(artifactStore, 'saveStitchArtifact').mockResolvedValue('stitch-idb:ga-xao');
    vi.spyOn(artifactStore, 'stitchArtifactUrl').mockResolvedValue('blob:ga-xao');
    const captureStitchVideo = vi.fn(async (mediaId: string, projectId: string) => ({
      mediaId,
      projectId,
      mimeType: 'video/mp4',
      dataUrl: mp4For(mediaId),
    }));
    const exec = new VideoConcatExecutor({
      adapter: { captureStitchVideo } as unknown as NonNullable<ConstructorParameters<typeof VideoConcatExecutor>[0]>['adapter'],
      nativeBridge: { executeConcat: nativeConcat },
      browserStitch: async (_srcs, _cfg, signal) => new Promise((resolve, reject) => {
        const t = setTimeout(() => resolve({
          blob: new Blob(['ok'], { type: 'video/mp4' }),
          duration: 70,
          width: 720,
          height: 1280,
        }), 240_000);
        signal?.addEventListener('abort', () => {
          clearTimeout(t);
          reject(new RuntimeError('CANCELLED', 'Stitch was cancelled.'));
        }, { once: true });
      }),
    });

    const pending = exec.execute({
      runId: 'r',
      nodeId: 'cook-ga-xao-sa-ot-10shot-edit',
      context: { activeProject: { projectId: 'proj-cook' } } as unknown as Parameters<VideoConcatExecutor['execute']>[0]['context'],
      inputs: { videos: Array.from({ length: 10 }, (_, i) => mediaValue(mockVideo(i))) },
      config: GA_XAO_CONFIG,
    });

    await vi.advanceTimersByTimeAsync(240_500);
    const out = await pending;
    expect((out.outputs.video.value as RuntimeMediaRef).mediaId).toBe('stitch-idb:ga-xao');
    expect(nativeConcat).not.toHaveBeenCalled();
  });

  it('cancels immediately on user abort even under a scaled 555s timeout', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const captureStitchVideo = vi.fn(async (mediaId: string, projectId: string) => ({
      mediaId,
      projectId,
      mimeType: 'video/mp4',
      dataUrl: mp4For(mediaId),
    }));
    let started!: () => void;
    const renderStarted = new Promise<void>((r) => { started = r; });
    const exec = new VideoConcatExecutor({
      adapter: { captureStitchVideo } as unknown as NonNullable<ConstructorParameters<typeof VideoConcatExecutor>[0]>['adapter'],
      browserStitch: async (_srcs, _cfg, signal) => new Promise((_resolve, reject) => {
        started();
        signal?.addEventListener('abort', () => reject(new RuntimeError('CANCELLED', 'Stitch was cancelled.')), { once: true });
      }),
    });

    const pending = exec.execute({
      runId: 'r',
      nodeId: 'cook-ga-xao-sa-ot-10shot-edit',
      context: { activeProject: { projectId: 'proj-cook' } } as unknown as Parameters<VideoConcatExecutor['execute']>[0]['context'],
      inputs: { videos: Array.from({ length: 10 }, (_, i) => mediaValue(mockVideo(i))) },
      config: GA_XAO_CONFIG,
    }, controller.signal);

    await renderStarted;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('surfaces TIMEOUT (not CANCELLED and never routes to stream-copy native host) when a trim/LUFS stitch exceeds its deadline', async () => {
    vi.useFakeTimers();
    const nativeConcat = vi.fn();
    const captureStitchVideo = vi.fn(async (mediaId: string, projectId: string) => ({
      mediaId,
      projectId,
      mimeType: 'video/mp4',
      dataUrl: mp4For(mediaId),
    }));
    const exec = new VideoConcatExecutor({
      adapter: { captureStitchVideo } as unknown as NonNullable<ConstructorParameters<typeof VideoConcatExecutor>[0]>['adapter'],
      nativeBridge: { executeConcat: nativeConcat },
      browserStitch: async (_srcs, _cfg, signal) => new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new RuntimeError('CANCELLED', 'Stitch was cancelled.')), { once: true });
      }),
    });

    const pending = exec.execute({
      runId: 'r',
      nodeId: 'cook-ga-xao-sa-ot-10shot-edit',
      context: { activeProject: { projectId: 'proj-cook' } } as unknown as Parameters<VideoConcatExecutor['execute']>[0]['context'],
      inputs: { videos: Array.from({ length: 10 }, (_, i) => mediaValue(mockVideo(i))) },
      config: { ...GA_XAO_CONFIG, browserStitchTimeoutMs: 2_000 },
    });
    const assertion = expect(pending).rejects.toMatchObject({ code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(2_100);
    await assertion;
    expect(nativeConcat).not.toHaveBeenCalled();
  });

  it('still falls back to NativeStitchBridge on timeout for plain cut-only MP4 configs', async () => {
    vi.useFakeTimers();
    vi.spyOn(artifactStore, 'saveStitchArtifact').mockResolvedValue('stitch-idb:native-ok');
    vi.spyOn(artifactStore, 'stitchArtifactUrl').mockResolvedValue('blob:native-ok');
    const nativeConcat = vi.fn(async () => ({
      blob: new Blob(['mp4'], { type: 'video/mp4' }),
      duration: 16,
      width: 1280,
      height: 720,
      sha256: 'abc',
      fps: 24,
      codec: 'h264',
      file_size_bytes: 3,
      file_path: 'out.mp4',
      resolution: '1280x720',
      executionMode: 'AUTO_FALLBACK_FFMPEG' as const,
    }));
    const captureStitchVideo = vi.fn(async (mediaId: string, projectId: string) => ({
      mediaId,
      projectId,
      mimeType: 'video/mp4',
      dataUrl: mp4For(mediaId),
    }));
    const exec = new VideoConcatExecutor({
      adapter: { captureStitchVideo } as unknown as NonNullable<ConstructorParameters<typeof VideoConcatExecutor>[0]>['adapter'],
      nativeBridge: { executeConcat: nativeConcat },
      browserStitch: async (_srcs, _cfg, signal) => new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new RuntimeError('CANCELLED', 'Stitch was cancelled.')), { once: true });
      }),
    });

    const pending = exec.execute({
      runId: 'r',
      nodeId: 'plain-cut',
      context: { activeProject: { projectId: 'proj-cook' } } as unknown as Parameters<VideoConcatExecutor['execute']>[0]['context'],
      inputs: { videos: [mediaValue(mockVideo(0)), mediaValue(mockVideo(1))] },
      config: { transition: 'cut', fps: '24', expectedDurationSeconds: '16', browserStitchTimeoutMs: 2_000 },
    });
    await vi.advanceTimersByTimeAsync(2_100);
    const out = await pending;
    expect(nativeConcat).toHaveBeenCalledOnce();
    expect((out.outputs.video.value as RuntimeMediaRef).mediaId).toBe('stitch-idb:native-ok');
  });
});
