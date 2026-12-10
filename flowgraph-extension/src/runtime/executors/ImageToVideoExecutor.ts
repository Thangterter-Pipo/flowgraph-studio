// ImageToVideoExecutor (FG-0603) — consumes the upstream image MediaRef from the
// previous node, requests real I2V generation, polls, returns video MediaRef.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMedia, asText, mergeCharacterDna } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { PollManager } from '../PollManager';
import { resolveExecutorModelKey } from './modelKeyPolicy';
import { isImageArtifact, loadImageArtifact, linkedFlowImageArtifact, linkFlowImageArtifact } from '../image/ImageArtifactStore';
import {
  applyDraftVideoOverrides,
  completeVideoGeneration,
  isVideoGenerationRetryable,
  resolveReferenceImageAssets,
} from './videoGenerationHelpers';

export interface ImageToVideoExecutorOptions {
  adapter: GoogleFlowAdapter;
  poller?: PollManager;
}

export class ImageToVideoExecutor implements NodeExecutor {
  readonly kind = 'i2v';
  private readonly adapter: GoogleFlowAdapter;
  private readonly poller: PollManager;

  constructor(options: ImageToVideoExecutorOptions) {
    this.adapter = options.adapter;
    this.poller = options.poller ?? new PollManager();
  }

  validate(context: NodeExecutionContext): ValidationResult {
    const image = asMedia(context.inputs.image);
    const rawRefs = context.inputs.references;
    const refItems = Array.isArray(rawRefs) ? rawRefs : rawRefs ? [rawRefs] : [];
    const errors: string[] = [];

    if (image && refItems.length > 0) {
      errors.push('Image-to-Video supports either Start frame OR Reference images, not both at once.');
    } else if (!image && refItems.length === 0) {
      errors.push('Image-to-Video requires a Start image or at least one Reference image from a connected node.');
    } else if (image && image.type !== 'IMAGE') {
      errors.push(`Image-to-Video requires an IMAGE input, received ${image.type}.`);
    } else if (refItems.length > 0) {
      if (refItems.length > 3) {
        errors.push('Image-to-Video supports at most 3 Reference images.');
      }
      for (const item of refItems) {
        const mediaId = item.type === 'image' && item.value && typeof item.value === 'object' && 'mediaId' in item.value
          ? (item.value as { mediaId?: unknown }).mediaId
          : undefined;
        if (typeof mediaId !== 'string' || !mediaId) {
          errors.push('Image-to-Video Reference inputs must strictly be valid IMAGE MediaRefs.');
          break;
        }
      }
    }

    const rawPrompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '');
    if (!rawPrompt.trim()) errors.push('Image-to-Video requires a prompt from a connected node or node configuration.');
    if (!context.context.activeProject.projectId) errors.push('Image-to-Video requires an active project.');
    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    context.context.throwIfAborted();
    const image = asMedia(context.inputs.image);
    const rawRefs = context.inputs.references;
    const refItems = Array.isArray(rawRefs) ? rawRefs : rawRefs ? [rawRefs] : [];

