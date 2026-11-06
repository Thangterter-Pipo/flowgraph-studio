// Helpers for binding a freshly generated Flow image as the I2V Start Frame.
//
// Root cause (live run 2026-10-31 10:01 UTC+7): FlowGraph started binding the
// Text-to-Image output ~0.7s after Flow's generate response. The new grid tile
// was not rendered/loaded yet, so the binder fell back to "first visible image"
// and verified for only ~3s (preflight) / 0.9s (submit). Result: a spurious
// FlowGraph-side MEDIA_FAILED although Flow bound the image a moment later.
// Fix: wait (bounded) for the exact tile, never fall back to an arbitrary tile,
// and verify the binding with a bounded poll instead of a single sample.

export const START_FRAME_TILE_READY_TIMEOUT_MS = 20_000;
export const START_FRAME_BIND_VERIFY_TIMEOUT_MS = 9_000;
export const START_FRAME_BIND_ATTEMPTS = 2;

/**
 * Page-side function source: `(${FLOW_EXACT_TILE_READY_SRC})(mediaId)`.
 * Returns `{ ready: true }` only when the exact media tile is rendered with a
 * decoded image. When it is absent it scrolls the grid to the top (Flow inserts
 * new outputs at the top of a virtualised grid) and reports why.
 */
export const FLOW_EXACT_TILE_READY_SRC = `function (mediaId) {
  if (!mediaId) return { ready: false, reason: 'no-media-id' };
  var nodes = Array.prototype.slice.call(document.querySelectorAll('img, video, [data-media-id]'));
  var exact = nodes.filter(function (el) {
    var direct = String((el.getAttribute && el.getAttribute('data-media-id')) || '');
    var src = String(el.currentSrc || el.src || (el.getAttribute && el.getAttribute('src')) || '');
    return direct === mediaId || src.indexOf(mediaId) >= 0;
  });
  if (exact.length === 0) {
    var anyTile = document.querySelector('flow-grid-tile-container');
    var node = anyTile && anyTile.parentElement;
    while (node && node !== document.body) {
      if (node.scrollHeight > node.clientHeight + 4 && node.scrollTop > 0) node.scrollTop = 0;
      node = node.parentElement;
    }
    return { ready: false, reason: 'exact-tile-absent' };
  }
  for (var i = 0; i < exact.length; i += 1) {
    var el = exact[i];
    var media = /^(IMG|VIDEO)$/.test(el.tagName) ? el : el.querySelector('img, video');
    if (!media) continue;
    var r = media.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) continue;
    if (media.tagName === 'IMG' && !(media.complete && media.naturalWidth > 0)) continue;
    return { ready: true };
  }
  return { ready: false, reason: 'exact-tile-not-loaded' };
}`;

export interface PollOptions {
  timeoutMs: number;
  intervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Bounded poll: resolves true as soon as `probe` is true, false at the deadline. */
export async function pollUntil(probe: () => Promise<boolean>, options: PollOptions): Promise<boolean> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const interval = options.intervalMs ?? 300;
  const deadline = now() + options.timeoutMs;
  for (;;) {
    if (await probe()) return true;
    if (now() >= deadline) return false;
    await sleep(interval);
  }
}
