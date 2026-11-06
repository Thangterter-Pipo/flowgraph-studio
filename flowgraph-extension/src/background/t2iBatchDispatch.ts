import type { GeneratePayload, NormalizedMediaRef } from '../shared/bridge';
import {
  endGeneration, finalizeBatchGenerateAgainstAbort, throwIfGenerationAborted, trackGenerationStart,
} from '../shared/generationAbort';
import type { FlowUiMutex } from './FlowUiLease';
import { assertT2iCollectionRequest } from './t2iCollectionAdmission';
import { toFlowBatchBridgeError } from './swBatchGenerate';

type Dependencies = {
  submit: (payload: GeneratePayload, requestId?: string) => Promise<NormalizedMediaRef[]>;
  cancel: (projectId: string, mediaId: string) => Promise<unknown>;
  providerProjectVerified?: (projectId: string, mediaIds: string[]) => Promise<boolean>;
};

function invalidInput(message: string): Error & { code: string; retryable: boolean } {
  return Object.assign(new Error(message), { code: 'INVALID_INPUT', retryable: false });
}

function invalidBatchResult(): Error & { code: string; retryable: boolean } {
  return Object.assign(new Error('T2I batch returned incomplete or mismatched project images.'), { code: 'BATCH_PROTOCOL_ERROR', retryable: false });
}

export function createT2iBatchDispatch(mutex: FlowUiMutex, deps: Dependencies) {
  return async (payload: GeneratePayload, requestId?: string): Promise<{ images: NormalizedMediaRef[] }> => {
    try { assertT2iCollectionRequest(payload); }
    catch (error) { throw invalidInput(error instanceof Error ? error.message : 'Invalid T2I batch request.'); }
    const check = () => throwIfGenerationAborted(requestId);
    const release = await mutex.acquire(check);
    trackGenerationStart(requestId, payload.projectId);
    try {
      check();
      if (!deps.providerProjectVerified) {
        throw Object.assign(new Error('T2I batch provider provenance is not verified by the current captured response shape.'), {
          code: 'BATCH_PROVENANCE_UNVERIFIED', retryable: false,
        });
      }
      let images: NormalizedMediaRef[];
      try {
        images = await deps.submit(payload, requestId);
      } catch (error) {
        const mapped = toFlowBatchBridgeError(error);
        Object.assign(mapped, { retryable: false });
        throw mapped;
      }
      if (!Array.isArray(images) || images.length !== payload.batchCount
        || new Set(images.map((image) => image?.mediaId)).size !== payload.batchCount
        || images.some((image) => !image || typeof image.mediaId !== 'string' || !image.mediaId.trim()
          || image.type !== 'IMAGE' || image.projectId !== payload.projectId)) {
        throw invalidBatchResult();
      }
      let verified = false;
      try {
        verified = await deps.providerProjectVerified(payload.projectId, images.map((image) => image.mediaId));
      } catch {
        // Tab loss and provider errors must not expose raw lookup details.
      }
      const finalized = await finalizeBatchGenerateAgainstAbort(requestId, images,
        (mediaId) => deps.cancel(payload.projectId, mediaId));
      if (!verified) {
        throw Object.assign(new Error('T2I batch media membership could not be verified against the provider project.'), {
          code: 'BATCH_PROVENANCE_UNVERIFIED', retryable: false,
        });
      }
      check();
      return { images: finalized };
    } finally {
      endGeneration(requestId);
      release();
    }
  };
}
