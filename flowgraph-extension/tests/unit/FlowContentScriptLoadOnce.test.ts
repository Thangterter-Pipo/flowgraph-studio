// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// E2E 2026-10-30: the service worker re-ran executeScript on the Flow tab ~306 times
// in one run. The content script had no load-once guard, so every injection stacked
// another onMessage handler + page watchers (GET_FX_SESSION fan-out, sync echo storm).
describe('Flow content script load-once guard', () => {
  afterEach(() => { vi.unstubAllGlobals(); delete (window as any).__flowgraphBridgeLoaded; });

  it('registers the bridge message handler exactly once per page', () => {
    const addListener = vi.fn();
    vi.stubGlobal('chrome', {
      runtime: { onMessage: { addListener }, sendMessage: vi.fn().mockResolvedValue(undefined), getURL: (p: string) => p, id: 'test' },
      storage: { local: { get: vi.fn().mockResolvedValue({}), set: vi.fn() } },
    });
    const src = readFileSync(resolve(__dirname, '../../public/content/flow-content-script.js'), 'utf8');
    const run = new Function(src);
    run();
    run();
    run();
    expect(addListener).toHaveBeenCalledTimes(1);
  });
  it('lets a fresh instance load when the previous one was orphaned by an extension reload', () => {
    const addListener = vi.fn();
    const chromeStub: any = {
      runtime: { onMessage: { addListener }, sendMessage: vi.fn().mockResolvedValue(undefined), getURL: (p: string) => p, id: 'test' },
      storage: { local: { get: vi.fn().mockResolvedValue({}), set: vi.fn() } },
    };
    vi.stubGlobal('chrome', chromeStub);
    const src = readFileSync(resolve(__dirname, '../../public/content/flow-content-script.js'), 'utf8');
    new Function(src)();
    chromeStub.runtime.id = undefined; // orphaned context: runtime id is gone
    new Function(src)();
    expect(addListener).toHaveBeenCalledTimes(2);
  });
});