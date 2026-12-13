// TextToImageExecutor (FG-0602) — resolves prompt + model config, calls the real
// provider adapter, polls to terminal state, returns image MediaRef.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, RuntimeOutputs, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMediaList, asText, mediaRefFromPayload, mergeCharacterDna } from '../RuntimeValue';
import { RuntimeError, toRuntimeError } from '../RuntimeError';
import { normalizeFlowUiModelLabel } from '../../shared/sync/SyncCapabilityRegistry';
import { variantsForNode } from '../../ui/studio/flowModelRegistry';
import { createMediaJobLease, generateCancellable } from './generateCancellable';
import { raceWithSignal } from '../ExecutionContext';
import { parseOptionalSeed } from './modelKeyPolicy';
import { isImageArtifact } from '../image/ImageArtifactStore';
import { resolveFlowUpscaleInput } from './ImageToVideoExecutor';

export interface TextToImageExecutorOptions {
  adapter: GoogleFlowAdapter;
}

function unsupportedBatch(config: Record<string, unknown>): boolean {
  const raw = config.batchCount;
  if (raw === undefined || raw === null || raw === '') return false;
  const count = Number(String(raw).trim().replace(/^x/i, ''));
  return !Number.isInteger(count) || count < 1 || count > 4;
}

const BATCH_OUTPUT_MESSAGE = 'BATCH_OUTPUT_NOT_SUPPORTED: Text-to-Image x2–x4 is blocked until its multi-image output contract is verified.';

export class TextToImageExecutor implements NodeExecutor {
  readonly kind = 't2i';
  private readonly adapter: GoogleFlowAdapter;

  constructor(options: TextToImageExecutorOptions) {
    this.adapter = options.adapter;
  }

