import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as helpers from '../../src/background/flowImageUpscaleUi';
const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const start = source.indexOf('async function uploadImageViaFlowTabDom(');
const body = source.slice(start, source.indexOf('async function uploadImageViaFlowTab(', start)).replace("await import('./flowImageUpscaleUi')", 'helpers');
function harness(mode = 'ok', points: Array<{ x: number; y: number } | null> = [{ x: 20, y: 30 }]) {
  let listener: any; let cancelled = false; let submitted = false;
  let pointReads = 0;
  const check = () => { if (cancelled) throw new Error('cancelled'); };
  const removeListener = vi.fn();
  const send = vi.fn(async (_target: any, command: string, params: any = {}) => {
    if (command === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame' } } };
    if (command === 'DOM.resolveNode') {
      if (mode === 'cancel-before') cancelled = true;
      if (mode === 'late-duplicate') listener?.({ tabId: 7 }, 'Page.fileChooserOpened', { frameId: 'frame', backendNodeId: 456, mode: 'selectMultiple' });
      return { object: { objectId: 'actual-reused' } };
    }
    if (command === 'Runtime.queryObjects') throw new Error('heap inference forbidden');
    if (command === 'Runtime.callFunctionOn') { submitted = true; if (mode === 'cancel-wait') cancelled = true; return { result: { value: true } }; }
    if (command === 'Runtime.evaluate') {
      const e = params.expression as string;
      if (e === 'location.href') return { result: { value: 'https://flow.google.com/project/project' } };
      if (e.includes('rights to this image')) return { result: { value: false } };
      if (e.includes('document.elementFromPoint')) {
        const point = points[Math.min(pointReads++, points.length - 1)];
        if (mode === 'cancel-hit' && pointReads > 1) cancelled = true;
        if (mode === 'pre-click' && pointReads === 2) listener?.({ tabId: 7 }, 'Page.fileChooserOpened', { frameId: 'frame', backendNodeId: 123, mode: 'selectMultiple' });
        return { result: { value: point } };
      }
      if (e.includes('uploadedImageIdentity')) return { result: { value: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' } };
      if (e.includes('img[src*=')) return { result: { value: [] } };
      return { result: { value: true } };
    }
    return {};
  });
  const click = vi.fn(async () => {
    if (mode === 'pre-click') return;
    if (mode === 'async-chooser') {
      setTimeout(() => listener?.({ tabId: 7 }, 'Page.fileChooserOpened', { frameId: 'frame', backendNodeId: 123, mode: 'selectMultiple' }), 10);
      return;
    }
    listener?.({ tabId: 7 }, 'Page.fileChooserOpened', { frameId: mode === 'wrong-frame' ? 'other' : 'frame', backendNodeId: 123, mode: 'selectMultiple' });
    if (mode === 'duplicate') listener?.({ tabId: 7 }, 'Page.fileChooserOpened', { frameId: 'frame', backendNodeId: 456, mode: 'selectMultiple' });
  });
  const run = new Function('generationUiMutex', 'chrome', 'debuggerSendCommand', 'bridgeError', 'projectIdFromUrl', 'isFlowUrl', 'helpers', 'cdpClickAt', `${ts.transpile(body, { target: ts.ScriptTarget.ES2022 })};return uploadImageViaFlowTabDom;`)(
    {}, { debugger: { onEvent: { addListener: (l: any) => { listener = l; }, removeListener } } }, send,
    (_c: string, m: string) => new Error(m), () => 'project', () => true, helpers, click,
  );
  return { run: () => run({ projectId: 'project', imageBytesBase64: 'YQ==' }, { tabId: 7 }, check), send, click, pointReads: () => pointReads, removeListener, submitted: () => submitted };
}
describe('actual chooser and cancellation boundary', () => {
  it('keeps a minimized provider page responsive without activating its tab or window', async () => {
    const h = harness();
    await expect(h.run()).resolves.toHaveProperty('mediaId');
    const focus = h.send.mock.calls.findIndex((c) => c[1] === 'Emulation.setFocusEmulationEnabled');
    const intercept = h.send.mock.calls.findIndex((c) => c[1] === 'Page.setInterceptFileChooserDialog');
    expect(focus).toBeGreaterThanOrEqual(0);
    expect(focus).toBeLessThan(intercept);
    expect(h.send).toHaveBeenCalledWith({ tabId: 7 }, 'Emulation.setFocusEmulationEnabled', { enabled: true });
    expect(body).not.toMatch(/Page\.bringToFront|chrome\.(?:tabs|windows)\.update/);
  });
  it('accepts bounded asynchronous chooser delivery after the click returns', async () => {
    const h = harness('async-chooser');
    await expect(h.run()).resolves.toHaveProperty('mediaId');
    expect(h.send).toHaveBeenCalledWith({ tabId: 7 }, 'DOM.resolveNode', expect.objectContaining({ backendNodeId: 123 }));
    expect(h.submitted()).toBe(true);
  });
  it('rejects a late duplicate after disarming but before injection', async () => {
    const h = harness('late-duplicate');
    await expect(h.run()).rejects.toThrow(/chooser/i);
    expect(h.submitted()).toBe(false);
    expect(h.removeListener).toHaveBeenCalledOnce();
  });
  it('rejects a same-frame chooser during stabilization even when the intended click emits none', async () => {
    const h = harness('pre-click');
    await expect(h.run()).rejects.toThrow(/chooser/i);
    expect(h.click).not.toHaveBeenCalled();
    expect(h.send.mock.calls.filter((c) => c[1] === 'Runtime.callFunctionOn')).toHaveLength(0);
    expect(h.removeListener).toHaveBeenCalledOnce();
  });
  it('waits for a moving overlay to settle before clicking its final safe point', async () => {
    const h = harness('ok', [
      { x: 465, y: 67 }, { x: 480, y: 70 }, { x: 492, y: 72 }, { x: 492, y: 72 },
    ]);
    await expect(h.run()).resolves.toHaveProperty('mediaId');
    expect(h.click).toHaveBeenCalledOnce();
    expect(h.click).toHaveBeenCalledWith({ tabId: 7 }, 492, 72);
    expect(h.pointReads()).toBeGreaterThanOrEqual(4);
  });
  it('refuses to click if the settled point becomes obstructed at the final read', async () => {
    const h = harness('ok', [{ x: 20, y: 30 }, { x: 20, y: 30 }, null]);
    await expect(h.run()).rejects.toThrow(/upload action/i);
    expect(h.click).not.toHaveBeenCalled();
    expect(h.submitted()).toBe(false);
    expect(h.removeListener).toHaveBeenCalledOnce();
  });
  it('refuses to click when the final hit point moves again', async () => {
    const h = harness('ok', [{ x: 20, y: 30 }, { x: 20, y: 30 }, { x: 31, y: 40 }]);
    await expect(h.run()).rejects.toThrow(/upload action/i);
    expect(h.click).not.toHaveBeenCalled();
    expect(h.submitted()).toBe(false);
  });
  it('cancels during hit-point stabilization without clicking or injecting', async () => {
    const h = harness('cancel-hit');
    await expect(h.run()).rejects.toThrow('cancelled');
    expect(h.click).not.toHaveBeenCalled();
    expect(h.submitted()).toBe(false);
    expect(h.removeListener).toHaveBeenCalledOnce();
  });
  it('resolves the event-selected reused input, not a new heap allocation', async () => {
    const h = harness(); await expect(h.run()).resolves.toHaveProperty('mediaId');
    expect(h.send).toHaveBeenCalledWith({ tabId: 7 }, 'DOM.resolveNode', expect.objectContaining({ backendNodeId: 123 }));
    expect(h.removeListener).toHaveBeenCalledOnce();
  });
  it('cancels immediately before injection', async () => {
    const h = harness('cancel-before'); await expect(h.run()).rejects.toThrow('cancelled');
    expect(h.submitted()).toBe(false); expect(h.removeListener).toHaveBeenCalledOnce();
  });
  it('cancels while waiting after submission without resubmitting', async () => {
    const h = harness('cancel-wait'); await expect(h.run()).rejects.toThrow('cancelled');
    expect(h.send.mock.calls.filter((c) => c[1] === 'Runtime.callFunctionOn')).toHaveLength(1);
    expect(h.removeListener).toHaveBeenCalledOnce();
  });
  it('rejects multiple chooser activations before injecting any bytes', async () => {
    const h = harness('duplicate'); await expect(h.run()).rejects.toThrow(/chooser/i);
    expect(h.submitted()).toBe(false);
  });
  it('rejects a chooser from the wrong frame', async () => {
    const h = harness('wrong-frame'); await expect(h.run()).rejects.toThrow(/chooser/i);
    expect(h.submitted()).toBe(false); expect(h.removeListener).toHaveBeenCalledOnce();
  });
});
