import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const start = source.indexOf('async function downloadMedia(');
const end = source.indexOf('// ---------------------------------------------------------------------------', start);
const body = ts.transpile(source.slice(start, end), { target: ts.ScriptTarget.ES2022 });
const mediaId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const projectId = 'download-project';
const url = `https://flow-content.google/image/${mediaId}?Expires=test`;
const payload = { mediaId, projectId, mediaType: 'IMAGE', fileName: 'existing-image' };
const successful = () => ({ status: 'SUCCESSFUL', media: { mediaId, projectId, type: 'IMAGE', previewUrl: url } });

function harness(status: unknown = successful()) {
  const poll = vi.fn(async () => status);
  const domResolve = vi.fn(async () => { throw new Error('Image tile is virtualized out of the DOM.'); });
  const findFlowTab = vi.fn(async () => ({ id: 7, url: `https://flow.google.com/project/${projectId}` }));
  const download = vi.fn(async () => 19);
  const search = vi.fn(async () => [{ id: 19, state: 'complete', filename: 'C:/Downloads/existing-image.jpg', mime: 'image/jpeg' }]);
  const videoResolve = vi.fn(async () => 'download-id:19');
  const run = new Function('flowBatch', 'findFlowTab', 'projectIdFromUrl', 'chrome', 'resolveMediaUrl', 'resolveVideoUrlViaDebugger', 'timeoutable', 'DOWNLOAD_TIMEOUT_MS', `${body}; return downloadMedia;`)(
    { pollFlowBatchMediaStatus: poll }, findFlowTab,
    (value: string) => new URL(value).pathname.split('/')[2],
    { downloads: { download, search } }, domResolve, videoResolve,
    (promise: Promise<unknown>) => promise, 100,
  );
  return { run, poll, domResolve, findFlowTab, download, search, videoResolve };
}

describe('exact typed image download boundary', () => {
  it('downloads an existing image from its typed provider record without requiring a visible gallery tile', async () => {
    const h = harness();
    expect(await h.run(payload)).toEqual({ ok: true, downloadId: 19, filename: 'C:/Downloads/existing-image.jpg' });
    expect(h.poll).toHaveBeenCalledWith({ mediaId, projectId, mediaType: 'IMAGE' }, 'IMAGE');
    expect(h.domResolve).not.toHaveBeenCalled();
    expect(h.download).toHaveBeenCalledWith({ url, filename: 'existing-image.jpg', saveAs: false, conflictAction: 'uniquify' });
  });

  it.each(['ACTIVE', 'UNKNOWN', 'FAILED', 'CANCELED'])('never downloads a %s provider record or falls back to another image', async (status) => {
    const h = harness({ ...successful(), status });
    expect(await h.run(payload)).toMatchObject({ ok: false });
    expect(h.download).not.toHaveBeenCalled();
    expect(h.domResolve).not.toHaveBeenCalled();
  });

  it.each([
    { mediaId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' },
    { projectId: 'other-project' },
    { type: 'VIDEO' },
    { type: undefined },
    { previewUrl: undefined },
    { previewUrl: 'https://flow-content.google/image/other-image' },
    { previewUrl: `https://flow-content.google/video/${mediaId}` },
    { previewUrl: `https://untrusted.example/image/${mediaId}` },
    { previewUrl: `https://flow-content.google.evil.example/image/${mediaId}` },
    { previewUrl: `http://flow-content.google/image/${mediaId}` },
    { previewUrl: `https://user:pass@flow-content.google/image/${mediaId}` },
    { previewUrl: 'not-a-url' },
  ])('rejects mismatched typed record or provider URL: %j', async (override) => {
    const h = harness({ ...successful(), media: { ...successful().media, ...override } });
    expect(await h.run(payload)).toMatchObject({ ok: false });
    expect(h.download).not.toHaveBeenCalled();
    expect(h.domResolve).not.toHaveBeenCalled();
  });

  it('does not infer IMAGE for an unknown type', async () => {
    const h = harness();
    expect(await h.run({ ...payload, mediaType: undefined })).toMatchObject({ ok: false });
    expect(h.poll).not.toHaveBeenCalled();
    expect(h.download).not.toHaveBeenCalled();
  });

  it('keeps the existing exact VIDEO receipt without a duplicate download', async () => {
    const h = harness();
    h.search.mockResolvedValue([{ id: 19, state: 'complete', filename: 'C:/Downloads/video.mp4', mime: 'video/mp4' }]);
    expect(await h.run({ ...payload, mediaType: 'VIDEO' })).toEqual({ ok: true, downloadId: 19, filename: 'C:/Downloads/video.mp4' });
    expect(h.videoResolve).toHaveBeenCalledWith(7, `https://flow.google.com/project/${projectId}`, mediaId, true);
    expect(h.poll).not.toHaveBeenCalled();
    expect(h.download).not.toHaveBeenCalled();
  });

  it('fails closed if the active provider project changes during the record lookup', async () => {
    const h = harness();
    h.findFlowTab.mockResolvedValueOnce({ id: 7, url: `https://flow.google.com/project/${projectId}` })
      .mockResolvedValue({ id: 7, url: 'https://flow.google.com/project/other-project' });
    expect(await h.run(payload)).toMatchObject({ ok: false });
    expect(h.download).not.toHaveBeenCalled();
  });
});
