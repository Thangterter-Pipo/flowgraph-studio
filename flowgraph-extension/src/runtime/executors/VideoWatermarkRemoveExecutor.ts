import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMedia, mediaValue } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { isStitchArtifact, saveStitchArtifact, stitchArtifactUrl, loadStitchArtifact } from '../stitch/StitchArtifactStore';
import { BlobSource, Input, MP4, WEBM } from 'mediabunny';
import {
  removeVideoWatermarkFromBlob,
  type VideoDenoiseMode,
  type VideoWatermarkRemovalResult,
} from '../video/videoWatermarkEngine';

type VideoAdapter = Pick<GoogleFlowAdapter, 'waitForMedia' | 'captureStitchVideo'>;
const MAX_SOURCE_BYTES = 250_000_000;

function assertValidSourceUrl(url: string): boolean {
  if (/\/asb\/|\/image\/|\.(?:png|jpeg|jpg|webp)(?:[?#]|$)/i.test(url)) return false;
  return /^https:\/\//i.test(url) || /^blob:/i.test(url) || /^data:video\/mp4;base64,/i.test(url);
}

async function sourceVideoBlob(
  mediaId: string,
  projectId: string,
  candidate: string,
  adapter: VideoAdapter,
  signal?: AbortSignal,
): Promise<Blob> {
  let url = candidate;
  if (!assertValidSourceUrl(url)) {
    const status = await adapter.waitForMedia({
      mediaId,
      projectId,
      playbackRecovery: true,
      mediaType: 'VIDEO',
    });
    if (
      status.status === 'SUCCESSFUL' &&
      status.media?.mediaId === mediaId &&
      status.media.projectId === projectId &&
      status.media.type === 'VIDEO'
    ) {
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
  if (
    source.mediaId !== mediaId ||
    source.projectId !== projectId ||
    source.mimeType !== 'video/mp4' ||
    !source.dataUrl.startsWith('data:video/mp4;base64,')
  ) {
    throw Error('Exact video byte capture returned the wrong media identity.');
  }
  const bytes = await fetch(source.dataUrl, { signal }).then((r) => r.blob());
  if (!bytes.size || bytes.size > MAX_SOURCE_BYTES) throw Error('Captured video exceeds size budget.');
  return bytes;
}

/**
 * Native 100% client-side Chrome MV3 video watermark removal (WebCodecs + Mediabunny):
 * Blind Multi-Frame Temporal Alpha Matting + Decoupled BT.709 Y/CbCr 4:2:0 Reverse-Alpha
 * + optional native GPU FDnCNN AI Denoise. Zero hidden iframes, zero servers, zero credits.
 */
export async function processVideoWatermarkLocally(
  source: Blob,
  signal?: AbortSignal,
  denoiseMode: VideoDenoiseMode = 'fast',
): Promise<VideoWatermarkRemovalResult> {
  if (signal?.aborted) throw Error('Cancelled');
  return removeVideoWatermarkFromBlob(source, {
    mode: 'auto',
    denoiseMode,
    signal,
  });
}

async function extractDuration(
  url: string,
  signal?: AbortSignal,
  processedBlob?: Blob,
): Promise<{ duration: number; width: number; height: number }> {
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
    let duration: number | undefined;
    let width: number | undefined;
    let height: number | undefined;
    video.onloadedmetadata = () => {
      duration = video.duration;
      width = video.videoWidth;
      height = video.videoHeight;
      if (!Number.isFinite(duration) || duration <= 0 || !width || !height) {
        done(Error('Invalid processed video metadata.'));
      } else {
        done();
      }
    };
    video.onerror = () => done(Error('Could not decode processed video metadata.'));
    signal?.addEventListener('abort', abort, { once: true });
    video.src = url;
  });
}

type VideoProcessorFn = (
  source: Blob,
  signal?: AbortSignal,
  denoiseMode?: VideoDenoiseMode,
) => Promise<Blob | VideoWatermarkRemovalResult>;

export class VideoWatermarkRemoveExecutor implements NodeExecutor {
  readonly kind = 'videoWatermarkRemove';
  constructor(
    private readonly adapter: VideoAdapter,
    private readonly processVideo: VideoProcessorFn = processVideoWatermarkLocally,
  ) {}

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
    if (signal?.aborted) {
      throw new RuntimeError('CANCELLED', 'Đã hủy xử lý watermark video.', { nodeId: context.nodeId });
    }
    const input = asMedia(context.inputs.video)!;
    const projectId = context.context.activeProject.projectId;
    const cfgMode = String(context.config?.denoiseMode ?? '').toLowerCase();
    const denoiseMode: VideoDenoiseMode = cfgMode === 'ai-denoise' || cfgMode === 'ai' ? 'ai-denoise' : 'fast';

    let stage = 'resolve-source';
    try {
      let source: Blob;
      if (isStitchArtifact(input.mediaId)) {
        source = (await loadStitchArtifact(input.mediaId, projectId)).blob;
      } else {
        source = await sourceVideoBlob(input.mediaId, projectId, input.previewUrl || '', this.adapter, signal);
      }
      context.context?.throwIfAborted?.();
      if (signal?.aborted) throw Error('Cancelled');

      stage = 'process-video';
      let processed: Blob;
      let applied = true;
      let skipReason: string | undefined;
      let metaSummary: VideoWatermarkRemovalResult['meta'] | undefined;

      try {
        const res = await this.processVideo(source, signal, denoiseMode);
        if (res instanceof Blob) {
          processed = res;
        } else {
          processed = res.blob;
          applied = res.meta.applied;
          skipReason = res.meta.skipReason;
          metaSummary = res.meta;
        }
      } catch (procErr) {
        if (signal?.aborted || context.context?.aborted) throw Error('Cancelled');
        const msg = procErr instanceof Error ? procErr.message : String(procErr);
        if (/检测置信度偏低|confidence.*low|no.*watermark/i.test(msg)) {
          applied = false;
          skipReason = 'Không phát hiện watermark Veo/Gemini tương thích; video gốc được giữ nguyên.';
          processed = source;
        } else {
          throw procErr;
        }
      }

      if (metaSummary && typeof console !== 'undefined' && typeof console.info === 'function') {
        console.info('[FlowGraph][VideoWatermark]', {
          width: metaSummary.width,
          height: metaSummary.height,
          applied: metaSummary.applied,
          backend: metaSummary.backend,
          watermarkKind: metaSummary.watermarkKind,
          maxAlpha: metaSummary.maxAlpha ?? null,
          cancelRatio: metaSummary.cancelRatio ?? null,
          audioPassthrough: metaSummary.audioPassthrough,
          durationMs: metaSummary.durationMs,
          skipReason: metaSummary.skipReason ?? null,
        });
      }

      context.context?.throwIfAborted?.();
      if (signal?.aborted) throw Error('Cancelled');

      if (!applied) {
        const previewUrl = isStitchArtifact(input.mediaId)
          ? await stitchArtifactUrl(input.mediaId, projectId).catch(() => input.previewUrl || '')
          : input.previewUrl || '';
        const unchanged = { ...input, previewUrl, watermarkStatus: 'unchanged' as const };
        return {
          outputs: { video: mediaValue(unchanged) },
          result: {
            type: 'video',
            mediaId: input.mediaId,
            projectId,
            previewUrl,
            mimeType: input.mimeType || 'video/mp4',
            fileName: input.fileName || 'original-unchanged.mp4',
            watermarkStatus: 'unchanged' as const,
            watermarkReason: skipReason || 'Không phát hiện watermark Veo/Gemini tương thích; video gốc được giữ nguyên.',
          },
        };
      }

      if (!processed.size || processed.type !== 'video/mp4') {
        throw Error('Engine did not return a real MP4.');
      }

      stage = 'read-metadata';
      const objectUrl = URL.createObjectURL(processed);
      let metadata: { duration: number; width: number; height: number };
      try {
        metadata = await extractDuration(objectUrl, signal, processed);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
      context.context?.throwIfAborted?.();
      if (signal?.aborted) throw Error('Cancelled');

      stage = 'save-output';
      const mediaId = await saveStitchArtifact(projectId, { blob: processed, ...metadata }, signal);
      const previewUrl = await stitchArtifactUrl(mediaId, projectId);
      const fileName = 'watermark-clean-' + input.mediaId.slice(0, 12).replace(/[^a-z0-9_-]/gi, '') + '.mp4';
      const baseMedia = {
        provider: 'GOOGLE_FLOW' as const,
        type: 'VIDEO' as const,
        mediaId,
        projectId,
        previewUrl,
        mimeType: 'video/mp4',
        fileName,
        watermarkStatus: 'cleaned' as const,
      };
      const media = input.segments?.length
        ? { ...baseMedia, segments: [...input.segments.slice(0, -1), baseMedia] }
        : baseMedia;
      return {
        outputs: { video: mediaValue(media) },
        result: {
          type: 'video',
          mediaId,
          projectId,
          previewUrl,
          mimeType: 'video/mp4',
          fileName,
          watermarkStatus: 'cleaned' as const,
        },
      };
    } catch (error) {
      if (error instanceof RuntimeError) throw error;
      const cancelled = Boolean(signal?.aborted || context.context?.aborted);
      throw new RuntimeError(
        cancelled ? 'CANCELLED' : 'MEDIA_FAILED',
        'Xóa watermark video thất bại tại ' +
          stage +
          ' (' +
          (stage === 'process-video' && error instanceof Error
            ? error.message.slice(0, 140).replace(/https?:\/\/\S+/g, '[url]')
            : error instanceof Error
              ? error.name
              : 'UnknownError') +
          '); chưa có media đầu ra.',
        { nodeId: context.nodeId },
      );
    }
  }
  retryable(): boolean {
    return false;
  }
}
