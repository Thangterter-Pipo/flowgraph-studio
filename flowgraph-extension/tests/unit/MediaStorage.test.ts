import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteMediaBlob,
  getMediaBlob,
  resetMediaDbForTest,
  setMediaBlob,
} from '../../src/ui/studio/mediaStorage';

describe('mediaStorage IndexedDB caching & error propagation', () => {
  beforeEach(() => {
    resetMediaDbForTest();
  });

  afterEach(() => {
    resetMediaDbForTest();
    vi.restoreAllMocks();
  });

  it('caches the IndexedDB connection across set/get/delete calls and resolves on tx.oncomplete', async () => {
    const openSpy = vi.spyOn(indexedDB, 'open');

    await setMediaBlob('media-1', 'data:image/png;base64,AAA');
    expect(await getMediaBlob('media-1')).toBe('data:image/png;base64,AAA');

    await setMediaBlob('media-2', 'data:image/png;base64,BBB');
    expect(await getMediaBlob('media-2')).toBe('data:image/png;base64,BBB');

    await deleteMediaBlob('media-1');
    expect(await getMediaBlob('media-1')).toBeNull();
    expect(openSpy).toHaveBeenCalledTimes(1);
  });

  it('propagates QuotaExceededError / transaction abort errors instead of swallowing them', async () => {
    await setMediaBlob('warmup', 'data:text/plain;base64,QQ==');

    const fakeTx = {
      objectStore: () => ({
        put: () => {
          const req: Record<string, unknown> = {};
          queueMicrotask(() => {
            if (typeof fakeTx.onabort === 'function') fakeTx.onabort();
          });
          return req;
        },
      }),
      error: new DOMException('Quota exceeded', 'QuotaExceededError'),
      oncomplete: null as null | (() => void),
      onerror: null as null | (() => void),
      onabort: null as null | (() => void),
    };

    const txSpy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockReturnValue(fakeTx as unknown as IDBTransaction);
    await expect(setMediaBlob('too-big', 'data:image/png;base64,HUGE')).rejects.toThrow(/Quota exceeded/);
    txSpy.mockRestore();
  });
});
