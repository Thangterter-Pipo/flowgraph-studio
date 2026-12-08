// videoGenerationHelpers.ts — Shared Stage-2 video generation draft overrides,
// reference-image provenance/deduplication, and cancellable submit-or-poll completion.
import type {
  NodeExecutionContext,
  NodeExecutorOutput,
  RuntimeInputValue,
} from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { mediaRefFromPayload, type RuntimeValue } from '../RuntimeValue';
import { RuntimeError, toRuntimeError } from '../RuntimeError';
import type { PollManager } from '../PollManager';
import { normalizeFlowUiModelLabel } from '../../shared/sync/SyncCapabilityRegistry';
import { isImageArtifact } from '../image/ImageArtifactStore';
import { createMediaJobLease, generateCancellable } from './generateCancellable';
import { parseOptionalInt, parseOptionalSeed, resolveVideoDurationSeconds } from './modelKeyPolicy';

export interface VideoGenerationOverrides {
  isDraft: boolean;
  durationSeconds: number | undefined;
  targetResolution: string | undefined;
  aspectRatio: string;
  batchCount: number | undefined;
  seed: number | undefined;
  modelLabel: string | undefined;
}

export function applyDraftVideoOverrides(context: NodeExecutionContext): VideoGenerationOverrides {
  const isDraft = context.context.qualityMode === 'DRAFT';
  const durationSeconds = resolveVideoDurationSeconds({ isDraft, config: context.config });
  const targetResolution = isDraft
    ? '720p'
    : (context.config.targetResolution !== undefined || context.config.resolution !== undefined
      ? String(context.config.targetResolution ?? context.config.resolution)
      : undefined);
  return {
    isDraft,
    durationSeconds,
    targetResolution,
    aspectRatio: String(context.config.aspectRatio ?? '16:9 (Landscape)'),
    batchCount: parseOptionalInt(context.config.batchCount),
    seed: parseOptionalSeed(context.config.seed),
    modelLabel: context.config.model ? normalizeFlowUiModelLabel(String(context.config.model)) : undefined,
  };
}

export async function resolveLocalOrProviderImageId(
  adapter: GoogleFlowAdapter,
  mediaId: string,
  projectId: string,
  context: NodeExecutionContext,
  resolveUpscale: (
    adapter: Pick<GoogleFlowAdapter, 'uploadImage'>,
    artifactId: string,
    projectId: string,
    context: NodeExecutionContext,
    abortSignal?: AbortSignal,
  ) => Promise<string>,
  abortSignal?: AbortSignal,
): Promise<string> {
  if (!isImageArtifact(mediaId)) return mediaId;
  if (!adapter.uploadImage) {
    throw new RuntimeError(
      'INVALID_INPUT',
      'Adapter does not support uploading local upscale image artifacts to Google Flow.',
      { nodeId: context.nodeId, retryable: false },
    );
  }
  return resolveUpscale(adapter, mediaId, projectId, context, abortSignal);
}

export async function resolveReferenceImageAssets(options: {
  rawInput: RuntimeInputValue | undefined;
  projectId: string;
  labelPrefix: string;
  maxCount?: number;
  maxCountMessage?: string;
  adapter: GoogleFlowAdapter;
  context: NodeExecutionContext;
  resolveUpscale: (
    adapter: Pick<GoogleFlowAdapter, 'uploadImage'>,
    artifactId: string,
    projectId: string,
    context: NodeExecutionContext,
    abortSignal?: AbortSignal,
  ) => Promise<string>;
  abortSignal?: AbortSignal;
}): Promise<Array<{ mediaId: string; imageUsageType: string }>> {
  const {
    rawInput,
    projectId,
    labelPrefix,
    maxCount,
    maxCountMessage,
    adapter,
    context,
    resolveUpscale,
    abortSignal,
  } = options;
  const items = Array.isArray(rawInput) ? rawInput : rawInput ? [rawInput] : [];
  if (maxCount !== undefined && items.length > maxCount) {
    throw new RuntimeError(
      'INVALID_INPUT',
      maxCountMessage ?? `${labelPrefix} supports at most ${maxCount} images.`,
      { nodeId: context.nodeId },
    );
  }
  const validatedIds: string[] = [];
  for (const item of items) {
    if (item.type !== 'image' || !item.value || typeof item.value !== 'object' || !('mediaId' in item.value)) {
      throw new RuntimeError('INVALID_INPUT', `${labelPrefix} inputs must strictly be IMAGE MediaRefs.`, {
        nodeId: context.nodeId,
      });
    }
    const refItem = item.value as { mediaId?: string; projectId?: string; type?: string };
    const rawId = String(refItem.mediaId ?? '').trim();
    if (!rawId) {
      throw new RuntimeError('INVALID_INPUT', 'Reference Image has empty mediaId.', { nodeId: context.nodeId });
    }
    if (refItem.type !== 'IMAGE') {
      throw new RuntimeError(
        'INVALID_INPUT',
        `Reference Image ${refItem.mediaId} is of type ${refItem.type}, expected IMAGE.`,
        { nodeId: context.nodeId },
      );
    }
    if (refItem.projectId !== projectId) {
      throw new RuntimeError(
        'PROJECT_ISOLATION',
        `Reference Image ${refItem.mediaId} belongs to project ${refItem.projectId}, not the active project ${projectId}.`,
        { nodeId: context.nodeId },
      );
    }
    validatedIds.push(rawId);
  }

  const seenRawIds = new Set<string>();
  const seenResolvedIds = new Set<string>();
  const imageRefs: Array<{ mediaId: string; imageUsageType: string }> = [];
  for (const rawId of validatedIds) {
    if (seenRawIds.has(rawId)) continue;
    seenRawIds.add(rawId);
    const resolvedId = await resolveLocalOrProviderImageId(
      adapter,
      rawId,
      projectId,
      context,
      resolveUpscale,
      abortSignal,
    );
    const dedupeKey = resolvedId.toLowerCase();
    if (seenResolvedIds.has(dedupeKey)) continue;
    seenResolvedIds.add(dedupeKey);
    imageRefs.push({ mediaId: resolvedId, imageUsageType: 'IMAGE_USAGE_TYPE_ASSET' });
  }
  return imageRefs;
}