    if (image && refItems.length > 0) {
      throw new RuntimeError('INVALID_INPUT', 'Image-to-Video supports either Start frame OR Reference images, not both at once.', { nodeId: context.nodeId });
    }
    if (!image && refItems.length === 0) {
      throw new RuntimeError('INVALID_INPUT', 'Image-to-Video received no image input.', { nodeId: context.nodeId });
    }
    const isRefMode = !image && refItems.length > 0;
    if (!isRefMode && image!.type !== 'IMAGE') {
      throw new RuntimeError('INVALID_INPUT', `Image-to-Video requires an IMAGE input, received ${image!.type}.`, { nodeId: context.nodeId });
    }
    const projectId = context.context.activeProject.projectId;
    const rawPrompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '');
    const characterInput = context.inputs.characters || context.inputs.character;
    const prompt = mergeCharacterDna(rawPrompt.trim(), characterInput, isRefMode ? 'SCENE EXECUTION' : 'MOTION EXECUTION');
    const overrides = applyDraftVideoOverrides(context);
    const { isDraft } = overrides;
    // Draft may only swap in the cheap Omni key when the node itself is Omni (or
    // unset); a Veo node must never be submitted as Omni (live 2026-10-31 01:48).
    const rawUsageKey = typeof context.config.usageKey === 'string' ? context.config.usageKey : '';
    const refModeConfig = isRefMode && /^abra_i2v_/i.test(rawUsageKey)
      ? { ...context.config, usageKey: rawUsageKey.replace(/^abra_i2v_/i, 'abra_r2v_') }
      : isRefMode && /^veo_3_1_i2v_/i.test(rawUsageKey)
        ? { ...context.config, usageKey: 'veo_3_1_reference' }
        : context.config;
    const modelKey = isRefMode
      ? (refModeConfig.usageKey !== undefined || refModeConfig.model !== undefined || isDraft
        ? resolveExecutorModelKey({ isDraft, draftKey: 'abra_r2v_8s', config: refModeConfig })
        : 'veo_3_1_reference')
      : resolveExecutorModelKey({ isDraft, draftKey: 'abra_i2v_8s', config: context.config });

    // Fail before touching the Flow UI. An empty prompt used to be replaced by a
    // hard-coded placeholder inside the service worker, so the run "succeeded"
    // with a clip nobody asked for. Attribution of the finished video tile also
    // depends on knowing the prompt we submitted.
    if (!prompt.trim()) {
      throw new RuntimeError('INVALID_INPUT', 'Image-to-Video received no prompt input. Connect a Prompt node to the Prompt input.', { nodeId: context.nodeId });
    }

    let flowStartImageId = '';
    let imageRefs: Array<{ mediaId: string; imageUsageType: string }> = [];

    if (isRefMode) {
      imageRefs = await resolveReferenceImageAssets({
        rawInput: rawRefs,
        projectId,
        labelPrefix: 'Image-to-Video Reference',
        maxCount: 3,
        maxCountMessage: 'Image-to-Video supports at most 3 Reference images.',
        adapter: this.adapter,
        context,
        resolveUpscale: resolveFlowUpscaleInput,
        abortSignal,
      });
    } else {
      if (image!.projectId !== projectId) {
        throw new RuntimeError('PROJECT_ISOLATION', `Input image belongs to project ${image!.projectId}, not the active project ${projectId}.`, { nodeId: context.nodeId });
      }
      // Flow image upscales are stored in Studio IndexedDB, not in the provider
      // gallery. Convert only when this I2V node actually executes, after prompt
      // validation, to avoid unnecessary uploads/credits. The upload uses the
      // existing Google Flow DOM bridge and must return a real project-scoped ID.
      flowStartImageId = isImageArtifact(image!.mediaId)
        ? await resolveFlowUpscaleInput(this.adapter, image!.mediaId, projectId, context, abortSignal)
        : image!.mediaId;
    }

    return completeVideoGeneration({
      adapter: this.adapter,
      poller: this.poller,
      context,
      projectId,
      abortSignal,
      failedMessage: 'Video generation failed.',
      timeoutMessage: 'Polling timed out waiting for the generated video.',
      payload: isRefMode ? {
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
      } : {
        kind: 'i2v',
        projectId,
        prompt: prompt || undefined,
        modelKey,
        modelLabel: overrides.modelLabel,
        aspectRatio: overrides.aspectRatio,
        durationSeconds: overrides.durationSeconds,
        targetResolution: overrides.targetResolution,
        batchCount: overrides.batchCount,
        seed: overrides.seed,
        startImage: { mediaId: flowStartImageId },
      },
    });
  }

  retryable(error: { code: string }): boolean {
    return isVideoGenerationRetryable(error);
  }
}


const providerImageId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uploadFlights = new Map<string, Promise<string>>();

async function transcodeWebpToPng(blob: Blob, nodeId: string): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    throw new RuntimeError('INVALID_INPUT', 'WebP transcoding requires browser canvas support before Flow upload.', { nodeId });
  }
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new RuntimeError('MEDIA_FAILED', 'Canvas 2D context unavailable for WebP conversion.', { nodeId });
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((out) => {
        if (out && out.size > 0) resolve(out);
        else reject(new RuntimeError('MEDIA_FAILED', 'Could not encode WebP image as PNG.', { nodeId }));
      }, 'image/png');
    });
  } finally {
    bitmap.close();
  }
}

