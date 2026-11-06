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

    if (targetResolution !== '1080p' && targetResolution !== '4K' && targetResolution !== 'UPSAMPLE1080' && targetResolution !== 'UPSAMPLE4K') {
      errors.push(`Invalid targetResolution "${targetResolution}". Must be "1080p" or "4K".`);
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

    const lease = upscaleMediaLease(context.context);
    try {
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
