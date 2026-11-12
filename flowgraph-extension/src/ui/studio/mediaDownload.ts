// mediaDownload.ts — save Studio media to disk without ever navigating the Studio
// tab. Cross-origin <a download> is ignored by Chrome (it navigates instead), so
// everything goes through chrome.downloads, which also works for blob: artifacts.
export interface DownloadsApi {
  download(options: { url: string; filename: string; saveAs: boolean; conflictAction: 'uniquify' }): Promise<number>;
  search(query: { id: number }): Promise<Array<{ id?: number; state?: string; filename?: string; error?: string }>>;
}

export type SaveResult = { ok: true; downloadId: number; filename: string } | { ok: false; error: string };

export async function saveMediaToDisk(
  input: { url: string; filename: string },
  api: DownloadsApi | undefined = defaultDownloadsApi(),
  pollMs = 250,
  timeoutMs = 180_000,
): Promise<SaveResult> {
  if (!api) return { ok: false, error: 'Chrome downloads API unavailable.' };
  if (!input.url) return { ok: false, error: 'No media source to download.' };
  let id: number;
  try {
    id = await api.download({ url: input.url, filename: input.filename, saveAs: false, conflictAction: 'uniquify' });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, error: 'Chrome did not accept the download.' };
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const [item] = await api.search({ id });
    if (item?.state === 'complete') return { ok: true, downloadId: id, filename: item.filename || input.filename };
    if (item?.state === 'interrupted') return { ok: false, error: item.error || 'Download was interrupted.' };
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return { ok: false, error: 'Download did not complete in time.' };
}

export function downloadFileName(input: { base: string; type?: string; mediaId?: string; mimeType?: string }): string {
  const ext = input.type === 'image'
    ? input.mimeType === 'image/jpeg' ? 'jpg' : input.mimeType === 'image/webp' ? 'webp' : 'png'
    : input.mimeType === 'video/mp4' ? 'mp4' : String(input.mediaId ?? '').startsWith('stitch-') ? 'webm' : 'mp4';
  // eslint-disable-next-line no-control-regex
  const safe = String(input.base || 'flowgraph-media').replace(/\.[a-z0-9]+$/i, '').replace(/[\\/:*?"<>|\x00-\x1F]/g, '_') || 'flowgraph-media';
  return `${safe}.${ext}`;
}

function defaultDownloadsApi(): DownloadsApi | undefined {
  if (typeof chrome === 'undefined' || !chrome.downloads?.download) return undefined;
  return {
    download: (options) => chrome.downloads.download(options),
    search: (query) => chrome.downloads.search(query),
  };
}
