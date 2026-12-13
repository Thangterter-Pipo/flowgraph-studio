// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FLOW_FIND_ADD_TO_PROMPT_MENU_ITEM_SRC,
  FLOW_FIND_TILE_MORE_BUTTON_SRC,
  FLOW_SCROLL_GALLERY_STEP_SRC,
  FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC,
} from '../../src/background/flowStartFrameBind';

const MEDIA_A = '11111111-1111-4111-8111-111111111111';
const FP_A = 'AGalleryFastPathAsbToken1234567890';

const scrollTileClear = new Function(`return (${FLOW_SCROLL_TILE_CLEAR_OF_COMPOSER_SRC});`)() as (
  mediaId: string,
  expectedFp?: string,
) => { ok: boolean; reason?: string; x?: number; y?: number };

const findMoreBtn = new Function(`return (${FLOW_FIND_TILE_MORE_BUTTON_SRC});`)() as (
  mediaId: string,
  forceDomClick?: boolean,
  expectedFp?: string,
) => { ok: boolean; reason?: string; x?: number; y?: number; openedDirectly?: boolean; pointerReady?: boolean };

const findAddToPrompt = new Function(`return (${FLOW_FIND_ADD_TO_PROMPT_MENU_ITEM_SRC});`)() as (
  forceDomClick?: boolean,
) => { ok: boolean; reason?: string; x?: number; y?: number; clickedDirectly?: boolean; pointerReady?: boolean };

const scrollGalleryStep = new Function(`return (${FLOW_SCROLL_GALLERY_STEP_SRC});`)() as (
  direction: 'down' | 'top',
) => { ok: boolean; moved: boolean; atBottom: boolean; scrollTop: number };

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

describe('Direct All media gallery tile reference fast-path', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('matches a gallery tile by data-media-id or exact /asb/ fingerprint while ignoring prompt-box chips', () => {
    document.body.innerHTML = `
      <flow-prompt-box>
        <img data-media-id="${MEDIA_A}" src="https://flow.google.com/asb/${FP_A}=s128" />
      </flow-prompt-box>
      <div id="gallery">
        <flow-image-tile id="tile-a">
          <img id="img-a" src="https://flow.google.com/asb/${FP_A}=s512" />
          <button id="more-a" aria-label="More options"><mat-icon class="google-symbols">more_vert</mat-icon></button>
        </flow-image-tile>
      </div>
    `;
    const tile = document.getElementById('tile-a')!;
    const img = document.getElementById('img-a')!;
    const more = document.getElementById('more-a')!;
    mockRect(tile, { x: 40, y: 120, w: 220, h: 280 });
    mockRect(img, { x: 40, y: 120, w: 220, h: 280 });
    mockRect(more, { x: 225, y: 130, w: 28, h: 28 });

    const located = scrollTileClear(MEDIA_A, FP_A);
    expect(located.ok).toBe(true);
    expect(located.x).toBe(150);

    const clickSpy = vi.fn();
    more.addEventListener('click', clickSpy);
    const moreRes = findMoreBtn(MEDIA_A, true, FP_A);
    expect(moreRes).toMatchObject({ ok: true, openedDirectly: true });
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('finds and clicks exact "Add to prompt" / "Thêm vào câu lệnh" menu item with icon, ignoring Animate/Edit/Delete and picker dialogs', () => {
    document.body.innerHTML = `
      <div class="cdk-overlay-pane" id="pickerPane">
        <flow-add-menu-popover-content>
          <button id="pickerAdd">Add to prompt</button>
        </flow-add-menu-popover-content>
      </div>
      <div class="cdk-overlay-pane" id="exitingMenu">
        <div role="menu" class="mat-mdc-menu-panel mat-menu-panel-exit-animation">
          <button role="menuitem" id="staleAdd">Add to prompt</button>
        </div>
      </div>
      <div class="cdk-overlay-pane" id="liveMenuPane">
        <div role="menu" class="mat-mdc-menu-panel" id="liveMenu">
          <button role="menuitem" id="btnAnimate"><mat-icon class="google-symbols">motion_blur</mat-icon> Tạo ảnh động</button>
          <button role="menuitem" id="btnEdit"><mat-icon class="google-symbols">edit</mat-icon> Chỉnh sửa</button>
          <button role="menuitem" id="btnAdd"><mat-icon class="google-symbols">add</mat-icon> Thêm vào câu lệnh</button>
          <button role="menuitem" id="btnDelete"><mat-icon class="google-symbols">delete</mat-icon> Xóa</button>
        </div>
      </div>
    `;
    mockRect(document.getElementById('pickerPane')!, { x: 100, y: 100, w: 400, h: 400 });
    mockRect(document.getElementById('liveMenuPane')!, { x: 240, y: 140, w: 220, h: 180 });
    mockRect(document.getElementById('liveMenu')!, { x: 240, y: 140, w: 220, h: 180 });
    for (const [id, y] of [['btnAnimate', 150], ['btnEdit', 185], ['btnAdd', 220], ['btnDelete', 255]] as const) {
      mockRect(document.getElementById(id)!, { x: 250, y, w: 200, h: 32 });
    }

    const addSpy = vi.fn();
    const editSpy = vi.fn();
    const pickerSpy = vi.fn();
    document.getElementById('btnAdd')!.addEventListener('click', addSpy);
    document.getElementById('btnEdit')!.addEventListener('click', editSpy);
    document.getElementById('pickerAdd')!.addEventListener('click', pickerSpy);

    const res = findAddToPrompt(true);
    expect(res).toMatchObject({ ok: true, clickedDirectly: true });
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(editSpy).not.toHaveBeenCalled();
    expect(pickerSpy).not.toHaveBeenCalled();
  });

  it('scrolls the main virtualized gallery viewport down and resets to top while ignoring overlays', () => {
    document.body.innerHTML = `
      <cdk-virtual-scroll-viewport id="mainGrid"></cdk-virtual-scroll-viewport>
      <div class="cdk-overlay-pane">
        <cdk-virtual-scroll-viewport id="overlayGrid"></cdk-virtual-scroll-viewport>
      </div>
    `;
    const main = document.getElementById('mainGrid') as HTMLElement;
    const overlay = document.getElementById('overlayGrid') as HTMLElement;
    mockRect(main, { x: 0, y: 60, w: 1200, h: 600 });
    mockRect(overlay, { x: 200, y: 200, w: 400, h: 300 });
    Object.defineProperty(main, 'scrollHeight', { value: 2400, configurable: true });
    Object.defineProperty(main, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(overlay, 'scrollHeight', { value: 1800, configurable: true });
    Object.defineProperty(overlay, 'clientHeight', { value: 300, configurable: true });
    main.scrollTop = 0;
    overlay.scrollTop = 0;

    const down1 = scrollGalleryStep('down');
    expect(down1).toMatchObject({ ok: true, moved: true, atBottom: false });
    expect(down1.scrollTop).toBeGreaterThanOrEqual(360);
    expect(overlay.scrollTop).toBe(0);

    const top = scrollGalleryStep('top');
    expect(top).toEqual({ ok: true, moved: true, atBottom: false, scrollTop: 0 });
    expect(main.scrollTop).toBe(0);
  });
});
