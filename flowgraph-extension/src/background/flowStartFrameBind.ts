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
  var lowId = String(mediaId).toLowerCase();
  var nodes = Array.prototype.slice.call(document.querySelectorAll('img, video, [data-media-id]'));
  var exact = nodes.filter(function (el) {
    var direct = String((el.getAttribute && el.getAttribute('data-media-id')) || '').toLowerCase();
    var src = String(el.currentSrc || el.src || (el.getAttribute && el.getAttribute('src')) || '').toLowerCase();
    return direct === lowId || src.indexOf(lowId) >= 0;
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

/**
 * Page-side function source: `(${FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC})(mediaId)`.
 * Scrolls the exact media tile into view and nudges its scrollable ancestor when
 * the tile would otherwise sit behind the floating `flow-prompt-box` composer.
 */
export const FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC = `function (mediaId, expectedFp) {
  if (!mediaId && !expectedFp) return { ok: false, reason: 'no-media-id' };
  var lowId = String(mediaId || '').toLowerCase();
  var fp = String(expectedFp || '').trim();
  var asbRe = /\\/asb\\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/;
  var matches = Array.prototype.slice.call(document.querySelectorAll('img, video, a, [data-media-id]'))
    .filter(function (el) {
      if (el.closest && el.closest('flow-prompt-box, flow-base-prompt-box, .cdk-overlay-pane, .mobile-overlay, [role="dialog"]')) return false;
      var rawVals = [
        el.getAttribute && el.getAttribute('data-media-id'),
        el.getAttribute && el.getAttribute('data-asset-id'),
        el.getAttribute && el.getAttribute('src'),
        el.getAttribute && el.getAttribute('href'),
        el.currentSrc,
        el.src,
        el.href,
      ].filter(Boolean).map(function (v) { return String(v); });
      return rawVals.some(function (v) {
        var low = v.toLowerCase();
        if (lowId && (low === lowId || low.indexOf(lowId) >= 0)) return true;
        if (fp) {
          var m = v.match(asbRe);
          if (m && m[1] === fp) return true;
        }
        return false;
      });
    })
    .map(function (el) { return { el: el, rect: el.getBoundingClientRect() }; })
    .filter(function (entry) { return entry.rect.width > 0 && entry.rect.height > 0; })
    .sort(function (a, b) { return b.rect.width * b.rect.height - a.rect.width * a.rect.height; });
  var media = matches[0] && matches[0].el;
  if (!media) return { ok: false, reason: 'source-media-not-found' };
  var tile = (media.closest && (media.closest('flow-image-tile') || media.closest('flow-tile-container') || media.closest('[role="button"]')))
    || media.parentElement;
  if (!tile) return { ok: false, reason: 'source-media-card-not-found' };
  if (tile.scrollIntoView) tile.scrollIntoView({ block: 'center', inline: 'center' });
  var rect = tile.getBoundingClientRect();
  var promptBox = document.querySelector('flow-prompt-box');
  var promptTop = promptBox ? promptBox.getBoundingClientRect().top : window.innerHeight;
  var safeBottom = Math.min(window.innerHeight - 16, promptTop > 120 ? promptTop - 16 : window.innerHeight - 16);
  if (rect.bottom > safeBottom || rect.top < 64) {
    var scroller = tile.parentElement;
    while (scroller && scroller !== document.body) {
      if (scroller.scrollHeight > scroller.clientHeight + 8) {
        var delta = rect.bottom > safeBottom
          ? Math.min(rect.bottom - safeBottom + 24, rect.top - 72)
          : rect.top - 72;
        if (Math.abs(delta) > 4) {
          scroller.scrollTop += delta;
          rect = tile.getBoundingClientRect();
        }
        break;
      }
      scroller = scroller.parentElement;
    }
  }
  if (!rect.width || !rect.height) return { ok: false, reason: 'tile-not-visible' };
  return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}`;

/**
 * Page-side function source: `(${FLOW_FIND_TILE_MORE_BUTTON_SRC})(mediaId, forceDomClick)`.
 * Finds the exact tile's "more_vert" trigger. Flow hides `.hover-overlay` with
 * `visibility: hidden; pointer-events: none` while still giving the button a
 * non-zero 28x28 rect. Never return raw coordinates for an invisible or occluded
 * button (a blind CDP click would pass through onto the tile image and navigate
 * to `/edit/`). Instead invoke semantic `button.click()` when hidden/occluded or
 * when `forceDomClick` is true.
 */
export const FLOW_FIND_TILE_MORE_BUTTON_SRC = `function (mediaId, forceDomClick, expectedFp) {
  if (!mediaId && !expectedFp) return { ok: false, reason: 'no-media-id' };
  var lowId = String(mediaId || '').toLowerCase();
  var fp = String(expectedFp || '').trim();
  var asbRe = /\\/asb\\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/;
  var matches = Array.prototype.slice.call(document.querySelectorAll('img, video, a, [data-media-id]'))
    .filter(function (el) {
      if (el.closest && el.closest('flow-prompt-box, flow-base-prompt-box, .cdk-overlay-pane, .mobile-overlay, [role="dialog"]')) return false;
      var rawVals = [
        el.getAttribute && el.getAttribute('data-media-id'),
        el.getAttribute && el.getAttribute('data-asset-id'),
        el.getAttribute && el.getAttribute('src'),
        el.getAttribute && el.getAttribute('href'),
        el.currentSrc,
        el.src,
        el.href,
      ].filter(Boolean).map(function (v) { return String(v); });
      return rawVals.some(function (v) {
        var low = v.toLowerCase();
        if (lowId && (low === lowId || low.indexOf(lowId) >= 0)) return true;
        if (fp) {
          var m = v.match(asbRe);
          if (m && m[1] === fp) return true;
        }
        return false;
      });
    })
    .map(function (el) { return { el: el, rect: el.getBoundingClientRect() }; })
    .filter(function (entry) { return entry.rect.width > 0 && entry.rect.height > 0; })
    .sort(function (a, b) { return b.rect.width * b.rect.height - a.rect.width * a.rect.height; });
  var media = matches[0] && matches[0].el;
  if (!media) return { ok: false, reason: 'source-media-not-found' };
  var card = (media.closest && (media.closest('flow-image-tile') || media.closest('flow-tile-container') || media.closest('[role="button"]')))
    || media.parentElement;
  var scopeList = [
    card,
    media.closest && media.closest('flow-image-tile'),
    media.closest && media.closest('flow-tile-container'),
    card && card.parentElement,
  ].filter(Boolean);
  var scopes = [];
  for (var s = 0; s < scopeList.length; s += 1) {
    if (scopes.indexOf(scopeList[s]) === -1) scopes.push(scopeList[s]);
  }
  var button = null;
  for (var i = 0; i < scopes.length && !button; i += 1) {
    var btns = Array.prototype.slice.call(scopes[i].querySelectorAll('button'));
    for (var j = 0; j < btns.length; j += 1) {
      var candidate = btns[j];
      var icons = Array.prototype.slice.call(candidate.querySelectorAll('i.google-symbols, .google-symbols, mat-icon, i.material-icons'));
      var hasMoreIcon = icons.some(function (ic) { return (ic.textContent || '').trim() === 'more_vert'; });
      var aria = String(candidate.getAttribute('aria-label') || '');
      var txt = String(candidate.innerText || candidate.textContent || '');
      if (
        hasMoreIcon
        || txt.indexOf('more_vert') >= 0
        || txt.indexOf('Khác') >= 0
        || /tuỳ chọn khác|tùy chọn khác|more options|\\bmore\\b/i.test(aria)
        || candidate.classList.contains('mat-mdc-menu-trigger')
      ) {
        button = candidate;
        break;
      }
    }
  }
  if (!button) return { ok: false, reason: 'more-vert-not-found' };
  var rect = button.getBoundingClientRect();
  var cx = rect.left + rect.width / 2;
  var cy = rect.top + rect.height / 2;
  var style = getComputedStyle(button);
  var overlay = button.closest && button.closest('.hover-overlay');
  var overlayStyle = overlay ? getComputedStyle(overlay) : null;
  var inViewport = rect.width > 0 && rect.height > 0 && cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= window.innerHeight;
  var cssVisible = style.display !== 'none'
    && style.visibility !== 'hidden'
    && parseFloat(style.opacity || '1') > 0.05
    && style.pointerEvents !== 'none'
    && (!overlayStyle || (overlayStyle.display !== 'none' && overlayStyle.visibility !== 'hidden' && parseFloat(overlayStyle.opacity || '1') > 0.05));
  var hitOk = false;
  if (!forceDomClick && inViewport && cssVisible) {
    if (typeof document.elementFromPoint === 'function') {
      var hit = document.elementFromPoint(cx, cy);
      hitOk = !hit || hit === button || button.contains(hit);
    } else {
      hitOk = true;
    }
  }
  if (!forceDomClick && inViewport && cssVisible && hitOk) {
    return { ok: true, x: cx, y: cy, pointerReady: true };
  }
  try {
    button.click();
    return { ok: true, openedDirectly: true, pointerReady: false };
  } catch (_) {
    return { ok: false, reason: 'more-vert-click-failed' };
  }
}`;

/**
 * Page-side function source: `(${FLOW_FIND_ANIMATE_MENU_ITEM_SRC})(forceDomClick)`.
 * Locates the "Tạo ảnh động" / "Animate" (motion_blur) item inside a real open
 * menu panel (never matching an asset picker dialog or Settings popover).
 * When `forceDomClick` is true or hit-test shows the menu item is occluded or
 * mid-animation, clicks the menu item directly in DOM.
 */
export const FLOW_FIND_ANIMATE_MENU_ITEM_SRC = `function (forceDomClick) {
  var menus = Array.prototype.slice.call(document.querySelectorAll(
    '[role="menu"][data-state="open"], [data-radix-menu-content], .mat-mdc-menu-panel, mat-menu-panel, .cdk-overlay-pane'
  ));
  for (var m = 0; m < menus.length; m += 1) {
    var menu = menus[m];
    // Never mistake an asset picker dialog or Settings popover for a tile context menu.
    if (menu.querySelector('flow-add-menu-popover-content, flow-add-menu-asset-item, flow-toggles')) continue;
    var mr = menu.getBoundingClientRect();
    var ms = getComputedStyle(menu);
    if (!mr.width || !mr.height || ms.display === 'none' || ms.visibility === 'hidden') continue;
    var items = Array.prototype.slice.call(menu.querySelectorAll(
      'flow-menu-item button.flow-internal-menu-item, [role="menuitem"], [role="option"], button'
    ));
    var item = items.find(function (candidate) {
      if (candidate.disabled || candidate.getAttribute('aria-disabled') === 'true') return false;
      var text = String(candidate.innerText || candidate.textContent || '').normalize('NFC');
      return text.indexOf('motion_blur') >= 0 || /Tạo ảnh động|Animate|Khung hình bắt đầu|Start frame/i.test(text);
    });
    if (!item) continue;
    var rect = item.getBoundingClientRect();
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    var host = (item.closest && item.closest('flow-menu-item')) || item;
    var inViewport = rect.width > 0 && rect.height > 0 && cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= window.innerHeight;
    var hitOk = false;
    if (inViewport) {
      if (typeof document.elementFromPoint === 'function') {
        var hit = document.elementFromPoint(cx, cy);
        hitOk = !hit || hit === item || item.contains(hit) || (host && host.contains(hit));
      } else {
        hitOk = true;
      }
    }
    if (!forceDomClick && inViewport && hitOk) {
      return { ok: true, x: cx, y: cy, pointerReady: true };
    }
    item.click();
    return { ok: true, clickedDirectly: true, pointerReady: false };
  }
  return { ok: false, reason: 'tile-motion-item-not-found' };
}`;

/**
 * Page-side function source: `(${FLOW_FIND_ADD_TO_PROMPT_MENU_ITEM_SRC})(forceDomClick)`.
 * Locates the exact "Add to prompt" / "Thêm vào câu lệnh" item inside a gallery
 * tile's open `more_vert` context menu (never matching an asset picker dialog,
 * Settings popover, or destructive/navigation menu actions).
 */
export const FLOW_FIND_ADD_TO_PROMPT_MENU_ITEM_SRC = `function (forceDomClick) {
  var menus = Array.prototype.slice.call(document.querySelectorAll(
    '[role="menu"][data-state="open"], [data-radix-menu-content], .mat-mdc-menu-panel, mat-menu-panel, .cdk-overlay-pane'
  ));
  var cleanLabel = function (el) {
    var clone = el.cloneNode(true);
    if (clone.querySelectorAll) {
      Array.prototype.slice.call(clone.querySelectorAll('mat-icon, i.google-symbols, .google-symbols, i.material-icons')).forEach(function (ic) {
        if (ic.parentNode) ic.parentNode.removeChild(ic);
      });
    }
    return String(clone.textContent || el.innerText || '').normalize('NFC').replace(/\\s+/g, ' ').trim();
  };
  var isAddToPrompt = function (el) {
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    var label = cleanLabel(el);
    var aria = String(el.getAttribute('aria-label') || '').normalize('NFC').replace(/\\s+/g, ' ').trim();
    var combined = (label + ' ' + aria).trim();
    if (!combined) return false;
    if (/\\b(?:animate|edit|delete|remove|download|share|rename)\\b|tạo ảnh động|chỉnh sửa|xóa|tải xuống|chia sẻ|đổi tên/i.test(combined)) return false;
    return /^(?:Thêm vào câu lệnh|Thêm vào lời nhắc|Add to prompt|Use as ingredient|Add as ingredient|Dùng làm thành phần)$/i.test(label)
      || /^(?:Thêm vào câu lệnh|Thêm vào lời nhắc|Add to prompt|Use as ingredient|Add as ingredient|Dùng làm thành phần)$/i.test(aria);
  };
  for (var m = menus.length - 1; m >= 0; m -= 1) {
    var menu = menus[m];
    if (String(menu.className || '').indexOf('exit-animation') >= 0) continue;
    if (menu.querySelector('flow-add-menu-popover-content, flow-add-menu-asset-item, flow-toggles')) continue;
    var mr = menu.getBoundingClientRect();
    var ms = getComputedStyle(menu);
    if (!mr.width || !mr.height || ms.display === 'none' || ms.visibility === 'hidden' || ms.pointerEvents === 'none' || parseFloat(ms.opacity || '1') <= 0.05) continue;
    var items = Array.prototype.slice.call(menu.querySelectorAll(
      'flow-menu-item button.flow-internal-menu-item, [role="menuitem"], [role="option"], button'
    ));
    var item = items.find(isAddToPrompt);
    if (!item) continue;
    var rect = item.getBoundingClientRect();
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    var host = (item.closest && item.closest('flow-menu-item')) || item;
    var inViewport = rect.width > 0 && rect.height > 0 && cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= window.innerHeight;
    var hitOk = false;
    if (inViewport) {
      if (typeof document.elementFromPoint === 'function') {
        var hit = document.elementFromPoint(cx, cy);
        hitOk = !hit || hit === item || item.contains(hit) || (host && host.contains(hit));
      } else {
        hitOk = true;
      }
    }
    if (!forceDomClick && inViewport && hitOk) {
      return { ok: true, x: cx, y: cy, pointerReady: true };
    }
    item.click();
    return { ok: true, clickedDirectly: true, pointerReady: false };
  }
  return { ok: false, reason: 'tile-add-to-prompt-item-not-found' };
}`;

/**
 * Page-side function source: `(${FLOW_SCROLL_GALLERY_STEP_SRC})(direction)`.
 * Scrolls Flow's virtualized main gallery viewport (`top` or `down`) so older
 * off-screen tiles render into the DOM for direct context-menu binding.
 */
export const FLOW_SCROLL_GALLERY_STEP_SRC = `function (direction) {
  var inOverlay = function (el) {
    return Boolean(el && el.closest && el.closest('flow-prompt-box, flow-base-prompt-box, .cdk-overlay-pane, .mobile-overlay, [role="dialog"]'));
  };
  var scroller = null;
  var virtualViewports = Array.prototype.slice.call(document.querySelectorAll('cdk-virtual-scroll-viewport, .cdk-virtual-scroll-viewport'))
    .filter(function (el) {
      if (inOverlay(el)) return false;
      var r = el.getBoundingClientRect();
      return r.width > 200 && r.height > 150 && el.scrollHeight > el.clientHeight + 8;
    });
  if (virtualViewports.length > 0) {
    virtualViewports.sort(function (a, b) {
      var ra = a.getBoundingClientRect();
      var rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });
    scroller = virtualViewports[0];
  }
  if (!scroller) {
    var tile = document.querySelector('flow-grid-tile-container, flow-image-tile, flow-tile-container');
    var cur = tile && tile.parentElement;
    while (cur && cur !== document.body) {
      if (!inOverlay(cur) && cur.scrollHeight > cur.clientHeight + 8) {
        var st = getComputedStyle(cur);
        if (/(?:auto|scroll|overlay)/.test(String(st.overflowY || st.overflow || ''))) {
          scroller = cur;
          break;
        }
      }
      cur = cur.parentElement;
    }
  }
  if (!scroller && document.scrollingElement && document.scrollingElement.scrollHeight > document.scrollingElement.clientHeight + 8) {
    scroller = document.scrollingElement;
  }
  if (!scroller) return { ok: false, moved: false, atBottom: true, scrollTop: 0 };
  var before = scroller.scrollTop || 0;
  if (direction === 'top') {
    scroller.scrollTop = 0;
  } else {
    var step = Math.max(360, Math.floor((scroller.clientHeight || 600) * 0.78));
    scroller.scrollTop = before + step;
  }
  scroller.dispatchEvent(new Event('scroll'));
  var after = scroller.scrollTop || 0;
  var atBottom = after + (scroller.clientHeight || 0) >= (scroller.scrollHeight || 0) - 8;
  return { ok: true, moved: Math.abs(after - before) > 2, atBottom: atBottom, scrollTop: after };
}`;

/**
 * Shared JS snippet (matching bindRealtimeReferenceMedia commit 245588d9) for
 * locating Flow's `<flow-add-menu-popover-content>` / `.mobile-overlay` asset picker
 * and its virtualized `<flow-add-menu-asset-item>` rows.
 */
export const FLOW_ASSET_PICKER_ROOT_SELECTOR = '.cdk-overlay-pane flow-add-menu-popover-content, .mobile-overlay[aria-label="Add assets to the project"], .mobile-overlay[aria-label*="Add assets" i], .mobile-overlay[aria-label*="Thêm thành phần" i]';
export const FLOW_ASSET_PICKER_SEARCH_SELECTOR = 'input.search-input,input[aria-label*="Search" i],input[placeholder*="Search" i],input[placeholder*="assets" i],input[placeholder*="Tìm kiếm" i],input[type="search"],input[role="searchbox"],.search-input input';

export const FLOW_FRAME_PICKER_RESOLVER_JS = `
  const visible = (e) => {
    if (!e || !e.isConnected) return false;
    const r = e.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || getComputedStyle(e).visibility === 'hidden') return false;
    let cur = e;
    for (let d = 0; d < 8 && cur && cur !== document.body; d += 1) {
      const cls = String(cur.className || '');
      if (cls.includes('exit-animation') || cls.includes('ng-animating-leave')) return false;
      const st = getComputedStyle(cur);
      if (st.pointerEvents === 'none' || parseFloat(st.opacity || '1') <= 0.05) return false;
      cur = cur.parentElement;
    }
    return true;
  };
  const findPickerRoot = () => {
    const primary = [...document.querySelectorAll(${JSON.stringify(FLOW_ASSET_PICKER_ROOT_SELECTOR)})].filter(visible);
    if (primary.length) return primary.find((p) => !primary.some((other) => other !== p && p.contains(other))) || primary[0];
    const panes = [...document.querySelectorAll('.mobile-overlay,.cdk-overlay-pane,[role="dialog"],[role="menu"],[popover],mat-dialog-container')].filter((p) => visible(p) && p.getBoundingClientRect().width >= 240);
    const matchingPanes = panes.filter((p) =>
      p.querySelector('flow-add-menu-asset-item')
      || [...p.querySelectorAll(${JSON.stringify(FLOW_ASSET_PICKER_SEARCH_SELECTOR)})].some(visible)
      || [...p.querySelectorAll('button')].some((b) => visible(b) && (b.classList.contains('detail-add-to-prompt-btn') || /^(Thêm vào câu lệnh|Add to prompt|Chọn|Select|Xác nhận|Confirm)$/i.test((b.innerText || '').trim())))
    );
    if (matchingPanes.length) {
      return matchingPanes.find((p) => !matchingPanes.some((other) => other !== p && p.contains(other))) || matchingPanes[0];
    }
    const confirmBtn = [...document.querySelectorAll('button')].find((b) => visible(b) && (b.classList.contains('detail-add-to-prompt-btn') || /^(Thêm vào câu lệnh|Add to prompt|Chọn|Select|Xác nhận|Confirm)$/i.test((b.innerText || '').trim())));
    const pickerInput = [...document.querySelectorAll('input')].find((i) => visible(i) && /tìm kiếm thành phần|tìm kiếm|search ingredients|search assets/i.test((i.placeholder || '') + ' ' + (i.getAttribute('aria-label') || '')));
    const anchor = confirmBtn || pickerInput;
    if (!anchor) return null;
    let cur = anchor.parentElement;
    let best = null;
    for (let d = 0; d < 12 && cur && cur !== document.body; d += 1) {
      const r = cur.getBoundingClientRect();
      if (r.width >= window.innerWidth * 0.96 && r.height >= window.innerHeight * 0.96) break;
      if (r.width >= 240 && r.height >= 180 && (cur.querySelectorAll('img').length > 0 || cur.querySelector('input'))) {
        best = cur;
        if ((!confirmBtn || cur.contains(confirmBtn)) && (!pickerInput || cur.contains(pickerInput)) && cur.querySelectorAll('img').length >= 1) return cur;
      }
      cur = cur.parentElement;
    }
    return best;
  };
  const findPickerRows = (root) => {
    const native = [...root.querySelectorAll('flow-add-menu-asset-item')];
    if (native.length) return native;
    return [...root.querySelectorAll('[role="option"],[role="listitem"],li,button,div[tabindex]')].filter((el) => {
      const imgs = [...el.querySelectorAll('img')];
      if (imgs.length !== 1) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.height <= 140 && !el.querySelector('video');
    });
  };
`;

/**
 * Page-side function source: `(${FLOW_FRAME_PICKER_SELECT_EXACT_SRC})(mediaId, expectedFp, expectedProjectId)`.
 * Atomically verifies project route, scans visible rows inside Flow's frame picker
 * (`<flow-add-menu-popover-content>`), matches ONLY by exact UUID or exact full `/asb/`
 * fingerprint (failing closed on ambiguity), and clicks the row's semantic button.
 */
export const FLOW_FRAME_PICKER_SELECT_EXACT_SRC = `function (id, fp, projectId) {
  if (!location.pathname.includes('/project/' + projectId) || location.pathname.includes('/edit/')) {
    return { state: 'missing', search: false };
  }
  ${FLOW_FRAME_PICKER_RESOLVER_JS}
  const root = findPickerRoot();
  if (!root) return { state: 'missing', search: false };
  const search = [...root.querySelectorAll(${JSON.stringify(FLOW_ASSET_PICKER_SEARCH_SELECTOR)})].filter(visible).length === 1;
  const fingerprint = (u) => u?.match(/\\/asb\\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/)?.[1];
  const uuid = (u) => (
    u?.match(/\\/(?:image|media)\\/([0-9a-f-]{36})(?:[/?#]|$)/i)?.[1]
    || u?.match(/getMediaUrlRedirect\\?name=([0-9a-f-]{36})/i)?.[1]
  )?.toLowerCase();
  const targetId = String(id || '').toLowerCase();
  const exact = findPickerRows(root).filter((row) => {
    const imgs = [...row.querySelectorAll('img')];
    const idEls = [row, row.closest?.('button'), ...row.querySelectorAll('[data-media-id],[data-asset-id],[data-id]'), ...imgs].filter(Boolean);
    const ids = idEls
      .flatMap((e) => ['data-media-id', 'data-asset-id', 'data-id'].map((k) => e.getAttribute?.(k)?.toLowerCase()))
      .filter(Boolean);
    const bgUrls = [row, ...row.querySelectorAll('.asset-thumbnail,[style*="background"]')]
      .map((e) => getComputedStyle(e).backgroundImage || '')
      .filter((v) => v && v !== 'none');
    const urls = [...imgs.flatMap((i) => [i.currentSrc, i.src, i.getAttribute('src'), i.getAttribute('data-src')]), ...bgUrls].filter(Boolean);
    return ids.includes(targetId) || urls.some((u) => uuid(u) === targetId || (fp && fingerprint(u) === fp));
  });
  if (exact.length > 1) return { state: 'ambiguous', search };
  if (exact.length !== 1) return { state: 'missing', search };
  const row = exact[0];
  const thumb = row.querySelector('.asset-thumbnail,img');
  if (!row.isConnected || !thumb || !visible(thumb)) return { state: 'missing', search };
  const clickTarget = row.closest?.('button') || row;
  // Record the detail preview shown BEFORE we change the selection. If the exact row
  // was not already active, that preview belongs to another asset (usually row 0) and
  // must never be accepted later as the exact asset's fresh /asb/ token.
  const wasActive = clickTarget.classList?.contains('asset-item-active') || clickTarget.getAttribute?.('aria-selected') === 'true';
  const priorDetailFps = [...root.querySelectorAll('img')]
    .filter((img) => !img.closest('flow-add-menu-asset-item'))
    .flatMap((img) => [img.currentSrc, img.src, img.getAttribute('src')])
    .map((u) => fingerprint(u))
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i);
  clickTarget.click();
  return { state: 'selected', search, wasActive: Boolean(wasActive), priorDetailFps };
}`;

/**
 * Page-side function source: `(${FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC})(mediaId, expectedFp, expectedProjectId, forceDomClick)`.
 * Fail-closed confirm helper for Flow's frame picker (`<flow-add-menu-popover-content>`).
 * Flow opens the picker with row 0 already `.asset-item-active` (`aria-selected="true"`)
 * and `button.detail-add-to-prompt-btn` already enabled. Never click confirm until
 * Angular commits selection to the exact requested `mediaId`/`expectedFp` (preventing
 * 0ms race commits of stale row 0), and return `{ x, y }` so callers can also fall
 * back to a real CDP pointer click if a synthetic `.click()` does not dismiss the picker.
 * `staleFps` lists detail-preview fingerprints observed BEFORE the exact row was
 * selected. When verified, `detailFp` reports the /asb/ token Flow shows for the exact
 * asset (which may be a fresh token different from the gallery tile's), so callers can
 * verify the bound frame chip against it.
 */
export const FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC = `function (id, fp, projectId, forceDomClick, staleFps) {
  if (!location.pathname.includes('/project/' + projectId) || location.pathname.includes('/edit/')) {
    return { state: 'closed' };
  }
  ${FLOW_FRAME_PICKER_RESOLVER_JS}
  const root = findPickerRoot();
  if (!root) return { state: 'closed' };
  const cleanBtnText = (b) => {
    const clone = b.cloneNode(true);
    clone.querySelectorAll?.('mat-icon,i.google-symbols,.google-symbols,i.material-icons').forEach((el) => el.remove());
    return (clone.textContent || b.innerText || '').normalize('NFC').replace(/\\s+/g, ' ').trim();
  };
  const buttons = [...root.querySelectorAll('button')].filter((b) =>
    visible(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true'
    && (
      b.classList.contains('detail-add-to-prompt-btn')
      || /^(Thêm vào câu lệnh|Add to prompt|Xác nhận|Confirm|Chọn|Select)$/i.test(cleanBtnText(b))
      || /^(Thêm vào câu lệnh|Add to prompt)$/i.test((b.getAttribute('aria-label') || '').normalize('NFC').replace(/\\s+/g, ' ').trim())
    ),
  );
  if (buttons.length !== 1) return { state: 'no-confirm-button' };

  const fingerprint = (u) => u?.match(/\\/asb\\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/)?.[1];
  const uuid = (u) => (
    u?.match(/\\/(?:image|media)\\/([0-9a-f-]{36})(?:[/?#]|$)/i)?.[1]
    || u?.match(/getMediaUrlRedirect\\?name=([0-9a-f-]{36})/i)?.[1]
  )?.toLowerCase();
  const targetId = String(id || '').toLowerCase();
  const extractUrls = (el) => {
    const imgs = el.tagName === 'IMG' ? [el] : [...el.querySelectorAll('img')];
    const bgUrls = [el, ...el.querySelectorAll('.asset-thumbnail,[style*="background"]')]
      .map((e) => getComputedStyle(e).backgroundImage || '')
      .filter((v) => v && v !== 'none');
    return [...imgs.flatMap((i) => [i.currentSrc, i.src, i.getAttribute('src'), i.getAttribute('data-src')]), ...bgUrls].filter(Boolean);
  };
  const matchesTarget = (el) => {
    if (!el) return false;
    const imgs = el.tagName === 'IMG' ? [el] : [...el.querySelectorAll('img')];
    const idEls = [el, el.closest?.('button'), ...el.querySelectorAll('[data-media-id],[data-asset-id],[data-id]'), ...imgs].filter(Boolean);
    const ids = idEls
      .flatMap((e) => ['data-media-id', 'data-asset-id', 'data-id'].map((k) => e.getAttribute?.(k)?.toLowerCase()))
      .filter(Boolean);
    const urls = extractUrls(el);
    return ids.includes(targetId) || urls.some((u) => uuid(u) === targetId || (fp && fingerprint(u) === fp));
  };

  const activeRows = [...root.querySelectorAll('button.asset-item.asset-item-active, button.asset-item[aria-selected="true"], [role="option"][aria-selected="true"]')];
  const detailImgs = [...root.querySelectorAll('img.detail-preview-image, img')].filter((img) =>
    !img.closest('flow-add-menu-asset-item') && visible(img),
  );
  const activeMatched = activeRows.length === 1 && matchesTarget(activeRows[0]);
  const detailMatched = detailImgs.length > 0 && detailImgs.some((img) => matchesTarget(img));
  // Strong identity: the active row names the exact UUID (data-media-id or a
  // /image/<uuid> thumbnail URL), independent of any /asb/ fingerprint.
  const matchesTargetStrong = (el) => {
    if (!el) return false;
    const imgs = el.tagName === 'IMG' ? [el] : [...el.querySelectorAll('img')];
    const idEls = [el, ...el.querySelectorAll('[data-media-id],[data-asset-id],[data-id]'), ...imgs].filter(Boolean);
    const ids = idEls
      .flatMap((e) => ['data-media-id', 'data-asset-id', 'data-id'].map((k) => e.getAttribute?.(k)?.toLowerCase()))
      .filter(Boolean);
    return ids.includes(targetId) || extractUrls(el).some((u) => uuid(u) === targetId);
  };
  const detailFps = detailImgs.flatMap((img) => extractUrls(img)).map(fingerprint).filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i);
  // Mounted gallery tiles (outside the picker and composer) that claim a token.
  const promptBox = document.querySelector('flow-prompt-box');
  const galleryOwners = (token) => [...document.querySelectorAll('[data-media-id]')]
    .filter((tile) => !root.contains(tile) && !(promptBox && promptBox.contains(tile)))
    .filter((tile) => {
      const media = /^(IMG|VIDEO)$/.test(tile.tagName) ? [tile] : [...tile.querySelectorAll('img, video')];
      return media.some((m) => [m.currentSrc, m.src, m.getAttribute('src')].some((u) => fingerprint(u) === token));
    })
    .map((tile) => String(tile.getAttribute('data-media-id') || '').toLowerCase());
  const stale = Array.isArray(staleFps) ? staleFps : [];
  const ownedByOtherRow = (token) => findPickerRows(root).some((row) =>
    !matchesTarget(row) && extractUrls(row).some((u) => fingerprint(u) === token));
  // Flow re-serves the selected asset under a FRESH /asb/ token in the detail
  // preview (and then in the bound frame chip) that differs from the gallery
  // tile's token (live 2026-12-06). Accept that token as the exact asset's
  // identity only when: the single active row names the exact UUID, the preview
  // shows exactly one token, that token was not the preview shown before our
  // selection (stale row 0), and no mounted gallery tile of another asset owns it.
  const freshDetailFp = activeMatched && (matchesTargetStrong(activeRows[0]) || Boolean(fp)) && detailFps.length === 1
    && !stale.includes(detailFps[0])
    && !ownedByOtherRow(detailFps[0])
    && !galleryOwners(detailFps[0]).some((owner) => owner !== targetId)
    ? detailFps[0]
    : undefined;

  let verified = false;
  let detailFp;
  if (fp) {
    verified = detailImgs.length > 0
      ? detailMatched && (activeRows.length === 0 || activeMatched)
      : activeMatched;
    if (verified && detailMatched) detailFp = fp;
  } else if (activeMatched) {
    // When expectedAsbFp is unavailable, accept activeMatched unless the visible detail
    // preview image matches a DIFFERENT unselected row's /asb/ token (stale row-0 preview).
    const staleDetailConflict = detailFps.length > 0 && !detailMatched && findPickerRows(root).some((row) => {
      const btn = row.closest?.('button') || row;
      if (activeRows.includes(btn) || matchesTarget(row)) return false;
      return extractUrls(row).some((u) => {
        const rowFp = fingerprint(u);
        return Boolean(rowFp && detailFps.includes(rowFp));
      });
    });
    verified = !staleDetailConflict;
    if (verified) detailFp = freshDetailFp;
  }
  if (!verified && freshDetailFp) {
    verified = true;
    detailFp = freshDetailFp;
  }
  if (!verified) {
    return { state: 'selection-pending' };
  }

  const btn = buttons[0];
  const rect = btn.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  if (forceDomClick) {
    btn.click();
    return { state: 'confirmed', x, y, detailFp };
  }
  return { state: 'ready', x, y, detailFp };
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
