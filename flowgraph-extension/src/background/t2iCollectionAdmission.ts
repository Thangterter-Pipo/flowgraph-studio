import { modelFamilyOfKey, modelFamilyOfLabel, modelKeyContradictsLabel } from '../runtime/executors/modelKeyPolicy';

export interface T2iCollectionRequest {
  kind?: string;
  batchCount?: number;
  projectId?: string;
  modelKey?: string;
  modelLabel?: string;
  transportPreference?: 'BATCH_RPC' | 'FLOW_UI';
}

/**
 * Admission for Text-to-Image x2–x4. Since 2026-11-05 collections run through the
 * Flow UI composer (the direct ogiZ0b batch RPC returned [5] on every recorded
 * attempt), so the model must carry a label the UI binder can select and verify.
 */
export function assertT2iCollectionRequest(payload: T2iCollectionRequest): asserts payload is T2iCollectionRequest & { kind: 't2i'; batchCount: 2 | 3 | 4; projectId: string; modelLabel: string } {
  const count = payload.batchCount;
  if (payload.kind !== 't2i' || !payload.projectId || typeof count !== 'number' || !Number.isInteger(count) || count < 2 || count > 4) {
    throw new Error('T2I x2–x4 collection requires kind=t2i, a projectId, and an integer batchCount from 2 to 4.');
  }
  if (payload.transportPreference === 'BATCH_RPC') {
    throw new Error('T2I x2–x4 collection runs only through the Flow UI composer; the batch RPC route is refused.');
  }
  const label = String(payload.modelLabel ?? '').trim();
  if (!label) {
    throw new Error('T2I x2–x4 collection requires a model label so the Flow UI can bind and verify the model.');
  }
  const videoFamily = (family: string) => family === 'omni' || family === 'veo';
  if (videoFamily(modelFamilyOfKey(payload.modelKey)) || videoFamily(modelFamilyOfLabel(label))
    || modelKeyContradictsLabel(payload.modelKey, label)) {
    throw new Error('T2I x2–x4 collection requires a consistent image model key and label.');
  }
}
