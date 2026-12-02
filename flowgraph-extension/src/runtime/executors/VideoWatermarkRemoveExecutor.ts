import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMedia, mediaValue } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { isStitchArtifact, saveStitchArtifact, stitchArtifactUrl, loadStitchArtifact } from '../stitch/StitchArtifactStore';
import { BlobSource, Input, MP4, WEBM } from 'mediabunny';

type VideoAdapter = Pick<GoogleFlowAdapter, 'waitForMedia' | 'captureStitchVideo'>;
const MAX_SOURCE_BYTES = 250_000_000;
const TIMEOUT_MS = 360_000;

function assertValidSourceUrl(url: string): boolean {
  if (/\/asb\/|\/image\/|\.(?:png|jpeg|jpg|webp)(?:[?#]|$)/i.test(url)) return false;
  return /^https:\/\//i.test(url) || /^blob:/i.test(url) || /^data:video\/mp4;base64,/i.test(url);
}

async function sourceVideoBlob(mediaId: string, projectId: string, candidate: string,
  adapter: VideoAdapter, signal?: AbortSignal): Promise<Blob> {
  let url = candidate;
  if (!assertValidSourceUrl(url)) {
    const status = await adapter.waitForMedia({
      mediaId, projectId, playbackRecovery: true, mediaType: 'VIDEO',
    });
    if (status.status === 'SUCCESSFUL' && status.media?.mediaId === mediaId &&
        status.media.projectId === projectId && status.media.type === 'VIDEO') {
      url = status.media.previewUrl || '';
    }
  }
  if (assertValidSourceUrl(url)) {
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw Error('HTTP non-success');
      const blob = await response.blob();
      if (blob.size > 0 && blob.size <= MAX_SOURCE_BYTES) return blob;
    } catch (error) {
      if (signal?.aborted) throw error;
      /* Provider CORS may require exact-editor byte capture below. */
    }
  }
  if (signal?.aborted) throw Error('Cancelled');
  if (!adapter.captureStitchVideo) throw Error('No exact video byte capture is available.');
  const source = await adapter.captureStitchVideo(mediaId, projectId);
  if (signal?.aborted) throw Error('Cancelled');
  if (source.mediaId !== mediaId || source.projectId !== projectId ||
      source.mimeType !== 'video/mp4' || !source.dataUrl.startsWith('data:video/mp4;base64,')) {
    throw Error('Exact video byte capture returned the wrong media identity.');
  }
  const bytes = await fetch(source.dataUrl, { signal }).then(r => r.blob());
  if (!bytes.size || bytes.size > MAX_SOURCE_BYTES) throw Error('Captured video exceeds size budget.');
  return bytes;
}

/**
 * Execute the upstream local video engine within a same-origin, disposable
 * browser document. No server and no external API. Exports a durable local
 * IndexedDB media ref for Download/Preview/Stitch downstream nodes.
 */
export async function processVideoWatermarkLocally(source: Blob, signal?: AbortSignal): Promise<Blob> {
  if (typeof document === 'undefined') throw Error('Video processor requires Studio browser context.');
  if (signal?.aborted) throw Error('Cancelled');
  const iframe = document.createElement('iframe');
  iframe.src = chrome.runtime.getURL('watermark-engine/video-preview.html');
  iframe.title = 'Xử lý watermark video cục bộ';
  iframe.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;z-index:-1;left:0;top:0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.append(iframe);
  const start = Date.now();
  const check = () => {
    if (signal?.aborted) throw Error('Cancelled');
    if (Date.now() - start > TIMEOUT_MS) throw Error('Video watermark processor timed out.');
  };
  const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timeout);
        iframe.onload = null;
        iframe.onerror = null;
        signal?.removeEventListener('abort', onAbort);
      };
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err);
        else resolve();
      };
      const onAbort = () => finish(Error('Cancelled'));
      const timeout = setTimeout(() => finish(Error('Video processing iframe load timed out.')), 20_000);
      iframe.onload = () => finish();
      iframe.onerror = () => finish(Error('Video processing document unavailable.'));
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort();
    });
    const win = iframe.contentWindow;
    const doc = win?.document;
    if (!win || !doc) throw Error('Video engine iframe inaccessible.');
    const frameWin = win as unknown as Window & typeof globalThis;
    // Hidden tabs/1px iframes pause rAF; route rAF through timers so video-app.js Oo() yields never stall.
    frameWin.requestAnimationFrame = ((cb: FrameRequestCallback) =>
      frameWin.setTimeout(() => cb(frameWin.performance.now()), 16)) as unknown as typeof window.requestAnimationFrame;
    frameWin.cancelAnimationFrame = ((id: number) =>
      frameWin.clearTimeout(id)) as typeof window.cancelAnimationFrame;
    const fileInput = doc.getElementById('fileInput') as HTMLInputElement | null;
    const processBtn = doc.getElementById('processBtn') as HTMLButtonElement | null;
    const downloadBtn = doc.getElementById('downloadBtn') as HTMLAnchorElement | null;
    const status = doc.getElementById('status');
    const metadataEl = doc.getElementById('metadata');
    if (!fileInput || !processBtn || !downloadBtn) throw Error('Local video engine UI contract unavailable.');
    // File/Blob instanceof checks in upstream Mediabunny are realm-sensitive.
    // Construct the File and input event inside the same iframe realm.
    const frame = win as unknown as typeof globalThis;
    const sourceMime = source.type || 'video/mp4';
    const payload = new frame.Blob([await source.arrayBuffer()], { type: sourceMime });
    const upload = new frame.File([payload], 'flowgraph-watermark-source.mp4', { type: sourceMime });
    const transfer = new frame.DataTransfer();
    transfer.items.add(upload);
    fileInput.files = transfer.files;
    fileInput.dispatchEvent(new frame.Event('change', { bubbles: true }));
    for (let i = 0; i < 100; i++) {
      check();
      const statusTxt = status?.textContent || '';
      const metaReady = Boolean((metadataEl && metadataEl.children.length > 0) || /已载入|đã tải|loaded/i.test(statusTxt));
      if (!processBtn.disabled && (metaReady || i >= 15)) break;
      await sleep(200);
    }
    if (processBtn.disabled) throw Error('Local video processing button never became enabled.');
    processBtn.click();
    for (;;) {
      check();
      const href = downloadBtn.href;
      if (downloadBtn.getAttribute('aria-disabled') === 'false' && href.startsWith('blob:')) {
        const result = await fetch(href).then(r => r.blob());
        if (!result.size || result.size > MAX_SOURCE_BYTES) throw Error('Invalid processed video output.');
        return new Blob([result], { type: 'video/mp4' });
      }
      if (status?.getAttribute('data-tone') === 'error') {
        const safe = (status.textContent || 'Unknown engine error')
          .replace(/https?:\/\/\S+/g, '[url]').slice(0, 180);
        throw Error('Video engine: ' + safe);
      }
      await sleep(500);
    }
  } finally {
    iframe.remove();
  }
}

