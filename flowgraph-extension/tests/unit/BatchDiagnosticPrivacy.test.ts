import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlowBatchRpcError } from '../../src/adapters/google-flow/batch/FlowBatchProtocol';
import { recordBatchDiagnostic, toFlowBatchBridgeError } from '../../src/background/swBatchGenerate';

const originalChrome = globalThis.chrome;

afterEach(() => {
  globalThis.chrome = originalChrome;
});

describe('batch diagnostic privacy', () => {
  it('stores only allowlisted codes, never raw provider detail or error message', () => {
    const set = vi.fn(async (_items: Record<string, unknown>) => undefined);
    globalThis.chrome = { storage: { local: { set } } } as unknown as typeof chrome;
    const syntheticSecret = 'SYNTHETIC_BEARER_DO_NOT_STORE_123456';
    const error = toFlowBatchBridgeError(new FlowBatchRpcError('YhhmEf', [13, syntheticSecret]));
    expect(error.message).toBe('BATCH_RPC_ERROR: Google Flow returned an RPC error; inspect Flow before retrying.');
    expect(error.message).not.toContain(syntheticSecret);
    recordBatchDiagnostic('t2v', error);
    expect(set).toHaveBeenCalledOnce();
    const stored = set.mock.calls[0][0]['flowgraph.debug.lastBatchError'];
    expect(stored).toEqual({
      capability: 't2v', code: 'PROVIDER_ERROR', reason: 'BATCH_RPC_ERROR', at: expect.any(String),
    });
    expect(JSON.stringify(stored)).not.toContain(syntheticSecret);
  });

  it('does not persist attacker-controlled code or capability strings', () => {
    const set = vi.fn(async (_items: Record<string, unknown>) => undefined);
    globalThis.chrome = { storage: { local: { set } } } as unknown as typeof chrome;
    const secret = 'SYNTHETIC_BEARER_DO_NOT_STORE_987654';
    recordBatchDiagnostic(`t2v-${secret}`, Object.assign(new Error(secret), { code: secret, reason: secret }));
    const stored = set.mock.calls[0][0]['flowgraph.debug.lastBatchError'];
    expect(stored).toEqual({ capability: 'UNKNOWN', code: 'UNKNOWN', at: expect.any(String) });
    expect(JSON.stringify(stored)).not.toContain(secret);
  });
});
