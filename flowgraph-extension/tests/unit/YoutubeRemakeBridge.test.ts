import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchYoutubeShotBreakdown,
  shotBreakdownToContentParts,
  type YoutubeShotBreakdown,
} from '../../src/agent/youtube/YoutubeRemakeBridge';

interface FakePort {
  postMessage: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  onMessage: { addListener: (cb: (msg: unknown) => void) => void };
  onDisconnect: { addListener: (cb: () => void) => void };
  emitMessage: (msg: unknown) => void;
  emitDisconnect: () => void;
}

function createFakePort(): FakePort {
  const msgListeners: Array<(msg: unknown) => void> = [];
  const discListeners: Array<() => void> = [];
  return {
    postMessage: vi.fn(),
    disconnect: vi.fn(),
    onMessage: {
      addListener: (cb) => { msgListeners.push(cb); },
    },
    onDisconnect: {
      addListener: (cb) => { discListeners.push(cb); },
    },
    emitMessage: (msg) => {
      for (const cb of [...msgListeners]) cb(msg);
    },
    emitDisconnect: () => {
      for (const cb of [...discListeners]) cb();
    },
  };
}

describe('YoutubeRemakeBridge', () => {
  let originalChrome: unknown;

  beforeEach(() => {
    originalChrome = (globalThis as { chrome?: unknown }).chrome;
  });

  afterEach(() => {
    if (originalChrome === undefined) {
      delete (globalThis as { chrome?: unknown }).chrome;
    } else {
      (globalThis as { chrome?: unknown }).chrome = originalChrome;
    }
    vi.restoreAllMocks();
  });

  it('parses a valid meta + 2 shots + done stream and prefixes keyframe data URLs', async () => {
    const port = createFakePort();
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { connectNative: vi.fn(() => port) },
    };

    const promise = fetchYoutubeShotBreakdown('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    expect(port.postMessage).toHaveBeenCalledWith({
      op: 'analyze',
      url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      maxShots: 24,
    });

    port.emitMessage({
      op: 'meta',
      videoId: 'jNQXAC9IVRw',
      title: 'Me at the zoo',
      duration: 10.5,
      width: 640,
      height: 480,
      fps: 30,
      shotCount: 2,
    });
    port.emitMessage({
      op: 'shot',
      index: 0,
      start: 0,
      end: 5.2,
      duration: 5.2,
      transcript: 'All right, so here we are',
      keyframe: 'AAAA',
    });
    port.emitMessage({
      op: 'shot',
      index: 1,
      start: 5.2,
      end: 10.5,
      duration: 5.3,
      transcript: 'in front of the elephants',
      keyframe: 'BBBB',
    });
    port.emitMessage({ op: 'done' });

    const result = await promise;
    expect(result.videoId).toBe('jNQXAC9IVRw');
    expect(result.shots).toHaveLength(2);
    expect(result.shots[0].keyframeDataUrl).toBe('data:image/jpeg;base64,AAAA');
    expect(result.shots[1].keyframeDataUrl).toBe('data:image/jpeg;base64,BBBB');
  });

  it('rejects with DURATION_LIMIT when host reports an error', async () => {
    const port = createFakePort();
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { connectNative: vi.fn(() => port) },
    };

    const promise = fetchYoutubeShotBreakdown('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    port.emitMessage({ op: 'error', code: 'DURATION_LIMIT', message: 'Too long' });

    await expect(promise).rejects.toThrow(/DURATION_LIMIT/);
  });

  it('rejects when shot.index skips an index', async () => {
    const port = createFakePort();
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { connectNative: vi.fn(() => port) },
    };

    const promise = fetchYoutubeShotBreakdown('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    port.emitMessage({
      op: 'meta',
      videoId: 'jNQXAC9IVRw',
      title: 'Test',
      duration: 12,
      width: 1280,
      height: 720,
      fps: 30,
      shotCount: 2,
    });
    port.emitMessage({
      op: 'shot',
      index: 0,
      start: 0,
      end: 6,
      duration: 6,
      transcript: '',
      keyframe: 'AAAA',
    });
    port.emitMessage({
      op: 'shot',
      index: 2,
      start: 6,
      end: 12,
      duration: 6,
      transcript: '',
      keyframe: 'BBBB',
    });

    await expect(promise).rejects.toThrow(/PROTOCOL/);
  });

  it('rejects with UNAVAILABLE if native port disconnects before done', async () => {
    const port = createFakePort();
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { connectNative: vi.fn(() => port) },
    };

    const promise = fetchYoutubeShotBreakdown('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    port.emitDisconnect();

    await expect(promise).rejects.toThrow(/UNAVAILABLE/);
  });

  it('rejects with UNAVAILABLE when chrome.runtime.connectNative is missing', async () => {
    (globalThis as { chrome?: unknown }).chrome = { runtime: {} };

    await expect(
      fetchYoutubeShotBreakdown('https://www.youtube.com/watch?v=jNQXAC9IVRw'),
    ).rejects.toThrow(/UNAVAILABLE/);
  });

  it('rejects with CANCELLED and disconnects when AbortSignal fires', async () => {
    const port = createFakePort();
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { connectNative: vi.fn(() => port) },
    };
    const ac = new AbortController();

    const promise = fetchYoutubeShotBreakdown('https://www.youtube.com/watch?v=jNQXAC9IVRw', ac.signal);
    ac.abort();

    await expect(promise).rejects.toThrow(/CANCELLED/);
    expect(port.disconnect).toHaveBeenCalledTimes(1);
  });

  it('formats 20 shots into 20 Shot lines and caps image_url parts at 16', () => {
    const breakdown: YoutubeShotBreakdown = {
      videoId: 'jNQXAC9IVRw',
      title: 'Twenty shots demo',
      duration: 100,
      width: 1280,
      height: 720,
      fps: 30,
      shots: Array.from({ length: 20 }, (_, i) => ({
        index: i,
        start: i * 5,
        end: (i + 1) * 5,
        duration: 5,
        transcript: `Line ${i + 1}`,
        keyframeDataUrl: `data:image/jpeg;base64,SHOT${i + 1}`,
      })),
    };

    const parts = shotBreakdownToContentParts(breakdown, 16);
    const imageParts = parts.filter((p) => p.type === 'image_url');
    expect(imageParts).toHaveLength(16);

    const firstText = parts[0];
    expect(firstText.type).toBe('text');
    if (firstText.type === 'text') {
      const shotLines = firstText.text.split('\n').filter((line) => /^Shot \d+:/.test(line));
      expect(shotLines).toHaveLength(20);
    }
  });
});
