import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { raceWithSignal } from '../ExecutionContext';
import { asMedia, mediaRefFromPayload } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { decodeSafeImageDataUrlBlob, saveCachedProviderMedia } from '../assets/ProviderMediaCache';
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

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    const signal = abortSignal ?? context.context?.abortSignal;
    context.context?.throwIfAborted?.();
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
    const checked = this.validate(context);
    if (!checked.valid) throw new RuntimeError('INVALID_INPUT', checked.errors.join(' '), { nodeId: context.nodeId });

    const source = asMedia(context.inputs.video)!;
    const projectId = context.context.activeProject.projectId;
    let release: (()=>void)|undefined;
    const captureExactVideoDataUrl = async (): Promise<string | undefined> => {
      if (isStitchArtifact(source.mediaId) || !this.options.adapter.captureStitchVideo) return undefined;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        context.context?.throwIfAborted?.();
        if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
        try {
          const capturePromise = this.options.adapter.captureStitchVideo(source.mediaId, projectId);
          capturePromise.catch(() => undefined);
          const captured = await raceWithSignal(capturePromise, signal);
          if (captured.mediaId === source.mediaId && captured.projectId === projectId && captured.dataUrl?.startsWith('data:video/mp4;base64,')) {
            return captured.dataUrl;
          }
          return undefined;
        } catch (captureError) {
          context.context?.throwIfAborted?.();
          if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
          const text = captureError instanceof Error ? captureError.message : '';
          if (attempt !== 0 || !/Exact clip capture did not get an accessible Flow blob|Provider blob capture: Failed to fetch/i.test(text)) {
            return undefined;
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 600));
        }
      }
      return undefined;
    };
    try {
    let url = source.previewUrl || '';
    if (isStitchArtifact(source.mediaId)) {
      const lease=await acquireStitchArtifactUrl(source.mediaId,projectId,'last-frame');release=lease.release;url=lease.url;
    } else if (!/^https:\/\//i.test(url) || isPosterUrl(url)) {
      const waitPromise = this.options.adapter.waitForMedia({
        mediaId: source.mediaId, projectId, playbackRecovery: true, mediaType: 'VIDEO',
      });
      waitPromise.catch(() => undefined);
      const status = await raceWithSignal(waitPromise, signal);
      if (status.status !== 'SUCCESSFUL'
        || status.media?.mediaId !== source.mediaId
        || status.media?.projectId !== projectId
        || status.media?.type !== 'VIDEO') {
        throw new RuntimeError('MEDIA_FAILED', 'Could not verify the exact source video in the current Flow project.', { nodeId: context.nodeId });
      }
      url = status.media.previewUrl || '';
      if (!url || isPosterUrl(url) || (!/^https:\/\//i.test(url) && !/^blob:/i.test(url))) {
        const capturedDataUrl = await captureExactVideoDataUrl();
        if (capturedDataUrl) {
          url = capturedDataUrl;
        } else if (!status.media.previewUrl) {
          throw new RuntimeError('MEDIA_FAILED', 'Could not verify the exact source video in the current Flow project.', { nodeId: context.nodeId });
        }
      }
    }

    if (isPosterUrl(url) || (!/^https:\/\//i.test(url) && !/^blob:/i.test(url) && !/^data:video\//i.test(url))) {
      throw new RuntimeError('MEDIA_FAILED', 'Source video has no supported playback URL.', { nodeId: context.nodeId });
    }

    context.context?.throwIfAborted?.();
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
    let frame: DecodedLastFrame | undefined;
    try {
      frame = await (this.options.decodeFrame ?? decodeActualLastFrame)(url, signal);
    } catch (error) {
      context.context?.throwIfAborted?.();
      if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
      if (!isStitchArtifact(source.mediaId) && !this.options.decodeFrame && !/^data:video\//i.test(url) && this.options.adapter.captureStitchVideo) {
        try {
          const capturedDataUrl = await captureExactVideoDataUrl();
          if (capturedDataUrl) {
            frame = await decodeActualLastFrame(capturedDataUrl, signal);
          }
        } catch {
          context.context?.throwIfAborted?.();
          if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Frame extraction was cancelled.', { nodeId: context.nodeId });
        }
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
        autoConfirmGeneratedImageRights: true,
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
    const extractedDataUrl = `data:${frame.mimeType};base64,${frame.imageBytesBase64}`;
    const extractedBlob = decodeSafeImageDataUrlBlob(extractedDataUrl);
    if (extractedBlob) {
      void saveCachedProviderMedia(projectId, uploaded.mediaId, extractedBlob);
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

async function fetchDecodeBlob(url: string, signal?: AbortSignal): Promise<Blob | undefined> {
  if (typeof fetch !== 'function' || !/^(?:https:|blob:|data:)/i.test(url)) return undefined;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (!blob.size || blob.size > 128 * 1024 * 1024) return undefined;
    return blob;
  } catch (error) {
    if (signal?.aborted) throw error;
    return undefined;
  }
}

async function decodeLastFrameViaWebCodecs(blob: Blob, signal?: AbortSignal): Promise<DecodedLastFrame | undefined> {
  const { Input, BlobSource, MP4, WEBM, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ formats: [MP4, WEBM], source: new BlobSource(blob) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return undefined;
    const duration = await track.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0) return undefined;
    const sink = new VideoSampleSink(track);
    type DecodedSample = {
      timestamp: number;
      displayWidth: number;
      displayHeight: number;
      draw: (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void;
      close: () => void;
    };
    let lastSample: DecodedSample | undefined;
    try {
      for await (const sample of sink.samples(Math.max(0, duration - 0.5))) {
        if (signal?.aborted) {
          sample.close();
          throw new Error('Aborted');
        }
        lastSample?.close();
        lastSample = sample as DecodedSample;
      }
      if (!lastSample) return undefined;
      const w = lastSample.displayWidth;
      const h = lastSample.displayHeight;
      if (!w || !h) return undefined;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      lastSample.draw(ctx, 0, 0, w, h);
      const jpeg = canvas.toDataURL('image/jpeg', 0.93);
      if (!jpeg.startsWith('data:image/jpeg;base64,')) return undefined;
      return {
        imageBytesBase64: jpeg.slice('data:image/jpeg;base64,'.length),
        mimeType: 'image/jpeg',
        sourceTimeSeconds: Number.isFinite(lastSample.timestamp) ? lastSample.timestamp : Math.max(0, duration - 0.001),
      };
    } finally {
      lastSample?.close();
    }
  } finally {
    input.dispose();
  }
}

/** Seek to the last presentable frame, decode it, and read actual pixels. */
export async function decodeActualLastFrame(url: string, signal?: AbortSignal): Promise<DecodedLastFrame> {
  if (typeof document === 'undefined') throw new Error('An active browser document is required.');
  if (signal?.aborted) throw new Error('Aborted');
  let objectUrl: string | undefined;
  const video = document.createElement('video');
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    let playbackUrl = url;
    const prefetchedBlob = await fetchDecodeBlob(url, signal);
    if (prefetchedBlob) {
      try {
        const webCodecsFrame = await decodeLastFrameViaWebCodecs(prefetchedBlob, signal);
        if (webCodecsFrame) return webCodecsFrame;
      } catch (error) {
        if (signal?.aborted) throw error;
      }
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        objectUrl = URL.createObjectURL(prefetchedBlob);
        playbackUrl = objectUrl;
      }
    }
    if (!/^(?:data|blob):/i.test(playbackUrl)) video.crossOrigin = 'anonymous';
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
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
      video.src = playbackUrl;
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
    if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}
