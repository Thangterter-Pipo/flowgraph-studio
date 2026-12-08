/**
 * Identity probes for Google Flow's reference-media picker.
 * The gallery carries a UUID, while the Angular virtualized picker may only
 * expose an /asb/ thumbnail and a searchable media title.
 * Never match an image on the title alone.
 */
export function asbFingerprint(url: string): string | undefined {
  const match = url.match(/\/asb\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/);
  return match?.[1];
}

export function sameReferenceThumbnail(galleryUrl: string, pickerUrl: string): boolean {
  const gallery = asbFingerprint(galleryUrl);
  return Boolean(gallery && gallery === asbFingerprint(pickerUrl));
}

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const MEDIA_IMAGE = new RegExp('/image/(' + ID + ')(?:[/?#]|$)', 'i');
const EXACT = new RegExp('^' + ID + '$', 'i');
const RAW_ASB_FP = /^[A-Za-z0-9_-]{20,}$/;

export function chipReferenceIdentity(source: string, attrMediaId?: string | null): string | undefined {
  const attr = (attrMediaId ?? '').trim();
  if (EXACT.test(attr)) return attr.toLowerCase();
  return source.match(MEDIA_IMAGE)?.[1]?.toLowerCase();
}

export interface ReferenceAsbSourceEntry {
  mediaId: string;
  thumbnailUrl?: string;
  previewUrl?: string;
}

export interface VerifiedReferenceFpsEntry {
  mediaId: string;
  fps: ReadonlyArray<string | undefined>;
}

function extractRawOrUrlFingerprint(raw: string | undefined): string | undefined {
  const value = (raw ?? '').trim();
  if (!value) return undefined;
  return asbFingerprint(value) ?? (RAW_ASB_FP.test(value) ? value : undefined);
}

/**
 * Build deduplicated `[asbFingerprint, mediaIdLower | '__ambiguous__']` pairs
 * from project-media RPC entries and picker-verified `/asb/` fingerprints so
 * bound Ingredient chips remain verifiable even when old gallery tiles unmount
 * from Flow's virtualized viewport. Any fingerprint claimed by 2+ UUIDs fails closed.
 */
export function buildReferenceAsbPairs(options: {
  rpcEntries?: ReadonlyArray<ReferenceAsbSourceEntry>;
  verifiedByMediaId?: ReadonlyArray<VerifiedReferenceFpsEntry>;
}): Array<[string, string]> {
  const map = new Map<string, string>();
  const record = (fpRaw: string | undefined, rawMediaId: string | undefined): void => {
    const id = (rawMediaId ?? '').trim().toLowerCase();
    if (!EXACT.test(id)) return;
    const fp = extractRawOrUrlFingerprint(fpRaw);
    if (!fp) return;
    const prev = map.get(fp);
    if (!prev) {
      map.set(fp, id);
    } else if (prev !== id) {
      map.set(fp, '__ambiguous__');
    }
  };

  for (const entry of options.rpcEntries ?? []) {
    record(entry.thumbnailUrl, entry.mediaId);
    record(entry.previewUrl, entry.mediaId);
  }
  for (const item of options.verifiedByMediaId ?? []) {
    for (const fp of item.fps) {
      record(fp, item.mediaId);
    }
  }
  return [...map.entries()];
}

/**
 * Page-side verifier `(${FLOW_READ_REFERENCE_CHIP_IDS_SRC})(knownAsbPairs)` returning
 * exact bound Ingredient chip media UUIDs in DOM order (or `'__pending__'` / `'__unverified__'`).
 * Combines mounted gallery DOM tiles with serialized RPC/picker `/asb/` pairs and
 * excludes Start/End frame slots and open overlay pickers.
 */
