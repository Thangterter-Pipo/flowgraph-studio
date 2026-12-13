import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlowBatchRpcError } from '../../src/adapters/google-flow/batch/FlowBatchProtocol';
import { FlowBatchPageTransportError } from '../../src/background/FlowBatchPageTransport';
import { FlowGeneratePacer, PACE_CALM_MS, PACE_MOLASSES_MS } from '../../src/background/flowGeneratePacer';
import { toFlowBatchBridgeError } from '../../src/background/swBatchGenerate';
import { mayFallbackFromBatch } from '../../src/adapters/google-flow/FlowCapabilityRouter';
import { markGenerationAborted, resetGenerationAbortState } from '../../src/shared/generationAbort';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../src/background/FlowBatchPageTransport', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/background/FlowBatchPageTransport')>();
  return { ...original, runFlowBatchPageRpc: rpc };
});

import { createFlowBatchGenerate } from '../../src/background/swBatchGenerate';

const PROJECT = '11111111-2222-3333-4444-555555555555';
const rejected = (code: number) => {
  const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', null, null, null, [code]]]);
  return { status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` };
};

afterEach(() => {
  vi.useRealTimers();
  rpc.mockReset();
  resetGenerationAbortState();
});

describe('batch image RPC outcome', () => {
  it('reports a media ID from a response arriving after Stop without publishing success', async () => {
    const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[`https://flow-content.google/image/${id}`]])]]);
    let finish!: (value: { status: number; text: string }) => void;
    rpc.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const emitGenerateProgress = vi.fn();
    const completeGenerate = vi.fn();
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token', completeGenerate, emitGenerateProgress,
    });
    const pending = batch.generateT2iBatchVariants({ kind: 't2i', projectId: PROJECT, prompt: 'one', modelKey: 'NARWHAL', batchCount: 1 }, 'late-stop');
    while (!rpc.mock.calls.length) await new Promise((resolve) => setTimeout(resolve, 1));
    markGenerationAborted('late-stop');
    finish({ status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` });
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(emitGenerateProgress).toHaveBeenCalledWith('late-stop', id);
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it('cancels a late batch media ID exactly once after Stop', async () => {
    const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[`https://flow-content.google/image/${id}`]])]]);
    let finish!: (value: { status: number; text: string }) => void;
    rpc.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const cancelled: string[] = [];
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token', completeGenerate: vi.fn(), emitGenerateProgress: vi.fn(),
      cancelMedia: async (_project, mediaId) => { cancelled.push(mediaId); },
    });
    const pending = batch.generateT2iBatchVariants({ kind: 't2i', projectId: PROJECT, prompt: 'one', modelKey: 'NARWHAL', batchCount: 1 }, 'late-stop');
    while (!rpc.mock.calls.length) await new Promise((resolve) => setTimeout(resolve, 1));
    markGenerationAborted('late-stop');
    finish({ status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` });
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(cancelled).toEqual([id]);
  });

  it('reports an early successful variant while a sibling remains pending', async () => {
    vi.useFakeTimers();
    const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[`https://flow-content.google/image/${id}`]])]]);
    rpc.mockResolvedValueOnce({ status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` })
      .mockImplementationOnce(() => new Promise(() => undefined));
    const emitGenerateProgress = vi.fn();
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token',
      completeGenerate: vi.fn(), emitGenerateProgress,
    });
    const pending = batch.generateT2iBatchVariants({ kind: 't2i', projectId: PROJECT, prompt: 'two', modelKey: 'NARWHAL', batchCount: 2 }, 'request-1');
    void pending.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(emitGenerateProgress).toHaveBeenCalledWith('request-1', id);
  });

  it('returns both ordered image variants without publishing only the first', async () => {
    vi.useFakeTimers();
    const ids = ['aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'];
    for (const id of ids) {
      const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[`https://flow-content.google/image/${id}`]])]]);
      rpc.mockResolvedValueOnce({ status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` });
    }
    const completeGenerate = vi.fn();
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token', completeGenerate, emitGenerateProgress: vi.fn(),
    });
    const work = batch.generateT2iBatchVariants({ kind: 't2i', projectId: PROJECT, prompt: 'two', modelKey: 'NARWHAL', batchCount: 2 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await work).map((image) => image.mediaId)).toEqual(ids);
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it('rejects duplicate media IDs across successful x2 variants', async () => {
    vi.useFakeTimers();
    const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[`https://flow-content.google/image/${id}`]])]]);
    rpc.mockResolvedValue({ status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` });
    const completeGenerate = vi.fn();
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token', completeGenerate, emitGenerateProgress: vi.fn(),
    });
    const settled = batch.generateT2iBatchVariants({ kind: 't2i', projectId: PROJECT, prompt: 'two', modelKey: 'NARWHAL', batchCount: 2 })
      .then(() => 'resolved', error => error);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await settled).toMatchObject({ code: 'BATCH_PROTOCOL_ERROR', retryable: false });
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it('does not publish an arbitrary first image when an x1 response has two distinct media identities', async () => {
    const first = 'https://flow-content.google/image/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const second = 'https://flow-content.google/image/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
    const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[first, second]])]]);
    rpc.mockResolvedValue({ status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` });
    const completeGenerate = vi.fn();
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token',
      completeGenerate,
      emitGenerateProgress: vi.fn(),
    });
    await expect(batch.generateT2iViaBatch({ kind: 't2i', projectId: PROJECT, prompt: 'one image', modelKey: 'NARWHAL', batchCount: 1 }))
      .rejects.toThrow(/ambiguous|multiple/i);
    expect(completeGenerate).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });


  it('does not publish one image as an x2 success when its sibling RPC failed', async () => {
    vi.useFakeTimers();
    const imageId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const imageUrl = `https://flow-content.google/image/${imageId}`;
    const successChunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[imageUrl]])]]);
    rpc.mockResolvedValueOnce({ status: 200, text: `)]}'\n${successChunk.length}\n${successChunk}\n` })
      .mockResolvedValueOnce(rejected(8));
    const completeGenerate = vi.fn();
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token',
      completeGenerate,
      emitGenerateProgress: vi.fn(),
    });
    const settled = batch.generateT2iBatchVariants({kind:'t2i',projectId:PROJECT,prompt:'two variants',modelKey:'NARWHAL',batchCount:2})
      .then(()=>'resolved',error=>error);
    await vi.advanceTimersByTimeAsync(1_000);
    const error = await settled;
    expect(error).not.toBe('resolved');
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it('does not fall back or publish a partial x2 result when the sibling failed before POST', async () => {
    vi.useFakeTimers();
    const imageUrl = 'https://flow-content.google/image/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[imageUrl]])]]);
    rpc.mockResolvedValueOnce({status:200,text:`)]}'\n${chunk.length}\n${chunk}\n`})
      .mockRejectedValueOnce(new FlowBatchPageTransportError('NO_AT_TOKEN', 'Synthetic pre-POST refusal'));
    const completeGenerate=vi.fn();
    const batch=createFlowBatchGenerate({
      findFlowTab:async()=>({id:7,url:`https://flow.google.com/project/${PROJECT}`}) as chrome.tabs.Tab,
      recaptchaToken:async()=> 'synthetic-test-token',completeGenerate,emitGenerateProgress:vi.fn(),
    });
    const settled=batch.generateT2iBatchVariants({kind:'t2i',projectId:PROJECT,prompt:'two variants',modelKey:'NARWHAL',batchCount:2})
      .then(()=>'resolved',error=>error);
    await vi.advanceTimersByTimeAsync(1_000);
    const mapped=toFlowBatchBridgeError(await settled);
    expect(mapped.code).toBe('BATCH_PARTIAL_RESULT');
    expect(mapped.retryable).toBe(false);
    expect(mayFallbackFromBatch(mapped.code!,mapped.reason)).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it('does not fall back when one x2 variant is pre-POST but another received an RPC error', async () => {
    vi.useFakeTimers();
    rpc.mockRejectedValueOnce(new FlowBatchPageTransportError('NO_AT_TOKEN', 'Synthetic pre-POST refusal'))
      .mockResolvedValueOnce(rejected(8));
    const completeGenerate = vi.fn();
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token',
      completeGenerate,
      emitGenerateProgress: vi.fn(),
    });
    const settled = batch.generateT2iBatchVariants({kind:'t2i',projectId:PROJECT,prompt:'two variants',modelKey:'NARWHAL',batchCount:2})
      .then(()=>'resolved',error=>error);
    await vi.advanceTimersByTimeAsync(1_000);
    const error = await settled;
    const mapped = toFlowBatchBridgeError(error);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(mapped.reason).toBe('BATCH_RPC_ERROR');
    expect(mapped.retryable).toBe(false);
    expect(mayFallbackFromBatch(mapped.code!,mapped.reason)).toBe(false);
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it('never submits the same image again after an opaque [8] RPC envelope', async () => {
    vi.useFakeTimers();
    rpc.mockResolvedValue(rejected(8));
    const completeGenerate = vi.fn();
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token',
      completeGenerate,
      emitGenerateProgress: vi.fn(),
    });
    const work = batch.generateT2iViaBatch({ kind: 't2i', projectId: PROJECT, prompt: 'test image', modelKey: 'NARWHAL', batchCount: 1 });
    const settled = work.then(() => 'resolved', error => error);

    await vi.advanceTimersByTimeAsync(35_000);
    expect(await settled).toBeInstanceOf(FlowBatchRpcError);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it('paces batch variants through FlowGeneratePacer and rejects work queued before a PUBLIC_ERROR_UNUSUAL_ACTIVITY refusal', async () => {
    let clock = 10_000;
    const pacer = new FlowGeneratePacer({
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
    });
    const submitTimes: number[] = [];
    const ids = ['aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'];
    for (const id of ids) {
      const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[`https://flow-content.google/image/${id}`]])]]);
      rpc.mockImplementationOnce(async () => {
        submitTimes.push(clock);
        return { status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` };
      });
    }
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'synthetic-test-token',
      completeGenerate: vi.fn(),
      emitGenerateProgress: vi.fn(),
      pacer,
    });
    const results = await batch.generateT2iBatchVariants({
      kind: 't2i', projectId: PROJECT, prompt: 'paced batch', modelKey: 'NARWHAL', batchCount: 2,
    });
    expect(results.map((r) => r.mediaId)).toEqual(ids);
    expect(submitTimes).toHaveLength(2);
    expect(submitTimes[1] - submitTimes[0]).toBeGreaterThanOrEqual(PACE_CALM_MS);

    const unusualChunk = JSON.stringify([['wrb.fr', 'ogiZ0b', null, null, null, [7, null, [['type.googleapis.com/google.rpc.ErrorInfo', ['PUBLIC_ERROR_UNUSUAL_ACTIVITY']]]]]]);
    rpc.mockResolvedValueOnce({ status: 200, text: `)]}'\n${unusualChunk.length}\n${unusualChunk}\n` });
    clock += 10_000;
    const admittedBeforeRefusal = pacer.admissionCheck();
    await expect(batch.generateT2iBatchVariants({
      kind: 't2i', projectId: PROJECT, prompt: 'unusual refusal', modelKey: 'NARWHAL', batchCount: 1,
    })).rejects.toBeInstanceOf(FlowBatchRpcError);
    expect(() => admittedBeforeRefusal()).toThrow('LOCAL_GENERATION_HOLD');
    expect(pacer.currentGapMs()).toBe(PACE_MOLASSES_MS);
  });
});
