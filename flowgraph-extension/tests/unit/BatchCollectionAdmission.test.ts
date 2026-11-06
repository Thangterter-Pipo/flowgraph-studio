import { describe, expect, it } from 'vitest';
import { assertT2iCollectionRequest } from '../../src/background/t2iCollectionAdmission';

// 2026-11-05: T2I x2–x4 moved from the direct batch RPC (every recorded ogiZ0b
// call returned [5]) to the Flow UI composer. Admission therefore requires a
// model label the UI binder can verify, and refuses an explicit batch transport.
const base = { kind: 't2i', projectId: 'p', modelKey: 'NARWHAL', modelLabel: 'Nano Banana 2' };

describe('T2I collection admission', () => {
  it.each([2, 3, 4])('accepts exact T2I x%i payload with a project and UI model label', (batchCount) => {
    expect(() => assertT2iCollectionRequest({ ...base, batchCount })).not.toThrow();
  });

  it.each([undefined, 1, 0, -1, 1.5, Number.NaN, 5])('rejects invalid collection count %s', (batchCount) => {
    expect(() => assertT2iCollectionRequest({ ...base, batchCount }))
      .toThrow(/T2I x2–x4/);
  });

  it('rejects a different kind or missing project before provider discovery', () => {
    expect(() => assertT2iCollectionRequest({ ...base, kind: 't2v', batchCount: 2 })).toThrow();
    expect(() => assertT2iCollectionRequest({ ...base, batchCount: 2, projectId: '' })).toThrow();
  });

  it('requires a model label because the Flow UI binds and verifies the model by label', () => {
    expect(() => assertT2iCollectionRequest({ ...base, batchCount: 2, modelLabel: undefined })).toThrow(/model label/);
    expect(() => assertT2iCollectionRequest({ ...base, batchCount: 2, modelLabel: '   ' })).toThrow(/model label/);
  });

  it('accepts a Flow UI preference and refuses an explicit batch transport', () => {
    expect(() => assertT2iCollectionRequest({ ...base, batchCount: 2, transportPreference: 'FLOW_UI' })).not.toThrow();
    expect(() => assertT2iCollectionRequest({ ...base, batchCount: 2, transportPreference: 'BATCH_RPC' })).toThrow(/Flow UI/);
  });

  it('rejects a video model key or one that contradicts the label', () => {
    expect(() => assertT2iCollectionRequest({ ...base, batchCount: 2, modelKey: 'abra_t2v_8s', modelLabel: 'Veo 3.1' })).toThrow();
    expect(() => assertT2iCollectionRequest({ ...base, batchCount: 2, modelKey: 'veo_3_1_t2v_fast' })).toThrow();
    expect(() => assertT2iCollectionRequest({ ...base, batchCount: 2, modelLabel: 'Veo 3.1 - Fast' })).toThrow();
  });
});
