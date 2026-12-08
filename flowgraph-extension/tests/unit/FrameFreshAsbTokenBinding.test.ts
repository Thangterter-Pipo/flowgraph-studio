// @vitest-environment happy-dom
// Regression: tpl-pro-before-after-morph-8s `bam-vid` End Frame failed closed with
// "Flow did not bind <id> as the End Frame (source-tile-missing)" (diagnostics
// fg-media-failed-cqmm37sq / fg-media-failed-4h24j3j8). Live DOM 2026-12-06: picker
// rows carry direct /image/<uuid>?Expires=… thumbnails; selecting the exact row makes
// the detail preview AND the bound frame chip use a FRESH /asb/ token that differs from
// the gallery tile's token for the same mediaId. The verifier only knew the gallery
// token, so a correct binding was rejected. The fix proves the fresh token from the
// picker (exact-UUID active row, non-stale, unowned, stable) and accepts it — while
// still failing closed on any token owned by a different asset.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FLOW_FRAME_BINDING_SRC } from '../../src/background/flowFrameBinding';
import {
  FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC,
  FLOW_FRAME_PICKER_SELECT_EXACT_SRC,
} from '../../src/background/flowStartFrameBind';
import {
  clearVerifiedFrameFps,
  rememberVerifiedFrameFps,
  verifiedFrameFps,
} from '../../src/background/flowFrameFingerprints';

const PROJECT_ID = '58465a0c-66f5-4ec4-97c7-1ecb89b9d080';
const START_ID = 'b7c940d8-0000-4000-8000-000000000001';
const END_ID = '52f66276-57bc-441b-be3d-f61d83f2b840';
const ROW0_ID = '21344b62-fede-41af-8389-e3fbe09077d7';
const GALLERY_END_FP = 'ANqvLOYCDzqPXGGk4uWyUbCnlSkHSq2nwbdJ';
const FRESH_END_FP = 'ANqvLOY5EgHJawzpzQQE8D0kDZ1PIW-fMy4U';
const GALLERY_START_FP = 'ANqvLOaNctCgNmStartTokenAbcdef012345';
const ROW0_FP = 'ANqvLOaqCgiF-ORow0TokenAbcdef0123456';

type VerifyResult = { ok: boolean; reason?: string };
const verifyFrame = new Function(`return (${FLOW_FRAME_BINDING_SRC});`)() as (
  id: string,
  project: string,
  slot?: 'start' | 'end',
  expectedAsbFp?: string | string[],
) => VerifyResult;
const selectExact = new Function(`return (${FLOW_FRAME_PICKER_SELECT_EXACT_SRC});`)() as (
  id: string,
  fp: string,
  projectId: string,
) => { state: string; search: boolean; wasActive?: boolean; priorDetailFps?: string[] };
const confirmExact = new Function(`return (${FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC});`)() as (
  id: string,
  fp: string,
  projectId: string,
  forceDomClick?: boolean,
  staleFps?: string[],
) => { state: string; x?: number; y?: number; detailFp?: string };

function mockRect(el: Element, rect: { x: number; y: number; w: number; h: number }) {
  el.getBoundingClientRect = () => ({
    x: rect.x, y: rect.y, left: rect.x, top: rect.y, right: rect.x + rect.w, bottom: rect.y + rect.h,
    width: rect.w, height: rect.h, toJSON() {},
  }) as DOMRect;
}

const asb = (fp: string, size = 's1600-rw') => `https://flow.google.com/asb/${fp}=${size}`;
const signed = (id: string) => `https://flow-content.google/image/${id}?Expires=1796576533&KeyName=labs-flow-prod-cdn-key&Signature=abc`;

function galleryHtml(endTileFp = GALLERY_END_FP) {
  return `<div id="gallery">
    <flow-image-tile><img data-media-id="${ROW0_ID}" src="${asb(ROW0_FP, 's512')}" /></flow-image-tile>
    <flow-image-tile><img data-media-id="${START_ID}" src="${asb(GALLERY_START_FP, 's512')}" /></flow-image-tile>
    <flow-image-tile><img data-media-id="${END_ID}" src="${asb(endTileFp, 's512')}" /></flow-image-tile>
  </div>`;
}

