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
      };
      const host = window as unknown as Record<string, CaptureState | undefined>;
      const prior = host[slot];
      if (prior) {
        URL.createObjectURL = prior.original;
        URL.revokeObjectURL = prior.originalRevoke;
        HTMLAnchorElement.prototype.click = prior.originalAnchorClick;
        document.removeEventListener('click', prior.onAnchorClick, true);
        delete host[slot];
      }
      const state: CaptureState = {
        ...(captureMode === 'gallery' ? { pid: id } : { id }),
        original: URL.createObjectURL,
        originalRevoke: URL.revokeObjectURL,
        originalAnchorClick: HTMLAnchorElement.prototype.click,
        onAnchorClick: () => undefined,
        blobs: [],
        pending: [],
        urls: new Set(),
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
      host[slot] = state;
      return true;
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
      type CaptureState = {
        original: typeof URL.createObjectURL;
        originalRevoke: typeof URL.revokeObjectURL;
        originalAnchorClick: typeof HTMLAnchorElement.prototype.click;
        onAnchorClick?: (ev: MouseEvent) => void;
      };
      const host = window as unknown as Record<string, CaptureState | undefined>;
      const active = host[slot];
      if (active) {
        URL.createObjectURL = active.original;
        URL.revokeObjectURL = active.originalRevoke;
        HTMLAnchorElement.prototype.click = active.originalAnchorClick;
        if (active.onAnchorClick) {
          document.removeEventListener('click', active.onAnchorClick, true);
        }
        delete host[slot];
      }
      return true;
    },
  }).catch(() => undefined);
}
