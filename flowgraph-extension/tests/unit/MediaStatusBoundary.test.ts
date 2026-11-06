// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FlowBatchVideoPoller } from '../../src/adapters/google-flow/batch/FlowBatchPolling';

const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
function slice(start: string, end: string) { return source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start))); }
const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
function harness(terminal?: string) {
  const poller = new FlowBatchVideoPoller({ run: vi.fn() });
  // Keep the real pollMedia type policy; only replace the provider I/O boundary.
  (poller as any).readMedia = vi.fn(async () => ({ image: `https://flow-content.google/image/${id}` }));
  const poll = vi.fn(async (payload: any, expectedType?: 'IMAGE' | 'VIDEO') => {
    if (terminal) return { status: terminal };
    const result = await poller.pollMedia(payload.mediaId, payload.projectId, expectedType ?? payload.mediaType);
    return result.status === 'SUCCESSFUL'
      ? { status: 'SUCCESSFUL', media: { mediaId: id, projectId: 'project', type: result.mediaType, previewUrl: result.url } }
      : { status: 'ACTIVE' };
  });
  const executeScript = vi.fn(async ({ func, args }: any) => [{ result: await func(...args) }]);
  const body = slice('async function resolveMediaUrl(', '// Google Flow is a provider tab') + slice('async function handleMediaStatus(', 'async function uploadImageViaFlowTabDom(');
  const run = new Function('flowBatch', 'findFlowTab', 'projectIdFromUrl', 'chrome', 'timeoutable', 'bridgeError', 'DOWNLOAD_TIMEOUT_MS', 'pollOnce', `${ts.transpile(body, { target: ts.ScriptTarget.ES2022 })};return {handleMediaStatus,resolveMediaUrl};`)(
    { pollFlowBatchMediaStatus: poll }, async () => ({ id: 7, url: location.href }), () => 'project',
    { scripting: { executeScript } }, (p: Promise<unknown>) => p, (_c: string, m: string) => new Error(m), 100,
    async () => ({ status: 'ACTIVE' }),
  );
  return { ...run, poll, executeScript };
}
beforeEach(() => { document.body.innerHTML = ''; window.history.replaceState({}, '', `/project/project/edit/${other}`); });
describe('composed media status boundary', () => {
  it.each([undefined, 'VIDEO'])('keeps poster-only %s pending with one batch attempt', async (mediaType) => {
    const h = harness();
    expect(await h.handleMediaStatus({ mediaId: id, projectId: 'project', mediaType })).toEqual({ status: 'ACTIVE' });
    expect(h.poll).toHaveBeenCalledTimes(1);
    expect(h.executeScript).not.toHaveBeenCalled();
  });
  it('resolves an explicitly typed image through the same batch policy', async () => {
    const h = harness();
    expect(await h.handleMediaStatus({ mediaId: id, projectId: 'project', mediaType: 'IMAGE' })).toMatchObject({ status: 'SUCCESSFUL', media: { type: 'IMAGE', mediaId: id } });
    expect(h.poll).toHaveBeenCalledTimes(1);
  });
  it('does not replace terminal FAILED with image success', async () => {
    const h = harness('FAILED');
    document.body.innerHTML = `<img data-media-id="${id}" src="https://flow-content.google/image/${id}">`;
    expect(await h.handleMediaStatus({ mediaId: id, projectId: 'project', mediaType: 'IMAGE' })).toEqual({ status: 'FAILED' });
    expect(h.executeScript).not.toHaveBeenCalled();
  });
  it('rejects editor image B when image A was requested', async () => {
    const h = harness('ACTIVE');
    document.body.innerHTML = `<img src="https://flow-content.google/image/${other}=s1600">`;
    expect(await h.handleMediaStatus({ mediaId: id, projectId: 'project', mediaType: 'IMAGE' })).toEqual({ status: 'ACTIVE' });
  });
  it('accepts the exact image only inside the requested project', async () => {
    const h = harness('ACTIVE');
    document.body.innerHTML = `<img data-media-id="${id}" src="https://flow-content.google/image/${id}">`;
    expect(await h.handleMediaStatus({ mediaId: id, projectId: 'project', mediaType: 'IMAGE' })).toMatchObject({ status: 'SUCCESSFUL', media: { mediaId: id } });
    window.history.replaceState({}, '', `/project/other/edit/${id}`);
    expect(await h.handleMediaStatus({ mediaId: id, projectId: 'project', mediaType: 'IMAGE' })).toEqual({ status: 'ACTIVE' });
  });
});