function composerHtml(startFp: string | null, endFp: string | null) {
  const chip = (fp: string) => `<flow-image-ingredient-chip><button class="chip-container" aria-label="Thành phần tạo hình ảnh">
      <div class="chip-image-wrapper"><img alt="Hình ảnh thành phần" class="chip-image cropped" src="${asb(fp)}" /></div></button></flow-image-ingredient-chip>`;
  return `<flow-prompt-box><div class="ingredient-bar-container">
    <div class="frame-trigger">${startFp ? chip(startFp) : '<button type="button" class="empty-chip"> Bắt đầu </button>'}</div>
    <button aria-label="Hoán đổi khung hình đầu tiên và cuối cùng"><mat-icon class="google-symbols">swap_horiz</mat-icon></button>
    <div class="frame-trigger">${endFp ? chip(endFp) : '<button type="button" class="empty-chip"> Kết thúc </button>'}</div>
  </div><div contenteditable="true"></div></flow-prompt-box>`;
}

// Live-shaped desktop picker: rows use signed /image/<uuid> URLs; the detail preview
// shows the active row's /asb/ token (row 0 = its gallery token, END = a fresh token).
function pickerHtml(activeId: string, detailFp: string | null, extraDetailFp?: string) {
  const row = (id: string, idx: number) => `<button type="button" role="option" id="row-${idx}" class="asset-item ${activeId === id ? 'asset-item-active' : ''}" aria-selected="${activeId === id}">
      <flow-add-menu-asset-item><div class="asset-thumbnail"><img alt="" class="asset-thumbnail-image" src="${signed(id)}" /></div>
      <div class="asset-text"><span class="asset-title">t${idx}</span></div></flow-add-menu-asset-item></button>`;
  return `<div class="cdk-overlay-pane"><flow-add-menu-popover-content id="pickerRoot">
      <input class="search-input" placeholder="Tìm kiếm thành phần" />
      <cdk-virtual-scroll-viewport>${[ROW0_ID, START_ID, END_ID].map(row).join('')}</cdk-virtual-scroll-viewport>
      <div class="detail-pane">
        ${detailFp ? `<img class="detail-preview-image" id="detail" src="${asb(detailFp)}" />` : ''}
        ${extraDetailFp ? `<img class="detail-preview-image" id="detail2" src="${asb(extraDetailFp)}" />` : ''}
        <button type="button" id="confirmBtn" class="detail-add-to-prompt-btn">Thêm vào câu lệnh</button>
      </div>
    </flow-add-menu-popover-content></div>`;
}

function mount(html: string) {
  document.body.innerHTML = html;
  const root = document.getElementById('pickerRoot');
  if (root) mockRect(root, { x: 177, y: 200, w: 640, h: 520 });
  const search = document.querySelector('input.search-input');
  if (search) mockRect(search, { x: 185, y: 210, w: 220, h: 36 });
  document.querySelectorAll('.asset-thumbnail').forEach((el, idx) => mockRect(el, { x: 185, y: 260 + idx * 56, w: 40, h: 40 }));
  document.querySelectorAll('img.detail-preview-image').forEach((el) => mockRect(el, { x: 431, y: 260, w: 368, h: 205 }));
  const confirm = document.getElementById('confirmBtn');
  if (confirm) mockRect(confirm, { x: 431, y: 679, w: 368, h: 34 });
}

beforeEach(() => {
  (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(`https://flow.google.com/project/${PROJECT_ID}`);
  document.body.innerHTML = '';
  Object.defineProperty(window, 'innerWidth', { value: 1446, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 937, configurable: true });
  clearVerifiedFrameFps();
});

describe('End Frame bound under a fresh /asb/ token (before/after morph regression)', () => {
  it('reproduces the live failure: gallery-only fingerprint rejects the correct fresh-token End chip', () => {
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, FRESH_END_FP));
    expect(verifyFrame(START_ID, PROJECT_ID, 'start', GALLERY_START_FP)).toEqual({ ok: true });
    expect(verifyFrame(END_ID, PROJECT_ID, 'end', GALLERY_END_FP)).toEqual({ ok: false, reason: 'source-tile-missing' });
  });

  it('accepts the fresh token once it is a verified fingerprint (array form), and keeps single-string compatibility', () => {
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, FRESH_END_FP));
    expect(verifyFrame(END_ID, PROJECT_ID, 'end', [GALLERY_END_FP, FRESH_END_FP])).toEqual({ ok: true });
    expect(verifyFrame(END_ID, PROJECT_ID, 'end', FRESH_END_FP)).toEqual({ ok: true });
    expect(verifyFrame(END_ID, PROJECT_ID, 'end', ['', 'short', GALLERY_END_FP])).toEqual({ ok: false, reason: 'source-tile-missing' });
  });

  it('never accepts a verified fingerprint that a mounted tile of ANOTHER asset owns (no silent wrong binding)', () => {
    // End chip shows the START asset's gallery token: wrong asset in the End slot.
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, GALLERY_START_FP));
    expect(verifyFrame(END_ID, PROJECT_ID, 'end', [GALLERY_END_FP, GALLERY_START_FP]).ok).toBe(false);
    // End chip shows row 0's token.
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, ROW0_FP));
    expect(verifyFrame(END_ID, PROJECT_ID, 'end', [GALLERY_END_FP, ROW0_FP]).ok).toBe(false);
  });
});

