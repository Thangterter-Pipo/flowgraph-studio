import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Live e2e 2026-10-30: Video Last Frame uploaded "last-frame-<id>.jpg" into Flow,
// but uploadImageViaFlowTabDom waited 15s for `flow-image-tile img[data-media-id]`,
// which current Flow no longer renders (images are <img alt="<file name>"
// src="https://flow-content.google/image/<mediaId>">). It timed out, fell back
// to the token API (labs.google auth/session -> HTTP 410) and the node showed
// "Google Flow session expired".
function serviceWorkerSource(): string {
  return readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
}

function uploaderSource(): string {
  const source = serviceWorkerSource();
  const start = source.indexOf('async function uploadImageViaFlowTabDom(');
  return source.slice(start, source.indexOf('async function uploadImageViaFlowTab(', start));
}

function imageUpscaleSource(): string {
  const source = serviceWorkerSource();
  const start = source.indexOf('async function generateImageUpscaleViaFlowUi(');
  return source.slice(start, source.indexOf('const generationUiMutex', start));
}

describe('Flow DOM image upload detection', () => {
  function uploaderHarness(options: { findFails?: boolean; attached?: boolean; consent?: boolean } = {}) {
    const release = vi.fn();
    const acquire = vi.fn(async () => release);
    const attach = vi.fn(async () => { if (options.attached) throw new Error('already attached'); });
    const detach = vi.fn(async () => {});
    const send = vi.fn(async (_target: unknown, command: string, params: { expression?: string }) => {
      if (command === 'Runtime.evaluate') {
        if (params.expression === 'location.href') return { result: { value: 'https://flow.google.com/project/project' } };
        if (params.expression?.includes('rights to this image')) return { result: { value: Boolean(options.consent) } };
        throw new Error('stop before submission');
      }
      return {};
    });
    const source = uploaderSource().replace("await import('./flowImageUpscaleUi')", 'helpers');
    const js = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext });
    const run = new Function('generationUiMutex', 'findFlowTab', 'chrome', 'debuggerSendCommand', 'bridgeError', 'projectIdFromUrl', 'isFlowUrl', 'helpers', `${js};return uploadImageViaFlowTabDom;`)(
      { acquire }, async () => { if (options.findFails) throw new Error('find failed'); return { id: 7 }; },
      { debugger: { attach, detach } }, send,
      (code: string, message: string) => Object.assign(new Error(message), { code }),
      () => 'project', () => true, {},
    );
    return { run, release, acquire, attach, detach, send };
  }

  it('releases the UI mutex when finding the tab throws', async () => {
    const h = uploaderHarness({ findFails: true });
    await expect(h.run({ projectId: 'project' })).rejects.toThrow('find failed');
    expect(h.release).toHaveBeenCalledOnce(); expect(h.attach).not.toHaveBeenCalled();
  });

  it('cleans interception on a borrowed debugger without detaching it', async () => {
    const h = uploaderHarness({ attached: true, consent: true });
    await expect(h.run({ projectId: 'project' })).rejects.toMatchObject({ code: 'USER_ACTION_REQUIRED' });
    expect(h.send).toHaveBeenCalledWith({ tabId: 7 }, 'Page.setInterceptFileChooserDialog', { enabled: false });
    expect(h.detach).not.toHaveBeenCalled(); expect(h.release).toHaveBeenCalledOnce();
  });

  it('uses the outer upscale lease without reacquiring or detaching its debugger', async () => {
    const h = uploaderHarness({ consent: true });
    await expect(h.run({ projectId: 'project' }, { tabId: 7 })).rejects.toMatchObject({ code: 'USER_ACTION_REQUIRED' });
    expect(h.acquire).not.toHaveBeenCalled(); expect(h.attach).not.toHaveBeenCalled(); expect(h.detach).not.toHaveBeenCalled();
    expect(h.send).toHaveBeenCalledWith({ tabId: 7 }, 'Page.setInterceptFileChooserDialog', { enabled: false });
  });

  it('preserves the original upload error without an API resubmission', async () => {
    const source = serviceWorkerSource();
    const start = source.indexOf('async function handleMediaUpload(');
    const body = source.slice(start, source.indexOf('async function handleCancel(', start));
    const original = Object.assign(new Error('consent waiting'), { code: 'USER_ACTION_REQUIRED' });
    const api = vi.fn();
    const run = new Function('uploadImageViaFlowTabDom', 'uploadImageViaFlowTab', 'aisandboxFetch', `${ts.transpile(body, { target: ts.ScriptTarget.ES2022 })};return handleMediaUpload;`)(async () => { throw original; }, api, api);
    await expect(run({ projectId: 'project' })).rejects.toBe(original);
    expect(api).not.toHaveBeenCalled();
  });

  it('derives media ids from the image src when data-media-id is absent', () => {
    const body = uploaderSource();
    expect(body).toContain('img[src*="/image/"]');
    expect(body).toContain('[0-9a-f-]{36}');
  });
  it('uses a trusted intercepted file chooser and serializes the shared Flow UI', () => {
    const body = uploaderSource();
    expect(body).toContain('generationUiMutex.acquire');
    expect(body).toContain("Page.setInterceptFileChooserDialog");
    expect(body).not.toContain("Runtime.queryObjects");
    expect(body).toContain("Page.fileChooserOpened");
    expect(body).toContain("DOM.resolveNode");
    expect(body).toContain("Runtime.callFunctionOn");
  });

  it('opens the current localized media menu and upload action', () => {
    const body = uploaderSource();
    expect(body).toMatch(/trình đơn thêm nội dung nghe nhìn/i);
    expect(body).toMatch(/tải lên\|upload/i);
  });

  it('prefers the header add-media menu when both header and composer .add-menu-trigger buttons exist', () => {
    const body = uploaderSource();
    const match = body.match(/const opened = await waitForUpload\(\(\) => evaluate<boolean>\(`([\s\S]*?)`\), Boolean/);
    expect(match).not.toBeNull();
    const expr = match![1];
    const headerClick = vi.fn();
    const composerClick = vi.fn();
    const makeBtn = (aria: string, cls: string, click: ReturnType<typeof vi.fn>) => ({
      getAttribute: (name: string) => (name === 'aria-label' ? aria : null),
      matches: (sel: string) => sel === '.add-menu-trigger' && cls.includes('add-menu-trigger'),
      getBoundingClientRect: () => ({ width: 40, height: 40 }),
      disabled: false,
      click,
    });
    const headerBtn = makeBtn('Trình đơn thêm nội dung nghe nhìn', 'mat-mdc-menu-trigger', headerClick);
    const composerBtn = makeBtn('Thêm thành phần vào ô nhập câu lệnh', 'add-menu-trigger', composerClick);
    const doc = { querySelectorAll: () => [headerBtn, composerBtn] };
    const opened = new Function('document', `return ${expr}`)(doc);
    expect(opened).toBe(true);
    expect(headerClick).toHaveBeenCalledOnce();
    expect(composerClick).not.toHaveBeenCalled();
  });

  it('selects a safe interior hit point instead of assuming the button center is clickable', () => {
    const body = uploaderSource();
    expect(body).toContain('elementFromPoint');
    expect(body).toContain('button.contains');
    expect(body).toContain('mdc-tooltip');
    expect(body).toContain('.85');
    expect(body).not.toMatch(/r\.left\+r\.width\/2/);
  });

  function hitPointHarness() {
    const section = uploaderSource().split('const uploadPointExpression =')[1].split('const readUploadPoint =')[0];
    const expression = section.match(/`([\s\S]*?)`/)![1];
    const button = {
      innerText: 'Tải lên', disabled: false, hidden: false,
      matches: vi.fn(() => false), closest: vi.fn(() => null),
      getAttribute: vi.fn((): string | null => null),
      getBoundingClientRect: () => ({ left: 378, top: 66, width: 134, height: 24 }),
      checkVisibility: () => true,
      contains: vi.fn(() => false),
    };
    const document = { querySelectorAll: () => [button], elementFromPoint: vi.fn((): unknown => button) };
    const getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1' });
    const run = () => new Function('document', 'getComputedStyle', `return ${expression}`)(document, getComputedStyle);
    return { button, document, run };
  }

  it('avoids the live tooltip-covered center and accepts a button descendant', () => {
    const h = hitPointHarness();
    const child = { closest: () => null };
    h.button.contains.mockReturnValue(true);
    h.document.elementFromPoint.mockImplementation((...args: unknown[]) => Number(args[0]) > 456 ? child : { closest: () => ({}) });
    expect(h.run()).toEqual({ x: 491.9, y: 72 });
    expect(h.document.elementFromPoint).toHaveBeenCalledWith(491.9, 72);
  });

  it('tries later interior points when the first point is obstructed', () => {
    const h = hitPointHarness();
    h.document.elementFromPoint.mockReturnValueOnce({ closest: () => ({}) });
    expect(h.run()).toEqual({ x: 491.9, y: 78 });
  });

  it.each(['null', 'tooltip', 'backdrop', 'other-overlay'])('fails closed when all hits are %s', (kind) => {
    const h = hitPointHarness();
    h.document.elementFromPoint.mockReturnValue(kind === 'null' ? null : { closest: () => kind === 'other-overlay' ? null : {} });
    expect(h.run()).toBeNull();
  });

  it.each(['disabled', 'aria-disabled', 'hidden', 'zero-size', 'ambiguous'])('rejects %s upload buttons before hit-testing', (kind) => {
    const h = hitPointHarness();
    if (kind === 'disabled') h.button.disabled = true;
    if (kind === 'aria-disabled') h.button.getAttribute.mockReturnValue('true');
    if (kind === 'hidden') h.button.hidden = true;
    if (kind === 'zero-size') h.button.getBoundingClientRect = () => ({ left: 378, top: 66, width: 0, height: 24 });
    if (kind === 'ambiguous') h.document.querySelectorAll = () => [h.button, h.button];
    expect(h.run()).toBeNull();
    expect(h.document.elementFromPoint).not.toHaveBeenCalled();
  });

  it('reopens the exact newly uploaded filename before resolving its media id', () => {
    const body = uploaderSource();
    expect(body).toContain("getAttribute('aria-label')");
    expect(body).toContain('JSON.stringify(fileName)');
    expect(body).toContain('uploadedImageIdentity.toString()');
    const helper = readFileSync(resolve(__dirname, '../../src/background/flowImageUpscaleUi.ts'), 'utf8');
    expect(helper).toContain('old.has(id)');
    expect(helper).toContain('img.alt === fileName');
  });

  it('opens the nested current Flow image-download menus before selecting 2K or 4K', () => {
    const body = imageUpscaleSource();
    const helper = readFileSync(resolve(__dirname, '../../src/background/flowImageUpscaleUi.ts'), 'utf8');
    expect(helper).toMatch(/tuy chon khac|more options/i);
    expect(helper).toMatch(/tai noi dung nghe nhin xuong|download media/i);
    // Current Flow uses an atomic exact-editor transaction to prevent Angular
    // rebuilding/closing nested menus between separate debugger awaits.
    expect(body).toContain('selectImageUpscaleFromEditor.toString()');
    expect(body).toContain('selected?.status');
    expect(helper).toContain("header.getAttribute('aria-expanded') !== 'true'");
    expect(helper).toContain("return { status: 'ambiguous' }");
    expect(helper).toContain("return { status: 'clicked' }");
  });

  it('falls back to the exact editor image URL when provider redirect hydration is unavailable', () => {
    const body = imageUpscaleSource();
    expect(body).toContain("pathname==='/image/'+id");
    expect(body).toContain('img[src*="/image/"]');
  });

  it('stores exact verified upscale output locally without silently accepting provider image-rights', () => {
    const body = imageUpscaleSource();
    expect(body).toContain('await saveImageArtifact(payload.projectId, blob)');
    expect(body).toContain('verifyUpscaleRaster(sourceRaster, raster, targetResolution)');
    expect(body).toContain('raster.base64');
    expect(body).not.toContain('await uploadImageViaFlowTabDom');
    expect(body).not.toContain('button.sidebar-upload-btn');
    expect(body).not.toContain('DOM.setFileInputFiles');
    expect(body).not.toContain('Page.fileChooserOpened');
  });
});