// VideoUpscaleExecutor — consumes upstream VIDEO MediaRef,
// requests 1080p or 4K Video Upsampling from Google Flow, polls, returns upscaled VIDEO MediaRef.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { mediaRefFromPayload } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { PollManager } from '../PollManager';
import { generateCancellable } from './generateCancellable';
import { admitUpscaleMedia, checkUpscaleAbort, upscaleError, upscaleInput, upscaleMediaLease } from './upscaleBoundary';
import { raceWithSignal } from '../ExecutionContext';
import { saveStitchArtifact, stitchArtifactUrl } from '../stitch/StitchArtifactStore';
import { BlobSource, Input, MP4, WEBM } from 'mediabunny';

async function inspectUpscaledVideo(blob: Blob, signal?: AbortSignal): Promise<{ duration: number; width: number; height: number }> {
  if (!blob.size || blob.type !== 'video/mp4') {
    throw new RuntimeError('MEDIA_FAILED', 'Upscaled video cannot be decoded.');
  }
  let mbInput: Input | undefined;
  try {
    mbInput = new Input({ source: new BlobSource(blob), formats: [MP4, WEBM] });
    const track = await mbInput.getPrimaryVideoTrack();
    const duration = await mbInput.computeDuration();
    const width = track?.displayWidth || track?.codedWidth || 0;
    const height = track?.displayHeight || track?.codedHeight || 0;
    if (Number.isFinite(duration) && duration > 0 && width > 0 && height > 0) {
      return { duration, width, height };
    }
  } catch {
    // Fall back to HTMLVideoElement metadata probe (preserves synthetic Blob unit tests).
  } finally {
    mbInput?.dispose?.();
  }
  if (typeof document === 'undefined') {
    throw new RuntimeError('MEDIA_FAILED', 'Upscaled video cannot be decoded.');
  }
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  try {
    return await new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancelled);
        video.onloadedmetadata = null;
        video.onerror = null;
      };
      const cancelled = () => { cleanup(); reject(new RuntimeError('CANCELLED', 'Video upscale cancelled.')); };
      const timer = setTimeout(() => {
        cleanup();
        reject(new RuntimeError('TIMEOUT', 'Upscaled MP4 metadata could not be read.', { retryable: false }));
      }, 30_000);
      signal?.addEventListener('abort', cancelled, { once: true });
      video.onerror = () => { cleanup(); reject(new RuntimeError('MEDIA_FAILED', 'Upscaled MP4 is not playable.')); };
      video.onloadedmetadata = () => {
        const duration = video.duration;
        const width = video.videoWidth;
        const height = video.videoHeight;
        cleanup();
        if (!Number.isFinite(duration) || duration <= 0 || !width || !height) {
          reject(new RuntimeError('MEDIA_FAILED', 'Upscaled MP4 has invalid dimensions or duration.'));
        } else {
          resolve({ duration, width, height });
        }
      };
      video.src = url;
      video.load();
      if (signal?.aborted) cancelled();
    });
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export interface VideoUpscaleExecutorOptions {
  adapter: GoogleFlowAdapter;
  poller?: PollManager;
}

export class VideoUpscaleExecutor implements NodeExecutor {
  readonly kind = 'videoUpscale';
  private readonly adapter: GoogleFlowAdapter;
  private readonly poller: PollManager;

  constructor(options: VideoUpscaleExecutorOptions) {
    this.adapter = options.adapter;
    this.poller = options.poller ?? new PollManager();
  }

