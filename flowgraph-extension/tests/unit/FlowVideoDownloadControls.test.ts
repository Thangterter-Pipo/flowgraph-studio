// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const block = sw.slice(sw.indexOf('const downloadBtnXY ='), sw.indexOf('const waitForButton ='));
const expr = block.match(/`([^`]+)`/)![1];
const locate = () => window.eval(expr.replace("${JSON.stringify('/edit/' + mediaId)}", JSON.stringify('/edit/test-video')).replace("${captureForStitch}", "false")) as { x: number; y: number } | null;
const menuBlock = sw.slice(sw.indexOf('const openMenuAndPick ='), sw.indexOf('for (let attempt = 0; attempt < 3 && !signedUrl'));
const menuExpr = new Function(`return \`${menuBlock.match(/`([^`]+)`/)![1]}\`;`)() as string;
const menu = () => window.eval(menuExpr) as { x: number; y: number; original: boolean } | null;
function button(text: string, visible: boolean) {
  const b = document.createElement('button'); b.innerHTML = `<mat-icon>${text}</mat-icon>`;
  b.getBoundingClientRect = () => ({ x: 10, y: 10, left: 10, top: 10, right: 50, bottom: 50, width: visible ? 40 : 0, height: visible ? 40 : 0, toJSON() {} });
  document.body.append(b); return b;
}
beforeEach(() => { document.body.innerHTML = ''; window.history.replaceState(null, '', '/edit/test-video'); });
describe('Flow original-video download controls', () => {
  it('ignores hidden player download before a visible menu download', () => {
    button('download', false); button('download', true);
    expect(locate()).toEqual({ x: 30, y: 30 });
  });
  it('opens More when the player download is hidden', () => {
    button('download', false); button('more_vert', true);
    expect(locate()).toEqual({ x: 30, y: 30 });
  });
  it('chooses original 720p even when destructive and upgrade items precede it', () => {
    for (const label of ['delete', '1080p', '720p']) button(label, true).setAttribute('role', 'menuitem');
    expect(menu()).toEqual({ x: 30, y: 30, original: true });
  });
  it('does not fall back to delete/share/upscale if original is unavailable', () => {
    for (const label of ['delete', 'share', '1080p']) button(label, true).setAttribute('role', 'menuitem');
    expect(menu()).toBeNull();
  });
  it('fails closed when no visible download/More control exists', () => {
    button('download', false); button('delete', true);
    expect(locate()).toBeNull();
  });
});
