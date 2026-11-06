import { describe, expect, it, vi } from 'vitest';
import { downloadFileName, saveMediaToDisk } from '../../src/ui/studio/mediaDownload';

// Live 2026-10-31 09:11 (UTC+7): the Download node's "Tải xuống" built an
// <a download> for a cross-origin signed URL; Chrome ignores `download` across
// origins, so the Studio tab itself navigated to the mp4 and nothing was saved.
describe('Studio media download', () => {
  it('saves through chrome.downloads and reports the completed file', async () => {
    const api = {
      download: vi.fn().mockResolvedValue(7),
      search: vi.fn().mockResolvedValueOnce([{ id: 7, state: 'in_progress' }])
        .mockResolvedValue([{ id: 7, state: 'complete', filename: 'C:\\\\Downloads\\\\flowgraph-output.mp4', fileSize: 10 }]),
    };
    const result = await saveMediaToDisk({ url: 'https://flow-content.google/video/x?Expires=1', filename: 'flowgraph-output.mp4' }, api, 5);
    expect(api.download).toHaveBeenCalledWith({ url: 'https://flow-content.google/video/x?Expires=1', filename: 'flowgraph-output.mp4', saveAs: false, conflictAction: 'uniquify' });
    expect(result).toEqual({ ok: true, downloadId: 7, filename: 'C:\\\\Downloads\\\\flowgraph-output.mp4' });
  });

  it('returns a failure instead of navigating when the browser interrupts', async () => {
    const api = { download: vi.fn().mockResolvedValue(9), search: vi.fn().mockResolvedValue([{ id: 9, state: 'interrupted', error: 'NETWORK_FAILED' }]) };
    expect(await saveMediaToDisk({ url: 'https://x.test/a.mp4', filename: 'a.mp4' }, api, 5)).toEqual({ ok: false, error: 'NETWORK_FAILED' });
  });

  it('names files by real container: stitch artifacts are webm, Flow clips mp4, images png', () => {
    expect(downloadFileName({ base: 'flowgraph-output', type: 'video', mediaId: 'stitch-idb:abc' })).toBe('flowgraph-output.webm');
    expect(downloadFileName({ base: 'flowgraph-output.mp4', type: 'video', mediaId: '1e82a556-eac5-4c7f-b0d4-4363bbe1acc2' })).toBe('flowgraph-output.mp4');
    expect(downloadFileName({ base: 'cover', type: 'image', mediaId: 'x' })).toBe('cover.png');
    expect(downloadFileName({ base: 'a/b:c', type: 'video', mediaId: 'x' })).toBe('a_b_c.mp4');
  });
});
