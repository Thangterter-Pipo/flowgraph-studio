// TextToVideoExecutor (FG-1201) — resolves prompt + model config, calls the real
// provider adapter for Text-to-Video, polls to terminal state, returns video MediaRef.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asText } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { PollManager } from '../PollManager';
import { resolveExecutorModelKey } from './modelKeyPolicy';
import {
  applyDraftVideoOverrides,
  completeVideoGeneration,
  isVideoGenerationRetryable,
} from './videoGenerationHelpers';

export interface TextToVideoExecutorOptions {
  adapter: GoogleFlowAdapter;
  poller?: PollManager;
}

export class TextToVideoExecutor implements NodeExecutor {
  readonly kind = 't2v';
  private readonly adapter: GoogleFlowAdapter;
  private readonly poller: PollManager;

  constructor(options: TextToVideoExecutorOptions) {
    this.adapter = options.adapter;
    this.poller = options.poller ?? new PollManager();
  }

  validate(context: NodeExecutionContext): ValidationResult {
    const prompt = asText(context.inputs.prompt) ?? String(context.config.promptSource === 'Custom' ? context.config.customPrompt ?? '' : '');
    if (!prompt.trim()) return { valid: false, errors: ['Text-to-Video requires a prompt input.'] };
    if (!context.config.model && !context.config.usageKey) return { valid: false, errors: ['Text-to-Video requires a model selection.'] };
    if (!context.context.activeProject.projectId) return { valid: false, errors: ['Text-to-Video requires an active project.'] };
    if (context.context.aborted) return { valid: false, errors: ['Run was cancelled.'] };
    return { valid: true, errors: [] };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    context.context.throwIfAborted();
    const rawPrompt = asText(context.inputs.prompt) ?? String(context.config.promptSource === 'Custom' ? context.config.customPrompt ?? '' : '');
    const prompt = rawPrompt.trim();
    if (!prompt) throw new RuntimeError('INVALID_INPUT', 'Text-to-Video received no prompt input.', { nodeId: context.nodeId });
    const projectId = context.context.activeProject.projectId;
    const overrides = applyDraftVideoOverrides(context);
    const modelKey = resolveExecutorModelKey({ isDraft: overrides.isDraft, draftKey: 'veo_3_1_t2v_fast', config: context.config });

    return completeVideoGeneration({
      adapter: this.adapter,
      poller: this.poller,
      context,
      projectId,
      abortSignal,
      failedMessage: 'Video generation failed.',
      timeoutMessage: 'Polling timed out waiting for the generated video.',
      payload: {
        kind: 't2v',
        projectId,
        prompt: prompt || undefined,
        modelKey,
        modelLabel: overrides.modelLabel,
        aspectRatio: overrides.aspectRatio,
        durationSeconds: overrides.durationSeconds,
        targetResolution: overrides.targetResolution,
        batchCount: overrides.batchCount,
        seed: overrides.seed,
      },
    });
  }

  retryable(error: { code: string }): boolean {
    return isVideoGenerationRetryable(error);
  }
}
