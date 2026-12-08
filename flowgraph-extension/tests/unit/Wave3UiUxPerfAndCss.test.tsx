// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import React, { type ComponentProps } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  clearCachedProviderMediaUrls,
  getCachedProviderMediaUrlCount,
  readCachedProviderMediaUrl,
  resetProviderMediaCacheForTests,
  revokeCachedProviderMediaUrl,
  saveCachedProviderMedia,
  setProviderMediaMemLimitForTests,
} from '../../src/runtime/assets/ProviderMediaCache';
import {
  claimVideoPlayback,
  getActivePlayingVideo,
  registerVideoElement,
  releaseVideoDecoder,
  resetVideoPlaybackCoordinatorForTests,
} from '../../src/ui/studio/media/videoPlaybackCoordinator';
import { SafeVideoPlayer } from '../../src/ui/studio/media/SafeVideoPlayer';
import { AvoidObstacleEdge } from '../../src/ui/studio/AvoidObstacleEdge';
import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';
import { NodeLibrary } from '../../src/ui/studio/NodeLibrary';
import { MediaLibrary } from '../../src/ui/studio/MediaLibrary';
import { node } from '../../src/ui/studio/model';

vi.mock('@xyflow/react', () => ({
  BaseEdge: () => null,
  getBezierPath: () => ['M0 0'],
  Handle: ({ id, type }: { id?: string; type: string }) => <div data-testid={`handle-${type}-${id}`} />,
  Position: { Left: 'left', Right: 'right' },
  useUpdateNodeInternals: () => () => {},
  useReactFlow: () => ({ getNodes: () => [], getEdges: () => [] }),
}));

import WorkflowNode from '../../src/ui/studio/WorkflowNode';