async function compressOversizedImageToJpeg(blob: Blob, maxBytes: number): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    for (const quality of [0.94, 0.88, 0.80]) {
      const encoded = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((out) => resolve(out && out.size > 0 ? out : null), 'image/jpeg', quality);
      });
      if (encoded && encoded.size <= maxBytes) return encoded;
    }
    return null;
  } finally {
    bitmap.close();
  }
}

export async function resolveFlowUpscaleInput(
  adapter: Pick<GoogleFlowAdapter, 'uploadImage'>,
  artifactId: string,
  projectId: string,
  context: NodeExecutionContext,
  abortSignal?: AbortSignal,
): Promise<string> {
  if (!isImageArtifact(artifactId)) throw new RuntimeError('INVALID_INPUT', 'Expected local upscale IMAGE.', { nodeId: context.nodeId });
  const key = projectId + '/' + artifactId;
  const existing = uploadFlights.get(key);
  if (existing) return existing;
  const work = (async () => {
    context.context.throwIfAborted();
    if (abortSignal?.aborted) throw new RuntimeError('CANCELLED', 'Image upload was cancelled.', { nodeId: context.nodeId });
    const linked = await linkedFlowImageArtifact(artifactId, projectId);
    if (linked) return linked;
    let blob = await loadImageArtifact(artifactId, projectId);
    if (blob.type === 'image/webp') {
      blob = await transcodeWebpToPng(blob, context.nodeId);
    }
    if (!['image/jpeg', 'image/png'].includes(blob.type)) {
      throw new RuntimeError('INVALID_INPUT', 'Google Flow only accepts PNG/JPEG from this pipeline.', { nodeId: context.nodeId });
    }
    const maxUploadBytes = 25 * 1024 * 1024;
    if (blob.size > maxUploadBytes) {
      // Lossless 4K PNGs from Image Upscale / Watermark Remove can reach 25-45 MB;
      // transparently re-encode to high-quality JPEG so downstream Flow nodes succeed.
      const compressed = await compressOversizedImageToJpeg(blob, maxUploadBytes);
      if (compressed) {
        blob = compressed;
      } else {
        throw new RuntimeError('INVALID_INPUT', 'Upscale image exceeds the 25 MB upload safety limit.', { nodeId: context.nodeId });
      }
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new RuntimeError('MEDIA_FAILED', 'Could not read upscale image.', { nodeId: context.nodeId }));
      reader.readAsDataURL(blob);
    });
    const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) throw new RuntimeError('MEDIA_FAILED', 'Upscale blob could not be encoded as PNG/JPEG.', { nodeId: context.nodeId });
    context.context.throwIfAborted();
    if (abortSignal?.aborted) throw new RuntimeError('CANCELLED', 'Image upload was cancelled.', { nodeId: context.nodeId });

    // The existing DOM upload bridge enforces Flow project ownership and
    // requires any Google image-rights dialog to be approved by the user.
    // No fallback/second submit if the provider response becomes uncertain.
    const uploaded = await adapter.uploadImage({
      projectId, imageBytesBase64: match[2], mimeType: blob.type,
      fileName: 'flowgraph-upscale-' + artifactId.slice('image-idb:'.length) + (blob.type === 'image/png' ? '.png' : '.jpg'),
      autoConfirmGeneratedImageRights: true,
    });
    if (uploaded?.projectId !== projectId || uploaded.type !== 'IMAGE' || !providerImageId.test(uploaded.mediaId || '')) {
      throw new RuntimeError('MEDIA_FAILED', 'Google Flow did not confirm an IMAGE in the active project. Video generation was not submitted.', { nodeId: context.nodeId });
    }
    // Persist even if the user cancelled immediately *after* the verified
    // upload: the next run can reuse the provider identity without duplication.
    await linkFlowImageArtifact(artifactId, projectId, uploaded.mediaId);
    context.context.throwIfAborted();
    if (abortSignal?.aborted) throw new RuntimeError('CANCELLED', 'Image upload completed, but video generation was cancelled.', { nodeId: context.nodeId });
    return uploaded.mediaId;
  })();
  uploadFlights.set(key, work);
  try { return await work; } finally { if (uploadFlights.get(key) === work) uploadFlights.delete(key); }
}
