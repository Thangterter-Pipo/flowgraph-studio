import type { NodeExecutor, NodeExecutionContext, NodeExecutorOutput, ValidationResult } from '../../engine/execution/NodeExecutor';
import { RuntimeError } from '../RuntimeError';
import { mediaValue, type RuntimeMediaRef } from '../RuntimeValue';

export class ImageCollectionSelectExecutor implements NodeExecutor {
  readonly kind = 'imageSelect';

  validate(context: NodeExecutionContext): ValidationResult {
    const images = context.inputs.images;
    const rawIndex = context.config.index;
    const index = typeof rawIndex === 'string' && /^\d+$/.test(rawIndex.trim()) ? Number(rawIndex.trim()) : NaN;
    const projectId = context.context.activeProject.projectId;
    if (!Array.isArray(images) || images.length === 0) {
      return { valid: false, errors: ['Image Select requires an image collection.'] };
    }
    if (!Number.isInteger(index) || index < 0 || index >= images.length) {
      return { valid: false, errors: ['Image Select index is outside the collection.'] };
    }
    if (images.some((value) => {
      if (value.type !== 'image' || !value.value || typeof value.value !== 'object') return true;
      const media = value.value as RuntimeMediaRef;
      return media.provider !== 'GOOGLE_FLOW' || media.type !== 'IMAGE' || media.projectId !== projectId
        || typeof media.mediaId !== 'string' || !media.mediaId.trim();
    })) {
      return { valid: false, errors: ['Image Select collection contains unverified project media.'] };
    }
    return { valid: true, errors: [] };
  }

  async execute(context: NodeExecutionContext): Promise<NodeExecutorOutput> {
    context.context.throwIfAborted();
    const checked = this.validate(context);
    if (!checked.valid) throw new RuntimeError('INVALID_INPUT', checked.errors.join(' '), { nodeId: context.nodeId, retryable: false });
    const images = context.inputs.images as Array<{ value: RuntimeMediaRef }>;
    const media = images[Number(String(context.config.index).trim())].value;
    return {
      outputs: { image: mediaValue(media) },
      result: { type: 'image', mediaId: media.mediaId, previewUrl: media.previewUrl ?? '', projectId: media.projectId },
    };
  }
}