function hexLuminance(hex: string): number {
  const rgb = hex
    .replace('#', '')
    .match(/../g)!
    .map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = hexLuminance(fgHex);
  const l2 = hexLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('Wave 3 — CSS @layer Architecture, Legacy Purge & WCAG AA Tokens', () => {
  const CSS_FILES = [
    'src/ui/styles/01-tokens.css',
    'src/ui/styles/02-studio-layout.css',
    'src/ui/styles/03-canvas-nodes.css',
    'src/ui/styles/04-film-and-modals.css',
    'src/ui/styles/05-themes-and-media-v2.css',
    'src/ui/styles/06-color-system.css',
    'src/ui/styles/07-director-extensions.css',
    'src/ui/studio/copilotCompact.css',
    'src/ui/studio/museComposerSkin.css',
    'src/ui/studio/directorChatSurface.css',
    'src/ui/studio/flowgraph-light.css',
    'src/ui/studio/librarySkills.css',
    'src/ui/studio/professional-workspace.css',
    'src/ui/studio/studio-motion.css',
    'src/ui/sidepanel/sidepanel.css',
    'src/ui/sidepanel/workspace-polish.css',
  ];

  it('declares @layer hierarchy and eliminates legacy themes, --glow-*, drop-shadow, and cross-file token conflicts', () => {
    const themeEntry = readFileSync(resolve(__dirname, '../../src/ui/theme.css'), 'utf8');
    const xyLayer = readFileSync(resolve(__dirname, '../../src/ui/studio/xyflow-layer.css'), 'utf8');
    const mainSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/main.tsx'), 'utf8');
    const sidepanelCss = readFileSync(resolve(__dirname, '../../src/ui/sidepanel/sidepanel.css'), 'utf8');

    expect(themeEntry).toContain('@layer tokens, base, layout, components, utilities;');
    expect(xyLayer).toContain('@layer vendor, tokens, base, layout, components, utilities;');
    expect(sidepanelCss).toContain('@layer tokens, base, layout, components, utilities;');
    expect(mainSrc).not.toContain('drop-shadow(');

    const legacyRe =
      /data-theme\s*[~|^$*]?=\s*['"]?(?:cyber-dark|futuristic-ai|oled-black|premium-warm|developer-pro|studio-light|standard-light|monochrome-charcoal)/i;
    const varDefs = new Map<string, Set<string>>();

    for (const rel of CSS_FILES) {
      const content = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(content, `${rel} must not contain legacy theme selectors`).not.toMatch(legacyRe);
      expect(content, `${rel} must not contain --glow-* tokens`).not.toMatch(/--[a-z0-9_-]*glow/i);
      expect(content, `${rel} must not contain neon drop-shadow`).not.toMatch(/drop-shadow\(/i);
      expect(content, `${rel} must not contain hardcoded #182236`).not.toMatch(/#182236/i);
      expect(content, `${rel} must not contain hardcoded #0E1424`).not.toMatch(/#0E1424/i);

      if (!rel.includes('sidepanel/')) {
        for (const line of content.split(/\r?\n/)) {
          if (line.trim().startsWith('/*')) continue;
          for (const m of line.matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}]+)/g)) {
            if (!varDefs.has(m[1])) varDefs.set(m[1], new Set());
            varDefs.get(m[1])!.add(rel);
          }
        }
      }
    }

    const crossFileConflicts = [...varDefs.entries()].filter(([, files]) => files.size > 1);
    expect(crossFileConflicts).toEqual([]);
  });

  it('guarantees WCAG AA contrast for Light muted/danger tokens and Sidepanel ID/Copy >= 4.8:1 & >= 28px', () => {
    const tokensCss = readFileSync(resolve(__dirname, '../../src/ui/styles/01-tokens.css'), 'utf8');
    const sidepanelPolish = readFileSync(resolve(__dirname, '../../src/ui/sidepanel/workspace-polish.css'), 'utf8');

    expect(tokensCss).toContain('--text-muted: #52627A;');
    expect(tokensCss).toContain('--danger-text: #b91c1c;');
    expect(tokensCss).toContain('--danger-bg: #fef2f2;');

    // Light --text-muted (#52627A) on light canvas (#f5f7fb) and light surface (#edf1f6) >= 4.5
    expect(contrastRatio('#52627A', '#f5f7fb')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#52627A', '#edf1f6')).toBeGreaterThanOrEqual(4.8);
    // Light danger action (#b91c1c on #fef2f2) >= 4.5
    expect(contrastRatio('#b91c1c', '#fef2f2')).toBeGreaterThanOrEqual(4.5);
    // Sidepanel dark ID/Copy (#b4c2d8 on #293548) >= 4.8
    expect(sidepanelPolish).toContain('--sp-text-muted: #b4c2d8;');
    expect(contrastRatio('#b4c2d8', '#293548')).toBeGreaterThanOrEqual(4.8);
    // Sidepanel copy button >= 28px
    expect(sidepanelPolish).toMatch(/\.sp-app \.sp-copy-btn\s*\{[^}]*min-height:\s*28px;/);
  });
});

describe('Wave 3 — React.memo, Deduplication, Debounced Prompt Draft & Stable Window Listeners', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('wraps heavy studio components in React.memo and removes inline duplicates from WorkflowNode', () => {
    const MEMO_TYPE = Symbol.for('react.memo');
    expect((WorkflowNode as unknown as { $$typeof?: symbol }).$$typeof).toBe(MEMO_TYPE);
    expect((AvoidObstacleEdge as unknown as { $$typeof?: symbol }).$$typeof).toBe(MEMO_TYPE);
    expect((FloatingCopilotDock as unknown as { $$typeof?: symbol }).$$typeof).toBe(MEMO_TYPE);
    expect((NodeLibrary as unknown as { $$typeof?: symbol }).$$typeof).toBe(MEMO_TYPE);
    expect((MediaLibrary as unknown as { $$typeof?: symbol }).$$typeof).toBe(MEMO_TYPE);

    const nodeSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/WorkflowNode.tsx'), 'utf8');
    expect(nodeSrc).not.toMatch(/\bfunction CustomCombobox\b/);
    expect(nodeSrc).not.toMatch(/\bfunction SafeVideoPlayer\b/);
    expect(nodeSrc).not.toMatch(/\bfunction SafeImage\b/);

    const mainSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/main.tsx'), 'utf8');
    expect(mainSrc).toContain('studioWindowHandlersRef');
  });

  it('keeps prompt typing in local draft state and commits ONE batched update on blur/debounce instead of 6 per keystroke', () => {
    vi.useFakeTimers();
    const singleEvents: unknown[] = [];
    const batchEvents: Array<{ nodeId: string; updates: Record<string, string> }> = [];
    const onSingle = (e: Event) => singleEvents.push((e as CustomEvent).detail);
    const onBatch = (e: Event) => batchEvents.push((e as CustomEvent).detail);
    window.addEventListener('flowgraph:update-config', onSingle);
    window.addEventListener('flowgraph:update-config-batch', onBatch);

    try {
      const promptNode = node('p-draft', 'prompt', 0, 0, { config: { prompt: '' } });
      render(
        <WorkflowNode
          {...({ id: promptNode.id, data: promptNode.data, selected: false } as ComponentProps<typeof WorkflowNode>)}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa nội dung prompt' }));
      const textarea = screen.getByLabelText('Nội dung prompt') as HTMLTextAreaElement;

      // Rapid keystrokes must stay purely local with 0 synchronous setNodes dispatches
      fireEvent.change(textarea, { target: { value: 'Cảnh' } });
      fireEvent.change(textarea, { target: { value: 'Cảnh 16:9' } });
      fireEvent.change(textarea, { target: { value: 'Cảnh 16:9 8s 1080p x2' } });
      expect(textarea.value).toBe('Cảnh 16:9 8s 1080p x2');
      expect(singleEvents).toHaveLength(0);
      expect(batchEvents).toHaveLength(0);

      // Blurring immediately flushes ONE batched update containing prompt + parsed fields
      fireEvent.blur(textarea);
      expect(singleEvents).toHaveLength(0);
      expect(batchEvents).toHaveLength(1);
      expect(batchEvents[0].nodeId).toBe('p-draft');
      expect(batchEvents[0].updates.prompt).toBe('Cảnh 16:9 8s 1080p x2');
      expect(batchEvents[0].updates.aspectRatio).toBeTruthy();
    } finally {
      window.removeEventListener('flowgraph:update-config', onSingle);
      window.removeEventListener('flowgraph:update-config-batch', onBatch);
    }
  });
});

describe('Wave 3 — ProviderMediaCache LRU & URL.revokeObjectURL() Memory Management', () => {
  let blobSeq = 0;
  let revokedUrls: string[] = [];

  beforeEach(() => {
    blobSeq = 0;
    revokedUrls = [];
    resetProviderMediaCacheForTests();
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:provider-cache-${++blobSeq}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
      revokedUrls.push(url);
    });
  });

  afterEach(() => {
    resetProviderMediaCacheForTests();
    vi.restoreAllMocks();
  });

  it('evicts the least-recently-used Blob URL and revokes it when exceeding LRU capacity', async () => {
    setProviderMediaMemLimitForTests(2);
    const project = 'proj-lru-1';
    const b1 = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const b2 = new Blob([new Uint8Array([4, 5, 6])], { type: 'image/png' });
    const b3 = new Blob([new Uint8Array([7, 8, 9])], { type: 'image/png' });

    await saveCachedProviderMedia(project, 'm1', b1);
    await saveCachedProviderMedia(project, 'm2', b2);
    await saveCachedProviderMedia(project, 'm3', b3);

    const url1 = await readCachedProviderMediaUrl(project, 'm1');
    const url2 = await readCachedProviderMediaUrl(project, 'm2');
    expect(url1).toBe('blob:provider-cache-1');
    expect(url2).toBe('blob:provider-cache-2');
    expect(getCachedProviderMediaUrlCount()).toBe(2);
    expect(revokedUrls).toEqual([]);

    // Touch m1 so m2 becomes the least-recently-used entry
    const url1Again = await readCachedProviderMediaUrl(project, 'm1');
    expect(url1Again).toBe(url1);

    // Loading m3 must evict & revoke m2 (NOT m1!)
    const url3 = await readCachedProviderMediaUrl(project, 'm3');
    expect(url3).toBe('blob:provider-cache-3');
    expect(getCachedProviderMediaUrlCount()).toBe(2);
    expect(revokedUrls).toEqual([url2]);

    // Overwriting m1 revokes its old Blob URL
    await saveCachedProviderMedia(project, 'm1', new Blob([new Uint8Array([9, 9])], { type: 'image/png' }));
    expect(revokedUrls).toEqual([url2, url1]);

    // Explicit revoke and clear clean up all remaining Blob URLs
    revokeCachedProviderMediaUrl(project, 'm3');
    expect(revokedUrls).toEqual([url2, url1, url3]);
    expect(getCachedProviderMediaUrlCount()).toBe(0);

    await readCachedProviderMediaUrl(project, 'm1');
    expect(getCachedProviderMediaUrlCount()).toBe(1);
    clearCachedProviderMediaUrls();
    expect(getCachedProviderMediaUrlCount()).toBe(0);
    expect(revokedUrls).toHaveLength(4);
  });
});