  validate(context: NodeExecutionContext): ValidationResult {
    const videoInput = context.inputs.video;
    const targetResolution = String(context.config.targetResolution ?? context.config.resolution ?? '1080p');
    const errors: string[] = [];

    if (!videoInput) {
      errors.push('Video Upscale requires a video connected to the Video input.');
    } else {
      try {
        upscaleInput(context, 'VIDEO');
      } catch {
        errors.push('Video Upscale input must strictly be a valid VIDEO MediaRef.');
      }
    }

    if (targetResolution !== '270p' && targetResolution !== '720p' && targetResolution !== '1080p' && targetResolution !== '4K' && targetResolution !== 'UPSAMPLE1080' && targetResolution !== 'UPSAMPLE4K') {
      errors.push(`Invalid targetResolution "${targetResolution}". Must be "270p", "720p", "1080p" or "4K".`);
    }

    if (targetResolution === '270p') {
      errors.push('Google Flow 270p is an Animated GIF download, not a VIDEO MP4. This Video Upscale node currently outputs MP4; choose 720p, 1080p or 4K.');
    }

    if (!context.context.activeProject.projectId) {
      errors.push('Video Upscale requires an active project.');
    }

    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    const signal = abortSignal ?? context.context.abortSignal;
    checkUpscaleAbort(context, signal);
    const refVideo = upscaleInput(context, 'VIDEO');
    const validation = this.validate(context);
    if (!validation.valid) throw new RuntimeError('INVALID_INPUT', validation.errors.join(' '), { nodeId: context.nodeId });
    const projectId = context.context.activeProject.projectId;

    const targetResolution = String(context.config.targetResolution ?? context.config.resolution ?? '1080p');
    const is4k = targetResolution === '4K' || targetResolution === 'UPSAMPLE4K';
    const modelKey = String(context.config.usageKey ?? (is4k ? 'veo_3_1_upsampler_4k' : 'veo_3_1_upsampler_1080p'));

    // 270p and 720p are downloaded Flow variants, not generation/upscale RPCs.
    // Do not silently route either choice through the 1080p generator.
    if ((targetResolution === '270p' || targetResolution === '720p') && !this.adapter.captureUpscaledVideo) {
      throw new RuntimeError('INVALID_INPUT', 'Flow video download capture is required for 270p/720p.', { nodeId: context.nodeId });
    }

    const lease = upscaleMediaLease(context.context);
    try {
      if (this.adapter.captureUpscaledVideo) {
        // Live Flow 2026-11-13: 1080p Upscaled is available from the exact
        // video's Download menu, while the legacy labs.google upsample API
        // fails AUTH_EXPIRED. Never submit a second Generate as fallback.
        const capturePromise = this.adapter.captureUpscaledVideo(
          refVideo.mediaId,
          projectId,
          targetResolution as '270p' | '720p' | '1080p' | '4K',
        );
        capturePromise.catch(() => undefined);
        const captured = await raceWithSignal(capturePromise, signal);
        checkUpscaleAbort(context, signal);
        if (captured?.mediaId !== refVideo.mediaId || captured?.projectId !== projectId
          || captured?.mimeType !== 'video/mp4'
          || !captured.dataUrl?.startsWith('data:video/mp4;base64,')) {
          throw new RuntimeError('MEDIA_FAILED', 'Video upscale returned an unverified source identity.', { nodeId: context.nodeId });
        }
        const blob = await (await fetch(captured.dataUrl, { signal })).blob();
        if (!blob.size || blob.size > 128 * 1024 * 1024 || blob.type !== 'video/mp4') {
          throw new RuntimeError('MEDIA_FAILED', 'Video upscale MP4 is invalid or too large.', { nodeId: context.nodeId });
        }
        const metadata = await inspectUpscaledVideo(blob, signal);
        const requiredLongEdge = is4k ? 3840 : (targetResolution === '1080p' || targetResolution === 'UPSAMPLE1080') ? 1920 : targetResolution === '720p' ? 1280 : 480;
        if (Math.max(metadata.width, metadata.height) < requiredLongEdge) {
          throw new RuntimeError('MEDIA_FAILED', 'Video upscale output did not reach the requested resolution.', { nodeId: context.nodeId });
        }
        checkUpscaleAbort(context, signal);
        const mediaId = await saveStitchArtifact(projectId, { blob, ...metadata }, signal);
        const previewUrl = await stitchArtifactUrl(mediaId, projectId);
        const fileName = 'flowgraph-video-' + targetResolution.toLowerCase() + '.mp4';
        const inputSegments = (refVideo as { segments?: Array<{ provider: 'GOOGLE_FLOW'; mediaId: string; type: 'IMAGE' | 'VIDEO'; projectId: string; previewUrl?: string; mimeType?: string; fileName?: string }> }).segments;
        const baseOutput = { mediaId, projectId, type: 'VIDEO' as const, provider: 'GOOGLE_FLOW' as const,
          previewUrl, mimeType: 'video/mp4', fileName };
        const output = inputSegments?.length
          ? { ...baseOutput, segments: [...inputSegments.slice(0, -1), baseOutput] }
          : baseOutput;
        return {
          outputs: { video: mediaRefFromPayload(output) },
          result: { type: 'video', mediaId, projectId, previewUrl, mimeType: 'video/mp4', fileName },
        };
      }
      const initialResult = await generateCancellable(this.adapter, {
        kind: 'upscale',
        projectId,
        modelKey,
        targetResolution: is4k ? '4K' : '1080p',
        videoInput: { mediaId: refVideo.mediaId },
      }, context.context, abortSignal, lease.track);

      checkUpscaleAbort(context, signal);
      admitUpscaleMedia(initialResult, 'VIDEO', projectId, context.nodeId);
      if (initialResult.completedViaUi || initialResult.previewUrl) {
        return {
          outputs: { video: mediaRefFromPayload(initialResult) },
          result: {
            type: 'video',
            mediaId: initialResult.mediaId,
            previewUrl: initialResult.previewUrl ?? '',
            mimeType: initialResult.mimeType,
            fileName: initialResult.fileName,
            projectId: initialResult.projectId,
          },
        };
      }

      lease.track(initialResult.mediaId);
      const polling = this.poller.untilTerminal(async () => {
        checkUpscaleAbort(context, signal);
        const current = await this.adapter.waitForMedia({ projectId, mediaId: initialResult.mediaId, mediaType: 'VIDEO' });
        checkUpscaleAbort(context, signal);
        return {
          status: current.status,
          errorMessage: current.errorMessage,
          data: current.media,
        };
      }, { abortSignal: signal });
      // Observe even a late rejection when cancellation wins the local race.
      void polling.catch(() => undefined);
      const status = await raceWithSignal(polling, signal);
      checkUpscaleAbort(context, signal);

      if (status.status === 'CANCELED') {
        throw new RuntimeError('CANCELLED', 'Generation was cancelled by the provider.', { nodeId: context.nodeId });
      }
      if (status.status === 'FAILED') {
        throw new RuntimeError('MEDIA_FAILED', status.errorMessage ?? 'Video upscale failed.', { nodeId: context.nodeId });
      }
      if (status.status === 'UNKNOWN') {
        throw new RuntimeError('TIMEOUT', status.errorMessage ?? 'Polling timed out waiting for upscaled video.', { nodeId: context.nodeId, retryable: false });
      }
      if (status.status !== 'SUCCESSFUL') {
        throw new RuntimeError('MEDIA_FAILED', 'Upscale polling did not return success.', { nodeId: context.nodeId });
      }

      const finalMedia = status.data;
      admitUpscaleMedia(finalMedia, 'VIDEO', projectId, context.nodeId);
      if (finalMedia.mediaId !== initialResult.mediaId) {
        throw new RuntimeError('MEDIA_FAILED', 'Upscale terminal media identity changed.', { nodeId: context.nodeId });
      }
      return {
        outputs: { video: mediaRefFromPayload(finalMedia) },
        result: {
          type: 'video',
          mediaId: initialResult.mediaId,
          previewUrl: finalMedia.previewUrl ?? '',
          mimeType: finalMedia.mimeType,
          fileName: finalMedia.fileName,
          projectId: finalMedia.projectId,
        },
      };
    } catch (error) {
      checkUpscaleAbort(context, signal);
      throw upscaleError(error, context.nodeId);
    } finally {
      lease.close();
    }
  }

  retryable(error: RuntimeError): boolean {
    return error.retryable !== false && (error.code === 'AUTH_EXPIRED' || error.code === 'CAPTCHA_REQUIRED');
  }
}
