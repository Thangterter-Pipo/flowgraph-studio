// ExtendVideoExecutor — consumes upstream video MediaRef,
// requests Extend Forward or Edit Video generation from Google Flow, polls, returns video MediaRef.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asText, type RuntimeMediaRef, type RuntimeValue } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { PollManager } from '../PollManager';
import { normalizeFlowUiModelLabel } from '../../shared/sync/SyncCapabilityRegistry';
import { resolveExtendRequestModel } from '../../shared/extendModelPolicy';
import {
  applyDraftVideoOverrides,
  completeVideoGeneration,
  isVideoGenerationRetryable,
} from './videoGenerationHelpers';

export interface ExtendVideoExecutorOptions {
  adapter: GoogleFlowAdapter;
  poller?: PollManager;
}

export class ExtendVideoExecutor implements NodeExecutor {
  readonly kind = 'extend';
  private readonly adapter: GoogleFlowAdapter;
  private readonly poller: PollManager;

  constructor(options: ExtendVideoExecutorOptions) {
    this.adapter = options.adapter;
    this.poller = options.poller ?? new PollManager();
  }

  validate(context: NodeExecutionContext): ValidationResult {
    const videoInput = context.inputs.video;
    const prompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '');
    const mode = String(context.config.mode ?? 'Extend Forward');
    const errors: string[] = [];

    if (!videoInput) {
      errors.push('Extend/Edit Video requires a video input connected.');
    } else {
      const val = Array.isArray(videoInput) ? videoInput[0] : videoInput;
      const mediaId = val.type === 'video' && val.value && typeof val.value === 'object' && 'mediaId' in val.value
        ? (val.value as { mediaId?: unknown }).mediaId
        : undefined;
      if (typeof mediaId !== 'string' || !mediaId.trim()) {
        errors.push('Extend/Edit Video input must strictly be a valid VIDEO MediaRef.');
      } else if (/^(?:stitch-idb:|local-|dropped-|local-vid-|stitched-|concat-)/i.test(mediaId.trim())) {
        errors.push('Extend/Edit Video requires a real Google Flow video mediaId; local stitched/watermark artifacts are rejected.');
      }
    }

    if (!prompt.trim()) {
      errors.push('Extend/Edit Video requires a prompt from a connected node or node configuration.');
    }

    if (mode !== 'Extend Forward' && mode !== 'Edit Video') {
      errors.push(`Invalid mode "${mode}". Mode must be "Extend Forward" or "Edit Video".`);
    }

    if (!context.context.activeProject.projectId) {
      errors.push('Extend/Edit Video requires an active project.');
    }

    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    context.context.throwIfAborted();
    const videoInput = context.inputs.video;
    if (!videoInput) {
      throw new RuntimeError('INVALID_INPUT', 'Extend/Edit Video received no video input.', { nodeId: context.nodeId });
    }

    const val = Array.isArray(videoInput) ? videoInput[0] : videoInput;
    if (val.type !== 'video' || !val.value || typeof val.value !== 'object' || !('mediaId' in val.value)) {
      throw new RuntimeError('INVALID_INPUT', 'Extend/Edit Video input must strictly be a VIDEO MediaRef.', { nodeId: context.nodeId });
    }

    const refVideo = val.value as { mediaId?: string; projectId?: string; type?: string; segments?: RuntimeMediaRef[] };
    if (!refVideo.mediaId || !refVideo.mediaId.trim()) {
      throw new RuntimeError('INVALID_INPUT', 'Video input has empty mediaId.', { nodeId: context.nodeId });
    }
    if (/^(?:stitch-idb:|local-|dropped-|local-vid-|stitched-|concat-)/i.test(refVideo.mediaId.trim())) {
      throw new RuntimeError(
        'INVALID_INPUT',
        'Extend/Edit Video requires a real Google Flow video mediaId; local stitched/watermark artifacts are rejected fail-closed.',
        { nodeId: context.nodeId, retryable: false },
      );
    }

    if (refVideo.type !== 'VIDEO') {
      throw new RuntimeError('INVALID_INPUT', `Video input ${refVideo.mediaId} is of type ${refVideo.type}, expected VIDEO.`, { nodeId: context.nodeId });
    }

    const projectId = context.context.activeProject.projectId;
    if (refVideo.projectId !== projectId) {
      throw new RuntimeError(
        'PROJECT_ISOLATION',
        `Input Video ${refVideo.mediaId} belongs to project ${refVideo.projectId}, not the active project ${projectId}.`,
        { nodeId: context.nodeId },
      );
    }

    const prompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '');
    if (!prompt.trim()) {
      throw new RuntimeError(
        'INVALID_INPUT',
        'Extend/Edit Video received no prompt input. Connect a Prompt node or configure a prompt.',
        { nodeId: context.nodeId },
      );
    }

    const mode = String(context.config.mode ?? 'Extend Forward');
    if (mode !== 'Extend Forward' && mode !== 'Edit Video') {
      throw new RuntimeError('INVALID_INPUT', `Invalid mode "${mode}". Mode must be "Extend Forward" or "Edit Video".`, { nodeId: context.nodeId });
    }

    const overrides = applyDraftVideoOverrides(context);
    const { modelKey, modelLabel } = resolveExtendRequestModel(context.config, mode);
    const withLineage = (value: RuntimeValue): RuntimeValue => {
      if (mode !== 'Extend Forward') return value;
      const created = value.value as RuntimeMediaRef;
      const strip = (m: RuntimeMediaRef): RuntimeMediaRef => {
        const { segments: _ignored, ...rest } = m;
        return rest;
      };
      const source: RuntimeMediaRef = {
        provider: 'GOOGLE_FLOW', mediaId: String(refVideo.mediaId), type: 'VIDEO', projectId,
      };
      const prior = refVideo.segments?.length ? refVideo.segments.map(strip) : [source];
      return { ...value, value: { ...created, segments: [...prior, strip(created)] } };
    };

    return completeVideoGeneration({
      adapter: this.adapter,
      poller: this.poller,
      context,
      projectId,
      abortSignal,
      failedMessage: 'Extend/Edit video generation failed.',
      timeoutMessage: 'Polling timed out waiting for video.',
      transformOutputMedia: withLineage,
      payload: {
        kind: 'extend',
        projectId,
        prompt: prompt.trim(),
        modelKey,
        modelLabel: modelLabel ? normalizeFlowUiModelLabel(modelLabel) : undefined,
        mode,
        aspectRatio: overrides.aspectRatio,
        durationSeconds: overrides.durationSeconds,
        targetResolution: overrides.targetResolution,
        batchCount: overrides.batchCount,
        seed: overrides.seed,
        videoInput: {
          mediaId: refVideo.mediaId,
        },
      },
    });
  }

  retryable(error: { code: string }): boolean {
    return isVideoGenerationRetryable(error);
  }
}
