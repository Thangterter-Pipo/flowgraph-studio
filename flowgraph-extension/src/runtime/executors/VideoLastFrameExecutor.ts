import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMedia, mediaRefFromPayload } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { isStitchArtifact, acquireStitchArtifactUrl } from '../stitch/StitchArtifactStore';

export interface DecodedLastFrame {
  /** Decoded image pixels, never a thumbnail or the VIDEO mediaId. */
  imageBytesBase64: string;
  mimeType: 'image/jpeg';
  sourceTimeSeconds: number;
}

export type DecodeLastFrame = (url: string, signal?: AbortSignal) => Promise<DecodedLastFrame>;

export interface VideoLastFrameOptions {
  adapter: Pick<GoogleFlowAdapter, 'waitForMedia' | 'uploadImage'> & Partial<Pick<GoogleFlowAdapter, 'captureStitchVideo'>>;
  decodeFrame?: DecodeLastFrame;
}

// Same poster classification as Stitch; HTTPS alone is not video evidence.
function isPosterUrl(url: string): boolean {
  return /\/asb\/|\/image\/|\.(?:png|jpe?g|webp)(?:[?#]|$)/i.test(url);
}

/**
 * Explicit, on-demand continuity step: VIDEO media -> actual decoded final
 * frame -> uploaded IMAGE media in the SAME Google Flow project.
 * Keeping this as a separate graph node avoids uploading a JPEG every time
 * a user generates a video that does not need continuity.
 */
export class VideoLastFrameExecutor implements NodeExecutor {
  readonly kind = 'videoLastFrame';
  constructor(private readonly options: VideoLastFrameOptions) {}

  validate(context: NodeExecutionContext): ValidationResult {
    const errors: string[] = [];
    const media = asMedia(context.inputs.video);
    const projectId = context.context.activeProject.projectId;
    if (!projectId) errors.push('Video Last Frame requires an active project.');
    if (!media || media.type !== 'VIDEO' || !media.mediaId) {
      errors.push('Video Last Frame requires a connected VIDEO MediaRef.');
    } else if (media.projectId !== projectId) {
      errors.push('Video Last Frame source must belong to the current project.');
    }
    if (context.context.aborted) errors.push('Run was cancelled.');
    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, signal?: AbortSignal): Promise<NodeExecutorOutput> {
    context.context.throwIfAborted();
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
    const checked = this.validate(context);
    if (!checked.valid) throw new RuntimeError('INVALID_INPUT', checked.errors.join(' '), { nodeId: context.nodeId });

    const source = asMedia(context.inputs.video)!;
    const projectId = context.context.activeProject.projectId;
    let release: (()=>void)|undefined;
    try {
    let url = source.previewUrl || '';
    if (isStitchArtifact(source.mediaId)) {
      const lease=await acquireStitchArtifactUrl(source.mediaId,projectId,'last-frame');release=lease.release;url=lease.url;
    } else if (!/^https:\/\//i.test(url) || isPosterUrl(url)) {
      const status = await this.options.adapter.waitForMedia({
        mediaId: source.mediaId, projectId, playbackRecovery: true, mediaType: 'VIDEO',
      });
      if (status.status !== 'SUCCESSFUL'
        || status.media?.mediaId !== source.mediaId
        || status.media?.projectId !== projectId
        || status.media?.type !== 'VIDEO'
        || !status.media.previewUrl) {
        throw new RuntimeError('MEDIA_FAILED', 'Could not verify the exact source video in the current Flow project.', { nodeId: context.nodeId });
      }
      url = status.media.previewUrl;
    }

    if (isPosterUrl(url) || (!/^https:\/\//i.test(url) && !/^blob:/i.test(url))) {
      throw new RuntimeError('MEDIA_FAILED', 'Source video has no supported playback URL.', { nodeId: context.nodeId });
    }

    context.context.throwIfAborted();
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
    let frame: DecodedLastFrame | undefined;
    try {
      frame = await (this.options.decodeFrame ?? decodeActualLastFrame)(url, signal);
    } catch (error) {
      if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
      if (!isStitchArtifact(source.mediaId) && !this.options.decodeFrame && this.options.adapter.captureStitchVideo) {
        try {
          const captured = await this.options.adapter.captureStitchVideo(source.mediaId, projectId);
          if (captured.mediaId === source.mediaId && captured.projectId === projectId && captured.dataUrl?.startsWith('data:video/mp4;base64,')) {
            frame = await decodeActualLastFrame(captured.dataUrl, signal);
          }
        } catch { /* fall through to original decode error */ }
      }
      if (!frame) {
        throw new RuntimeError('MEDIA_FAILED', 'Could not decode the real ending video frame: ' + (error instanceof Error ? error.message : String(error)), { nodeId: context.nodeId });
      }
    }
    context.context.throwIfAborted();
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
    if (frame.mimeType !== 'image/jpeg'
      || !/^[a-z0-9+/]+={0,2}$/i.test(frame.imageBytesBase64)
      || !Number.isFinite(frame.sourceTimeSeconds)
      || frame.sourceTimeSeconds < 0) {
      throw new RuntimeError('MEDIA_FAILED', 'Ending frame decoder returned invalid image data.', { nodeId: context.nodeId });
    }
    const fileName = 'last-frame-' + source.mediaId.slice(0, 30).replace(/[^a-z0-9_-]/gi, '') + '.jpg';

    let uploaded: Awaited<ReturnType<typeof this.options.adapter.uploadImage>>;
    try {
      uploaded = await this.options.adapter.uploadImage({
        projectId, imageBytesBase64: frame.imageBytesBase64, mimeType: frame.mimeType, fileName,
      });
    } catch (error) {
      throw new RuntimeError('MEDIA_FAILED', 'Ending frame upload failed: ' + (error instanceof Error ? error.message : String(error)), { nodeId: context.nodeId });
    }
    context.context.throwIfAborted();
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Ending frame upload was cancelled.', { nodeId: context.nodeId });
    if (!uploaded.mediaId || uploaded.type !== 'IMAGE' || uploaded.projectId !== projectId
      || uploaded.mediaId === source.mediaId) {
      throw new RuntimeError('MEDIA_FAILED', 'Provider did not return a verified new IMAGE ref for the ending frame.', { nodeId: context.nodeId });
    }
    const image = mediaRefFromPayload({
      mediaId: uploaded.mediaId,
      projectId,
      type: 'IMAGE',
      previewUrl: uploaded.previewUrl,
      mimeType: frame.mimeType,
      fileName,
    });
    return {
      outputs: { image },
      result: {
        type: 'image',
        mediaId: uploaded.mediaId,
        previewUrl: uploaded.previewUrl || '',
        mimeType: frame.mimeType,
        fileName,
        projectId,
      },
    };
    } finally {release?.();}
  }

  retryable(_error: { code: string }): boolean {
    // Re-running a rejected upload is unsafe if its acceptance status is unknown.
    return false;
  }
}

/** Seek to the last presentable frame, decode it, and read actual pixels. */
export async function decodeActualLastFrame(url: string, signal?: AbortSignal): Promise<DecodedLastFrame> {
  if (typeof document === 'undefined') throw new Error('An active browser document is required.');
  if (signal?.aborted) throw new Error('Aborted');
  const video = document.createElement('video');
  if (!/^(?:data|blob):/i.test(url)) video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const sourceTimeSeconds = await new Promise<number>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error, time?: number) => {
        if (settled) return;
        settled = true;
        if (timeout) clearTimeout(timeout);
        video.removeEventListener('loadedmetadata', onMetadata);
        video.removeEventListener('seeked', onSeeked);
        video.removeEventListener('error', onError);
        signal?.removeEventListener('abort', onAbort);
        if (error) reject(error); else resolve(time!);
      };
      const onAbort = () => finish(new Error('Aborted'));
      const onError = () => finish(new Error('Video decode/network error.'));
      const onSeeked = () => finish(undefined, video.currentTime);
      const onMetadata = () => {
        if (!Number.isFinite(video.duration) || video.duration <= 0
          || video.videoWidth <= 0 || video.videoHeight <= 0) {
          finish(new Error('Video has invalid duration/dimensions.'));
          return;
        }
        // 1ms before end is inside the final presentation interval for normal
        // video frames. Never capture a tile thumbnail or arbitrary first frame.
        const target = Math.max(0, video.duration - 0.001);
        if (target === 0) {
          finish(undefined, 0);
          return;
        }
        try { video.currentTime = target; }
        catch { finish(new Error('Video seek failed.')); }
      };
      timeout = setTimeout(() => finish(new Error('Video metadata or final seek timed out.')), 25_000);
      video.addEventListener('loadedmetadata', onMetadata);
      video.addEventListener('seeked', onSeeked);
      video.addEventListener('error', onError);
      signal?.addEventListener('abort', onAbort, { once: true });
      video.src = url;
      video.load();
    });

    if (signal?.aborted) throw new Error('Aborted');
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      // Some browser decoders dispatch "seeked" before the decoded pixel
      // becomes available; wait for the frame, with a bounded timeout.
      await new Promise<void>((resolve, reject) => {
        const waitTimer = setTimeout(() => onError(), 12_000);
        const onLoaded = () => { cleanup(); resolve(); };
        const onError = () => { cleanup(); reject(new Error('Ending frame never became decodable.')); };
        const onAbort = () => { cleanup(); reject(new Error('Aborted')); };
        const cleanup = () => {
          clearTimeout(waitTimer);
          video.removeEventListener('loadeddata', onLoaded);
          video.removeEventListener('error', onError);
          signal?.removeEventListener('abort', onAbort);
        };
        video.addEventListener('loadeddata', onLoaded, { once: true });
        video.addEventListener('error', onError, { once: true });
        signal?.addEventListener('abort', onAbort, { once: true });
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) onLoaded();
      });
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    if (!canvas.width || !canvas.height) throw new Error('Decoded frame has zero dimensions.');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot create frame canvas.');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL('image/jpeg', 0.93);
    if (!jpeg.startsWith('data:image/jpeg;base64,')) throw new Error('Ending frame cannot be read (CORS/security restriction).');
    return {
      imageBytesBase64: jpeg.slice('data:image/jpeg;base64,'.length),
      mimeType: 'image/jpeg',
      sourceTimeSeconds,
    };
  } finally {
    if (timeout) clearTimeout(timeout);
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}