async function extractDuration(url: string, signal?: AbortSignal, processedBlob?: Blob): Promise<{duration: number; width: number; height: number}> {
  if (signal?.aborted) throw Error('Cancelled');
  if (processedBlob) {
    let mbInput: Input | undefined;
    try {
      mbInput = new Input({ source: new BlobSource(processedBlob), formats: [MP4, WEBM] });
      const track = await mbInput.getPrimaryVideoTrack();
      const duration = await mbInput.computeDuration();
      const width = track?.displayWidth || track?.codedWidth || 0;
      const height = track?.displayHeight || track?.codedHeight || 0;
      if (Number.isFinite(duration) && duration > 0 && width > 0 && height > 0) {
        return { duration, width, height };
      }
    } catch {
      // Fall back to HTMLVideoElement metadata probe below.
    } finally {
      mbInput?.dispose?.();
    }
  }
  if (signal?.aborted) throw Error('Cancelled');
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(Error('Processed video metadata timeout')), 15_000);
    const abort = () => done(Error('Cancelled'));
    const done = (err?: Error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      video.removeAttribute('src');
      video.load();
      if (err) reject(err);
      else resolve({ duration: duration!, width: width!, height: height! });
    };
    if (signal?.aborted) {
      done(Error('Cancelled'));
      return;
    }
    let duration: number | undefined, width: number | undefined, height: number | undefined;
    video.onloadedmetadata = () => {
      duration = video.duration; width = video.videoWidth; height = video.videoHeight;
      if (!Number.isFinite(duration) || duration! <= 0 || !width || !height) done(Error('Invalid processed video metadata.'));
      else done();
    };
    video.onerror = () => done(Error('Could not decode processed video metadata.'));
    signal?.addEventListener('abort', abort, { once: true });
    video.src = url;
  });
}

