// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FLOW_FRAME_BINDING_SRC } from '../../src/background/flowFrameBinding';
import {
  FLOW_FIND_ANIMATE_MENU_ITEM_SRC,
  FLOW_FIND_TILE_MORE_BUTTON_SRC,
  FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC,
  FLOW_FRAME_PICKER_SELECT_EXACT_SRC,
  FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC,
} from '../../src/background/flowStartFrameBind';

const TARGET_ID = 'a29bc272-66d4-465f-9eca-728aa0f24bec';
const OTHER_ID = '650ca687-841b-4480-b20c-dbb1617c2c91';
const PROJECT_ID = '556f7e17-7e58-4c6e-b309-5f29fc2847af';
const EXACT_FP = 'ANqvLOagP3GngU_J9kLpQ2rStUvWxYz0123456';
const OTHER_FP = 'ANqvLOagDIFFERENTtoken9876543210abcdef';
const ASB_URL = `https://flow.google.com/asb/${EXACT_FP}=s1600-rw`;

const verifyFrame = new Function(`return (${FLOW_FRAME_BINDING_SRC});`)() as (
  id: string,
  project: string,
  slot?: 'start' | 'end',
  expectedAsbFp?: string,
) => { ok: boolean; reason?: string };

const findMoreButton = new Function(`return (${FLOW_FIND_TILE_MORE_BUTTON_SRC});`)() as (
  mediaId: string,
  forceDomClick?: boolean,
) => { ok: boolean; x?: number; y?: number; openedDirectly?: boolean; pointerReady?: boolean; reason?: string };

const findAnimateItem = new Function(`return (${FLOW_FIND_ANIMATE_MENU_ITEM_SRC});`)() as (
  forceDomClick?: boolean,
) => { ok: boolean; x?: number; y?: number; clickedDirectly?: boolean; pointerReady?: boolean; reason?: string };

const scrollTileClear = new Function(`return (${FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC});`)() as (
  mediaId: string,
) => { ok: boolean; x?: number; y?: number; reason?: string };

const selectExactInPicker = new Function(`return (${FLOW_FRAME_PICKER_SELECT_EXACT_SRC});`)() as (
  id: string,
  fp: string,
  projectId: string,
) => { state: 'selected' | 'missing' | 'ambiguous'; search: boolean };

const confirmExactInPicker = new Function(`return (${FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC});`)() as (
  id: string,
  fp: string,
  projectId: string,
  forceDomClick?: boolean,
) => { state: 'closed' | 'no-confirm-button' | 'selection-pending' | 'ready' | 'confirmed'; x?: number; y?: number };

function mockRect(el: Element, rect: { x: number; y: number; w: number; h: number }) {
  el.getBoundingClientRect = () => ({
    x: rect.x,
    y: rect.y,
    left: rect.x,
    top: rect.y,
    right: rect.x + rect.w,
    bottom: rect.y + rect.h,
    width: rect.w,
    height: rect.h,
    toJSON() {},
  }) as DOMRect;
}

function composerHtml(start: string, end = '') {
  return `<flow-prompt-box><div class="ingredient-bar-container">
    <div class="frame-trigger">${start}</div>
    <button aria-label="Hoán đổi"><mat-icon class="google-symbols">swap_horiz</mat-icon></button>
    <div class="frame-trigger">${end}</div>
  </div><div contenteditable="true"></div></flow-prompt-box>`;
}

