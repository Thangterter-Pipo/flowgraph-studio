// TextToVideoExecutor (FG-1201) — resolves prompt + model config, calls the real
// provider adapter for Text-to-Video, polls to terminal state, returns video
// MediaRef. Modeled on ImageToVideoExecutor but consumes a prompt directly rather
// than an upstream image.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asText, mediaRefFromPayload } from '../RuntimeValue';
import { RuntimeError, toRuntimeError } from '../RuntimeError';
import { PollManager } from '../PollManager';
import { normalizeFlowUiModelLabel } from '../../shared/sync/SyncCapabilityRegistry';
import { createMediaJobLease, generateCancellable } from './generateCancellable';
import { parseOptionalInt, parseOptionalSeed, resolveExecutorModelKey, resolveVideoDurationSeconds } from './modelKeyPolicy';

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
    const isDraft = context.context.qualityMode === 'DRAFT';
    const duration = resolveVideoDurationSeconds({ isDraft, config: context.config });
    const targetResolution = isDraft
      ? '720p'
      : (context.config.targetResolution !== undefined || context.config.resolution !== undefined
        ? String(context.config.targetResolution ?? context.config.resolution)
        : undefined);
    const modelKey = resolveExecutorModelKey({ isDraft, draftKey: 'veo_3_1_t2v_fast', config: context.config });

    const lease = createMediaJobLease(context.context);
    try {
      let ref;
      try {
        ref = await generateCancellable(this.adapter, {
          kind: 't2v',
          projectId,
          prompt: prompt || undefined,
          modelKey,
          modelLabel: context.config.model ? normalizeFlowUiModelLabel(String(context.config.model)) : undefined,
          aspectRatio: String(context.config.aspectRatio ?? '16:9 (Landscape)'),
          durationSeconds: duration,
          targetResolution,
          batchCount: parseOptionalInt(context.config.batchCount),
          seed: parseOptionalSeed(context.config.seed),
        }, context.context, abortSignal, lease.track);
      } catch (error) {
        throw toRuntimeError(error, context.nodeId);
      }
      context.context.throwIfAborted();

      // The CDP generate path confirms completion directly on the signed-in Flow
      // UI (a new video tile appeared and its mediaId was recovered from the
      // /edit/<mediaId> URL), so the render is already proven done. The legacy
      // aisandbox-pa bearer status API is dead for migrated flow.google accounts
      // (AUTH_EXPIRED), so we skip polling whenever generate reports completion or
      // hands back a resolved URL. The download step re-resolves the URL from the
      // page when previewUrl is empty. Only when neither signal is present do we
      // fall back to the poller below.
      if (ref.completedViaUi || ref.previewUrl) {
        const media = mediaRefFromPayload({ ...ref, previewUrl: ref.previewUrl });
        // A provider VIDEO mediaId or thumbnail is not an actual last frame IMAGE.
        // Do not expose fabricated continuity references to downstream I2V nodes.
        return {
          outputs: { video: media },
          result: {
            type: 'video',
            mediaId: ref.mediaId,
            projectId,
            previewUrl: ref.previewUrl ?? '',
            mimeType: 'video/mp4',
          },
        };
      }

      lease.track(ref.mediaId);
      const status = await this.poller.untilTerminal(async () => {
        context.context.throwIfAborted();
        const poll = await this.adapter.waitForMedia({ projectId, mediaId: ref.mediaId, mediaType: 'VIDEO' });
        return { status: poll.status, errorMessage: poll.errorMessage, data: poll.media };
      }, { abortSignal });

      if (status.status === 'CANCELED') throw new RuntimeError('CANCELLED', 'Generation was cancelled by the provider.', { nodeId: context.nodeId });
      if (status.status === 'FAILED') throw new RuntimeError('MEDIA_FAILED', status.errorMessage ?? 'Video generation failed.', { nodeId: context.nodeId });
      if (status.status === 'UNKNOWN') throw new RuntimeError('TIMEOUT', status.errorMessage ?? 'Polling timed out waiting for the generated video.', { nodeId: context.nodeId });

      const pollMedia = status.data as { previewUrl?: string; thumbnailUrl?: string } | undefined;
      const media = mediaRefFromPayload({ ...ref, previewUrl: pollMedia?.previewUrl });
      // A provider VIDEO mediaId or thumbnail is not an actual last frame IMAGE.
      // Do not expose fabricated continuity references to downstream I2V nodes.
      return {
        outputs: { video: media },
        result: {
          type: 'video',
          mediaId: ref.mediaId,
          projectId,
          previewUrl: pollMedia?.previewUrl ?? '',
          mimeType: 'video/mp4',
        },
      };
    } finally {
      lease.close();
    }
  }

  retryable(error: { code: string }): boolean {
    // Once generation was submitted, a timeout can mean the provider finished
    // but Studio failed to attribute the clip. Never submit a duplicate on retry.
    return error.code === 'AUTH_EXPIRED' || error.code === 'CAPTCHA_REQUIRED';
  }
}