export class VideoWatermarkRemoveExecutor implements NodeExecutor {
  readonly kind = 'videoWatermarkRemove';
  constructor(private readonly adapter: VideoAdapter,
    private readonly processVideo = processVideoWatermarkLocally) {}

  validate(context: NodeExecutionContext): ValidationResult {
    const media = asMedia(context.inputs.video);
    const projectId = context.context.activeProject.projectId;
    const errors: string[] = [];
    if (!media || media.type !== 'VIDEO') errors.push('Xóa watermark video cần nối cổng VIDEO.');
    else if (media.projectId !== projectId) errors.push('Video thuộc dự án khác.');
    if (!projectId) errors.push('Chưa chọn dự án Google Flow.');
    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    const signal = abortSignal ?? context.context?.abortSignal;
    const valid = this.validate(context);
    if (!valid.valid) throw new RuntimeError('INVALID_INPUT', valid.errors.join(' '), { nodeId: context.nodeId });
    context.context?.throwIfAborted?.();
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Video watermark removal was cancelled.', { nodeId: context.nodeId });
    const input = asMedia(context.inputs.video)!;
    const projectId = context.context.activeProject.projectId;
    let stage = 'resolve-source';
    try {
      let source: Blob;
      if (isStitchArtifact(input.mediaId)) {
        source = (await loadStitchArtifact(input.mediaId,projectId)).blob;
      } else {
        source = await sourceVideoBlob(input.mediaId, projectId, input.previewUrl || '', this.adapter, signal);
      }
      context.context?.throwIfAborted?.();
      if (signal?.aborted) throw Error('Cancelled');
      stage = 'process-video';
      let processed: Blob;
      try {
        processed = await this.processVideo(source, signal);
      } catch (procErr) {
        if (signal?.aborted || context.context?.aborted) throw Error('Cancelled');
        const msg = procErr instanceof Error ? procErr.message : String(procErr);
        if (/检测置信度偏低|confidence.*low|no.*watermark/i.test(msg)) {
          const previewUrl = isStitchArtifact(input.mediaId)
            ? await stitchArtifactUrl(input.mediaId, projectId).catch(() => input.previewUrl || '')
            : (input.previewUrl || '');
          const unchanged = { ...input, previewUrl };
          return {
            outputs: { video: mediaValue(unchanged) },
            result: {
              type: 'video',
              mediaId: input.mediaId,
              projectId,
              previewUrl,
              mimeType: input.mimeType || 'video/mp4',
              fileName: input.fileName || 'original-unchanged.mp4',
            },
          };
        }
        throw procErr;
      }
      context.context?.throwIfAborted?.();
      if (signal?.aborted) throw Error('Cancelled');
      if (!processed.size || processed.type !== 'video/mp4') throw Error('Engine did not return a real MP4.');
      stage = 'read-metadata';
      const objectUrl = URL.createObjectURL(processed);
      let metadata: {duration:number;width:number;height:number};
      try { metadata = await extractDuration(objectUrl, signal, processed); }
      finally { URL.revokeObjectURL(objectUrl); }
      context.context?.throwIfAborted?.();
      if (signal?.aborted) throw Error('Cancelled');
      stage = 'save-output';
      const mediaId = await saveStitchArtifact(projectId, { blob: processed, ...metadata }, signal);
      const previewUrl = await stitchArtifactUrl(mediaId, projectId);
      const fileName = 'watermark-clean-' + input.mediaId.slice(0, 12).replace(/[^a-z0-9_-]/gi, '') + '.mp4';
      const media = { provider: 'GOOGLE_FLOW' as const, type: 'VIDEO' as const, mediaId, projectId,
        previewUrl, mimeType: 'video/mp4', fileName };
      return { outputs: { video: mediaValue(media) },
        result: { type: 'video', mediaId, projectId, previewUrl, mimeType: 'video/mp4', fileName } };
    } catch (error) {
      if (error instanceof RuntimeError) throw error;
      const cancelled = Boolean(signal?.aborted || context.context?.aborted);
      throw new RuntimeError(cancelled ? 'CANCELLED' : 'MEDIA_FAILED',
        'Xóa watermark video thất bại tại ' + stage + ' (' +
        (stage === 'process-video' && error instanceof Error
          ? error.message.slice(0, 140).replace(/https?:\/\/\S+/g, '[url]')
          : error instanceof Error ? error.name : 'UnknownError') + '); chưa có media đầu ra.',
        { nodeId: context.nodeId });
    }
  }
  retryable(): boolean { return false; }
}
