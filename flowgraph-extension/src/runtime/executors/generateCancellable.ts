// Shared cancellable generate — abort the local wait immediately, and track a
// real provider mediaId as soon as the adapter reports one. Never treat a graph
// nodeId as a mediaId.
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import type { GeneratePayload, NormalizedMediaRef } from '../../shared/bridge';
import { type ExecutionContext, raceWithSignal } from '../ExecutionContext';

export async function generateCancellable(
  adapter: GoogleFlowAdapter,
  payload: GeneratePayload,
  context: ExecutionContext,
  abortSignal?: AbortSignal,
  trackMediaId?: (mediaId: string) => void,
): Promise<NormalizedMediaRef> {
  const signal = abortSignal ?? context.abortSignal;
  const generatePromise = adapter.generate({
    ...payload,
    transportPreference: payload.transportPreference ?? context.transportPreference,
    flowUiPipeline: payload.flowUiPipeline ?? context.flowUiPipeline,
  }, {
    abortSignal: signal,
    onMediaId: (mediaId) => {
      if (mediaId) {
        if (trackMediaId) trackMediaId(mediaId);
        else context.trackMediaJob(mediaId);
      }
    },
  });
  try {
    const ref = await raceWithSignal(generatePromise, signal);
    context.throwIfAborted();
    return ref;
  } catch (error) {
    void generatePromise.catch(() => undefined);
    throw error;
  }
}
