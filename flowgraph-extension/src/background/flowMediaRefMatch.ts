// flowMediaRefMatch.ts — page-side matcher: does a DOM element show the exact
// Flow media `mediaId`?
//
// Live e2e 2026-10-31: Flow (frontend build 20261030.00) serves images through
// an opaque /asb/<token> proxy URL. Grid tiles still carry data-media-id, but
// the I2V composer start chip (<flow-image-ingredient-chip>) only has the
// /asb/ src. An element therefore matches when it names the id directly, or
// when its /asb/ token equals the token of an element that carries
// data-media-id === mediaId. No such tile on the page => no match (fail closed).
//
// Kept as a source string so it can be injected into Runtime.evaluate
// expressions as `(${FLOW_MEDIA_REF_MATCHES_SRC})(el, mediaId)`.
export const FLOW_MEDIA_REF_MATCHES_SRC = `function (el, mediaId) {
  var srcOf = function (node) {
    return String((node && (node.currentSrc || node.src || (node.getAttribute && node.getAttribute('src')))) || '');
  };
  var asbKey = function (value) {
    var m = /\\/asb\\/([A-Za-z0-9_-]+)/.exec(value);
    return m ? m[1] : '';
  };
  if (!el || !mediaId) return false;
  var direct = String((el.getAttribute && el.getAttribute('data-media-id')) || '');
  var src = srcOf(el);
  if (direct === mediaId || src.indexOf(mediaId) >= 0) return true;
  var key = asbKey(src);
  if (!key) return false;
  var refs = Array.prototype.slice.call(document.querySelectorAll('[data-media-id]'));
  for (var i = 0; i < refs.length; i += 1) {
    var ref = refs[i];
    if (ref === el || ref.getAttribute('data-media-id') !== mediaId) continue;
    var media = /^(IMG|VIDEO)$/.test(ref.tagName) ? [ref] : Array.prototype.slice.call(ref.querySelectorAll('img, video'));
    for (var j = 0; j < media.length; j += 1) {
      if (asbKey(srcOf(media[j])) === key) return true;
    }
  }
  return false;
}`;
