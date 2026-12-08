// ReferenceVideoExecutor — consumes multiple ordered upstream reference image MediaRefs,
// requests real Reference-Images video generation from Google Flow, polls, returns video MediaRef.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asText, mergeCharacterDna } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { PollManager } from '../PollManager';
import { resolveFlowUpscaleInput } from './ImageToVideoExecutor';
import {
  applyDraftVideoOverrides,
  completeVideoGeneration,
  isVideoGenerationRetryable,
  resolveReferenceImageAssets,
} from './videoGenerationHelpers';

export interface ReferenceVideoExecutorOptions {
  adapter: GoogleFlowAdapter;
  poller?: PollManager;
}

export class ReferenceVideoExecutor implements NodeExecutor {
  readonly kind = 'reference';
  private readonly adapter: GoogleFlowAdapter;
  private readonly poller: PollManager;

  constructor(options: ReferenceVideoExecutorOptions) {
    this.adapter = options.adapter;
    this.poller = options.poller ?? new PollManager();
  }

  validate(context: NodeExecutionContext): ValidationResult {
    const rawInput = context.inputs.references;
    const items = Array.isArray(rawInput) ? rawInput : rawInput ? [rawInput] : [];
    const prompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '');
    const errors: string[] = [];

    if (items.length === 0) {
      errors.push('Reference Video requires at least one Reference Image from a connected node.');
    } else {
      for (const item of items) {
        const mediaId = item.type === 'image' && item.value && typeof item.value === 'object' && 'mediaId' in item.value
          ? (item.value as { mediaId?: unknown }).mediaId
          : undefined;
        if (typeof mediaId !== 'string' || !mediaId) {
          errors.push('Reference Video inputs must strictly be valid IMAGE MediaRefs.');
          break;
        }
      }
    }

    if (!prompt.trim()) {
      errors.push('Reference Video requires a prompt from a connected node or node configuration.');
    }
    if (!context.context.activeProject.projectId) {
      errors.push('Reference Video requires an active project.');
    }
    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    context.context.throwIfAborted();
    const rawInput = context.inputs.references;
    const items = Array.isArray(rawInput) ? rawInput : rawInput ? [rawInput] : [];

    if (items.length === 0) {
      throw new RuntimeError('INVALID_INPUT', 'Reference Video received no reference images input.', { nodeId: context.nodeId });
    }

    const projectId = context.context.activeProject.projectId;
    const imageRefs = await resolveReferenceImageAssets({
      rawInput,
      projectId,
      labelPrefix: 'Reference Video',
      adapter: this.adapter,
      context,
      resolveUpscale: resolveFlowUpscaleInput,
      abortSignal,
    });

    const rawPrompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '');
    const characterInput = context.inputs.characters || context.inputs.character;
    const prompt = mergeCharacterDna(rawPrompt.trim(), characterInput, 'SCENE EXECUTION');
    if (!prompt.trim()) {
      throw new RuntimeError(
        'INVALID_INPUT',
        'Reference Video received no prompt input. Connect a Prompt node or configure a prompt.',
        { nodeId: context.nodeId },
      );
    }

    const overrides = applyDraftVideoOverrides(context);
    const modelKey = String(context.config.usageKey ?? context.config.model ?? 'veo_3_1_reference');

    return completeVideoGeneration({
      adapter: this.adapter,
      poller: this.poller,
      context,
      projectId,
      abortSignal,
      failedMessage: 'Reference video generation failed.',
      timeoutMessage: 'Polling timed out waiting for reference video.',
      payload: {
        kind: 'reference',
        projectId,
        prompt: prompt.trim(),
        modelKey,
        modelLabel: overrides.modelLabel,
        aspectRatio: overrides.aspectRatio,
        durationSeconds: overrides.durationSeconds,
        targetResolution: overrides.targetResolution,
        batchCount: overrides.batchCount,
        seed: overrides.seed,
        imageRefs,
      },
    });
  }

  retryable(error: { code: string }): boolean {
    return isVideoGenerationRetryable(error);
  }
}