export const FLOW_READ_REFERENCE_CHIP_IDS_SRC = `function (knownAsbPairs) {
  if (location.pathname.includes('/edit/')) return [];
  var editor = document.querySelector('flow-base-prompt-box .ProseMirror[contenteditable="true"], flow-base-prompt-box [data-slate-editor="true"][contenteditable="true"], flow-base-prompt-box [role="textbox"][contenteditable="true"]')
    || document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
    || document.querySelector('.ProseMirror[contenteditable="true"]')
    || document.querySelector('[role="textbox"][contenteditable="true"]');
  if (!editor) return [];

  var exactUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var pathUuid = /\\/(?:image|media)\\/([0-9a-f-]{36})(?:[/?#]|$)/i;
  var asbRe = /\\/asb\\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/;
  var asbToId = new Map();

  var recordAsb = function (fp, rawId) {
    if (!fp) return;
    if (rawId === '__ambiguous__') {
      asbToId.set(fp, '__ambiguous__');
      return;
    }
    var id = String(rawId || '').trim().toLowerCase();
    if (!exactUuid.test(id)) return;
    var prev = asbToId.get(fp);
    if (!prev) asbToId.set(fp, id);
    else if (prev !== id) asbToId.set(fp, '__ambiguous__');
  };

  if (Array.isArray(knownAsbPairs)) {
    for (var k = 0; k < knownAsbPairs.length; k += 1) {
      var pair = knownAsbPairs[k];
      if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
        recordAsb(pair[0], pair[1]);
      }
    }
  }

  var tileImgs = document.querySelectorAll('flow-image-tile img[data-media-id], flow-image-tile img, flow-tile-container img');
  for (var t = 0; t < tileImgs.length; t += 1) {
    var tileImg = tileImgs[t];
    var tileHost = tileImg.closest ? tileImg.closest('flow-image-tile, flow-tile-container') : null;
    var tileIds = [];
    var hostChain = [tileImg, tileHost];
    for (var h = 0; h < hostChain.length; h += 1) {
      var host = hostChain[h];
      if (!host || !host.getAttribute) continue;
      var attrs = ['data-media-id', 'data-asset-id', 'data-id'];
      for (var a = 0; a < attrs.length; a += 1) {
        var val = String(host.getAttribute(attrs[a]) || '').trim().toLowerCase();
        if (exactUuid.test(val) && tileIds.indexOf(val) < 0) tileIds.push(val);
      }
    }
    if (tileIds.length !== 1) continue;
    var mid = tileIds[0];
    var tileUrls = [
      tileImg.currentSrc,
      tileImg.getAttribute && tileImg.getAttribute('src'),
      tileImg.getAttribute && tileImg.getAttribute('data-src'),
      tileImg.src,
    ];
    for (var tu = 0; tu < tileUrls.length; tu += 1) {
      var u = tileUrls[tu];
      if (!u) continue;
      var m = String(u).match(asbRe);
      if (m && m[1]) recordAsb(m[1], mid);
    }
  }

  var composer = editor.closest ? editor.closest('flow-base-prompt-box, flow-prompt-box') : null;
  var editorRect = editor.getBoundingClientRect();
  var swap = Array.prototype.slice.call(document.querySelectorAll('button')).find(function (button) {
    return Array.prototype.slice.call(button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons'))
      .some(function (icon) { return (icon.textContent || '').trim() === 'swap_horiz'; });
  });
  var frameRoots = []
    .concat(swap ? [swap.previousElementSibling, swap.nextElementSibling] : [])
    .concat(Array.prototype.slice.call(document.querySelectorAll('.frame-trigger')))
    .filter(Boolean);

  var isVisible = function (el) {
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  var isExcluded = function (el) {
    if (el.closest && el.closest('.cdk-overlay-pane, .mobile-overlay')) return true;
    return frameRoots.some(function (root) { return root.contains(el); });
  };

  var scope = composer || document;
  var primarySelector = 'flow-image-ingredient-chip button.chip-container, button.chip-container[aria-label="Ingredient"], button.chip-container[aria-label="Thành phần"], button.chip-container[aria-label="Thành phần tạo hình ảnh"]';
  var primary = Array.prototype.slice.call(scope.querySelectorAll(primarySelector))
    .filter(function (b) { return !isExcluded(b) && isVisible(b); });
  if (primary.length === 0 && scope !== document) {
    primary = Array.prototype.slice.call(document.querySelectorAll(primarySelector))
      .filter(function (b) { return !isExcluded(b) && isVisible(b); });
  }

  var chips = primary;
  if (chips.length === 0) {
    chips = Array.prototype.slice.call(document.querySelectorAll('button'))
      .filter(function (button) {
        if (isExcluded(button)) return false;
        var hasCancel = Array.prototype.slice.call(button.querySelectorAll('i.google-symbols, .google-symbols'))
          .some(function (icon) { return (icon.textContent || '').trim() === 'cancel'; });
        if (!hasCancel || !button.querySelector('img, video, [data-media-id]')) return false;
        var rect = button.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.width <= 90 && rect.height <= 90
          && rect.bottom >= editorRect.top - 220 && rect.top <= editorRect.bottom + 80;
      });
  }

  return chips.map(function (b) {
    if (b.getAttribute('aria-busy') === 'true') return '__pending__';
    var img = b.querySelector('img');
    var carriers = [
      b,
      img,
      b.closest ? b.closest('flow-ingredient-chip, flow-image-ingredient-chip') : null,
    ].concat(Array.prototype.slice.call(b.querySelectorAll('[data-media-id]')));

    var ids = [];
    for (var c = 0; c < carriers.length; c += 1) {
      var carrier = carriers[c];
      if (!carrier || !carrier.getAttribute) continue;
      var attrNames = ['data-media-id', 'data-asset-id', 'data-id'];
      for (var n = 0; n < attrNames.length; n += 1) {
        var av = String(carrier.getAttribute(attrNames[n]) || '').trim().toLowerCase();
        if (exactUuid.test(av) && ids.indexOf(av) < 0) ids.push(av);
      }
    }

    var urls = img
      ? [
          img.currentSrc,
          img.getAttribute && img.getAttribute('src'),
          img.getAttribute && img.getAttribute('data-src'),
          img.src,
        ]
      : [];
    for (var i = 0; i < urls.length; i += 1) {
      var url = urls[i];
      if (!url) continue;
      var pathMatch = String(url).match(pathUuid);
      if (pathMatch && pathMatch[1] && exactUuid.test(pathMatch[1])) {
        var pid = pathMatch[1].toLowerCase();
        if (ids.indexOf(pid) < 0) ids.push(pid);
      }
      var fpMatch = String(url).match(asbRe);
      if (fpMatch && fpMatch[1]) {
        var mapped = asbToId.get(fpMatch[1]);
        if (mapped === '__ambiguous__') return '__unverified__';
        if (mapped && exactUuid.test(mapped) && ids.indexOf(mapped) < 0) {
          ids.push(mapped);
        }
      }
    }

    return ids.length === 1 ? ids[0] : '__unverified__';
  });
}`;
