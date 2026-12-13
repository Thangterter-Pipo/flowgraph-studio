import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BATCH_REFUSED_KEY,
  BATCH_REFUSED_TTL_MS,
  clearBatchRefused,
  isBatchRefusal,
  isBatchRefused,
  markBatchRefused,
  resolveRunTransport,
} from '../../src/ui/studio/batchTransportFallback';
import { mayFallbackFromBatch } from '../../src/adapters/google-flow/FlowCapabilityRouter';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    has: (k: string) => data.has(k),
  };
}

const NOW = 1_800_000_000_000;

describe('batch refusal detection', () => {
  it('only treats explicit batch failures as batch refusals', () => {
    expect(isBatchRefusal({ code: 'PROVIDER_ERROR', reason: 'BATCH_RPC_ERROR' })).toBe(true);
    expect(isBatchRefusal({ code: 'PROVIDER_ERROR', reason: 'PUBLIC_ERROR_UNUSUAL_ACTIVITY' })).toBe(false);
    expect(isBatchRefusal({ code: 'PROVIDER_ERROR', message: 'Flow said PUBLIC_ERROR_UNUSUAL_ACTIVITY' })).toBe(false);
    expect(isBatchRefusal({ code: 'MEDIA_FAILED', message: 'FLOW_GENERATION_FAILED[SESSION]: PUBLIC_ERROR_UNUSUAL_ACTIVITY' })).toBe(false);
    expect(isBatchRefusal({ code: 'PROVIDER_ERROR', message: 'BATCH_RPC_ERROR: Google Flow returned an RPC error' })).toBe(true);
    expect(isBatchRefusal({ code: 'AUTH_EXPIRED', message: 'BATCH_RPC_ERROR' })).toBe(false);
  });

  it('ignores unrelated failures', () => {
    expect(isBatchRefusal(undefined)).toBe(false);
    expect(isBatchRefusal({ code: 'AUTH_EXPIRED' })).toBe(false);
    expect(isBatchRefusal({ code: 'PROVIDER_ERROR', reason: 'NO_AT_TOKEN' })).toBe(false);
    expect(isBatchRefusal({ code: 'CAPTCHA_REQUIRED', message: 'reCAPTCHA' })).toBe(false);
  });

  it('keeps the per-node no-resubmit rule intact', () => {
    expect(mayFallbackFromBatch('PROVIDER_ERROR', 'BATCH_RPC_ERROR')).toBe(false);
  });
});

describe('sticky refusal flag', () => {
  it('routes the next Run through Flow UI after a refusal', () => {
    const storage = memoryStorage();
    expect(resolveRunTransport(undefined, storage, NOW)).toEqual({ transport: undefined, stickyFlowUi: false });
    markBatchRefused(storage, NOW);
    expect(resolveRunTransport(undefined, storage, NOW + 1000)).toEqual({ transport: 'FLOW_UI', stickyFlowUi: true });
  });

  it('lets an explicit transport choice win over the flag', () => {
    const storage = memoryStorage();
    markBatchRefused(storage, NOW);
    expect(resolveRunTransport('BATCH_RPC', storage, NOW)).toEqual({ transport: 'BATCH_RPC', stickyFlowUi: false });
    expect(resolveRunTransport('FLOW_UI', storage, NOW)).toEqual({ transport: 'FLOW_UI', stickyFlowUi: false });
  });

  it('expires after the TTL and clears the stored key', () => {
    const storage = memoryStorage();
    markBatchRefused(storage, NOW);
    expect(isBatchRefused(storage, NOW + BATCH_REFUSED_TTL_MS - 1)).toBe(true);
    expect(isBatchRefused(storage, NOW + BATCH_REFUSED_TTL_MS)).toBe(false);
    expect(storage.has(BATCH_REFUSED_KEY)).toBe(false);
  });

  it('drops malformed or future-dated records', () => {
    for (const raw of ['not json', '{}', '{"at":"x"}', JSON.stringify({ at: NOW + 60_000 })]) {
      const storage = memoryStorage({ [BATCH_REFUSED_KEY]: raw });
      expect(isBatchRefused(storage, NOW)).toBe(false);
      expect(storage.has(BATCH_REFUSED_KEY)).toBe(false);
    }
  });

  it('survives storage that throws', () => {
    const broken = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('denied'); },
    };
    expect(() => markBatchRefused(broken, NOW)).not.toThrow();
    expect(() => clearBatchRefused(broken)).not.toThrow();
    expect(resolveRunTransport(undefined, broken, NOW)).toEqual({ transport: undefined, stickyFlowUi: false });
  });
});

describe('run execution wiring', () => {
  const source = readFileSync(resolve(__dirname, '../../src/ui/studio/runWorkflowExecution.ts'), 'utf8');

  it('resolves the transport before running and passes it to the runtime', () => {
    expect(source).toMatch(/resolveRunTransport\(\s*forceTransport\s*,\s*localStorage\s*\)/);
    expect(source).toMatch(/transportPreference:\s*transport\s*,/);
    expect(source).not.toMatch(/transportPreference:\s*forceTransport/);
  });

  it('records refusals from node errors and from a thrown run error', () => {
    expect(source).toMatch(/lastForwardedNodeError = event\.error;\s*noteBatchRefusal\(event\.error\);/);
    expect(source).toMatch(/noteBatchRefusal\(runtimeError\);/);
  });
});