export interface CompleteVideoGenerationOptions {
  adapter: GoogleFlowAdapter;
  poller: PollManager;
  context: NodeExecutionContext;
  projectId: string;
  payload: Parameters<typeof generateCancellable>[1];
  abortSignal?: AbortSignal;
  failedMessage: string;
  timeoutMessage: string;
  transformOutputMedia?: (media: RuntimeValue) => RuntimeValue;
}

export async function completeVideoGeneration(
  options: CompleteVideoGenerationOptions,
): Promise<NodeExecutorOutput> {
  const {
    adapter,
    poller,
    context,
    projectId,
    payload,
    abortSignal,
    failedMessage,
    timeoutMessage,
    transformOutputMedia,
  } = options;
  const lease = createMediaJobLease(context.context);
  try {
    let ref;
    try {
      ref = await generateCancellable(adapter, payload, context.context, abortSignal, lease.track);
    } catch (error) {
      throw toRuntimeError(error, context.nodeId);
    }
    context.context.throwIfAborted();

    // The CDP generate path confirms completion directly on the signed-in Flow UI
    // (a new video tile appeared and its mediaId was recovered from /edit/<mediaId>),
    // so polling is skipped whenever generate reports completion or a resolved URL.
    if (ref.completedViaUi || ref.previewUrl) {
      const baseMedia = mediaRefFromPayload({ ...ref, previewUrl: ref.previewUrl });
      const media = transformOutputMedia ? transformOutputMedia(baseMedia) : baseMedia;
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
    const status = await poller.untilTerminal(async () => {
      context.context.throwIfAborted();
      const poll = await adapter.waitForMedia({ projectId, mediaId: ref.mediaId, mediaType: 'VIDEO' });
      return { status: poll.status, errorMessage: poll.errorMessage, data: poll.media };
    }, { abortSignal });

    if (status.status === 'CANCELED') {
      throw new RuntimeError('CANCELLED', 'Generation was cancelled by the provider.', { nodeId: context.nodeId });
    }
    if (status.status === 'FAILED') {
      throw new RuntimeError('MEDIA_FAILED', status.errorMessage ?? failedMessage, { nodeId: context.nodeId });
    }
    if (status.status === 'UNKNOWN') {
      throw new RuntimeError('TIMEOUT', status.errorMessage ?? timeoutMessage, { nodeId: context.nodeId });
    }

    const pollMedia = status.data as { previewUrl?: string } | undefined;
    const baseMedia = mediaRefFromPayload({ ...ref, previewUrl: pollMedia?.previewUrl });
    const media = transformOutputMedia ? transformOutputMedia(baseMedia) : baseMedia;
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

export function isVideoGenerationRetryable(error: { code: string }): boolean {
  // Once generation was submitted, a timeout can mean the provider finished
  // but Studio failed to attribute the clip. Never submit a duplicate on retry.
  return error.code === 'AUTH_EXPIRED' || error.code === 'CAPTCHA_REQUIRED';
}
