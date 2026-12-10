import type { NormalizedMediaRef } from '../../shared/bridge';
import { RuntimeError, toRuntimeError } from '../RuntimeError';
import type { NodeExecutionContext } from '../../engine/execution/NodeExecutor';
import type { ExecutionContext } from '../ExecutionContext';
import { createMediaJobLease } from './generateCancellable';

/** Own only IDs first reported by this request, never another job's tracking. */
export function upscaleMediaLease(context: ExecutionContext) {
  return createMediaJobLease(context);
}

export function checkUpscaleAbort(context: NodeExecutionContext, signal?: AbortSignal): void {
  if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Upscale cancelled.', { nodeId: context.nodeId });
  context.context.throwIfAborted();
}

export function upscaleError(error: unknown, nodeId: string): RuntimeError {
  const normalized = toRuntimeError(error, nodeId);
  return normalized.code === 'TIMEOUT'
    ? new RuntimeError('TIMEOUT', normalized.message, { nodeId, retryable: false, reason: normalized.reason })
    : normalized;
}

export function upscaleInput(
  context: NodeExecutionContext,
  type: 'IMAGE' | 'VIDEO',
  options: { allowLocalImage?: boolean } = {},
): NormalizedMediaRef {
  const port = type === 'IMAGE' ? 'image' : 'video';
  const input = context.inputs[port];
  const single = Array.isArray(input) ? (input.length === 1 ? input[0] : undefined) : input;
  if (!single || single.type !== port) {
    throw new RuntimeError('INVALID_INPUT', `Upscale requires exactly one ${port} input.`, { nodeId: context.nodeId });
  }
  try {
    admitUpscaleMedia(single.value, type, context.context.activeProject.projectId, context.nodeId);
  } catch (error) {
    if (error instanceof RuntimeError && error.code === 'PROJECT_ISOLATION') throw error;
    throw new RuntimeError('INVALID_INPUT', `Upscale requires a valid ${type} MediaRef.`, { nodeId: context.nodeId });
  }
  if (type === 'VIDEO' && /^(?:stitch-idb:|local-|dropped-|local-vid-|stitched-|concat-)/i.test(single.value.mediaId.trim())) {
    throw new RuntimeError('INVALID_INPUT', 'Video Upscale requires a real Google Flow video mediaId; local stitched/watermark artifacts are rejected fail-closed.', { nodeId: context.nodeId });
  }
  if (type === 'IMAGE' && !options.allowLocalImage && /^(?:image-idb:|local-|dropped-)/i.test(single.value.mediaId.trim())) {
    throw new RuntimeError('INVALID_INPUT', 'Image Upscale 2K/4K requires a Google Flow generated image mediaId; local or watermark-cleaned artifacts are rejected fail-closed.', { nodeId: context.nodeId });
  }
  return single.value;
}

/** Admit provider identity before constructing an upscale success output. */
export function admitUpscaleMedia(
  value: unknown,
  type: 'IMAGE' | 'VIDEO',
  projectId: string,
  nodeId: string,
): asserts value is NormalizedMediaRef {
  if (!value || typeof value !== 'object') {
    throw new RuntimeError('MEDIA_FAILED', 'Upscale reply is missing media.', { nodeId });
  }
  const media = value as Record<string, unknown>;
  if (typeof media.mediaId !== 'string' || !media.mediaId.trim()
    || typeof media.projectId !== 'string' || !media.projectId.trim() || media.type !== type) {
    throw new RuntimeError('MEDIA_FAILED', 'Upscale reply has invalid media identity or type.', { nodeId });
  }
  if (media.projectId !== projectId) {
    throw new RuntimeError('PROJECT_ISOLATION', 'Upscale reply belongs to another project.', { nodeId });
  }
  const family = type === 'IMAGE' ? 'image' : 'video';
  if (media.mimeType !== undefined && (typeof media.mimeType !== 'string'
    || !new RegExp(`^${family}/[a-z0-9!#$&^_.+-]+(?:\\s*;[^\\r\\n]*)?$`, 'i').test(media.mimeType))) {
    throw new RuntimeError('MEDIA_FAILED', 'Upscale reply has an invalid MIME family.', { nodeId });
  }
}
