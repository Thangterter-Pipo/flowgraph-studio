import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RealGoogleFlowAdapter, type BridgeTransport } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import type { BridgeResponse } from '../../src/shared/bridge';
import {
  readCachedProviderVideoDataUrl,
  resetProviderMediaCacheForTests,
  saveCachedProviderVideoDataUrl,
} from '../../src/runtime/assets/ProviderMediaCache';

function makeFakeMp4DataUrl(seedByte: number, size = 2048): string {
  const bytes = new Uint8Array(size);
  bytes[0] = 0x00;
  bytes[1] = 0x00;
  bytes[2] = 0x00;
  bytes[3] = 0x18;
  bytes[4] = 0x66; // f
  bytes[5] = 0x74; // t
  bytes[6] = 0x79; // y
  bytes[7] = 0x70; // p
  bytes[8] = seedByte & 0xff;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return 'data:video/mp4;base64,' + btoa(binary);
}

function installFakeIndexedDb() {
  const store = new Map<string, unknown>();
  const makeRequest = <T>(getter: () => T) => {
    const req: Record<string, unknown> = {};
    queueMicrotask(() => {
      req.result = getter();
      if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
    });
    return req;
  };
  const fakeDb = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({ createIndex: () => undefined }),
    transaction: (_name: string, _mode: string) => {
      const tx: Record<string, unknown> = {
        objectStore: () => ({
          get: (key: string) => makeRequest(() => store.get(key)),
          put: (value: { key: string }) => {
            store.set(value.key, value);
            queueMicrotask(() => {
              if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
            });
            return {};
          },
          count: () => makeRequest(() => store.size),
          index: () => ({ openCursor: () => makeRequest(() => null) }),
        }),
      };
      return tx;
    },
  };
  vi.stubGlobal('indexedDB', {
    open: () => makeRequest(() => fakeDb),
  });
  return store;
}

describe('Stitch internal capture cache & anti-re-download invariants', () => {
  beforeEach(() => {
    resetProviderMediaCacheForTests();
    installFakeIndexedDb();
  });

  afterEach(() => {
    resetProviderMediaCacheForTests();
    vi.unstubAllGlobals();
  });

  it('round-trips valid MP4 ftyp payloads scoped strictly by (projectId, mediaId)', async () => {
    const mp4 = makeFakeMp4DataUrl(0x41);
    await saveCachedProviderVideoDataUrl('proj-a', 'vid-1', mp4);

    expect(await readCachedProviderVideoDataUrl('proj-a', 'vid-1')).toBe(mp4);
    expect(await readCachedProviderVideoDataUrl('proj-b', 'vid-1')).toBeNull();
    expect(await readCachedProviderVideoDataUrl('proj-a', 'vid-2')).toBeNull();
  });

  it('rejects non-MP4 or undersized payloads from the video cache', async () => {
    const notMp4 = 'data:video/mp4;base64,' + btoa('x'.repeat(2048));
    await saveCachedProviderVideoDataUrl('proj-a', 'bad-1', notMp4);
    expect(await readCachedProviderVideoDataUrl('proj-a', 'bad-1')).toBeNull();

    const tooSmall = makeFakeMp4DataUrl(0x42, 32);
    await saveCachedProviderVideoDataUrl('proj-a', 'bad-2', tooSmall);
    expect(await readCachedProviderVideoDataUrl('proj-a', 'bad-2')).toBeNull();
  });

  it('RealGoogleFlowAdapter.captureStitchVideo serves repeat runs from cache without re-invoking Flow download', async () => {
    const mp4 = makeFakeMp4DataUrl(0x7a);
    const requestMock = vi.fn(async () => ({
      requestId: 'req-1',
      ok: true as const,
      data: { mediaId: 'vid-1', projectId: 'proj-a', mimeType: 'video/mp4', dataUrl: mp4 },
    }));
    const transport: BridgeTransport = {
      request: <T,>() => requestMock() as Promise<BridgeResponse<T>>,
    };
    const adapter = new RealGoogleFlowAdapter(transport);

    const first = await adapter.captureStitchVideo('vid-1', 'proj-a');
    expect(first.dataUrl).toBe(mp4);
    expect(requestMock).toHaveBeenCalledTimes(1);

    // Wait one microtask tick for async IDB save to complete
    await new Promise((resolve) => setTimeout(resolve, 20));

    const second = await adapter.captureStitchVideo('vid-1', 'proj-a');
    expect(second).toEqual({ mediaId: 'vid-1', projectId: 'proj-a', mimeType: 'video/mp4', dataUrl: mp4 });
    expect(requestMock).toHaveBeenCalledTimes(1);
  });

  it('never caches a capture response whose mediaId or projectId mismatches the request', async () => {
    const mp4 = makeFakeMp4DataUrl(0x55);
    const requestMock = vi.fn(async () => ({
      requestId: 'req-2',
      ok: true as const,
      data: { mediaId: 'other-vid', projectId: 'proj-a', mimeType: 'video/mp4', dataUrl: mp4 },
    }));
    const transport: BridgeTransport = {
      request: <T,>() => requestMock() as Promise<BridgeResponse<T>>,
    };
    const adapter = new RealGoogleFlowAdapter(transport);

    await adapter.captureStitchVideo('vid-1', 'proj-a');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(await readCachedProviderVideoDataUrl('proj-a', 'vid-1')).toBeNull();
    expect(await readCachedProviderVideoDataUrl('proj-a', 'other-vid')).toBeNull();
  });
});
