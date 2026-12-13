import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanupImageUpscaleCaptureHook,
  cleanupStitchBlobCaptureHook,
  installImageUpscaleCaptureHook,
  installStitchBlobCaptureHook,
} from '../../src/background/flowMainWorldBlobCapture';

describe('MAIN-world capture lifetime', () => {
  const originalCreate = vi.fn(() => 'blob:https://flow.google.com/test');
  const originalRevoke = vi.fn();
  const originalClick = vi.fn();
  const Anchor = class { click = originalClick; };
  const pageUrl = { createObjectURL: originalCreate, revokeObjectURL: originalRevoke };
  const pageLocation = { pathname: '/project/p/edit/m' };
  const listeners = new Set<unknown>();
  const addEventListener = vi.fn((_event: string, listener: unknown) => { listeners.add(listener); });
  const removeEventListener = vi.fn((_event: string, listener: unknown) => { listeners.delete(listener); });
  const host: Record<string, unknown> = {};
  const restored = () => {
    expect(pageUrl.createObjectURL).toBe(originalCreate);
    expect(pageUrl.revokeObjectURL).toBe(originalRevoke);
    expect(Anchor.prototype.click).toBe(originalClick);
    expect(listeners.size).toBe(0);
    expect(host).not.toHaveProperty('__fgStitchCapture');
    expect(host).not.toHaveProperty('__fgGalleryStitchCapture');
    expect(host).not.toHaveProperty('__fgImageUpscaleCapture');
    expect(vi.getTimerCount()).toBe(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(host, { setTimeout, clearTimeout });
    pageLocation.pathname = '/project/p/edit/m';
    pageUrl.createObjectURL = originalCreate;
    pageUrl.revokeObjectURL = originalRevoke;
    Anchor.prototype.click = originalClick;
    listeners.clear();
    vi.stubGlobal('window', host);
    vi.stubGlobal('location', pageLocation);
    vi.stubGlobal('URL', pageUrl);
    vi.stubGlobal('HTMLAnchorElement', Anchor);
    vi.stubGlobal('document', { addEventListener, removeEventListener, querySelector: () => null });
    vi.stubGlobal('chrome', { scripting: {
      executeScript: vi.fn(async ({ func, args = [] }: {
        func: (...args: unknown[]) => unknown;
        args?: unknown[];
      }) => [{ result: await func(...args) }]),
    } });
  });

  afterEach(async () => {
    await cleanupStitchBlobCaptureHook(1, '__fgStitchCapture');
    await cleanupStitchBlobCaptureHook(1, '__fgGalleryStitchCapture');
    await cleanupImageUpscaleCaptureHook(1);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(['cleanup', 'failsafe'] as const)('restores stitch globals and listener through %s', async (method) => {
    expect(await installStitchBlobCaptureHook(1, '__fgStitchCapture', 'editor', 'm')).toBe(true);
    expect(pageUrl.createObjectURL).not.toBe(originalCreate);
    expect(pageUrl.revokeObjectURL).not.toBe(originalRevoke);
    expect(Anchor.prototype.click).not.toBe(originalClick);
    expect(listeners.size).toBe(1);
    const patchedCreate = pageUrl.createObjectURL;
    expect(await installStitchBlobCaptureHook(1, '__fgStitchCapture', 'editor', 'm')).toBe(false);
    expect(await installImageUpscaleCaptureHook(1, 'm', '/project/p')).toBe(false);
    pageLocation.pathname = '/project/p';
    expect(await installStitchBlobCaptureHook(1, '__fgGalleryStitchCapture', 'gallery', 'p')).toBe(false);
    expect(pageUrl.createObjectURL).toBe(patchedCreate);
    if (method === 'cleanup') {
      await cleanupStitchBlobCaptureHook(1, '__fgStitchCapture');
    } else {
      vi.advanceTimersByTime(179_999);
      expect(pageUrl.createObjectURL).toBe(patchedCreate);
      vi.advanceTimersByTime(1);
    }
    restored();
    await cleanupStitchBlobCaptureHook(1, '__fgStitchCapture');
    restored();
  });

  it.each(['cleanup', 'failsafe'] as const)('restores upscale globals through %s', async (method) => {
    expect(await installImageUpscaleCaptureHook(1, 'm', '/project/p')).toBe(true);
    expect(pageUrl.createObjectURL).not.toBe(originalCreate);
    expect(pageUrl.revokeObjectURL).toBe(originalRevoke);
    expect(Anchor.prototype.click).toBe(originalClick);
    expect(await installImageUpscaleCaptureHook(1, 'm', '/project/p')).toBe(false);
    expect(await installStitchBlobCaptureHook(1, '__fgStitchCapture', 'editor', 'm')).toBe(false);
    if (method === 'cleanup') await cleanupImageUpscaleCaptureHook(1);
    else vi.advanceTimersByTime(180_000);
    restored();
    await cleanupImageUpscaleCaptureHook(1);
    restored();
  });

  it('restores the gallery hook and allows a new independent capture', async () => {
    pageLocation.pathname = '/project/p';
    expect(await installStitchBlobCaptureHook(1, '__fgGalleryStitchCapture', 'gallery', 'p')).toBe(true);
    vi.advanceTimersByTime(180_000);
    restored();
    pageLocation.pathname = '/project/p/edit/m';
    expect(await installImageUpscaleCaptureHook(1, 'm', '/project/p')).toBe(true);
    await cleanupImageUpscaleCaptureHook(1);
    restored();
  });
});
