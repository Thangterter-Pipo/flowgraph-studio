// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clickEditorDownloadControl,
  clickEditorDownloadSubmenuItem,
  clickEditorResolutionMenuItem,
  findEditorDownloadControl,
  findEditorDownloadSubmenuItem,
  findEditorResolutionMenuItem,
} from '../../src/background/flowVideoDownloadUi';

const MEDIA_ID = 'faf2f771-1b67-419d-8eaf-062e15c811bb';

function setRect(el: Element, x: number, y: number, width: number, height: number): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      left: x,
      top: y,
      right: x + width,
      bottom: y + height,
      width,
      height,
      x,
      y,
      toJSON: () => ({}),
    }),
  });
}

function setEditorRoute(path = `/project/556f7e17-7e58-4c6e-b309-5f29fc2847af/edit/${MEDIA_ID}`): void {
  window.history.replaceState({}, '', path);
}

afterEach(() => {
  document.body.innerHTML = '';
  setEditorRoute('/');
});

describe('flowVideoDownloadUi (narrow overflow & wide direct Flow editor download controls)', () => {
  it('resolves narrow Vietnamese flow-editor-header more_vert -> Download submenu -> NFD 720p Kích thước gốc', () => {
    setEditorRoute();
    document.body.innerHTML = `
      <flow-editor-header>
        <button aria-label="Nút quay lại để quay về trang trước"><mat-icon>arrow_back</mat-icon></button>
        <button aria-label="Hiện thông tin về thành phần"><mat-icon>info</mat-icon></button>
        <button id="hdr-more" aria-label="Tuỳ chọn khác"><mat-icon>more_vert</mat-icon></button>
        <button aria-label="Đã chỉnh sửa xong"><mat-icon>check</mat-icon></button>
      </flow-editor-header>
      <div class="sidebar-tile">
        <button id="tile-more" aria-label="Tuỳ chọn khác"><mat-icon>more_vert</mat-icon></button>
      </div>
    `;
    document.querySelectorAll('button').forEach((b, i) => setRect(b, 20 + i * 40, 20, 34, 34));

    const ctrl = findEditorDownloadControl(MEDIA_ID, true);
    expect(ctrl).toEqual({ x: 117, y: 37, mode: 'overflow' });

    const hdrMore = document.getElementById('hdr-more')!;
    const tileMore = document.getElementById('tile-more')!;
    const hdrClick = vi.fn(() => {
      const menu = document.createElement('div');
      menu.innerHTML = `
        <button role="menuitem"><mat-icon>favorite</mat-icon>Yêu thích</button>
        <button role="menuitem"><mat-icon>share</mat-icon>Chia sẻ nội dung nghe nhìn</button>
        <button id="dl-sub" role="menuitem" aria-haspopup="menu"><mat-icon>download</mat-icon>Tải nội dung nghe nhìn xuống</button>
        <button role="menuitem"><mat-icon>delete</mat-icon>Chuyển vào thùng rác</button>
      `;
      document.body.appendChild(menu);
      menu.querySelectorAll('button').forEach((b, i) => setRect(b, 200, 80 + i * 36, 236, 24));
    });
    const tileClick = vi.fn();
    hdrMore.addEventListener('click', hdrClick);
    tileMore.addEventListener('click', tileClick);

    expect(clickEditorDownloadControl(MEDIA_ID)).toBe('overflow');
    expect(hdrClick).toHaveBeenCalledTimes(1);
    expect(tileClick).not.toHaveBeenCalled();

    const subPoint = findEditorDownloadSubmenuItem(MEDIA_ID);
    expect(subPoint).toEqual({ x: 318, y: 164 });

    const dlSub = document.getElementById('dl-sub')!;
    dlSub.addEventListener('click', () => {
      const sub = document.createElement('div');
      // Use real decomposed NFD Vietnamese string captured from live flow.google.com
      const nfd720 = '720p Ki\u0301ch th\u01b0\u01a1\u0301c g\u00f4\u0301c';
      sub.innerHTML = `
        <button role="menuitem">270p Ảnh GIF động</button>
        <button id="res-720" role="menuitem">${nfd720}</button>
        <button id="res-1080" role="menuitem">1080p Đã tăng độ phân giải</button>
      `;
      document.body.appendChild(sub);
      sub.querySelectorAll('button').forEach((b, i) => setRect(b, 40, 120 + i * 40, 175, 36));
    });

    expect(clickEditorDownloadSubmenuItem(MEDIA_ID)).toBe(true);

    const res720 = findEditorResolutionMenuItem(MEDIA_ID, '720p', false);
    expect(res720).toEqual({ x: 128, y: 178 });

    const clicked720 = vi.fn();
    document.getElementById('res-720')!.addEventListener('click', clicked720);
    expect(clickEditorResolutionMenuItem(MEDIA_ID, '720p', false)).toBe(true);
    expect(clicked720).toHaveBeenCalledTimes(1);
  });

  it('prefers direct Download media button in flow-editor-header on wide viewports even when more_vert is also present', () => {
    setEditorRoute();
    document.body.innerHTML = `
      <flow-editor-header>
        <button id="hdr-dl" aria-label="Download media" aria-haspopup="menu"><mat-icon>download</mat-icon></button>
        <button id="hdr-more" aria-label="More options"><mat-icon>more_vert</mat-icon></button>
      </flow-editor-header>
    `;
    setRect(document.getElementById('hdr-dl')!, 400, 16, 36, 36);
    setRect(document.getElementById('hdr-more')!, 450, 16, 36, 36);

    expect(findEditorDownloadControl(MEDIA_ID, true)).toEqual({ x: 418, y: 34, mode: 'direct' });
    const dlClick = vi.fn();
    document.getElementById('hdr-dl')!.addEventListener('click', dlClick);
    expect(clickEditorDownloadControl(MEDIA_ID)).toBe('direct');
    expect(dlClick).toHaveBeenCalledTimes(1);
  });

  it('rejects project-level Download project submenu items and reports disabled upscale options', () => {
    setEditorRoute();
    document.body.innerHTML = `
      <button role="menuitem" aria-haspopup="menu"><mat-icon>download</mat-icon>Download project</button>
      <button id="en-dl" role="menuitem" aria-haspopup="menu"><mat-icon>download</mat-icon>Download media</button>
      <button id="en-4k" role="menuitem" aria-disabled="true">4K Upscaled</button>
    `;
    document.querySelectorAll('button').forEach((b, i) => setRect(b, 100, 50 + i * 40, 200, 30));

    expect(findEditorDownloadSubmenuItem(MEDIA_ID)).toEqual({ x: 200, y: 105 });
    expect(findEditorResolutionMenuItem(MEDIA_ID, '4K', true)).toEqual({ disabled: true });
    expect(clickEditorResolutionMenuItem(MEDIA_ID, '4K', true)).toBe(false);
  });

  it('fails closed on wrong /edit/ route and ignores more_vert outside flow-editor-header for Stitch capture', () => {
    setEditorRoute('/project/556f7e17-7e58-4c6e-b309-5f29fc2847af/edit/other-media-id');
    document.body.innerHTML = `
      <flow-editor-header>
        <button aria-label="More options"><mat-icon>more_vert</mat-icon></button>
      </flow-editor-header>
    `;
    setRect(document.querySelector('button')!, 100, 20, 34, 34);
    expect(findEditorDownloadControl(MEDIA_ID, true)).toBeNull();
    expect(clickEditorDownloadControl(MEDIA_ID)).toBeNull();

    setEditorRoute();
    document.body.innerHTML = `
      <flow-video-tile>
        <button aria-label="Tuỳ chọn khác"><mat-icon>more_vert</mat-icon></button>
      </flow-video-tile>
    `;
    setRect(document.querySelector('button')!, 100, 20, 34, 34);
    expect(findEditorDownloadControl(MEDIA_ID, true)).toBeNull();
  });
});