describe('frame picker proves the exact asset fresh token', () => {
  it('SELECT records the stale (pre-selection) preview and whether the row was already active', () => {
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(ROW0_ID, ROW0_FP));
    const endRowSpy = vi.fn();
    document.getElementById('row-2')!.addEventListener('click', endRowSpy);
    const res = selectExact(END_ID, GALLERY_END_FP, PROJECT_ID);
    expect(res).toEqual({ state: 'selected', search: true, wasActive: false, priorDetailFps: [ROW0_FP] });
    expect(endRowSpy).toHaveBeenCalledTimes(1);

    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(END_ID, FRESH_END_FP));
    expect(selectExact(END_ID, GALLERY_END_FP, PROJECT_ID)).toMatchObject({ state: 'selected', wasActive: true });
  });

  it('CONFIRM is ready with detailFp=fresh token when the exact-UUID row is active (gallery fp differs)', () => {
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(END_ID, FRESH_END_FP));
    const confirmSpy = vi.fn();
    document.getElementById('confirmBtn')!.addEventListener('click', confirmSpy);
    expect(confirmExact(END_ID, GALLERY_END_FP, PROJECT_ID, false, [ROW0_FP])).toEqual({ state: 'ready', x: 615, y: 696, detailFp: FRESH_END_FP });
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(confirmExact(END_ID, GALLERY_END_FP, PROJECT_ID, true, [ROW0_FP])).toMatchObject({ state: 'confirmed', detailFp: FRESH_END_FP });
    expect(confirmSpy).toHaveBeenCalledTimes(1);
  });

  it('CONFIRM stays pending on a stale preview, a preview owned by another gallery tile, an ambiguous preview, or a non-target active row', () => {
    // Active row already switched to END but the preview still shows row 0's token
    // (row 0's gallery tile owns it) -> pending.
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(END_ID, ROW0_FP));
    expect(confirmExact(END_ID, GALLERY_END_FP, PROJECT_ID, true, [])).toEqual({ state: 'selection-pending' });
    // Unknown token, but it is exactly the preview seen before our selection -> pending.
    const PREV = 'ANqvLOprevPreviewUnmountedToken012345';
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(END_ID, PREV));
    expect(confirmExact(END_ID, GALLERY_END_FP, PROJECT_ID, true, [PREV])).toEqual({ state: 'selection-pending' });
    // Preview owned by the START asset's mounted gallery tile -> pending.
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(END_ID, GALLERY_START_FP));
    expect(confirmExact(END_ID, GALLERY_END_FP, PROJECT_ID, true, [])).toEqual({ state: 'selection-pending' });
    // Two different preview tokens -> ambiguous -> pending.
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(END_ID, FRESH_END_FP, 'ANqvLOsecondPreviewToken0123456789ab'));
    expect(confirmExact(END_ID, GALLERY_END_FP, PROJECT_ID, true, [])).toEqual({ state: 'selection-pending' });
    // Row 0 still active -> pending even though the preview token is unowned.
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(ROW0_ID, FRESH_END_FP));
    expect(confirmExact(END_ID, GALLERY_END_FP, PROJECT_ID, true, [])).toEqual({ state: 'selection-pending' });
  });

  it('end-to-end: picker-proven fresh token verifies the End chip; gallery token alone still fails closed', () => {
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(ROW0_ID, ROW0_FP));
    const sel = selectExact(END_ID, GALLERY_END_FP, PROJECT_ID);
    const stale = sel.wasActive ? [] : sel.priorDetailFps ?? [];
    // Angular commits the active row + fresh preview.
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, null) + pickerHtml(END_ID, FRESH_END_FP));
    const ready = confirmExact(END_ID, GALLERY_END_FP, PROJECT_ID, false, stale);
    expect(ready.detailFp).toBe(FRESH_END_FP);
    rememberVerifiedFrameFps(PROJECT_ID, END_ID, [ready.detailFp]);
    // Flow binds the End chip under the same fresh token and closes the picker.
    mount(galleryHtml() + composerHtml(GALLERY_START_FP, FRESH_END_FP));
    expect(verifyFrame(END_ID, PROJECT_ID, 'end', GALLERY_END_FP)).toEqual({ ok: false, reason: 'source-tile-missing' });
    expect(verifyFrame(END_ID, PROJECT_ID, 'end', verifiedFrameFps(PROJECT_ID, END_ID, [GALLERY_END_FP]))).toEqual({ ok: true });
    // The proven token is scoped to (project, mediaId): it never verifies another asset.
    expect(verifyFrame(START_ID, PROJECT_ID, 'end', verifiedFrameFps(PROJECT_ID, START_ID, [GALLERY_START_FP])).ok).toBe(false);
  });
});