beforeEach(() => {
  (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(
    `https://flow.google.com/project/${PROJECT_ID}`,
  );
  document.body.innerHTML = '';
  Object.defineProperty(window, 'innerWidth', { value: 1446, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 937, configurable: true });
});

describe('FLOW_FRAME_BINDING_SRC with off-screen virtualized tiles (expectedAsbFp)', () => {
  it('verifies exact /asb/ fingerprint from RPC when source gallery tile is virtualized off-screen', () => {
    document.body.innerHTML = composerHtml(`<flow-image-ingredient-chip><img src="${ASB_URL}"></flow-image-ingredient-chip>`);
    expect(verifyFrame(TARGET_ID, PROJECT_ID, 'start')).toEqual({ ok: false, reason: 'source-tile-missing' });
    expect(verifyFrame(TARGET_ID, PROJECT_ID, 'start', EXACT_FP)).toEqual({ ok: true });
  });

  it('fails closed when expectedAsbFp does not match exactly, is too short, or slot is empty', () => {
    document.body.innerHTML = composerHtml(`<flow-image-ingredient-chip><img src="${ASB_URL}"></flow-image-ingredient-chip>`);
    expect(verifyFrame(TARGET_ID, PROJECT_ID, 'start', OTHER_FP)).toEqual({ ok: false, reason: 'source-tile-missing' });
    expect(verifyFrame(TARGET_ID, PROJECT_ID, 'start', EXACT_FP.slice(0, 18))).toEqual({ ok: false, reason: 'source-tile-missing' });
    document.body.innerHTML = composerHtml('<button class="empty-chip">Bắt đầu</button>');
    expect(verifyFrame(TARGET_ID, PROJECT_ID, 'start', EXACT_FP)).toEqual({ ok: false, reason: 'slot-empty' });
  });

  it('never trusts expectedAsbFp if a mounted gallery tile with a different mediaId claims the same /asb/ token', () => {
    document.body.innerHTML = `<img data-media-id="${OTHER_ID}" src="${ASB_URL}">`
      + composerHtml(`<flow-image-ingredient-chip><img src="${ASB_URL}"></flow-image-ingredient-chip>`);
    expect(verifyFrame(TARGET_ID, PROJECT_ID, 'start', EXACT_FP)).toEqual({
      ok: false,
      reason: 'source-identity-ambiguous',
    });
  });
});

describe('FLOW_FIND_TILE_MORE_BUTTON_SRC hidden hover-overlay & occlusion safety', () => {
  function mountLiveStyleTile(opts: { overlayVisibility: string; overlayOpacity: string; hitTarget?: 'button' | 'img' }) {
    document.body.innerHTML = `
      <flow-image-tile>
        <div class="container">
          <img class="image" data-media-id="${TARGET_ID}" src="${ASB_URL}">
          <div class="hover-overlay" style="visibility:${opts.overlayVisibility};opacity:${opts.overlayOpacity};pointer-events:none;">
            <div class="hotbar-container">
              <button type="button" class="mat-mdc-menu-trigger" aria-label="Tuỳ chọn khác" style="display:flex;visibility:${opts.overlayVisibility};opacity:1;pointer-events:auto;">
                <mat-icon class="google-symbols">more_vert</mat-icon>
              </button>
            </div>
          </div>
        </div>
      </flow-image-tile>`;
    const img = document.querySelector('img')!;
    const btn = document.querySelector('button')!;
    mockRect(img, { x: 839, y: 200, w: 575, h: 323 });
    mockRect(btn, { x: 1374, y: 212, w: 28, h: 28 });
    document.elementFromPoint = vi.fn(() => (opts.hitTarget === 'button' ? btn : img));
    return { img, btn };
  }

  it('activates semantic button.click() instead of blind CDP click when hover-overlay is visibility:hidden', () => {
    const { btn } = mountLiveStyleTile({ overlayVisibility: 'hidden', overlayOpacity: '0', hitTarget: 'img' });
    const clickSpy = vi.fn();
    btn.addEventListener('click', clickSpy);

    const res = findMoreButton(TARGET_ID, false);
    expect(res).toEqual({ ok: true, openedDirectly: true, pointerReady: false });
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('activates semantic button.click() when elementFromPoint shows the button is occluded', () => {
    const { btn } = mountLiveStyleTile({ overlayVisibility: 'visible', overlayOpacity: '1', hitTarget: 'img' });
    const clickSpy = vi.fn();
    btn.addEventListener('click', clickSpy);

    const res = findMoreButton(TARGET_ID, false);
    expect(res).toEqual({ ok: true, openedDirectly: true, pointerReady: false });
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('returns pointer coordinates only when visible and hit-testable, and honors forceDomClick retry', () => {
    const { btn } = mountLiveStyleTile({ overlayVisibility: 'visible', overlayOpacity: '1', hitTarget: 'button' });
    const clickSpy = vi.fn();
    btn.addEventListener('click', clickSpy);

    const pointerRes = findMoreButton(TARGET_ID, false);
    expect(pointerRes).toEqual({ ok: true, x: 1388, y: 226, pointerReady: true });
    expect(clickSpy).toHaveBeenCalledTimes(0);

    const forcedRes = findMoreButton(TARGET_ID, true);
    expect(forcedRes).toEqual({ ok: true, openedDirectly: true, pointerReady: false });
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});

describe('FLOW_FIND_ANIMATE_MENU_ITEM_SRC menu scoping & DOM fallback', () => {
  it('ignores asset picker and Settings popovers in .cdk-overlay-pane', () => {
    document.body.innerHTML = `
      <div class="cdk-overlay-pane" id="pickerPane">
        <flow-add-menu-popover-content>
          <button>Khung hình bắt đầu</button>
          <flow-add-menu-asset-item></flow-add-menu-asset-item>
        </flow-add-menu-popover-content>
      </div>
      <div class="cdk-overlay-pane" id="settingsPane">
        <flow-toggles><button>Khung hình bắt đầu</button></flow-toggles>
      </div>`;
    mockRect(document.getElementById('pickerPane')!, { x: 400, y: 200, w: 500, h: 400 });
    mockRect(document.getElementById('settingsPane')!, { x: 400, y: 200, w: 300, h: 250 });
    expect(findAnimateItem(false)).toEqual({ ok: false, reason: 'tile-motion-item-not-found' });
  });

  it('locates Tạo ảnh động inside a real mat-menu and clicks semantically when forceDomClick=true', () => {
    document.body.innerHTML = `
      <div class="cdk-overlay-pane" id="menuPane">
        <div class="mat-mdc-menu-panel">
          <flow-menu-item>
            <button role="menuitem" class="flow-internal-menu-item">
              <mat-icon>motion_blur</mat-icon><span>Tạo ảnh động</span>
            </button>
          </flow-menu-item>
        </div>
      </div>`;
    const pane = document.getElementById('menuPane')!;
    const btn = document.querySelector('button.flow-internal-menu-item')!;
    mockRect(pane, { x: 1100, y: 240, w: 220, h: 180 });
    mockRect(btn, { x: 1110, y: 250, w: 200, h: 40 });
    document.elementFromPoint = vi.fn(() => btn);

    const clickSpy = vi.fn();
    btn.addEventListener('click', clickSpy);

    expect(findAnimateItem(false)).toEqual({ ok: true, x: 1210, y: 270, pointerReady: true });
    expect(clickSpy).toHaveBeenCalledTimes(0);

    expect(findAnimateItem(true)).toEqual({ ok: true, clickedDirectly: true, pointerReady: false });
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});

describe('FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC composer-occlusion avoidance', () => {
  it('nudges the virtualized scroller when a tile would sit behind flow-prompt-box', () => {
    document.body.innerHTML = `
      <div id="scroller" class="cdk-virtual-scrollable">
        <flow-image-tile id="tile">
          <img data-media-id="${TARGET_ID}" src="${ASB_URL}">
        </flow-image-tile>
      </div>
      <flow-prompt-box id="composer"></flow-prompt-box>`;
    const scroller = document.getElementById('scroller')!;
    const tile = document.getElementById('tile')!;
    const img = document.querySelector('img')!;
    const composer = document.getElementById('composer')!;
    Object.defineProperty(scroller, 'scrollHeight', { value: 4000, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { value: 937, configurable: true });
    let scrollTop = 300;
    Object.defineProperty(scroller, 'scrollTop', {
      get: () => scrollTop,
      set: (v: number) => {
        const delta = v - scrollTop;
        scrollTop = v;
        tileTop -= delta;
      },
      configurable: true,
    });
    let tileTop = 620;
    tile.scrollIntoView = vi.fn();
    tile.getBoundingClientRect = () => ({
      x: 839, y: tileTop, left: 839, top: tileTop, right: 1414, bottom: tileTop + 323, width: 575, height: 323, toJSON() {},
    }) as DOMRect;
    mockRect(img, { x: 839, y: 620, w: 575, h: 323 });
    mockRect(composer, { x: 385, y: 736, w: 660, h: 169 });

    const res = scrollTileClear(TARGET_ID);
    expect(res.ok).toBe(true);
    expect(scrollTop).toBeGreaterThan(300);
    expect(tileTop + 323).toBeLessThanOrEqual(736 - 16);
  });
});

describe('FLOW_FRAME_PICKER_SELECT_EXACT_SRC fail-closed exact frame selection', () => {
  function mountPicker(rows: Array<{ src: string; id?: string }>) {
    document.body.innerHTML = `
      <div class="cdk-overlay-pane">
        <flow-add-menu-popover-content id="pickerRoot">
          <input class="search-input" placeholder="Tìm kiếm thành phần" />
          <cdk-virtual-scroll-viewport>
            ${rows.map((r, idx) => `
              <div>
                <button type="button" id="rowBtn-${idx}">
                  <flow-add-menu-asset-item ${r.id ? `data-media-id="${r.id}"` : ''}>
                    <img class="asset-thumbnail" src="${r.src}" />
                  </flow-add-menu-asset-item>
                </button>
              </div>
            `).join('')}
          </cdk-virtual-scroll-viewport>
        </flow-add-menu-popover-content>
      </div>`;
    mockRect(document.getElementById('pickerRoot')!, { x: 380, y: 120, w: 560, h: 520 });
    mockRect(document.querySelector('input.search-input')!, { x: 400, y: 140, w: 300, h: 36 });
    document.querySelectorAll('img.asset-thumbnail').forEach((img, idx) => {
      mockRect(img, { x: 400, y: 200 + idx * 72, w: 56, h: 56 });
    });
  }

  it('clicks the parent <button> of the exact matching /asb/ asset item', () => {
    mountPicker([
      { src: `https://flow.google.com/asb/${OTHER_FP}=s256` },
      { src: `https://flow.google.com/asb/${EXACT_FP}=s256` },
    ]);
    const wrongSpy = vi.fn();
    const rightSpy = vi.fn();
    document.getElementById('rowBtn-0')!.addEventListener('click', wrongSpy);
    document.getElementById('rowBtn-1')!.addEventListener('click', rightSpy);

    const res = selectExactInPicker(TARGET_ID, EXACT_FP, PROJECT_ID);
    expect(res).toEqual({ state: 'selected', search: true, wasActive: false, priorDetailFps: [] });
    expect(wrongSpy).toHaveBeenCalledTimes(0);
    expect(rightSpy).toHaveBeenCalledTimes(1);
  });

  it('fails closed on ambiguous duplicate /asb/ rows and on prefix-only mismatch', () => {
    mountPicker([
      { src: `https://flow.google.com/asb/${EXACT_FP}=s256` },
      { src: `https://flow.google.com/asb/${EXACT_FP}=s512` },
    ]);
    const spy0 = vi.fn();
    document.getElementById('rowBtn-0')!.addEventListener('click', spy0);
    expect(selectExactInPicker(TARGET_ID, EXACT_FP, PROJECT_ID)).toEqual({ state: 'ambiguous', search: true });
    expect(spy0).toHaveBeenCalledTimes(0);

    mountPicker([{ src: `https://flow.google.com/asb/${EXACT_FP.slice(0, 22)}DIFFERENT=s256` }]);
    expect(selectExactInPicker(TARGET_ID, EXACT_FP, PROJECT_ID)).toEqual({ state: 'missing', search: true });
  });

  it('fails closed when on /edit/<id> or another project', () => {
    mountPicker([{ src: `https://flow.google.com/asb/${EXACT_FP}=s256` }]);
    (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(
      `https://flow.google.com/project/${PROJECT_ID}/edit/${TARGET_ID}`,
    );
    expect(selectExactInPicker(TARGET_ID, EXACT_FP, PROJECT_ID)).toEqual({ state: 'missing', search: false });
  });

  it('matches localized Vietnamese .mobile-overlay picker on narrow 521px viewport', () => {
    Object.defineProperty(window, 'innerWidth', { value: 521, configurable: true });
    document.body.innerHTML = `
      <div class="cdk-overlay-connected-position-bounding-box">
        <div class="mobile-overlay" id="mobilePicker" aria-label="Thêm thành phần vào dự án">
          <input class="search-input" placeholder="Tìm kiếm thành phần" />
          <cdk-virtual-scroll-viewport>
            <button type="button" role="option" id="mRow0" class="asset-item asset-item-active" aria-selected="true">
              <flow-add-menu-asset-item>
                <div class="asset-thumbnail"><img class="asset-thumbnail-image" src="https://flow.google.com/asb/${OTHER_FP}=s512-rw" /></div>
              </flow-add-menu-asset-item>
            </button>
            <button type="button" role="option" id="mRow1" class="asset-item" aria-selected="false">
              <flow-add-menu-asset-item>
                <div class="asset-thumbnail"><img class="asset-thumbnail-image" src="https://flow-content.google/image/${TARGET_ID}" /></div>
              </flow-add-menu-asset-item>
            </button>
          </cdk-virtual-scroll-viewport>
        </div>
      </div>`;
    mockRect(document.getElementById('mobilePicker')!, { x: 0, y: 0, w: 521, h: 900 });
    mockRect(document.querySelector('input.search-input')!, { x: 16, y: 56, w: 480, h: 36 });
    document.querySelectorAll('.asset-thumbnail').forEach((el, idx) => {
      mockRect(el, { x: 16, y: 120 + idx * 56, w: 40, h: 40 });
    });

    const spy0 = vi.fn();
    const spy1 = vi.fn();
    document.getElementById('mRow0')!.addEventListener('click', spy0);
    document.getElementById('mRow1')!.addEventListener('click', spy1);

    expect(selectExactInPicker(TARGET_ID, EXACT_FP, PROJECT_ID)).toEqual({ state: 'selected', search: true, wasActive: false, priorDetailFps: [] });
    expect(spy0).toHaveBeenCalledTimes(0);
    expect(spy1).toHaveBeenCalledTimes(1);
    // Mobile overlay has no desktop confirm button -> caller waits/double-click commits without error.
    expect(confirmExactInPicker(TARGET_ID, EXACT_FP, PROJECT_ID, false)).toEqual({ state: 'no-confirm-button' });
  });
});

describe('FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC 0ms stale-row-0 confirm race protection', () => {
  function mountDesktopPicker(opts: { activeIdx: 0 | 1; detailSrc: string; row1Src?: string }) {
    document.body.innerHTML = `
      <div class="cdk-overlay-pane">
        <flow-add-menu-popover-content id="pickerRoot">
          <input class="search-input" placeholder="Tìm kiếm thành phần" />
          <cdk-virtual-scroll-viewport>
            <button type="button" role="option" id="rowBtn-0" class="asset-item ${opts.activeIdx === 0 ? 'asset-item-active' : ''}" aria-selected="${opts.activeIdx === 0}">
              <flow-add-menu-asset-item>
                <div class="asset-thumbnail"><img class="asset-thumbnail-image" src="https://flow.google.com/asb/${OTHER_FP}=s512-rw" /></div>
              </flow-add-menu-asset-item>
            </button>
            <button type="button" role="option" id="rowBtn-1" class="asset-item ${opts.activeIdx === 1 ? 'asset-item-active' : ''}" aria-selected="${opts.activeIdx === 1}">
              <flow-add-menu-asset-item>
                <div class="asset-thumbnail"><img class="asset-thumbnail-image" src="${opts.row1Src ?? `https://flow-content.google/image/${TARGET_ID}`}" /></div>
              </flow-add-menu-asset-item>
            </button>
          </cdk-virtual-scroll-viewport>
          <div class="detail-pane">
            <img class="detail-preview-image" src="${opts.detailSrc}" />
            <button type="button" id="confirmBtn" class="detail-add-to-prompt-btn">Thêm vào câu lệnh</button>
          </div>
        </flow-add-menu-popover-content>
      </div>`;
    mockRect(document.getElementById('pickerRoot')!, { x: 177, y: 200, w: 640, h: 520 });
    mockRect(document.querySelector('input.search-input')!, { x: 185, y: 210, w: 220, h: 36 });
    mockRect(document.querySelector('img.detail-preview-image')!, { x: 431, y: 260, w: 368, h: 205 });
    mockRect(document.getElementById('confirmBtn')!, { x: 431, y: 679, w: 368, h: 34 });
  }

  it('refuses to click confirm while stale row 0 is still active before Angular CD finishes', () => {
    mountDesktopPicker({
      activeIdx: 0,
      detailSrc: `https://flow.google.com/asb/${OTHER_FP}=s512-rw`,
    });
    const confirmSpy = vi.fn();
    document.getElementById('confirmBtn')!.addEventListener('click', confirmSpy);

    expect(confirmExactInPicker(TARGET_ID, EXACT_FP, PROJECT_ID, true)).toEqual({ state: 'selection-pending' });
    expect(confirmSpy).toHaveBeenCalledTimes(0);
  });

  it('returns ready coords and clicks confirm only after active row and detail preview commit to exact target', () => {
    mountDesktopPicker({
      activeIdx: 1,
      detailSrc: `https://flow.google.com/asb/${EXACT_FP}=s1600-rw`,
    });
    const confirmSpy = vi.fn();
    document.getElementById('confirmBtn')!.addEventListener('click', confirmSpy);

    expect(confirmExactInPicker(TARGET_ID, EXACT_FP, PROJECT_ID, false)).toEqual({
      state: 'ready',
      x: 615,
      y: 696,
      detailFp: EXACT_FP,
    });
    expect(confirmSpy).toHaveBeenCalledTimes(0);

    expect(confirmExactInPicker(TARGET_ID, EXACT_FP, PROJECT_ID, true)).toEqual({
      state: 'confirmed',
      x: 615,
      y: 696,
      detailFp: EXACT_FP,
    });
    expect(confirmSpy).toHaveBeenCalledTimes(1);
  });

  it('without expectedAsbFp still blocks confirm if detail preview belongs to stale unselected row 0, and confirms once updated', () => {
    mountDesktopPicker({
      activeIdx: 1,
      detailSrc: `https://flow.google.com/asb/${OTHER_FP}=s512-rw`,
    });
    expect(confirmExactInPicker(TARGET_ID, '', PROJECT_ID, true)).toEqual({ state: 'selection-pending' });

    mountDesktopPicker({
      activeIdx: 1,
      detailSrc: `https://flow.google.com/asb/${EXACT_FP}=s1600-rw`,
    });
    expect(confirmExactInPicker(TARGET_ID, '', PROJECT_ID, true)).toEqual({
      state: 'confirmed',
      x: 615,
      y: 696,
      detailFp: EXACT_FP,
    });
  });
});

describe('service-worker start/end frame binding hardening wiring', () => {
  const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');

  it('recovers via bindFrameSlotViaPicker in both bindRealtimeStartImage and generateViaFlowTab before emitting slot-empty', () => {
    const startBinder = sw.slice(
      sw.indexOf('async function bindRealtimeStartImage('),
      sw.indexOf('async function bindRealtimeEndImage('),
    );
    const endBinder = sw.slice(
      sw.indexOf('async function bindRealtimeEndImage('),
      sw.indexOf('async function bindFrameSlotViaPicker('),
    );
    const pickerFn = sw.slice(
      sw.indexOf('async function bindFrameSlotViaPicker('),
      sw.indexOf('async function bindRealtimeVideoInput('),
    );
    const i2vRecovery = sw.slice(
      sw.indexOf("if (payload.kind === 'i2v' && !exactStartAlreadyBound)"),
      sw.indexOf('const safePrompt = expectedSubmittedPrompt(prompt);'),
    );

    // Preflight start-frame binder falls back to Start slot picker even after tile Animate click missed
    expect(startBinder).toContain('FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC');
    expect(startBinder).toContain('FLOW_FIND_TILE_MORE_BUTTON_SRC');
    expect(startBinder).toContain('FLOW_FIND_ANIMATE_MENU_ITEM_SRC');
    expect(startBinder).toContain('bindFrameSlotViaPicker');
    expect(startBinder).toContain('clearStaleEndOnModeSwitch: true');

    // Submit-time I2V recovery also falls back to bindFrameSlotViaPicker when tile menu leaves slot-empty
    expect(i2vRecovery).toContain('FLOW_FIND_TILE_MORE_BUTTON_SRC');
    expect(i2vRecovery).toContain('FLOW_FIND_ANIMATE_MENU_ITEM_SRC');
    expect(i2vRecovery).toContain('bindFrameSlotViaPicker');
    expect(i2vRecovery).toContain("clearStaleEndOnModeSwitch: true");
    expect(i2vRecovery).toContain('Upstream image ${startImageId} was not bound as the Flow video start image');

    // End-frame binder shares the exact same hardened picker helper
    expect(endBinder).toContain('bindFrameSlotViaPicker');
    expect(endBinder).toContain("slot: 'end'");

    // Shared picker clears promoted chips on VIDEO_REFERENCES -> VIDEO_FRAMES switch,
    // refreshes /asb/ via Zzl0ze RPC + reload, resets search, scrolls virtual viewport
    // with hidden-tab BeginMainFrame pumping, verifies exact active selection before
    // confirming, and always closes overlays
    expect(pickerFn).toContain('FLOW_BATCH_RPC.PROJECT_MEDIA');
    expect(pickerFn).toContain('clearFilledSlot');
    expect(pickerFn).toContain('resetPickerSearchAndScroll');
    expect(pickerFn).toContain('FLOW_FRAME_PICKER_SELECT_EXACT_SRC');
    expect(pickerFn).toContain('FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC');
    expect(pickerFn).toContain('pumpHiddenVirtualScrollFrame');
    expect(pickerFn).toContain("dispatchEvent(new Event('scroll'))");
    expect(pickerFn).toMatch(/finally\s*\{\s*await closeOverlays\(\);\s*\}/);

    const pumpFn = sw.slice(
      sw.indexOf('async function pumpHiddenVirtualScrollFrame('),
      sw.indexOf('async function clearRealtimeFrameBindings('),
    );
    expect(pumpFn).toContain("document.visibilityState === 'hidden'");
    expect(pumpFn).toContain('Page.captureScreenshot');
    expect(pumpFn).not.toContain('Page.bringToFront');
  });
});
