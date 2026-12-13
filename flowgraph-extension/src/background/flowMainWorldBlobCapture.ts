// Shared MAIN-world blob capture hook installer/cleanup for stitch video extraction.
// Every function passed to chrome.scripting.executeScript({ world: 'MAIN' }) must stay
// strictly self-contained with zero external closures because Chrome serializes func.toString().

export type StitchCaptureSlotName = '__fgGalleryStitchCapture' | '__fgStitchCapture';
export type StitchCaptureMode = 'gallery' | 'editor';

export async function installStitchBlobCaptureHook(
  tabId: number,
  slotName: StitchCaptureSlotName,
  mode: StitchCaptureMode,
  expectedId: string,
): Promise<boolean> {
  const installed = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    args: [slotName, mode, expectedId],
    func: (slot: string, captureMode: string, id: string) => {
      if (captureMode === 'gallery') {
        if (!location.pathname.includes('/project/' + id) || location.pathname.includes('/edit/')) return false;
      } else {
        if (!location.pathname.endsWith('/edit/' + id)) return false;
      }
      type CaptureState = {
        id?: string;
        pid?: string;
        original: typeof URL.createObjectURL;
        originalRevoke: typeof URL.revokeObjectURL;
        originalAnchorClick: typeof HTMLAnchorElement.prototype.click;
        onAnchorClick: (ev: MouseEvent) => void;
        blobs: Blob[];
        pending: Promise<void>[];
        urls: Set<string>;
        restore: () => void;
        timer?: number;
      };
      const host = window as unknown as Record<string, CaptureState | undefined>;
      // Only one capture may own page globals at a time, including upscale.
      if (host.__fgGalleryStitchCapture || host.__fgStitchCapture || host.__fgImageUpscaleCapture) return false;
      const state: CaptureState = {
        ...(captureMode === 'gallery' ? { pid: id } : { id }),
        original: URL.createObjectURL,
        originalRevoke: URL.revokeObjectURL,
        originalAnchorClick: HTMLAnchorElement.prototype.click,
        onAnchorClick: () => undefined,
        blobs: [],
        pending: [],
        urls: new Set(),
        restore: () => undefined,
      };
      const capture = (blob: Blob) => {
        if (blob.size >= 1_000 && blob.size <= 128 * 1024 * 1024 && !state.blobs.includes(blob)) {
          state.blobs.push(blob);
        }
      };
      const captureUrl = (href: string) => {
        if (!href.startsWith('blob:https://flow.google.com/') || state.urls.has(href)) return;
        state.urls.add(href);
        const pending = fetch(href)
          .then((res) => { if (!res.ok) throw new Error('blob response'); return res.blob(); })
          .then(capture)
          .catch(() => undefined);
        state.pending.push(pending);
      };
      const onAnchorClick = (ev: MouseEvent) => {
        const anchor = (ev.target as Element | null)?.closest?.('a[download]');
        if (anchor instanceof HTMLAnchorElement && anchor.href.startsWith('blob:https://flow.google.com/')) {
          captureUrl(anchor.href);
          ev.preventDefault();
          ev.stopImmediatePropagation();
        }
      };
      state.onAnchorClick = onAnchorClick;
      state.restore = () => {
        if (host[slot] !== state) return;
        window.clearTimeout(state.timer);
        URL.createObjectURL = state.original;
        URL.revokeObjectURL = state.originalRevoke;
        HTMLAnchorElement.prototype.click = state.originalAnchorClick;
        document.removeEventListener('click', state.onAnchorClick, true);
        delete host[slot];
      };
      host[slot] = state;
      try {
        state.timer = window.setTimeout(state.restore, 180_000);
        URL.createObjectURL = function(object: Blob | MediaSource): string {
          const url = state.original.call(URL, object);
          if (object instanceof Blob) {
            capture(object);
            state.urls.add(url);
          }
          return url;
        };
        URL.revokeObjectURL = function(url: string): void {
          captureUrl(url);
          return state.originalRevoke.call(URL, url);
        };
        HTMLAnchorElement.prototype.click = function(): void {
          if (this.download && this.href.startsWith('blob:')) {
            captureUrl(this.href);
            // Internal byte capture only (captureForStitch=true): never write duplicate MP4s to Downloads.
            return;
          }
          return state.originalAnchorClick.call(this);
        };
        document.addEventListener('click', onAnchorClick, true);
        return true;
      } catch {
        state.restore();
        return false;
      }
    },
  }).catch(() => undefined);

  return installed?.[0]?.result === true;
}

export async function cleanupStitchBlobCaptureHook(
  tabId: number,
  slotName: StitchCaptureSlotName,
): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    args: [slotName],
    func: (slot: string) => {
      const host = window as unknown as Record<string, { restore: () => void } | undefined>;
      host[slot]?.restore();
      return true;
    },
  }).catch(() => undefined);
}


/** Install the source-scoped image capture without stacking on a stitch hook. */
export async function installImageUpscaleCaptureHook(
  tabId: number,
  mediaId: string,
  projectPathname: string,
): Promise<boolean> {
  const installed = await chrome.scripting.executeScript({
    target: { tabId }, world: 'MAIN', args: [mediaId, projectPathname],
    func: (id: string, projPath: string) => {
      if (!location.pathname.endsWith('/edit/' + id) && !(location.pathname.startsWith(projPath + '/edit/') && Boolean(document.querySelector('[data-media-id="' + id + '"]')))) return false;
      type Capture = {
        id: string;
        original: typeof URL.createObjectURL;
        blobs: Blob[];
        restore: () => void;
        timer?: number;
      };
      const host = window as typeof window & {
        __fgImageUpscaleCapture?: Capture;
        __fgGalleryStitchCapture?: unknown;
        __fgStitchCapture?: unknown;
      };
      if (host.__fgImageUpscaleCapture || host.__fgGalleryStitchCapture || host.__fgStitchCapture) return false;
      const state: Capture = {
        id, original: URL.createObjectURL, blobs: [],
        restore: () => undefined,
      };
      state.restore = () => {
        if (host.__fgImageUpscaleCapture !== state) return;
        window.clearTimeout(state.timer);
        URL.createObjectURL = state.original;
        delete host.__fgImageUpscaleCapture;
      };
      host.__fgImageUpscaleCapture = state;
      try {
        state.timer = window.setTimeout(state.restore, 180_000);
        URL.createObjectURL = function(value: Blob | MediaSource): string {
          if (value instanceof Blob && /^image\/(?:jpeg|png|webp)(?:;|$)/i.test(value.type)
            && value.size > 1024 && value.size < 64 * 1024 * 1024) {
            state.blobs.push(value);
          }
          return state.original.call(URL, value);
        };
        return true;
      } catch {
        state.restore();
        return false;
      }
    },
  }).catch(() => undefined);
  return installed?.[0]?.result === true;
}

export async function cleanupImageUpscaleCaptureHook(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId }, world: 'MAIN',
    func: () => {
      const host = window as typeof window & { __fgImageUpscaleCapture?: { restore: () => void } };
      host.__fgImageUpscaleCapture?.restore();
      return true;
    },
  }).catch(() => undefined);
}
