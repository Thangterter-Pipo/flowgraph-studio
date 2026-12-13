// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { imageMenuAction, imageResolutionState, selectImageUpscaleFromEditor, selectUpscaleDownload, verifyUpscaleRaster, uploadedImageIdentity, selectNewFileInput, sameEditorUrl } from '../../src/background/flowImageUpscaleUi';

beforeEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState({}, '', '/');
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 30, height: 20, left: 0, top: 0 } as DOMRect);
});
const editor = 'https://flow.google.com/project/project/edit/source';
const download = { id: 2, state: 'complete', filename: 'source_2K.png', url: 'https://flow-content.google/image/source', referrer: editor, startTime: new Date(2000).toISOString() };

describe('image upscale menu behavior', () => {
  it('keeps exact editor identity while tolerating query churn', () => {
    expect(sameEditorUrl(editor + '?foo=1', editor)).toBe(true);
    expect(sameEditorUrl(editor + '/', editor)).toBe(true);
    expect(sameEditorUrl(editor + '-other', editor)).toBe(false);
  });
  it('does not confuse an unloaded 2K submenu with account entitlement', () => {
    expect(imageResolutionState('2K')).toBe('missing');
    document.body.innerHTML = '<button role="menuitem">2K Upscaled</button>';
    expect(imageResolutionState('2K')).toBe('available');
    document.body.innerHTML = '<button role="menuitem" disabled>2K Upscaled</button>';
    expect(imageResolutionState('2K')).toBe('disabled');
    document.body.innerHTML = '<button role="menuitem">2K Upscaled</button><button>2K Upscaled</button>';
    expect(imageResolutionState('2K')).toBe('ambiguous');
  });
  it('serializes the read-only resolution observer into Flow page context', () => {
    document.body.innerHTML = '<button role="menuitem">2K Upscaled</button>';
    expect(new Function(`return (${imageResolutionState.toString()})('2K')`)()).toBe('available');
  });
  it('works when serialized without module scope as in Runtime.evaluate', () => {
    document.body.innerHTML = '<button>2K Đã tăng độ phân giải</button>';
    const click = vi.fn(); document.querySelector('button')!.addEventListener('click', click);
    expect(new Function(`return (${imageMenuAction.toString()})('2K')`)()).toBe(true);
    expect(click).toHaveBeenCalledOnce();
  });
  it.each(['display:none', 'visibility:hidden', 'opacity:0'])('rejects CSS-hidden menu ancestry: %s', (style) => {
    document.body.innerHTML = `<div style="${style}"><button>2K Đã tăng độ phân giải</button></div>`;
    expect(imageMenuAction('2K')).toBe(false);
  });
  it('ignores hidden download and opens nested More then download then exact 2K', () => {
    document.body.innerHTML = '<button hidden aria-label="Download">download</button><button aria-label="Tuỳ chọn khác"><i>more_vert</i></button>';
    const more = document.querySelectorAll('button')[1];
    more.addEventListener('click', () => { document.body.innerHTML = '<div role="menuitem"><i>download</i>Tải nội dung nghe nhìn xuống</div>'; });
    expect(imageMenuAction('download')).toBe(false);
    expect(imageMenuAction('more')).toBe(true);
    document.querySelector('[role="menuitem"]')!.addEventListener('click', () => { document.body.innerHTML = '<button>1K Kích thước gốc</button><button>2K Đã tăng độ phân giải</button><button>4K Upgrade</button>'; });
    expect(imageMenuAction('download')).toBe(true);
    const click = vi.fn(); document.querySelectorAll('button')[1].addEventListener('click', click);
    expect(imageMenuAction('2K')).toBe(true); expect(click).toHaveBeenCalledOnce();
  });
  it('opens and selects 2K once in a single Flow-page transaction', async () => {
    document.body.innerHTML = '<flow-editor-header><button aria-label="Download media" aria-haspopup="menu" aria-expanded="false">Download</button></flow-editor-header>';
    const header = document.querySelector('flow-editor-header button')!;
    const selected = vi.fn();
    const opened = vi.fn();
    header.addEventListener('click', () => {
      opened();
      header.setAttribute('aria-expanded', 'true');
      const button = document.createElement('button');
      button.setAttribute('role', 'menuitem');
      button.innerText = '2K Upscaled';
      button.addEventListener('click', selected);
      document.body.append(button);
    });
    const result = await selectImageUpscaleFromEditor('2K', location.pathname, 200);
    expect(result.status).toBe('clicked');
    expect(opened).toHaveBeenCalledOnce();
    expect(selected).toHaveBeenCalledOnce();
  });
  it('does not toggle an already-open download menu in a transaction', async () => {
    document.body.innerHTML = '<flow-editor-header><button aria-label="Download media" aria-haspopup="menu" aria-expanded="true">Download</button></flow-editor-header><button role="menuitem">2K Upscaled</button>';
    const clickHeader = vi.fn();
    const click2k = vi.fn();
    document.querySelector('flow-editor-header button')!.addEventListener('click', clickHeader);
    document.querySelector('[role="menuitem"]')!.addEventListener('click', click2k);
    expect((await selectImageUpscaleFromEditor('2K', location.pathname, 200)).status).toBe('clicked');
    expect(clickHeader).not.toHaveBeenCalled();
    expect(click2k).toHaveBeenCalledOnce();
  });
  it('supports narrow-window Vietnamese overflow more_vert -> NFD Download submenu -> 4K upscale and ignores external tiles', async () => {
    const editorPath = '/project/556f7e17-7e58-4c6e-b309-5f29fc2847af/edit/1b6786ed-3704-4ae5-9f9c-07a2db5da99d';
    window.history.replaceState({}, '', editorPath);
    document.body.innerHTML = `
      <flow-editor-header>
        <button aria-label="Nút quay lại để quay về trang trước"><mat-icon>arrow_back</mat-icon></button>
        <button aria-label="Hiện thông tin về thành phần"><mat-icon>info</mat-icon></button>
        <button id="hdr-more" aria-label="Tuỳ chọn khác" aria-haspopup="menu" aria-expanded="false"><mat-icon>more_vert</mat-icon></button>
        <button aria-label="Hiện/ẩn nhật ký"><mat-icon>history</mat-icon></button>
        <button aria-label="Đã chỉnh sửa xong"><mat-icon>check</mat-icon></button>
      </flow-editor-header>
      <flow-image-tile>
        <button id="tile-more" aria-label="Tuỳ chọn khác" aria-haspopup="menu"><mat-icon>more_vert</mat-icon></button>
      </flow-image-tile>
    `;
    const hdrMore = document.getElementById('hdr-more')!;
    const tileMore = document.getElementById('tile-more')!;
    const hdrMoreClicked = vi.fn();
    const tileMoreClicked = vi.fn();
    const dlSubClicked = vi.fn();
    const res4kClicked = vi.fn();
    tileMore.addEventListener('click', tileMoreClicked);
    hdrMore.addEventListener('click', () => {
      hdrMoreClicked();
      hdrMore.setAttribute('aria-expanded', 'true');
      const menu = document.createElement('div');
      // NFD decomposed Vietnamese captured from live flow.google.com
      const nfdDownload = 'Ta\u0309i n\u00f4\u0323i dung nghe nhi\u0300n xu\u00f4\u0301ng';
      menu.innerHTML = `
        <button role="menuitem"><mat-icon>favorite</mat-icon>Yêu thích</button>
        <button role="menuitem"><mat-icon>share</mat-icon>Chia sẻ nội dung nghe nhìn</button>
        <button id="dl-sub" role="menuitem" aria-haspopup="menu" aria-expanded="false"><mat-icon>download</mat-icon>${nfdDownload}</button>
        <button role="menuitem"><mat-icon>delete</mat-icon>Chuyển vào thùng rác</button>
      `;
      document.body.append(menu);
      const dlSub = menu.querySelector('#dl-sub')!;
      dlSub.addEventListener('click', () => {
        dlSubClicked();
        dlSub.setAttribute('aria-expanded', 'true');
        const sub = document.createElement('div');
        const nfd1k = '1K\nKi\u0301ch th\u01b0\u01a1\u0301c g\u00f4\u0301c';
        const nfd2k = '2K\n\u0110a\u0303 t\u0103ng \u0111\u00f4\u0323 ph\u00e2n gia\u0309i';
        const nfd4k = '4K\n\u0110a\u0303 t\u0103ng \u0111\u00f4\u0323 ph\u00e2n gia\u0309i';
        sub.innerHTML = `
          <button role="menuitem">${nfd1k}</button>
          <button role="menuitem">${nfd2k}</button>
          <button id="res-4k" role="menuitem">${nfd4k}</button>
        `;
        document.body.append(sub);
        sub.querySelector('#res-4k')!.addEventListener('click', res4kClicked);
      });
    });

    // Run via serialized function body to verify Runtime.evaluate compatibility.
    const serialized = new Function('res', 'path', 'wait', `return (${selectImageUpscaleFromEditor.toString()})(res, path, wait);`);
    const result = await serialized('4K', editorPath, 600);
    expect(result).toEqual({ status: 'clicked' });
    expect(hdrMoreClicked).toHaveBeenCalledOnce();
    expect(tileMoreClicked).not.toHaveBeenCalled();
    expect(dlSubClicked).toHaveBeenCalledOnce();
    expect(res4kClicked).toHaveBeenCalledOnce();
  });
  it('supports narrow-window English overflow More options -> Download media (rejecting Download project) -> 2K Upscaled', async () => {
    const editorPath = '/project/p1/edit/media-1';
    window.history.replaceState({}, '', editorPath);
    document.body.innerHTML = `
      <flow-editor-header>
        <button id="hdr-more" aria-label="More options" aria-haspopup="menu" aria-expanded="false"><mat-icon>more_vert</mat-icon></button>
      </flow-editor-header>
    `;
    const projectDlClicked = vi.fn();
    const mediaDlClicked = vi.fn();
    const res2kClicked = vi.fn();
    document.getElementById('hdr-more')!.addEventListener('click', () => {
      const menu = document.createElement('div');
      menu.innerHTML = `
        <button id="dl-proj" role="menuitem" aria-haspopup="menu"><mat-icon>download</mat-icon>Download project</button>
        <button id="dl-media" role="menuitem" aria-haspopup="menu" aria-expanded="false"><mat-icon>download</mat-icon>Download media</button>
      `;
      document.body.append(menu);
      menu.querySelector('#dl-proj')!.addEventListener('click', projectDlClicked);
      menu.querySelector('#dl-media')!.addEventListener('click', () => {
        mediaDlClicked();
        const sub = document.createElement('div');
        sub.innerHTML = `
          <button role="menuitem">1K Original size</button>
          <button id="res-2k" role="menuitem">2K Upscaled</button>
          <button role="menuitem">4K Upscaled</button>
        `;
        document.body.append(sub);
        sub.querySelector('#res-2k')!.addEventListener('click', res2kClicked);
      });
    });

    const result = await selectImageUpscaleFromEditor('2K', editorPath, 600);
    expect(result).toEqual({ status: 'clicked' });
    expect(projectDlClicked).not.toHaveBeenCalled();
    expect(mediaDlClicked).toHaveBeenCalledOnce();
    expect(res2kClicked).toHaveBeenCalledOnce();
  });
  it('prefers direct flow-editor-header Download media button on wide windows even when more_vert is also present', async () => {
    const editorPath = '/project/p1/edit/media-wide';
    window.history.replaceState({}, '', editorPath);
    document.body.innerHTML = `
      <flow-editor-header>
        <button id="hdr-dl" aria-label="Download media" aria-haspopup="menu" aria-expanded="false"><mat-icon>download</mat-icon></button>
        <button id="hdr-more" aria-label="More options" aria-haspopup="menu" aria-expanded="false"><mat-icon>more_vert</mat-icon></button>
      </flow-editor-header>
    `;
    const dlClicked = vi.fn();
    const moreClicked = vi.fn();
    const res4kClicked = vi.fn();
    document.getElementById('hdr-more')!.addEventListener('click', moreClicked);
    document.getElementById('hdr-dl')!.addEventListener('click', () => {
      dlClicked();
      const sub = document.createElement('button');
      sub.setAttribute('role', 'menuitem');
      sub.innerText = '4K Upscaled';
      sub.addEventListener('click', res4kClicked);
      document.body.append(sub);
    });

    const result = await selectImageUpscaleFromEditor('4K', editorPath, 400);
    expect(result).toEqual({ status: 'clicked' });
    expect(dlClicked).toHaveBeenCalledOnce();
    expect(moreClicked).not.toHaveBeenCalled();
    expect(res4kClicked).toHaveBeenCalledOnce();
  });
  it('does not toggle narrow overflow closed when Download submenu item is already open', async () => {
    const editorPath = '/project/p1/edit/media-open';
    window.history.replaceState({}, '', editorPath);
    document.body.innerHTML = `
      <flow-editor-header>
        <button id="hdr-more" aria-label="Tuỳ chọn khác" aria-haspopup="menu" aria-expanded="false"><mat-icon>more_vert</mat-icon></button>
      </flow-editor-header>
      <button id="dl-sub" role="menuitem" aria-haspopup="menu" aria-expanded="false"><mat-icon>download</mat-icon>Tải nội dung nghe nhìn xuống</button>
    `;
    const moreClicked = vi.fn();
    const res4kClicked = vi.fn();
    document.getElementById('hdr-more')!.addEventListener('click', moreClicked);
    document.getElementById('dl-sub')!.addEventListener('click', () => {
      const btn = document.createElement('button');
      btn.setAttribute('role', 'menuitem');
      btn.innerText = '4K Đã tăng độ phân giải';
      btn.addEventListener('click', res4kClicked);
      document.body.append(btn);
    });

    const result = await selectImageUpscaleFromEditor('4K', editorPath, 400);
    expect(result).toEqual({ status: 'clicked' });
    expect(moreClicked).not.toHaveBeenCalled();
    expect(res4kClicked).toHaveBeenCalledOnce();
  });
  it('fails closed on narrow windows for wrong route, route change mid-menu, external-only more_vert, project-only download, disabled 4K, and ambiguous header buttons', async () => {
    const editorPath = '/project/p1/edit/target-id';
    window.history.replaceState({}, '', '/project/p1/edit/other-id');
    document.body.innerHTML = '<flow-editor-header><button aria-label="More options"><mat-icon>more_vert</mat-icon></button></flow-editor-header>';
    expect(await selectImageUpscaleFromEditor('4K', editorPath, 150)).toEqual({ status: 'editor-changed' });

    // External tile more_vert without flow-editor-header control -> header-missing
    window.history.replaceState({}, '', editorPath);
    document.body.innerHTML = '<flow-image-tile><button id="ext" aria-label="Tuỳ chọn khác"><mat-icon>more_vert</mat-icon></button></flow-image-tile>';
    const extClicked = vi.fn();
    document.getElementById('ext')!.addEventListener('click', extClicked);
    expect(await selectImageUpscaleFromEditor('4K', editorPath, 150)).toEqual({ status: 'header-missing' });
    expect(extClicked).not.toHaveBeenCalled();

    // Ambiguous duplicate more_vert inside flow-editor-header
    document.body.innerHTML = '<flow-editor-header><button aria-label="More options"><mat-icon>more_vert</mat-icon></button><button aria-label="More options"><mat-icon>more_vert</mat-icon></button></flow-editor-header>';
    expect(await selectImageUpscaleFromEditor('4K', editorPath, 150)).toEqual({ status: 'ambiguous' });

    // Route changes after opening overflow menu -> editor-changed before clicking Download submenu
    document.body.innerHTML = '<flow-editor-header><button id="m1" aria-label="More options"><mat-icon>more_vert</mat-icon></button></flow-editor-header>';
    const subClickedAfterNav = vi.fn();
    document.getElementById('m1')!.addEventListener('click', () => {
      const sub = document.createElement('button');
      sub.setAttribute('role', 'menuitem');
      sub.setAttribute('aria-haspopup', 'menu');
      sub.innerHTML = '<mat-icon>download</mat-icon>Download media';
      sub.addEventListener('click', subClickedAfterNav);
      document.body.append(sub);
      window.history.replaceState({}, '', '/project/p1/edit/navigated-away');
    });
    expect(await selectImageUpscaleFromEditor('4K', editorPath, 200)).toEqual({ status: 'editor-changed' });
    expect(subClickedAfterNav).not.toHaveBeenCalled();

    // Overflow with ONLY Download project -> never clicks it, returns missing
    window.history.replaceState({}, '', editorPath);
    document.body.innerHTML = '<flow-editor-header><button id="m2" aria-label="More options"><mat-icon>more_vert</mat-icon></button></flow-editor-header>';
    const projOnlyClicked = vi.fn();
    document.getElementById('m2')!.addEventListener('click', () => {
      const proj = document.createElement('button');
      proj.setAttribute('role', 'menuitem');
      proj.setAttribute('aria-haspopup', 'menu');
      proj.innerHTML = '<mat-icon>download</mat-icon>Download project';
      proj.addEventListener('click', projOnlyClicked);
      document.body.append(proj);
    });
    expect(await selectImageUpscaleFromEditor('4K', editorPath, 220)).toEqual({ status: 'missing' });
    expect(projOnlyClicked).not.toHaveBeenCalled();

    // Disabled 4K inside narrow overflow submenu -> disabled without clicking
    document.body.innerHTML = '<flow-editor-header><button id="m3" aria-label="Tuỳ chọn khác"><mat-icon>more_vert</mat-icon></button></flow-editor-header>';
    const disabled4kClicked = vi.fn();
    document.getElementById('m3')!.addEventListener('click', () => {
      const dl = document.createElement('button');
      dl.setAttribute('role', 'menuitem');
      dl.setAttribute('aria-haspopup', 'menu');
      dl.innerHTML = '<mat-icon>download</mat-icon>Tải nội dung nghe nhìn xuống';
      dl.addEventListener('click', () => {
        const res = document.createElement('button');
        res.setAttribute('role', 'menuitem');
        res.setAttribute('aria-disabled', 'true');
        res.innerText = '4K Đã tăng độ phân giải';
        res.addEventListener('click', disabled4kClicked);
        document.body.append(res);
      });
      document.body.append(dl);
    });
    expect(await selectImageUpscaleFromEditor('4K', editorPath, 400)).toEqual({ status: 'disabled' });
    expect(disabled4kClicked).not.toHaveBeenCalled();
  });
  it('does not close an already-expanded Flow editor Download menu', () => {
    document.body.innerHTML = '<flow-editor-header><button aria-label="Download media" aria-haspopup="menu" aria-expanded="true"><mat-icon>download</mat-icon></button></flow-editor-header><button role="menuitem">2K Upscaled</button>';
    const button = document.querySelector('flow-editor-header button')!;
    const clicked = vi.fn(); button.addEventListener('click', clicked);
    expect(imageMenuAction('download')).toBe(true);
    expect(imageResolutionState('2K')).toBe('available');
    expect(clicked).not.toHaveBeenCalled();
  });
  it('clicks the actual editor header Download media submenu button', () => {
    document.body.innerHTML = '<flow-editor-header><button aria-label="Download media" aria-haspopup="menu"><mat-icon>download</mat-icon></button></flow-editor-header>';
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    expect(imageMenuAction('download')).toBe(true);
    expect(clicked).toHaveBeenCalledOnce();
  });
  it('opens current English Download media without opening Download project', () => {
    document.body.innerHTML = '<button role="menuitem" aria-haspopup="menu"><mat-icon>download</mat-icon>Download media</button>'
      + '<button role="menuitem"><mat-icon>download</mat-icon>Download project</button>';
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    expect(imageMenuAction('download')).toBe(true);
    expect(clicked).toHaveBeenCalledOnce();
  });
  it('chooses unique editor More when global More also exists', () => {
    document.body.innerHTML = '<button aria-label="More options"></button>'
      + '<flow-editor-header><flow-more-options-menu><button aria-label="More options"></button></flow-more-options-menu></flow-editor-header>';
    const clicked = vi.fn();
    document.querySelector('flow-editor-header button')!.addEventListener('click', clicked);
    expect(imageMenuAction('more')).toBe(true);
    expect(clicked).toHaveBeenCalledOnce();
  });
  it('recognizes the live mat-icon More button', () => {
    document.body.innerHTML = '<button aria-label="Tuỳ chọn khác"><mat-icon>more_vert</mat-icon></button>';
    expect(imageMenuAction('more')).toBe(true);
  });
  it.each([
    '<button aria-label="Tải xuống" aria-haspopup="menu"><mat-icon>download</mat-icon></button>',
    '<button role="menuitem" aria-haspopup="menu"><mat-icon>download</mat-icon><span>Tải xuống</span></button>',
  ])('opens the current Flow download submenu after serialization: %s', (html) => {
    document.body.innerHTML = html;
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    const run = new Function(`return (${imageMenuAction.toString()})('download')`);
    expect(run()).toBe(true);
    expect(clicked).toHaveBeenCalledOnce();
  });
  it.each([
    '<button aria-label="Tải xuống" aria-haspopup="menu" disabled></button>',
    '<div style="display:none"><button aria-label="Tải xuống" aria-haspopup="menu"></button></div>',
    '<button aria-label="Tải xuống" aria-disabled="true" aria-haspopup="menu"></button>',
    '<button><mat-icon>download</mat-icon>Tải xuống tất cả</button>',
    '<button>Tải xuống</button>',
    '<button aria-label="Tải xuống"></button>',
    '<button aria-label="Tải xuống" aria-haspopup="menu"></button><button aria-label="Tải xuống" aria-haspopup="menu"></button>',
  ])('does not click hidden, disabled, ambiguous or unproven short download controls: %s', (html) => {
    document.body.innerHTML = html;
    const clicked = vi.fn();
    document.querySelectorAll('button').forEach(button => button.addEventListener('click', clicked));
    expect(imageMenuAction('download')).toBe(false);
    expect(clicked).not.toHaveBeenCalled();
  });
  it.each(['<button disabled>2K Đã tăng độ phân giải</button>', '<button aria-disabled="true">2K Đã tăng độ phân giải</button>', '<button>4K Upgrade</button>', '<button>1K Kích thước gốc</button>', '<button>2K unknown purchase</button>'])('fails closed for missing/disabled/unknown resolution: %s', (html) => {
    document.body.innerHTML = html; expect(imageMenuAction('2K')).toBe(false);
  });
  it('does not click upgrade or ambiguous options', () => {
    document.body.innerHTML = '<button>4K Đã tăng độ phân giải <span>Upgrade</span></button>'; expect(imageMenuAction('4K')).toBe(false);
    document.body.innerHTML = '<button>2K Đã tăng độ phân giải</button><button>2K Đã tăng độ phân giải</button>'; expect(imageMenuAction('2K')).toBe(false);
  });
});
describe('download and byte-derived image attribution', () => {
  it('blocks selection until exact action/download correlation is available', () => {
    const candidates = [download, { ...download, id: 3, referrer: editor + 'other' }, { ...download, id: 4, startTime: new Date(0).toISOString() }, { ...download, id: 5, filename: 'other_4K.png' }];
    expect(() => selectUpscaleDownload(candidates, [2], 1000, editor, '2K')).toThrow(/correlation/);
    expect(() => selectUpscaleDownload(candidates, [], 1000, editor, '2K')).toThrow(/correlation/);
    expect(() => selectUpscaleDownload([{ ...download, referrer: new URL(editor).origin + '/' }], [], 1000, editor, '2K')).toThrow(/correlation/);
    expect(() => selectUpscaleDownload([download, { ...download, id: 6 }], [], 1000, editor, '2K')).toThrow(/correlation/);
  });
  it('requires higher real dimensions, target size and matching decoded pixels', () => {
    const source = { width: 1376, height: 768, pixels: Array(768).fill(100) };
    const result = { ...source, width: 2752, height: 1536 };
    expect(() => verifyUpscaleRaster(source, result, '2K')).not.toThrow();
    expect(() => verifyUpscaleRaster(source, { ...source, width: 3840, height: 2160 }, '4K')).not.toThrow();
    expect(() => verifyUpscaleRaster(source, { ...source, width: 4096, height: 2304 }, '4K')).not.toThrow();
    expect(() => verifyUpscaleRaster(source, { ...source, width: 5504, height: 3072 }, '4K')).not.toThrow();
    expect(() => verifyUpscaleRaster(source, result, '4K')).toThrow();
    expect(() => verifyUpscaleRaster(source, source, '2K')).toThrow();
    expect(() => verifyUpscaleRaster(source, { ...result, pixels: Array(768).fill(240) }, '2K')).toThrow();
  });
});
describe('upload identity', () => {
  it('requires exact unique operation filename and fresh media; ignores unrelated images', () => {
    const id = '3ee0bb7c-045e-48f9-aaf4-9257ba65098a';
    document.body.innerHTML = `<div class="tile"><img src="https://flow-content.google/image/11111111-1111-4111-8111-111111111111"></div><div class="tile"><img src="https://flow-content.google/image/${id}"><button aria-label="op.png">op.png</button></div>`;
    expect(uploadedImageIdentity('op.png', [])).toBe(id);
    expect(uploadedImageIdentity('op.png', [id])).toBe('');
    expect(uploadedImageIdentity('other.png', [])).toBe('');
    document.body.innerHTML += `<img alt="op.png" src="https://flow-content.google/image/22222222-2222-4222-8222-222222222222">`;
    expect(uploadedImageIdentity('op.png', [])).toBe('');
  });
  it('resolves /asb/ uploaded tiles via data-media-id and footer button aria-label', () => {
    const id = '0d43d061-26c8-4a48-a8f4-e0d366beb9f0';
    document.body.innerHTML = `<flow-image-tile><div class="container"><img alt="Ô hiển thị hình ảnh của người dùng" data-media-id="${id}" src="https://flow.google.com/asb/ANqvLOat"><flow-tile-hover-footer><button aria-label="op.jpg"></button></flow-tile-hover-footer></div></flow-image-tile>`;
    expect(uploadedImageIdentity('op.jpg', [])).toBe(id);
    expect(uploadedImageIdentity('op.jpg', [id])).toBe('');
    expect(uploadedImageIdentity('other.jpg', [])).toBe('');
  });
  it('matches unique flowgraph-<uuid> token and /edit/<uuid> href when hover footer hides the button or strips extension', () => {
    const id = '9c51a082-7f12-4c9a-9a4e-5588b37f0011';
    const fileName = 'flowgraph-12345678-1234-4123-8123-123456789abc-last-frame-abc.jpg';
    document.body.innerHTML = `<flow-image-tile><div class="container"><a href="/project/p1/edit/${id}" aria-label="Open flowgraph-12345678-1234-4123-8123-123456789abc-last-frame-abc"><img alt="Uploaded" src="https://lh3.googleusercontent.com/asb/test123"></a></div></flow-image-tile>`;
    expect(uploadedImageIdentity(fileName, [])).toBe(id);
    expect(uploadedImageIdentity(fileName, [id])).toBe('');
    expect(uploadedImageIdentity('flowgraph-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee-last-frame-abc.jpg', [])).toBe('');
  });
  it('selects only a uniquely new detached file input', () => {
    const old = document.createElement('input'); old.type = 'file';
    const fresh = document.createElement('input'); fresh.type = 'file';
    expect(selectNewFileInput([old, fresh], [old])).toBe(fresh);
    expect(selectNewFileInput([old], [old])).toBeUndefined();
    expect(selectNewFileInput([old, fresh], [])).toBeUndefined();
  });
});
