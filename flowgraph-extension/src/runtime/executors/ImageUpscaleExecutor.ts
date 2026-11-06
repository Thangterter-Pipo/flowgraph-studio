// ImageUpscaleExecutor — consumes upstream IMAGE MediaRef,
// requests 2K or 4K Image Upsampling from Google Flow, returns upscaled IMAGE MediaRef.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { mediaRefFromPayload } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { generateCancellable } from './generateCancellable';
import { admitUpscaleMedia, checkUpscaleAbort, upscaleError, upscaleInput, upscaleMediaLease } from './upscaleBoundary';

export interface ImageUpscaleExecutorOptions {
  adapter: GoogleFlowAdapter;
}

export class ImageUpscaleExecutor implements NodeExecutor {
  readonly kind = 'imageUpscale';
  private readonly adapter: GoogleFlowAdapter;

  constructor(options: ImageUpscaleExecutorOptions) {
    this.adapter = options.adapter;
  }

  validate(context: NodeExecutionContext): ValidationResult {
    const imageInput = context.inputs.image;
    const targetResolution = String(context.config.targetResolution ?? context.config.resolution ?? '2K');
    const errors: string[] = [];

    if (!imageInput) {
      errors.push('Image Upscale requires an image connected to the Image input.');
    } else {
      try {
        upscaleInput(context, 'IMAGE');
      } catch {
        errors.push('Image Upscale input must strictly be a valid IMAGE MediaRef.');
      }
    }

    if (targetResolution !== '2K' && targetResolution !== '4K' && targetResolution !== 'UPSAMPLE_IMAGE_RESOLUTION_2K' && targetResolution !== 'UPSAMPLE_IMAGE_RESOLUTION_4K') {
      errors.push(`Invalid targetResolution "${targetResolution}". Must be "2K" or "4K".`);
    }

    if (!context.context.activeProject.projectId) {
      errors.push('Image Upscale requires an active project.');
    }

    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    checkUpscaleAbort(context, abortSignal ?? context.context.abortSignal);
    const refImage = upscaleInput(context, 'IMAGE');
    const validation = this.validate(context);
    if (!validation.valid) throw new RuntimeError('INVALID_INPUT', validation.errors.join(' '), { nodeId: context.nodeId });
    const projectId = context.context.activeProject.projectId;

    let targetResolution = String(context.config.targetResolution ?? context.config.resolution ?? '2K');
    if (targetResolution === '2K') targetResolution = 'UPSAMPLE_IMAGE_RESOLUTION_2K';
    if (targetResolution === '4K') targetResolution = 'UPSAMPLE_IMAGE_RESOLUTION_4K';

    const modelKey = targetResolution === 'UPSAMPLE_IMAGE_RESOLUTION_4K' ? 'GEM_PIX_2_UPSAMPLE_4K' : 'GEM_PIX_2_UPSAMPLE_2K';

    const lease = upscaleMediaLease(context.context);
    try {
      const result = await generateCancellable(this.adapter, {
        kind: 'imageUpscale',
        projectId,
        modelKey,
        targetResolution,
        imageRefs: [{ mediaId: refImage.mediaId }],
      }, context.context, abortSignal, lease.track);

      checkUpscaleAbort(context, abortSignal ?? context.context.abortSignal);
      admitUpscaleMedia(result, 'IMAGE', projectId, context.nodeId);
      const previewUrl = result.previewUrl;
      return {
        outputs: {
          image: mediaRefFromPayload({
            ...result,
            previewUrl,
          }),
        },
        result: {
          type: 'image',
          mediaId: result.mediaId,
          previewUrl: previewUrl ?? '',
          mimeType: result.mimeType,
          fileName: result.fileName,
          projectId: result.projectId,
        },
      };
    } catch (err) {
      checkUpscaleAbort(context, abortSignal ?? context.context.abortSignal);
      throw upscaleError(err, context.nodeId);
    } finally {
      lease.close();
    }
  }

  retryable(error: RuntimeError): boolean {
    return error.retryable !== false && (error.code === 'AUTH_EXPIRED' || error.code === 'CAPTCHA_REQUIRED');
  }
}
