// Media download handler — resolves verified provider URLs and polls chrome.downloads.
import { timeoutable, type MediaDownloadData, type MediaDownloadPayload } from '../../shared/bridge';
import { DOWNLOAD_TIMEOUT_MS } from '../swConstants';
import { projectIdFromUrl } from '../swHelpers';

export interface MediaDownloadDeps {
  findFlowTab: (expectedProjectId?: string) => Promise<chrome.tabs.Tab | null | undefined>;
  resolveVideoUrlViaDebugger: (
    tabId: number,
    tabUrl: string | undefined,
    mediaId: string,
    returnDownloadReceipt?: boolean,
  ) => Promise<string>;
  resolveMediaUrl: (
    mediaId: string,
    mediaType?: 'IMAGE' | 'VIDEO',
    expectedProjectId?: string,
  ) => Promise<string>;
  flowBatch: {
    pollFlowBatchMediaStatus: (
      payload: { mediaId: string; projectId: string; mediaType?: 'IMAGE' | 'VIDEO' },
      hint?: 'IMAGE' | 'VIDEO',
    ) => Promise<{
      status?: string;
      media?: { mediaId?: string; projectId?: string; type?: string; previewUrl?: string };
    } | null | undefined>;
  };
}

let deps: MediaDownloadDeps;

export function configureMediaDownloadDeps(nextDeps: MediaDownloadDeps): void {
  deps = nextDeps;
}

export async function downloadMedia(payload: MediaDownloadPayload): Promise<MediaDownloadData> {
  const { findFlowTab, resolveVideoUrlViaDebugger, resolveMediaUrl, flowBatch } = deps;
  // Local helpers inside downloadMedia keep source-slicing unit tests (new Function) self-contained.
  const hasControlChars = (value: string): boolean => {
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
    }
    return false;
  };
  const isAllowedDownloadHost = (host: string): boolean => (
    host === 'flow-content.google'
    || host === 'flow.google.com'
    || host === 'labs.google'
    || host === 'googleusercontent.com'
    || host.endsWith('.googleusercontent.com')
    || host === 'googleapis.com'
    || host.endsWith('.googleapis.com')
    || host === 'gstatic.com'
    || host.endsWith('.gstatic.com')
  );
  const isAllowedDownloadUrl = (rawUrl: string): boolean => {
    const candidate = rawUrl.trim();
    if (!candidate || hasControlChars(candidate)) return false;
    if (candidate.startsWith('blob:')) {
      if (/\s/.test(candidate)) return false;
      try {
        const inner = new URL(candidate.slice(5));
        return (inner.protocol === 'https:' || inner.protocol === 'chrome-extension:')
          && !inner.username
          && !inner.password;
      } catch {
        return false;
      }
    }
    if (candidate.startsWith('data:')) {
      return /^data:(?:image\/(?:png|jpeg|jpg|webp|gif|avif)|video\/(?:mp4|webm));base64,[A-Za-z0-9+/=]+$/i.test(candidate);
    }
    try {
      const parsed = new URL(candidate);
      return parsed.protocol === 'https:'
        && !parsed.username
        && !parsed.password
        && !parsed.port
        && isAllowedDownloadHost(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  };
  const sanitizeDownloadBaseName = (rawName: unknown): string => {
    if (typeof rawName !== 'string') return '';
    const leaf = rawName.replace(/[\\/]/g, '/').split('/').pop() ?? '';
    let noCtrl = '';
    for (let i = 0; i < leaf.length; i += 1) {
      const code = leaf.charCodeAt(i);
      if (code > 0x1f && (code < 0x7f || code > 0x9f)) noCtrl += leaf[i];
    }
    const clean = noCtrl.replace(/[<>:"/\\|?*]/g, '_').replace(/^\.+/, '').trim().slice(0, 120);
    return clean === '.' || clean === '..' ? '' : clean;
  };

  let url = payload.url;
  if (!url) {
    try {
      const current = await findFlowTab(payload.projectId);
      if (!current?.id || projectIdFromUrl(current.url ?? '') !== payload.projectId) {
        return { ok: false, error: 'Download requires the exact Google Flow project tab.' };
      }
      if (payload.mediaType === 'VIDEO') {
        const receipt = await timeoutable(
          resolveVideoUrlViaDebugger(current.id, current.url, payload.mediaId, true),
          DOWNLOAD_TIMEOUT_MS,
        );
        if (!receipt.startsWith('download-id:')) {
          return { ok: false, error: 'Provider did not return an original video download receipt.' };
        }
        const downloadId = Number(receipt.slice('download-id:'.length));
        if (!Number.isSafeInteger(downloadId)) {
          return { ok: false, error: 'Invalid exact-video download identifier.' };
        }
        const [saved] = await chrome.downloads.search({ id: downloadId });
        if (saved?.state !== 'complete' || saved.mime !== 'video/mp4') {
          return { ok: false, error: 'Exact Flow video download was not verified.' };
        }
        return { ok: true, downloadId, filename: saved.filename };
      }
      if (payload.mediaType === 'IMAGE') {
        const status = await flowBatch.pollFlowBatchMediaStatus({
          mediaId: payload.mediaId, projectId: payload.projectId, mediaType: 'IMAGE',
        }, 'IMAGE');
        const media = status?.media;
        if (status?.status !== 'SUCCESSFUL' || media?.mediaId !== payload.mediaId
          || media.projectId !== payload.projectId || media.type !== 'IMAGE' || !media.previewUrl) {
          return { ok: false, error: 'Exact Flow image source is not ready for download.' };
        }
        const source = new URL(media.previewUrl);
        if (source.origin !== 'https://flow-content.google' || source.username || source.password
          || source.pathname !== `/image/${payload.mediaId}`) {
          return { ok: false, error: 'Image download source did not match the requested provider image.' };
        }
        const latest = await findFlowTab(payload.projectId);
        if (latest?.id !== current.id || projectIdFromUrl(latest?.url ?? '') !== payload.projectId) {
          return { ok: false, error: 'Image download project changed during source lookup.' };
        }
        url = media.previewUrl;
      } else {
        url = await resolveMediaUrl(payload.mediaId, payload.mediaType, payload.projectId);
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
  if (!isAllowedDownloadUrl(url)) {
    return { ok: false, error: 'Blocked untrusted or non-HTTPS media download URL.' };
  }
  const safeBaseName = sanitizeDownloadBaseName(payload.fileName);
  const isVideo = payload.mediaType === 'VIDEO' || /video|\.mp4/i.test(url);
  const filename = safeBaseName ? `${safeBaseName}.${isVideo ? 'mp4' : 'jpg'}` : undefined;
  return timeoutable(
    (async (): Promise<MediaDownloadData> => {
      const downloadId = await chrome.downloads.download({
        url: url.trim(),
        filename,
        saveAs: false,
        conflictAction: 'uniquify',
      });
      const deadline = Date.now() + DOWNLOAD_TIMEOUT_MS;
      for (;;) {
        const [item] = await chrome.downloads.search({ id: downloadId });
        if (item?.state === 'complete') {
          return { ok: true, downloadId, filename: item.filename };
        }
        if (item?.state === 'interrupted') {
          return { ok: false, downloadId, error: item.error ?? 'Download interrupted' };
        }
        if (Date.now() > deadline) {
          return { ok: false, downloadId, error: 'Download did not finish in time' };
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    })(),
    DOWNLOAD_TIMEOUT_MS,
  );
}
