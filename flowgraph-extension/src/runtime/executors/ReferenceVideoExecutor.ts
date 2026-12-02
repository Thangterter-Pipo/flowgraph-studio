// ReferenceVideoExecutor — consumes multiple ordered upstream reference image MediaRefs,
// requests real Reference-Images video generation from Google Flow, polls, returns video MediaRef.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asText, mediaRefFromPayload, mergeCharacterDna } from '../RuntimeValue';
import { RuntimeError, toRuntimeError } from '../RuntimeError';
import { PollManager } from '../PollManager';
import { normalizeFlowUiModelLabel } from '../../shared/sync/SyncCapabilityRegistry';
import { createMediaJobLease, generateCancellable } from './generateCancellable';
import { parseOptionalInt, parseOptionalSeed } from './modelKeyPolicy';
import { isImageArtifact } from '../image/ImageArtifactStore';
import { resolveFlowUpscaleInput } from './ImageToVideoExecutor';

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
    const refs = [];
    for (const item of items) {
      if (item.type !== 'image' || !item.value || typeof item.value !== 'object' || !('mediaId' in item.value)) {
        throw new RuntimeError('INVALID_INPUT', 'Reference Video inputs must strictly be IMAGE MediaRefs.', { nodeId: context.nodeId });
      }
      const refItem = item.value as { mediaId?: string; projectId?: string; type?: string };
      if (!refItem.mediaId || !refItem.mediaId.trim()) {
        throw new RuntimeError('INVALID_INPUT', 'Reference Image has empty mediaId.', { nodeId: context.nodeId });
      }
      if (refItem.type !== 'IMAGE') {
        throw new RuntimeError('INVALID_INPUT', `Reference Image ${refItem.mediaId} is of type ${refItem.type}, expected IMAGE.`, { nodeId: context.nodeId });
      }
      if (refItem.projectId !== projectId) {
        throw new RuntimeError(
          'PROJECT_ISOLATION',
          `Reference Image ${refItem.mediaId} belongs to project ${refItem.projectId}, not the active project ${projectId}.`,
          { nodeId: context.nodeId },
        );
      }
      refs.push(refItem);
    }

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

    const modelKey = String(context.config.usageKey ?? context.config.model ?? 'veo_3_1_reference');
    const seenRawIds = new Set<string>();
    const seenResolvedIds = new Set<string>();
    const imageRefs: Array<{ mediaId: string; imageUsageType: string }> = [];
    for (const refItem of refs) {
      const rawId = refItem.mediaId!.trim();
      if (seenRawIds.has(rawId)) continue;
      seenRawIds.add(rawId);
      let mediaId = rawId;
      if (isImageArtifact(mediaId)) {
        if (!this.adapter.uploadImage) {
          throw new RuntimeError('INVALID_INPUT', 'Adapter does not support uploading local upscale image artifacts to Google Flow.', { nodeId: context.nodeId, retryable: false });
        }
        mediaId = await resolveFlowUpscaleInput(this.adapter, mediaId, projectId, context, abortSignal);
      }
      const dedupeKey = mediaId.toLowerCase();
      if (seenResolvedIds.has(dedupeKey)) continue;
      seenResolvedIds.add(dedupeKey);
      imageRefs.push({
        mediaId,
        imageUsageType: 'IMAGE_USAGE_TYPE_ASSET',
      });
    }

    const lease = createMediaJobLease(context.context);
    try {
      let ref;
      try {
        ref = await generateCancellable(this.adapter, {
          kind: 'reference',
          projectId,
          prompt: prompt.trim(),
          modelKey,
          modelLabel: context.config.model ? normalizeFlowUiModelLabel(String(context.config.model)) : undefined,
          aspectRatio: String(context.config.aspectRatio ?? '16:9 (Landscape)'),
          durationSeconds: parseOptionalInt(context.config.duration),
          targetResolution: context.config.targetResolution !== undefined || context.config.resolution !== undefined
            ? String(context.config.targetResolution ?? context.config.resolution)
            : undefined,
          batchCount: parseOptionalInt(context.config.batchCount),
          seed: parseOptionalSeed(context.config.seed),
          imageRefs,
        }, context.context, abortSignal, lease.track);
      } catch (error) {
        throw toRuntimeError(error, context.nodeId);
      }
      context.context.throwIfAborted();

      if (ref.completedViaUi || ref.previewUrl) {
        const media = mediaRefFromPayload({ ...ref, previewUrl: ref.previewUrl });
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
      if (status.status === 'FAILED') throw new RuntimeError('MEDIA_FAILED', status.errorMessage ?? 'Reference video generation failed.', { nodeId: context.nodeId });
      if (status.status === 'UNKNOWN') throw new RuntimeError('TIMEOUT', status.errorMessage ?? 'Polling timed out waiting for reference video.', { nodeId: context.nodeId });

      const pollMedia = status.data as { previewUrl?: string } | undefined;
      const media = mediaRefFromPayload({ ...ref, previewUrl: pollMedia?.previewUrl });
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
    return error.code === 'AUTH_EXPIRED' || error.code === 'CAPTCHA_REQUIRED';
  }
}
