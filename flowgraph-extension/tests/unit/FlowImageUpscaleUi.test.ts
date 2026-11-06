// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { imageMenuAction, selectUpscaleDownload, verifyUpscaleRaster, uploadedImageIdentity, selectNewFileInput, sameEditorUrl } from '../../src/background/flowImageUpscaleUi';

beforeEach(() => {
  document.body.innerHTML = '';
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
  it('selects only a uniquely new detached file input', () => {
    const old = document.createElement('input'); old.type = 'file';
    const fresh = document.createElement('input'); fresh.type = 'file';
    expect(selectNewFileInput([old, fresh], [old])).toBe(fresh);
    expect(selectNewFileInput([old], [old])).toBeUndefined();
    expect(selectNewFileInput([old, fresh], [])).toBeUndefined();
  });
});
