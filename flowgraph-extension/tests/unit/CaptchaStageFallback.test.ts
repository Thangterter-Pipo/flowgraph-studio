// A reCAPTCHA failure happens before any batch request is built, so it must be
// reported as pre-POST (BATCH_RPC_UNAVAILABLE) and may fall back to Flow UI.
// Live 2026-11-06: a 20s captcha timeout was labelled BATCH_OUTCOME_UNKNOWN and
// blocked the safe same-run fallback.
import { afterEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../src/background/FlowBatchPageTransport', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/background/FlowBatchPageTransport')>();
  return { ...original, runFlowBatchPageRpc: rpc };
});

import { createFlowBatchGenerate, toCaptchaStageError, toFlowBatchBridgeError } from '../../src/background/swBatchGenerate';
import { mayFallbackFromBatch } from '../../src/adapters/google-flow/FlowCapabilityRouter';
import { BridgeTimeoutError } from '../../src/shared/bridge';
import { resetGenerationAbortState } from '../../src/shared/generationAbort';

const PROJECT = '11111111-2222-3333-4444-555555555555';
const coded = (code: string) => Object.assign(new Error(`synthetic ${code}`), { code, retryable: true });
const rejected = (code: number) => {
  const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', null, null, null, [code]]]);
  return { status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` };
};

function setup(recaptchaToken: () => Promise<string>) {
  const completeGenerate = vi.fn();
  const batch = createFlowBatchGenerate({
    findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
    recaptchaToken, completeGenerate, emitGenerateProgress: vi.fn(),
  });
  return { batch, completeGenerate };
}

const fallbackAllowed = (error: unknown) => {
  const mapped = toFlowBatchBridgeError(error);
  return mayFallbackFromBatch(String(mapped.code), mapped.reason);
};

afterEach(() => {
  vi.useRealTimers();
  rpc.mockReset();
  resetGenerationAbortState();
});

describe('captcha-stage error classification', () => {
  it('maps a captcha timeout to a fallback-eligible pre-POST error', () => {
    const mapped = toCaptchaStageError(new BridgeTimeoutError(20_000)) as { code: string; message: string };
    expect(mapped.code).toBe('BATCH_RPC_UNAVAILABLE');
    expect(mapped.message).toMatch(/timed out before submit/);
    expect(fallbackAllowed(mapped)).toBe(true);
  });

  it('maps CAPTCHA_REQUIRED and uncoded script failures the same way', () => {
    for (const error of [coded('CAPTCHA_REQUIRED'), new Error('Frame with ID 0 was removed.')]) {
      const mapped = toCaptchaStageError(error) as { code: string };
      expect(mapped.code).toBe('BATCH_RPC_UNAVAILABLE');
      expect(fallbackAllowed(mapped)).toBe(true);
    }
  });

  it('leaves other coded errors untouched', () => {
    for (const code of ['NO_FLOW_TAB', 'CANCELLED', 'AUTH_EXPIRED']) {
      const error = coded(code);
      expect(toCaptchaStageError(error)).toBe(error);
    }
  });

  it('never carries the original captcha message into the new error', () => {
    const mapped = toCaptchaStageError(coded('CAPTCHA_REQUIRED')) as Error;
    expect(mapped.message).not.toContain('synthetic');
  });
});

describe('batch generation with a failing captcha', () => {
  it('rejects an x1 image as BATCH_RPC_UNAVAILABLE without any RPC', async () => {
    const { batch, completeGenerate } = setup(async () => { throw new BridgeTimeoutError(20_000); });
    const error = await batch.generateT2iViaBatch({ kind: 't2i', projectId: PROJECT, prompt: 'cup', modelKey: 'NARWHAL', batchCount: 1 })
      .then(() => 'resolved', (e) => e);
    expect(error).toMatchObject({ code: 'BATCH_RPC_UNAVAILABLE' });
    expect(fallbackAllowed(error)).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it('rejects an Omni T2V the same way', async () => {
    const { batch } = setup(async () => { throw coded('CAPTCHA_REQUIRED'); });
    const error = await batch.generateT2vViaBatch({ kind: 't2v', projectId: PROJECT, prompt: 'boat', modelKey: 'abra_t2v_8s', batchCount: 1 })
      .then(() => 'resolved', (e) => e);
    expect(error).toMatchObject({ code: 'BATCH_RPC_UNAVAILABLE' });
    expect(fallbackAllowed(error)).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('still blocks fallback when the captcha succeeded and the RPC was refused', async () => {
    vi.useFakeTimers();
    rpc.mockResolvedValue(rejected(5));
    const { batch } = setup(async () => 'synthetic-token');
    const settled = batch.generateT2iViaBatch({ kind: 't2i', projectId: PROJECT, prompt: 'cup', modelKey: 'NARWHAL', batchCount: 1 })
      .then(() => 'resolved', (e) => e);
    await vi.advanceTimersByTimeAsync(1_000);
    const error = await settled;
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(toFlowBatchBridgeError(error).reason).toBe('BATCH_RPC_ERROR');
    expect(fallbackAllowed(error)).toBe(false);
  });

  it('does not fall back for x2 when one variant posted and the other failed at captcha', async () => {
    vi.useFakeTimers();
    const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[`https://flow-content.google/image/${id}`]])]]);
    rpc.mockResolvedValueOnce({ status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` });
    let calls = 0;
    const { batch } = setup(async () => {
      calls += 1;
      if (calls === 2) throw new BridgeTimeoutError(20_000);
      return 'synthetic-token';
    });
    const settled = batch.generateT2iBatchVariants({ kind: 't2i', projectId: PROJECT, prompt: 'two', modelKey: 'NARWHAL', batchCount: 2 })
      .then(() => 'resolved', (e) => e);
    await vi.advanceTimersByTimeAsync(2_000);
    const error = await settled;
    expect(error).toMatchObject({ code: 'BATCH_PARTIAL_RESULT' });
    expect(fallbackAllowed(error)).toBe(false);
  });
});