describe('flowFrameFingerprints cache', () => {
  it('stores only valid fingerprints, scoped per project+media, with TTL', () => {
    rememberVerifiedFrameFps(PROJECT_ID, END_ID, [FRESH_END_FP, 'short', undefined], 1_000);
    expect(verifiedFrameFps(PROJECT_ID, END_ID, [], 2_000)).toEqual([FRESH_END_FP]);
    expect(verifiedFrameFps(PROJECT_ID, END_ID.toUpperCase(), [GALLERY_END_FP], 2_000)).toEqual([GALLERY_END_FP, FRESH_END_FP]);
    expect(verifiedFrameFps('other-project', END_ID, [], 2_000)).toEqual([]);
    expect(verifiedFrameFps(PROJECT_ID, START_ID, [], 2_000)).toEqual([]);
    expect(verifiedFrameFps(PROJECT_ID, END_ID, [], 1_000 + 3 * 60 * 60_000)).toEqual([]);
    rememberVerifiedFrameFps(undefined, END_ID, [FRESH_END_FP]);
    rememberVerifiedFrameFps(PROJECT_ID, END_ID, ['bad token!']);
    expect(verifiedFrameFps(PROJECT_ID, END_ID, [''], 2_000)).toEqual([FRESH_END_FP]);
  });
});

describe('service-worker wiring for picker-proven frame fingerprints', () => {
  const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
  const picker = source.slice(source.indexOf('async function bindFrameSlotViaPicker('), source.indexOf('async function bindRealtimeVideoInput('));

  it('passes the stale pre-selection preview to CONFIRM and records the stable fresh token', () => {
    expect(picker).toContain('staleDetailFps = selection.wasActive ? [] : (selection.priorDetailFps ?? [])');
    expect(picker).toMatch(/FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC\}\)\([^`]*false, \$\{staleArg\}\)/);
    expect(picker).toMatch(/FLOW_FRAME_PICKER_CONFIRM_EXACT_SRC\}\)\([^`]*true, \$\{staleArg\}\)/);
    expect(picker).toContain('if (freshFp !== lastReadyFp)');
    expect(picker).toContain('rememberVerifiedFrameFps(expectedProjectId, mediaId, [freshFp])');
    expect(picker).toContain('verifiedFrameFps(expectedProjectId, mediaId, [currentFp, pickerFp, rpcFallbackFp])');
    expect(picker).toContain("finalCheck?.reason === 'source-tile-missing'");
  });

  it('pre-submit interpolation proof and End/Start binders use the verified fingerprint set', () => {
    expect(source).toContain("'end', ${endFpArg(endId)}");
    expect(source).toContain("'start', ${startFpArg(startId)}");
    expect(source).toMatch(/const endBoundExpression = [^\n]*verifiedFrameFps\(expectedProjectId, mediaId\)/);
    expect(source).toContain('const fps = verifiedFrameFps(expectedProjectId, mediaId, [fp, ...pickerVerifiedFps]);');
  });
});
