import { describe, expect, it } from 'vitest';
import { RealGoogleFlowAdapter, type BridgeTransport } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import { makeResponse, type RequestType, type NormalizedMediaRef } from '../../src/shared/bridge';

const projectId = '11111111-2222-3333-4444-555555555555';
const refs: NormalizedMediaRef[] = [
  { mediaId: 'first', type: 'IMAGE', projectId },
  { mediaId: 'second', type: 'IMAGE', projectId },
];

describe('T2I batch collection bridge', () => {
  it('uses a distinct batch request and returns both ordered media refs', async () => {
    const calls: Array<{ type: RequestType; payload: unknown }> = [];
    const transport: BridgeTransport = { request: async <T>(type: RequestType, payload?: unknown, requestId?: string) => {
      calls.push({ type, payload });
      return makeResponse<T>(requestId ?? 'test', { images: refs } as T);
    } };
    const result = await new RealGoogleFlowAdapter(transport).generateBatch({ kind: 't2i', projectId, modelKey: 'NARWHAL', batchCount: 2 });
    expect(calls).toEqual([{ type: 'FLOWGRAPH_GENERATE_BATCH', payload: expect.objectContaining({ batchCount: 2, projectId }) }]);
    expect(result.map((ref) => ref.mediaId)).toEqual(['first', 'second']);
  });

  it('rejects an incomplete collection instead of publishing a partial x2 result', async () => {
    const transport: BridgeTransport = { request: async <T>(_type: RequestType, _payload?: unknown, requestId?: string) =>
      makeResponse<T>(requestId ?? 'test', { images: refs.slice(0, 1) } as T) };
    await expect(new RealGoogleFlowAdapter(transport).generateBatch({ kind: 't2i', projectId, modelKey: 'NARWHAL', batchCount: 2 }))
      .rejects.toMatchObject({ code: 'BATCH_PROTOCOL_ERROR', retryable: false });
  });
});
