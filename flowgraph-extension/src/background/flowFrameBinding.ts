// flowFrameBinding.ts — Single source of truth for exact Start/End frame binding in Google Flow.
//
// Semantic slot structure observed in Flow; safety invariants covered by DOM tests:
// 1. Must scope strictly to the semantic slot inside the composer:
//    - swap_horiz button separates Start (previous sibling) and End (next sibling).
// 2. Reject arbitrary images outside the composer (e.g. gallery tiles, prompt text images).
// 3. Exact mediaId must match either:
//    - Direct URL containing /image/<mediaId> or attribute data-media-id === mediaId.
//    - Unambiguous /asb/<token> proxy matching EXACTLY one source grid tile with data-media-id === mediaId,
//      OR (when the source tile is virtualized off-screen and no mounted tile claims that token)
//      matching a verified expectedAsbFp resolved from Zzl0ze PROJECT_MEDIA RPC for (expectedProjectId, mediaId),
//      or captured from the frame picker's detail preview while the exact-UUID row was active
//      (Flow re-serves the same asset under a fresh /asb/ token there; live 2026-12-06).
//      expectedAsbFp may be a single fingerprint or an array of verified fingerprints.
// 4. Exactly one image element permitted in the semantic slot; fail-closed on empty or multiple.
// 5. Project URL must match expected projectId.

export const FLOW_FRAME_BINDING_SRC = `function (mediaId, expectedProjectId, slot, expectedAsbFp) {
  slot = slot || 'start';
  if (!mediaId || typeof mediaId !== 'string') return { ok: false, reason: 'missing-media-id' };
  
  var projectMatch = location.pathname.match(/\\/project\\/([^/]+)(?:\\/|$)/);
  if (!expectedProjectId || !projectMatch || projectMatch[1] !== expectedProjectId) {
    return { ok: false, reason: 'project-mismatch' };
  }

  var promptBoxes = Array.prototype.slice.call(document.querySelectorAll('flow-prompt-box'));
  if (promptBoxes.length !== 1) {
    return { ok: false, reason: promptBoxes.length === 0 ? 'no-prompt-box' : 'ambiguous-prompt-boxes' };
  }
  var promptBox = promptBoxes[0];

  var swapButtons = Array.prototype.slice.call(promptBox.querySelectorAll('button')).filter(function (b) {
    return Array.prototype.slice.call(b.querySelectorAll('i, mat-icon, span, .google-symbols')).some(function (icon) {
      return (icon.textContent || '').trim() === 'swap_horiz';
    });
  });
  if (swapButtons.length !== 1) {
    return { ok: false, reason: 'swap-button-not-found' };
  }
  var swap = swapButtons[0];
  var slotRoot = slot === 'end' ? swap.nextElementSibling : swap.previousElementSibling;
  if (!slotRoot) {
    return { ok: false, reason: 'slot-root-not-found' };
  }

  var slotImgs = Array.prototype.slice.call(slotRoot.querySelectorAll('img'));
  if (slotImgs.length !== 1) {
    return { ok: false, reason: slotImgs.length === 0 ? 'slot-empty' : 'slot-multiple-images' };
  }
  var img = slotImgs[0];
  var src = String(img.currentSrc || img.src || img.getAttribute('src') || '');

  var parseSource = function (value) {
    try {
      var url = new URL(value, location.href);
      return url.protocol === 'https:' && (url.hostname === 'flow-content.google' || url.hostname === 'flow.google.com' || url.hostname === 'lh3.googleusercontent.com') ? url : null;
    } catch (_) { return null; }
  };
  var parsed = parseSource(src);
  if (!parsed) return { ok: false, reason: 'unsupported-source' };
  var directId = img.getAttribute('data-media-id');
  if (directId && directId.toLowerCase() !== mediaId.toLowerCase()) return { ok: false, reason: 'conflicting-media-id' };
  if (parsed.pathname.toLowerCase() === ('/image/' + mediaId).toLowerCase()) return { ok: true };

  // Compare the complete proxy path (allowing optional FIFE sizing suffix like =s1600-rw), never a query value.
  var asbBase = function (p) {
    var m = /^(\\/asb\\/[A-Za-z0-9_-]+)(?:=[A-Za-z0-9_-]+)?$/.exec(String(p || ''));
    return m ? m[1] : null;
  };
  var slotBase = asbBase(parsed.pathname);
  if (!slotBase) {
    return { ok: false, reason: 'no-asb-or-direct-match' };
  }

  var allTiles = Array.prototype.slice.call(document.querySelectorAll('[data-media-id]'));
  var matchingSources = allTiles.filter(function (tile) {
    var tileMedia = /^(IMG|VIDEO)$/.test(tile.tagName) ? [tile] : Array.prototype.slice.call(tile.querySelectorAll('img, video'));
    if (promptBox.contains(tile)) return false;
    return tileMedia.some(function (m) {
      var mSrc = parseSource(String(m.currentSrc || m.src || m.getAttribute('src') || ''));
      if (!mSrc) return false;
      if (mSrc.origin === parsed.origin && mSrc.pathname === parsed.pathname) return true;
      return asbBase(mSrc.pathname) === slotBase;
    });
  });

  if (matchingSources.length === 1 && String(matchingSources[0].getAttribute('data-media-id') || '').toLowerCase() === mediaId.toLowerCase()) {
    return { ok: true };
  }

  // Off-screen virtualized tile, or Flow re-served the same asset under a fresh
  // /asb/ token (picker detail preview / bound chip): if no mounted gallery tile
  // claims this token, accept ONLY an exact match against a verified fingerprint
  // (PROJECT_MEDIA RPC, or the picker preview captured while the exact-UUID row
  // was active). Accepts a single fingerprint or a list of verified fingerprints.
  var expectedFps = (Array.isArray(expectedAsbFp) ? expectedAsbFp : [expectedAsbFp]).filter(function (fp) {
    return typeof fp === 'string' && /^[A-Za-z0-9_-]{20,}$/.test(fp);
  });
  if (
    matchingSources.length === 0
    && expectedFps.some(function (fp) { return slotBase === '/asb/' + fp; })
  ) {
    return { ok: true };
  }

  return { ok: false, reason: matchingSources.length === 0 ? 'source-tile-missing' : 'source-identity-ambiguous' };
}`;
