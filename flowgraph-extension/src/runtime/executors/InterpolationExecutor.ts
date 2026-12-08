// InterpolationExecutor — consumes startImage and endImage upstream MediaRefs,
// requests real Interpolation video generation from Google Flow, polls, returns video MediaRef.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMedia, asText } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { PollManager } from '../PollManager';
import { resolveFlowUpscaleInput } from './ImageToVideoExecutor';
import {
  applyDraftVideoOverrides,
  completeVideoGeneration,
  isVideoGenerationRetryable,
  resolveLocalOrProviderImageId,
} from './videoGenerationHelpers';

export interface InterpolationExecutorOptions {
  adapter: GoogleFlowAdapter;
  poller?: PollManager;
}

export class InterpolationExecutor implements NodeExecutor {
  readonly kind = 'interpolation';
  private readonly adapter: GoogleFlowAdapter;
  private readonly poller: PollManager;

  constructor(options: InterpolationExecutorOptions) {
    this.adapter = options.adapter;
    this.poller = options.poller ?? new PollManager();
  }

  validate(context: NodeExecutionContext): ValidationResult {
    const start = asMedia(context.inputs.startImage);
    const end = asMedia(context.inputs.endImage);
    const prompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '');
    const errors: string[] = [];

    if (!start) errors.push('Interpolation requires a Start Image from a connected node.');
    else if (start.type !== 'IMAGE') errors.push(`Interpolation Start Image must be an IMAGE, received ${start.type}.`);
    if (!end) errors.push('Interpolation requires an End Image from a connected node.');
    else if (end.type !== 'IMAGE') errors.push(`Interpolation End Image must be an IMAGE, received ${end.type}.`);
    if (!prompt.trim()) {
      errors.push('Interpolation requires a prompt from a connected node or node configuration.');
    }
    if (!context.context.activeProject.projectId) errors.push('Interpolation requires an active project.');
    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    context.context.throwIfAborted();
    const start = asMedia(context.inputs.startImage);
    const end = asMedia(context.inputs.endImage);

    if (!start) {
      throw new RuntimeError('INVALID_INPUT', 'Interpolation received no Start Image input.', { nodeId: context.nodeId });
    }
    if (start.type !== 'IMAGE') {
      throw new RuntimeError('INVALID_INPUT', `Interpolation Start Image must be an IMAGE, received ${start.type}.`, { nodeId: context.nodeId });
    }
    if (!end) {
      throw new RuntimeError('INVALID_INPUT', 'Interpolation received no End Image input.', { nodeId: context.nodeId });
    }
    if (end.type !== 'IMAGE') {
      throw new RuntimeError('INVALID_INPUT', `Interpolation End Image must be an IMAGE, received ${end.type}.`, { nodeId: context.nodeId });
    }

    const projectId = context.context.activeProject.projectId;
    if (start.projectId !== projectId) {
      throw new RuntimeError('PROJECT_ISOLATION', `Start Image belongs to project ${start.projectId}, not the active project ${projectId}.`, { nodeId: context.nodeId });
    }
    if (end.projectId !== projectId) {
      throw new RuntimeError('PROJECT_ISOLATION', `End Image belongs to project ${end.projectId}, not the active project ${projectId}.`, { nodeId: context.nodeId });
    }

    const prompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '');
    if (!prompt.trim()) {
      throw new RuntimeError(
        'INVALID_INPUT',
        'Interpolation received no prompt input. Connect a Prompt node or configure a prompt.',
        { nodeId: context.nodeId },
      );
    }

    const overrides = applyDraftVideoOverrides(context);
    const modelKey = String(
      context.config.usageKey
        ?? (String(context.config.model ?? '').includes('Quality') && !overrides.isDraft
          ? 'veo_3_1_quality'
          : 'veo_3_1_interpolation'),
    );
    const startImageId = await resolveLocalOrProviderImageId(
      this.adapter,
      start.mediaId,
      projectId,
      context,
      resolveFlowUpscaleInput,
      abortSignal,
    );
    const endImageId = await resolveLocalOrProviderImageId(
      this.adapter,
      end.mediaId,
      projectId,
      context,
      resolveFlowUpscaleInput,
      abortSignal,
    );

    return completeVideoGeneration({
      adapter: this.adapter,
      poller: this.poller,
      context,
      projectId,
      abortSignal,
      failedMessage: 'Video interpolation failed.',
      timeoutMessage: 'Polling timed out waiting for the interpolated video.',
      payload: {
        kind: 'interpolation',
        projectId,
        prompt: prompt.trim(),
        modelKey,
        modelLabel: overrides.modelLabel,
        aspectRatio: overrides.aspectRatio,
        durationSeconds: overrides.durationSeconds,
        targetResolution: overrides.targetResolution,
        batchCount: overrides.batchCount,
        seed: overrides.seed,
        startImage: { mediaId: startImageId },
        endImage: { mediaId: endImageId },
      },
    });
  }

  retryable(error: { code: string }): boolean {
    return isVideoGenerationRetryable(error);
  }
}
