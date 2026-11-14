import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { RuntimeValue } from '../RuntimeValue';

export class SceneGroupExecutor implements NodeExecutor {
  readonly kind = 'sceneGroup';

  validate(_context: NodeExecutionContext): ValidationResult {
    return { valid: true, errors: [] };
  }

  async execute(context: NodeExecutionContext): Promise<NodeExecutorOutput> {
    const media = context.inputs.mediaIn;
    const image = context.inputs.imageIn;
    const outputs: Record<string, RuntimeValue> = {};
    if (media) {
      outputs.mediaOut = Array.isArray(media) ? media[0] : media;
    }
    if (image) {
      const single = Array.isArray(image) ? image[0] : image;
      if (single?.type !== 'image') {
        throw new Error('Scene Group imageIn requires an IMAGE runtime value.');
      }
      outputs.imageOut = single;
    }
    // A Scene Group groups upstream media and never creates its own media ID.
    const selected = outputs.imageOut ?? outputs.mediaOut;
    const value = selected?.value;
    const ref = value && typeof value === 'object' && 'mediaId' in value && 'type' in value
      ? value
      : null;
    const mediaResult = ref && typeof ref.mediaId === 'string' && ref.mediaId.trim()
      && (ref.type === 'IMAGE' || ref.type === 'VIDEO')
      ? {
          type: ref.type === 'IMAGE' ? 'image' as const : 'video' as const,
          mediaId: ref.mediaId,
          previewUrl: 'previewUrl' in ref && typeof ref.previewUrl === 'string' ? ref.previewUrl : '',
          projectId: 'projectId' in ref && typeof ref.projectId === 'string' ? ref.projectId : undefined,
        }
      : undefined;
    return { outputs, result: mediaResult };
  }
}
