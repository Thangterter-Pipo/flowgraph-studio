// mediaDownload.ts — save Studio media to disk without ever navigating the Studio
// tab. Cross-origin <a download> is ignored by Chrome (it navigates instead), so
// everything goes through either the bound Project Folder (File System Access API)
// or structured chrome.downloads subfolders (FlowGraph/<Project>/<category>/...).

import { isSafeMediaDisplayUrl } from '../../shared/security';

export type ProjectMediaCategory = 'keyframes' | 'scenes' | 'master' | 'characters';

const KNOWN_MEDIA_EXT_RE = /\.(?:mp4|webm|mov|png|jpe?g|webp|gif|wav|mp3)$/i;

function isSafeDownloadUrl(url: string): boolean {
  const trimmed = String(url ?? '').trim();
  if (!trimmed || trimmed.startsWith('./') || trimmed.startsWith('/')) return false;
  return isSafeMediaDisplayUrl(trimmed);
}

export interface DownloadsApi {
  download(options: { url: string; filename: string; saveAs: boolean; conflictAction: 'uniquify' }): Promise<number>;
  search(query: { id: number }): Promise<Array<{ id?: number; state?: string; filename?: string; error?: string }>>;
}

export type SaveResult =
  | { ok: true; downloadId: number; filename: string; target?: 'project-folder' | 'downloads' }
  | { ok: false; error: string };

export type ProjectFolderMediaSaver = (args: {
  projectId: string;
  category: ProjectMediaCategory;
  filename: string;
  url: string;
}) => Promise<SaveResult | null>;

let registeredProjectFolderSaver: ProjectFolderMediaSaver | null = null;

/** Allow Project Folder sync module to intercept media saves when a local folder is attached. */
export function registerProjectFolderMediaSaver(saver: ProjectFolderMediaSaver | null): void {
  registeredProjectFolderSaver = saver;
}

const WINDOWS_RESERVED_NAME_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Sanitize a single directory or filename segment safely for Windows/macOS/Linux. */
export function sanitizePathSegment(raw: string, fallback = 'item'): string {
  const noCtrl = Array.from(String(raw || '').trim(), (ch) => (ch.charCodeAt(0) < 0x20 ? '_' : ch)).join('');
  const cleaned = noCtrl
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/[. ]+$/g, '')
    .slice(0, 96);
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  const stem = cleaned.split('.')[0] ?? cleaned;
  if (WINDOWS_RESERVED_NAME_RE.test(stem)) return `_${cleaned}`;
  return cleaned;
}

function sanitizeSubfolder(subfolder?: string): string {
  if (!subfolder) return '';
  const parts = String(subfolder)
    .split(/[\\/]+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    .map((segment) => sanitizePathSegment(segment, 'folder'));
  return parts.join('/');
}

export async function saveMediaToDisk(
  input: {
    url: string;
    filename: string;
    projectId?: string;
    projectName?: string;
    category?: ProjectMediaCategory;
  },
  api: DownloadsApi | undefined = defaultDownloadsApi(),
  pollMs = 250,
  timeoutMs = 180_000,
): Promise<SaveResult> {
  if (!input.url) return { ok: false, error: 'No media source to download.' };
  if (!isSafeDownloadUrl(input.url)) {
    return { ok: false, error: 'Unsupported or unsafe media download URL.' };
  }

  const category: ProjectMediaCategory = input.category ?? 'scenes';
  const baseFilename = input.filename.replace(/^.*[\\/]/, '');

  // Priority 1: Write directly into the bound local Project Folder (zero Downloads clutter).
  if (input.projectId && registeredProjectFolderSaver) {
    try {
      const folderResult = await registeredProjectFolderSaver({
        projectId: input.projectId,
        category,
        filename: baseFilename,
        url: input.url,
      });
      if (folderResult) return folderResult;
    } catch (error) {
      console.warn('[FlowGraph] Project folder write fell back to chrome.downloads:', error);
    }
  }

  // Priority 2: Fallback to organized subfolder inside Chrome Downloads.
  if (!api) return { ok: false, error: 'Chrome downloads API unavailable.' };

  const structuredFilename = input.projectName && !input.filename.includes('/') && !input.filename.includes('\\')
    ? KNOWN_MEDIA_EXT_RE.test(baseFilename)
      ? `FlowGraph/${sanitizePathSegment(input.projectName, 'Project')}/${category}/${sanitizePathSegment(baseFilename, 'flowgraph-media')}`
      : downloadFileName({
          base: baseFilename,
          type: category === 'keyframes' || category === 'characters' ? 'image' : 'video',
          subfolder: `FlowGraph/${sanitizePathSegment(input.projectName, 'Project')}/${category}`,
        }).replace(/(\.[a-z0-9]+)\.[a-z0-9]+$/i, '$1')
    : input.filename;

  let id: number;
  try {
    id = await api.download({ url: input.url, filename: structuredFilename, saveAs: false, conflictAction: 'uniquify' });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, error: 'Chrome did not accept the download.' };
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const [item] = await api.search({ id });
    if (item?.state === 'complete') {
      return { ok: true, downloadId: id, filename: item.filename || structuredFilename };
    }
    if (item?.state === 'interrupted') return { ok: false, error: item.error || 'Download was interrupted.' };
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return { ok: false, error: 'Download did not complete in time.' };
}

export function downloadFileName(input: {
  base: string;
  type?: string;
  mediaId?: string;
  mimeType?: string;
  subfolder?: string;
}): string {
  const ext = input.type === 'image'
    ? input.mimeType === 'image/jpeg' ? 'jpg' : input.mimeType === 'image/webp' ? 'webp' : 'png'
    : input.mimeType === 'video/mp4' ? 'mp4' : String(input.mediaId ?? '').startsWith('stitch-') ? 'webm' : 'mp4';
  // eslint-disable-next-line no-control-regex
  const safe = String(input.base || 'flowgraph-media').replace(/\.[a-z0-9]+$/i, '').replace(/[\\/:*?"<>|\x00-\x1F]/g, '_') || 'flowgraph-media';
  const leaf = `${safe}.${ext}`;
  const cleanSub = sanitizeSubfolder(input.subfolder);
  return cleanSub ? `${cleanSub}/${leaf}` : leaf;
}

function defaultDownloadsApi(): DownloadsApi | undefined {
  if (typeof chrome === 'undefined' || !chrome.downloads?.download) return undefined;
  return {
    download: (options) => chrome.downloads.download(options),
    search: (query) => chrome.downloads.search(query),
  };
}