describe('Wave 3 — Video Mutual Exclusion, Visibility Auto-Pause, IntersectionObserver & Decoder Release', () => {
  beforeEach(() => {
    resetVideoPlaybackCoordinatorForTests();
  });

  afterEach(() => {
    cleanup();
    resetVideoPlaybackCoordinatorForTests();
    vi.restoreAllMocks();
  });

  function makeMockVideo(): { el: HTMLVideoElement; pauseSpy: ReturnType<typeof vi.fn>; loadSpy: ReturnType<typeof vi.fn>; markPlaying: () => void } {
    const el = document.createElement('video');
    let paused = true;
    Object.defineProperty(el, 'paused', {
      configurable: true,
      get: () => paused,
    });
    const pauseSpy = vi.fn(() => {
      paused = true;
    });
    const loadSpy = vi.fn();
    el.pause = pauseSpy as unknown as HTMLVideoElement['pause'];
    el.load = loadSpy as unknown as HTMLVideoElement['load'];
    el.setAttribute('src', 'blob:demo-clip');
    return { el, pauseSpy, loadSpy, markPlaying: () => { paused = false; } };
  }

  it('enforces max 1 active video at any instant and auto-pauses when document becomes hidden', () => {
    const v1 = makeMockVideo();
    const v2 = makeMockVideo();
    const onPause1 = vi.fn();
    const onPause2 = vi.fn();

    const unreg1 = registerVideoElement(v1.el, onPause1);
    const unreg2 = registerVideoElement(v2.el, onPause2);

    // Start video 1
    v1.markPlaying();
    claimVideoPlayback(v1.el);
    expect(getActivePlayingVideo()).toBe(v1.el);
    expect(v1.pauseSpy).not.toHaveBeenCalled();
    expect(onPause2).not.toHaveBeenCalled();

    // Start video 2 via native play event -> video 1 must be paused immediately
    v2.markPlaying();
    v2.el.dispatchEvent(new Event('play'));
    expect(getActivePlayingVideo()).toBe(v2.el);
    expect(v1.pauseSpy).toHaveBeenCalledTimes(1);
    expect(onPause1).toHaveBeenCalledTimes(1);

    // Tab becomes hidden -> video 2 must auto-pause
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(v2.pauseSpy).toHaveBeenCalledTimes(1);
    expect(onPause2).toHaveBeenCalledTimes(1);
    expect(getActivePlayingVideo()).toBeNull();

    // Restore hidden=false and verify releaseVideoDecoder clears src & calls load()
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    releaseVideoDecoder(v2.el);
    expect(v2.el.hasAttribute('src')).toBe(false);
    expect(v2.loadSpy).toHaveBeenCalledTimes(1);

    unreg1();
    unreg2();
  });

  it('gates <video> mounting in SafeVideoPlayer via IntersectionObserver and releases decoder when leaving viewport', () => {
    let observerCb: IntersectionObserverCallback | null = null;
    const disconnectSpy = vi.fn();
    const observeSpy = vi.fn();

    class FakeIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        observerCb = cb;
      }
      observe = observeSpy;
      disconnect = disconnectSpy;
      unobserve = vi.fn();
    }

    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    const loadSpy = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    const removeAttrSpy = vi.spyOn(Element.prototype, 'removeAttribute');

    const videoRef = React.createRef<HTMLVideoElement>();
    const { container, unmount } = render(
      <SafeVideoPlayer
        src="https://example.com/clip.mp4"
        sourceToken="tok-1"
        isPlaying={false}
        onEnded={vi.fn()}
        onError={vi.fn()}
        onCanPlay={vi.fn()}
        videoRef={videoRef}
      />,
    );

    // Offscreen initially -> zero <video> mounted in DOM
    expect(observeSpy).toHaveBeenCalledTimes(1);
    expect(container.querySelector('video')).toBeNull();

    // Enter viewport -> <video> mounts
    act(() => {
      observerCb?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(container.querySelector('video')).not.toBeNull();

    // Leave viewport -> <video> unmounts & releases decoder (removeAttribute('src') + load())
    act(() => {
      observerCb?.(
        [{ isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(container.querySelector('video')).toBeNull();
    expect(removeAttrSpy).toHaveBeenCalledWith('src');
    expect(loadSpy).toHaveBeenCalled();

    unmount();
    expect(disconnectSpy).toHaveBeenCalled();
  });

  it('gates MediaLibrary video thumbnails with IntersectionObserver and removes eager currentTime seeking', () => {
    const mediaSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/MediaLibrary.tsx'), 'utf8');
    expect(mediaSrc).toContain('IntersectionObserver');
    expect(mediaSrc).toContain('releaseVideoDecoder');
    expect(mediaSrc).not.toContain('video.currentTime =');
  });

  it('mounts visible SafeVideoPlayer inside React Flow even when IntersectionObserver lags/reports stale false, captures blob poster, and releases offscreen decoders on pan', async () => {
    let observerCb: IntersectionObserverCallback | null = null;
    class StaleIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        observerCb = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    }
    vi.stubGlobal('IntersectionObserver', StaleIntersectionObserver);
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 800);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});

    let currentRect = new DOMRect(760, 120, 280, 200);
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => currentRect);
    const drawImageSpy = vi.fn();
    const getImageDataSpy = vi.fn().mockReturnValueOnce({ data: new Uint8ClampedArray([0, 0, 0, 255]) }).mockReturnValue({ data: new Uint8ClampedArray([190, 160, 80, 255]) });
    const origCreateElement = document.createElement.bind(document);
    const createElSpy = vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tag, options);
      if (tag === 'canvas') {
        const c = el as HTMLCanvasElement;
        vi.spyOn(c, 'getContext').mockReturnValue({
          drawImage: drawImageSpy,
          getImageData: getImageDataSpy,
        } as unknown as CanvasRenderingContext2D);
        vi.spyOn(c, 'toDataURL').mockReturnValue('data:image/jpeg;base64,capturedPosterFrame');
      }
      return el;
    }) as typeof document.createElement);

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });

    const videoRef = React.createRef<HTMLVideoElement>();
    const { container } = render(
      <div className="react-flow__viewport" style={{ transform: 'translate(0px, 0px) scale(1)' }}>
        <SafeVideoPlayer
          src="blob:chrome-extension://test-id/stitch-output"
          sourceToken="tok-visible"
          isPlaying={false}
          onEnded={vi.fn()}
          onError={vi.fn()}
          onCanPlay={vi.fn()}
          videoRef={videoRef}
        />
      </div>,
    );

    // Even before IntersectionObserver fires (and even if it falsely fires isIntersecting: false),
    // non-zero geometry inside the viewport keeps <video> mounted.
    expect(container.querySelector('video')).not.toBeNull();
    act(() => {
      observerCb?.(
        [{ isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(container.querySelector('video')).not.toBeNull();
    expect(container.textContent).not.toContain('Video ngoài khung nhìn');

    // Simulate loadeddata on the blob video -> captures lightweight frame poster
    const videoEl = container.querySelector('video')!;
    Object.defineProperty(videoEl, 'videoWidth', { value: 640, configurable: true });
    Object.defineProperty(videoEl, 'videoHeight', { value: 360, configurable: true });
    Object.defineProperty(videoEl, 'readyState', { value: 2, configurable: true });
    act(() => {
      fireEvent.loadedData(videoEl);
    });
    expect(drawImageSpy).toHaveBeenCalledTimes(1);
    // A provisional black surface must not obscure the video or poison the cache.
    expect(container.querySelector('img')).toBeNull();
    act(() => {
      fireEvent.canPlay(videoEl);
    });
    expect(drawImageSpy).toHaveBeenCalledTimes(2);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,capturedPosterFrame');

    // Pan React Flow viewport far offscreen -> unmounts <video> to release decoder while keeping captured poster!
    currentRect = new DOMRect(-800, 120, 280, 200);
    const rfViewport = container.querySelector<HTMLElement>('.react-flow__viewport')!;
    await act(async () => {
      rfViewport.style.transform = 'translate(-1560px, 0px) scale(1)';
      await Promise.resolve();
    });
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,capturedPosterFrame');

    rectSpy.mockRestore();
    createElSpy.mockRestore();
    rafSpy.mockRestore();
    vi.unstubAllGlobals();
  });
});