  validate(context: NodeExecutionContext): ValidationResult {
    if (unsupportedBatch(context.config)) return { valid: false, errors: [BATCH_OUTPUT_MESSAGE] };
    if (Number(String(context.config.batchCount ?? '1').replace(/^x/i, '')) > 1 && !this.adapter.generateBatch) {
      return { valid: false, errors: [BATCH_OUTPUT_MESSAGE] };
    }
    const prompt = asText(context.inputs.prompt) ?? String(context.config.promptSource === 'Custom' ? context.config.customPrompt ?? '' : '');
    if (!prompt.trim()) return { valid: false, errors: ['Text-to-Image requires a prompt input or custom prompt.'] };
    if (!context.config.model && !context.config.usageKey) return { valid: false, errors: ['Text-to-Image requires a model selection.'] };
    if (!context.context.activeProject.projectId) return { valid: false, errors: ['Text-to-Image requires an active project.'] };
    if (context.context.aborted) return { valid: false, errors: ['Run was cancelled.'] };
    return { valid: true, errors: [] };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput<RuntimeOutputs>> {
    context.context.throwIfAborted();
    if (unsupportedBatch(context.config)) {
      throw new RuntimeError('INVALID_INPUT', BATCH_OUTPUT_MESSAGE, { nodeId: context.nodeId, retryable: false });
    }
    const batchCount = Number(String(context.config.batchCount ?? '1').replace(/^x/i, ''));
    if (batchCount > 1 && !this.adapter.generateBatch) {
      throw new RuntimeError('INVALID_INPUT', BATCH_OUTPUT_MESSAGE, { nodeId: context.nodeId, retryable: false });
    }
    const rawPrompt = asText(context.inputs.prompt) ?? String(context.config.promptSource === 'Custom' ? context.config.customPrompt ?? '' : '');
    const projectId = context.context.activeProject.projectId;
    const modelKey = String(context.config.usageKey ?? context.config.model ?? 'NARWHAL');

    // Merge every connected Character DNA block deterministically. Multiple Character
    // ports must not silently drop all but the first entity.
    const characterInput = context.inputs.characters || context.inputs.character;
    const finalPrompt = mergeCharacterDna(rawPrompt.trim(), characterInput, 'SCENE EXECUTION');

    const references = asMediaList(context.inputs.references);
    for (const reference of references) {
      if (reference.type !== 'IMAGE') {
        throw new RuntimeError('INVALID_INPUT', `Text-to-Image reference ${reference.mediaId} must be an IMAGE.`, { nodeId: context.nodeId });
      }
      if (reference.projectId !== projectId) {
        throw new RuntimeError('PROJECT_ISOLATION', `Text-to-Image reference ${reference.mediaId} belongs to project ${reference.projectId}, not ${projectId}.`, { nodeId: context.nodeId });
      }
    }

    if (!finalPrompt.trim()) {
      throw new RuntimeError('INVALID_INPUT', 'Text-to-Image received no prompt input. Connect a Prompt node to the Prompt input.', { nodeId: context.nodeId });
    }

    const seenRawIds = new Set<string>();
    const seenResolvedIds = new Set<string>();
    const resolvedReferenceIds: string[] = [];
    for (const reference of references) {
      const rawId = reference.mediaId.trim();
      if (seenRawIds.has(rawId)) continue;
      seenRawIds.add(rawId);
      const resolvedId = isImageArtifact(rawId)
        ? (() => {
            if (!this.adapter.uploadImage) {
              throw new RuntimeError('INVALID_INPUT', 'Adapter does not support uploading local upscale image artifacts to Google Flow.', { nodeId: context.nodeId, retryable: false });
            }
            return resolveFlowUpscaleInput(this.adapter, rawId, projectId, context, abortSignal);
          })()
        : Promise.resolve(rawId);
      const mediaId = await resolvedId;
      const dedupeKey = mediaId.toLowerCase();
      if (seenResolvedIds.has(dedupeKey)) continue;
      seenResolvedIds.add(dedupeKey);
      resolvedReferenceIds.push(mediaId);
    }

    const stringConfig = Object.fromEntries(Object.entries(context.config).map(([k, v]) => [k, String(v ?? '')]));
    const fallbackModelLabel = !context.config.model
      ? (variantsForNode('t2i', stringConfig).find((v) => v.usageKey === modelKey)?.familyName
        ?? (/narwhal_pro/i.test(modelKey) ? 'Nano Banana Pro' : /imagen/i.test(modelKey) ? 'Imagen 4' : /narwhal|gem_pix/i.test(modelKey) ? 'Nano Banana 2' : undefined))
      : undefined;
    const rawModelLabel = context.config.model ? String(context.config.model) : fallbackModelLabel;

    const payload = {
      kind: 't2i' as const,
      projectId,
      prompt: finalPrompt || undefined,
      modelKey,
      modelLabel: rawModelLabel ? normalizeFlowUiModelLabel(rawModelLabel) : undefined,
      aspectRatio: String(context.config.aspectRatio ?? '16:9 (Landscape)'),
      imageRefs: resolvedReferenceIds.map((mediaId) => ({ mediaId, imageUsageType: 'IMAGE_USAGE_TYPE_ASSET' })),
      targetResolution: undefined,
      batchCount,
      seed: parseOptionalSeed(context.config.seed),
    };
    if (batchCount > 1) {
      const signal = abortSignal ?? context.context.abortSignal;
      const work = this.adapter.generateBatch!(payload, { abortSignal: signal });
      let refs;
      try {
        refs = await raceWithSignal(work, signal);
      } catch (error) {
        void work.catch(() => undefined);
        if (error instanceof RuntimeError) throw error;
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'CANCELLED') {
          throw new RuntimeError('CANCELLED', 'Image batch was cancelled.', { nodeId: context.nodeId, retryable: false });
        }
        throw new RuntimeError('PROVIDER_ERROR', 'Image batch could not be verified. Inspect Flow before retrying.', { nodeId: context.nodeId, retryable: false });
      }
      context.context.throwIfAborted();
      if (!Array.isArray(refs)) {
        throw new RuntimeError('MEDIA_FAILED', 'Image batch did not return complete unique project images.', { nodeId: context.nodeId, retryable: false });
      }
      const ids = refs.map((ref) => ref?.mediaId);
      if (refs.length !== batchCount || new Set(ids).size !== batchCount || refs.some((ref) =>
        !ref?.mediaId || ref.projectId !== projectId || ref.type !== 'IMAGE')) {
        throw new RuntimeError('MEDIA_FAILED', 'Image batch did not return complete unique project images.', { nodeId: context.nodeId, retryable: false });
      }
      return { outputs: { images: refs.map(mediaRefFromPayload) } };
    }

    const lease = createMediaJobLease(context.context);
    let ref;
    let cancelled = false;
    try {
      ref = await generateCancellable(this.adapter, payload, context.context, abortSignal, lease.track);
      context.context.throwIfAborted();
    } catch (error) {
      const runtimeError = error instanceof RuntimeError ? error : toRuntimeError(error, context.nodeId);
      cancelled = runtimeError.code === 'CANCELLED';
      throw runtimeError;
    } finally {
      if (cancelled) lease.freeze();
      else lease.close();
    }

    // Text-to-Image is synchronous in the verified Flow API (image arrives in the
    // same 200 response), so no polling is required for V1. The previewUrl was
    // already resolved by the worker from the response fifeUrl.
    const previewUrl = ref.previewUrl || '';
    const media = mediaRefFromPayload({ ...ref, previewUrl });
    return {
      outputs: { image: media },
      result: {
        type: 'image',
        mediaId: ref.mediaId,
        projectId: ref.projectId,
        previewUrl,
        mimeType: 'image/jpeg',
      },
    };
  }

  retryable(error: { code: string }): boolean {
    // A timed-out request may already have generated a paid image in Google Flow.
    // Never resubmit without exact provider reconciliation.
    return error.code === 'AUTH_EXPIRED' || error.code === 'CAPTCHA_REQUIRED';
  }
}
