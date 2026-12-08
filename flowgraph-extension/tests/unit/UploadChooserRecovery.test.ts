// Regression for #103 (`tpl-pro-storyboard-9grid-film` / `sb9-split`,
// diagnostic `fg-media-failed-hz8gagql`, `service-worker.ts:5381` "Exact upload
// chooser was missing or ambiguous"): in a non-focused Flow window right after
// `/edit/<id>` -> SPA `arrow_back`, `.mat-mdc-menu-panel.add-menu` stalls at
// `transform: matrix(0.8, 0, 0, 0.8, 0, 0)` / `opacity: 0` and can drop a single
// CDP pointer click (`choosers.length === 0`). Recovery MUST:
//  1. Re-open the header add-media menu if the missed click closed it, then fire
//     ONE trusted CDP `userGesture: true` DOM click on the exact unique Upload button.
//  2. Still require a single exact-frame `Page.fileChooserOpened` event (never inject
//     when 0 choosers, wrong frame, unexpected chooser, or duplicate choosers occur).
//  3. Ignore stale `.mat-menu-panel-exit-animation` Upload buttons in `uploadPointExpression`.
//  4. Re-arm `Page.setInterceptFileChooserDialog` after leaving `/edit/`.
import { afterEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as helpers from '../../src/background/flowImageUpscaleUi';
import { StoryboardSplitterExecutor } from '../../src/runtime/executors/StoryboardSplitterExecutor';
import { mediaValue } from '../../src/runtime/RuntimeValue';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';

const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const start = source.indexOf('async function uploadImageViaFlowTabDom(');
const body = source
  .slice(start, source.indexOf('async function uploadImageViaFlowTab(', start))
  .replace("await import('./flowImageUpscaleUi')", 'helpers');

type RecoveryMode =
  | 'cdp-miss-ug-recovers-open'
  | 'cdp-miss-ug-reopens-menu'
  | 'both-miss'
  | 'ug-wrong-frame'
  | 'ug-duplicate';

function harness(mode: RecoveryMode) {
  let listener: ((source: { tabId: number }, method: string, params: Record<string, unknown>) => void) | undefined;
  let submitted = false;
  let menuOpen = true;
  let reopenCalls = 0;
  let ugClicks = 0;
  const removeListener = vi.fn();

  const send = vi.fn(async (_target: unknown, command: string, params: Record<string, unknown> = {}) => {
    if (command === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame-main' } } };
    if (command === 'DOM.resolveNode') return { object: { objectId: 'resolved-file-input' } };
    if (command === 'Runtime.callFunctionOn') {
      submitted = true;
      return { result: { value: true } };
    }
    if (command === 'Runtime.evaluate') {
      const e = String(params.expression ?? '');
      if (e === 'location.href') return { result: { value: 'https://flow.google.com/project/proj-1' } };
      if (e.includes('rights to this image')) return { result: { value: false } };
      if (e.includes('document.elementFromPoint')) return { result: { value: { x: 1749.1, y: 75.6 } } };
      if (e.includes('uploadedImageIdentity')) return { result: { value: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' } };
      if (e.includes('img[src*=')) return { result: { value: [] } };
      // Recovery: check whether exact upload button is still mounted
      if (e.includes('return buttons.length===1;')) {
        return { result: { value: menuOpen } };
      }
      // Recovery: trusted userGesture click on exact upload button
      if (params.userGesture === true && e.includes('buttons[0].click()')) {
        ugClicks += 1;
        if (mode === 'cdp-miss-ug-recovers-open' || mode === 'cdp-miss-ug-reopens-menu') {
          listener?.({ tabId: 9 }, 'Page.fileChooserOpened', {
            frameId: 'frame-main',
            backendNodeId: 5724,
            mode: 'selectMultiple',
          });
        } else if (mode === 'ug-wrong-frame') {
          listener?.({ tabId: 9 }, 'Page.fileChooserOpened', {
            frameId: 'other-frame',
            backendNodeId: 5724,
            mode: 'selectMultiple',
          });
        } else if (mode === 'ug-duplicate') {
          listener?.({ tabId: 9 }, 'Page.fileChooserOpened', {
            frameId: 'frame-main',
            backendNodeId: 5724,
            mode: 'selectMultiple',
          });
          listener?.({ tabId: 9 }, 'Page.fileChooserOpened', {
            frameId: 'frame-main',
            backendNodeId: 5725,
            mode: 'selectMultiple',
          });
        }
        return { result: { value: true } };
      }
      // Re-opening add-media menu after missed click closed it
      if (e.includes('trình đơn thêm nội dung nghe nhìn') && !menuOpen) {
        reopenCalls += 1;
        menuOpen = true;
        return { result: { value: true } };
      }
      return { result: { value: true } };
    }
    return {};
  });

  // First CDP click drops without firing Page.fileChooserOpened (live #103 failure)
  const click = vi.fn(async () => {
    if (mode === 'cdp-miss-ug-reopens-menu') {
      menuOpen = false;
    }
  });

  const run = new Function(
    'generationUiMutex',
    'chrome',
    'debuggerSendCommand',
    'bridgeError',
    'projectIdFromUrl',
    'isFlowUrl',
    'helpers',
    'cdpClickAt',
    `${ts.transpile(body, { target: ts.ScriptTarget.ES2022 })};return uploadImageViaFlowTabDom;`,
  )(
    {},
    { debugger: { onEvent: { addListener: (l: typeof listener) => { listener = l; }, removeListener } } },
    send,
    (_c: string, m: string) => new Error(m),
    () => 'proj-1',
    () => true,
    helpers,
    click,
  );

  return {
    run: () => run({ projectId: 'proj-1', imageBytesBase64: 'YQ==', fileName: 'storyboard-abc-shot-1.jpg', mimeType: 'image/jpeg' }, { tabId: 9 }, () => {}),
    send,
    click,
    removeListener,
    submitted: () => submitted,
    reopenCalls: () => reopenCalls,
    ugClicks: () => ugClicks,
  };
}

describe('upload chooser recovery when CDP pointer click drops on stalled mat-menu (#103)', () => {
  it('recovers via trusted userGesture:true DOM click when cdpClickAt produces 0 choosers', async () => {
    const h = harness('cdp-miss-ug-recovers-open');
    await expect(h.run()).resolves.toEqual({ mediaId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' });
    expect(h.click).toHaveBeenCalledOnce();
    expect(h.ugClicks()).toBe(1);
    expect(h.reopenCalls()).toBe(0);
    expect(h.send).toHaveBeenCalledWith({ tabId: 9 }, 'DOM.resolveNode', expect.objectContaining({ backendNodeId: 5724 }));
    expect(h.submitted()).toBe(true);
    expect(h.removeListener).toHaveBeenCalledOnce();
  });

  it('re-opens the add-media menu before userGesture click if the missed pointer click dismissed it', async () => {
    const h = harness('cdp-miss-ug-reopens-menu');
    await expect(h.run()).resolves.toEqual({ mediaId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' });
    expect(h.click).toHaveBeenCalledOnce();
    expect(h.reopenCalls()).toBe(1);
    expect(h.ugClicks()).toBe(1);
    expect(h.submitted()).toBe(true);
  });

  it('still fails closed without injecting bytes when both CDP click and userGesture recovery produce 0 choosers', async () => {
    const h = harness('both-miss');
    await expect(h.run()).rejects.toThrow(/Exact upload chooser was missing or ambiguous \(count=0, unexpected=0, invalid=0\)/);
    expect(h.ugClicks()).toBe(1);
    expect(h.submitted()).toBe(false);
    expect(h.removeListener).toHaveBeenCalledOnce();
  });

  it('fails closed when userGesture recovery receives a wrong-frame or duplicate chooser', async () => {
    const wrong = harness('ug-wrong-frame');
    await expect(wrong.run()).rejects.toThrow(/Exact upload chooser was missing or ambiguous \(count=0, unexpected=0, invalid=1\)/);
    expect(wrong.submitted()).toBe(false);

    const dup = harness('ug-duplicate');
    await expect(dup.run()).rejects.toThrow(/Exact upload chooser was missing or ambiguous \(count=2, unexpected=0, invalid=0\)/);
    expect(dup.submitted()).toBe(false);
  });

  it('ignores stale exiting mat-menu Upload buttons in uploadPointExpression', () => {
    const section = body.split('const uploadPointExpression =')[1].split('const readUploadPoint =')[0];
    const expression = section.match(/`([\s\S]*?)`/)![1];
    const makeBtn = (exiting: boolean) => ({
      innerText: 'upload Tải lên',
      disabled: false,
      hidden: false,
      matches: () => false,
      closest: (sel: string) => (exiting && sel.includes('exit-animation') ? {} : null),
      getAttribute: () => null,
      getBoundingClientRect: () => ({ left: 1658, top: 71, width: 107, height: 19 }),
      contains: () => false,
    });
    const staleBtn = makeBtn(true);
    const liveBtn = makeBtn(false);
    const doc = {
      querySelectorAll: () => [staleBtn, liveBtn],
      elementFromPoint: vi.fn(() => liveBtn),
    };
    const getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1' });
    const pt = new Function('document', 'getComputedStyle', `return ${expression}`)(doc, getComputedStyle);
    expect(pt).toEqual({ x: 1658 + 107 * 0.85, y: 71 + 19 * 0.25 });
  });

  it('re-arms Page.setInterceptFileChooserDialog after exiting /edit/', () => {
    const exitBlock = body.slice(body.indexOf("if (currentUrl && currentUrl.includes('/edit/'))"), body.indexOf('const baseFileName ='));
    expect(exitBlock).toContain("Page.setInterceptFileChooserDialog', { enabled: true }");
    expect(exitBlock).toContain("Emulation.setFocusEmulationEnabled', { enabled: true }");
  });
});

describe('multi-shot upload layout-shift resilience (#131)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const handleUploadBody = source.slice(
    source.indexOf('async function handleMediaUpload('),
    source.indexOf('async function handleCancel('),
  );

  function buildHandleMediaUpload(domUpload: (payload: Record<string, unknown>) => Promise<{ mediaId: string }>) {
    const api = vi.fn();
    const run = new Function(
      'uploadImageViaFlowTabDom',
      'uploadImageViaFlowTab',
      'aisandboxFetch',
      'bridgeError',
      `${ts.transpile(handleUploadBody, { target: ts.ScriptTarget.ES2022 })};return handleMediaUpload;`,
    )(
      domUpload,
      api,
      api,
      (code: string, message: string, retryable = false) => Object.assign(new Error(message), { code, retryable }),
    ) as (payload: Record<string, unknown>) => Promise<{ mediaId: string; type: string; projectId: string }>;
    return { run, api };
  }

  it('retries strictly pre-submission "Flow upload action moved before submission." and succeeds when settled', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const domUpload = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error('Flow upload action moved before submission.'), {
          code: 'UI_NOT_READY',
          retryable: true,
        });
      }
      return { mediaId: 'cccccccc-cccc-cccc-cccc-cccccccccccc' };
    });
    const { run, api } = buildHandleMediaUpload(domUpload);
    const pending = run({
      projectId: 'proj-1',
      mimeType: 'image/jpeg',
      fileName: 'storyboard-abc-shot-3.jpg',
      imageBytesBase64: 'YQ==',
    });
    await vi.advanceTimersByTimeAsync(400);
    await expect(pending).resolves.toMatchObject({
      mediaId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      type: 'IMAGE',
      projectId: 'proj-1',
    });
    expect(domUpload).toHaveBeenCalledTimes(2);
    expect(api).not.toHaveBeenCalled();
  });

  it('fails closed after bounded retries when the upload control keeps shifting or stays unavailable', async () => {
    vi.useFakeTimers();
    const shiftErr = Object.assign(new Error('Flow upload action moved before submission.'), {
      code: 'UI_NOT_READY',
      retryable: true,
    });
    const domUpload = vi.fn(async () => { throw shiftErr; });
    const { run, api } = buildHandleMediaUpload(domUpload);
    const pending = run({ projectId: 'proj-1', mimeType: 'image/jpeg', fileName: 'shot-3.jpg', imageBytesBase64: 'YQ==' });
    const assertion = expect(pending).rejects.toBe(shiftErr);
    await vi.advanceTimersByTimeAsync(1_200);
    await assertion;
    expect(domUpload).toHaveBeenCalledTimes(3);
    expect(api).not.toHaveBeenCalled();
  });

  it('never retries post-click/ambiguous chooser, consent, project mismatch, or media failures', async () => {
    const nonRetryableErrors = [
      Object.assign(new Error('Exact upload chooser was missing or ambiguous (count=0, unexpected=0, invalid=0).'), {
        code: 'UI_NOT_READY',
        retryable: false,
      }),
      Object.assign(new Error('Unexpected upload chooser before trusted click.'), {
        code: 'UI_NOT_READY',
        retryable: false,
      }),
      Object.assign(new Error('Flow project changed during image upload.'), {
        code: 'PROJECT_MISMATCH',
        retryable: false,
      }),
      Object.assign(new Error('Uploaded image did not appear in the Flow gallery.'), {
        code: 'MEDIA_FAILED',
        retryable: true,
      }),
      Object.assign(new Error('Google Flow requires image-rights confirmation.'), {
        code: 'USER_ACTION_REQUIRED',
        retryable: false,
      }),
    ];
    for (const err of nonRetryableErrors) {
      const domUpload = vi.fn(async () => { throw err; });
      const { run, api } = buildHandleMediaUpload(domUpload);
      await expect(run({ projectId: 'proj-1', mimeType: 'image/jpeg', fileName: 'shot.jpg', imageBytesBase64: 'YQ==' }))
        .rejects.toBe(err);
      expect(domUpload).toHaveBeenCalledTimes(1);
      expect(api).not.toHaveBeenCalled();
    }
  });

  it('waits for exiting mat-menu overlays to clear before clicking the add-media trigger', async () => {
    vi.useFakeTimers();
    let listener: ((source: { tabId: number }, method: string, params: Record<string, unknown>) => void) | undefined;
    const events: string[] = [];
    let overlayChecks = 0;
    const release = vi.fn();
    const send = vi.fn(async (_target: unknown, command: string, params: Record<string, unknown> = {}) => {
      if (command === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame-main' } } };
      if (command === 'DOM.resolveNode') return { object: { objectId: 'resolved-file-input' } };
      if (command === 'Runtime.callFunctionOn') return { result: { value: true } };
      if (command === 'Runtime.evaluate') {
        const e = String(params.expression ?? '');
        if (e === 'location.href') return { result: { value: 'https://flow.google.com/project/proj-1' } };
        if (e.includes('hasPopover')) {
          events.push('dismiss-overlay');
          return { result: { value: true } };
        }
        if (e.includes('rights to this image')) return { result: { value: false } };
        if (e.includes("querySelector('.cdk-overlay-container [role=\"menu\"], .cdk-overlay-container .mat-mdc-menu-panel, .cdk-overlay-container .mat-menu-panel-exit-animation')")) {
          overlayChecks += 1;
          events.push(`overlay-check-${overlayChecks}`);
          return { result: { value: overlayChecks < 2 } };
        }
        if (e.includes('uploadedImageIdentity')) return { result: { value: 'dddddddd-dddd-dddd-dddd-dddddddddddd' } };
        if (e.includes('img[src*=')) return { result: { value: [] } };
        if (e.includes('trình đơn thêm nội dung nghe nhìn')) {
          events.push('open-add-menu');
          return { result: { value: true } };
        }
        if (e.includes('document.elementFromPoint')) return { result: { value: { x: 1700, y: 80 } } };
        return { result: { value: true } };
      }
      return {};
    });
    const click = vi.fn(async () => {
      listener?.({ tabId: 12 }, 'Page.fileChooserOpened', {
        frameId: 'frame-main',
        backendNodeId: 777,
        mode: 'selectMultiple',
      });
    });
    const run = new Function(
      'generationUiMutex',
      'findFlowTab',
      'chrome',
      'debuggerSendCommand',
      'bridgeError',
      'projectIdFromUrl',
      'isFlowUrl',
      'helpers',
      'cdpClickAt',
      `${ts.transpile(body, { target: ts.ScriptTarget.ES2022 })};return uploadImageViaFlowTabDom;`,
    )(
      { acquire: vi.fn(async () => release) },
      vi.fn(async () => ({ id: 12 })),
      {
        debugger: {
          attach: vi.fn(async () => {}),
          detach: vi.fn(async () => {}),
          onEvent: { addListener: (l: typeof listener) => { listener = l; }, removeListener: vi.fn() },
        },
      },
      send,
      (code: string, message: string, retryable = false) => Object.assign(new Error(message), { code, retryable }),
      () => 'proj-1',
      () => true,
      helpers,
      click,
    ) as (payload: Record<string, unknown>) => Promise<{ mediaId: string }>;

    const pending = run({
      projectId: 'proj-1',
      imageBytesBase64: 'YQ==',
      fileName: 'storyboard-abc-shot-3.jpg',
      mimeType: 'image/jpeg',
    });
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(pending).resolves.toEqual({ mediaId: 'dddddddd-dddd-dddd-dddd-dddddddddddd' });
    expect(events).toEqual(['dismiss-overlay', 'overlay-check-1', 'overlay-check-2', 'open-add-menu']);
    expect(release).toHaveBeenCalledOnce();
  });

  it('StoryboardSplitterExecutor uploads shots sequentially and halts immediately on failure', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    let uploadedCount = 0;
    const uploadImage = vi.fn(async ({ projectId, fileName }: { projectId: string; fileName: string }) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      uploadedCount += 1;
      inFlight -= 1;
      if (uploadedCount === 3) {
        throw new Error('Flow upload action moved before submission.');
      }
      return { mediaId: `shot-${uploadedCount}`, projectId, type: 'IMAGE' as const, fileName };
    });
    const executor = new StoryboardSplitterExecutor({
      adapter: {
        uploadImage,
        resolvePreviewUrl: vi.fn(async () => 'https://example.com/grid.jpg'),
      },
      imageSlicer: vi.fn(async () => Array.from({ length: 9 }, () => 'data:image/jpeg;base64,ZmFrZQ==')),
    });
    const ctx: NodeExecutionContext = {
      runId: 'run-sb9',
      nodeId: 'sb9-split',
      inputs: {
        image: mediaValue({
          provider: 'GOOGLE_FLOW',
          type: 'IMAGE',
          mediaId: 'grid-1',
          projectId: 'proj-1',
          previewUrl: 'https://example.com/grid.jpg',
        }),
      },
      config: { gridFormat: '3x3', cleanBorders: 'true' },
      context: {
        runId: 'run-sb9',
        workflowId: 'wf-sb9',
        activeProject: { projectId: 'proj-1', projectName: 'Test', selectedAt: '2026-12-06' },
        throwIfAborted: vi.fn(),
        aborted: false,
      } as unknown as NodeExecutionContext['context'],
    };

    await expect(executor.execute(ctx)).rejects.toThrow(/Storyboard shot 3 failed to upload/);
    expect(maxInFlight).toBe(1);
    expect(uploadImage).toHaveBeenCalledTimes(3);
  });
});
