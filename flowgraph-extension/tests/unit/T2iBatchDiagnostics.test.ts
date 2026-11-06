// Per-variant sanitized diagnostics for T2I x2–x4 batch (2026-11-05). The live
// x2 one-shot failed with PROVIDER_ERROR and left no record of which variant
// failed, at which stage, or whether a sibling already produced an image.
import { afterEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../src/background/FlowBatchPageTransport', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/background/FlowBatchPageTransport')>();
  return { ...original, runFlowBatchPageRpc: rpc };
});

import {
  createFlowBatchGenerate, recordT2iBatchDiagnostic, sanitizeT2iBatchDiagnostic, type T2iBatchDiagnostic,
} from '../../src/background/swBatchGenerate';
import { resetGenerationAbortState } from '../../src/shared/generationAbort';

const PROJECT = '11111111-2222-3333-4444-555555555555';
const ID_A = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ID_B = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const PROMPT = 'PRIVATE PROMPT TEXT';
const TOKEN = 'synthetic-test-token';
const ok = (id: string) => {
  const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', JSON.stringify([[`https://flow-content.google/image/${id}?sig=SECRET`]])]]);
  return { status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` };
};
const rejected = (detail: unknown) => {
  const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', null, null, null, detail]]);
  return { status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` };
};

function setup(recaptchaToken: () => Promise<string> = async () => TOKEN) {
  const records: T2iBatchDiagnostic[] = [];
  const batch = createFlowBatchGenerate({
    findFlowTab: async () => ({ id: 7, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
    recaptchaToken, completeGenerate: vi.fn(), emitGenerateProgress: vi.fn(),
    recordT2iBatchDiagnostic: (record) => { records.push(record); },
  });
  return { batch, records };
}

async function settle(work: Promise<unknown>) {
  const settled = work.then((value) => value, (error) => error);
  await vi.advanceTimersByTimeAsync(2_000);
  return settled;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  rpc.mockReset();
  resetGenerationAbortState();
});

describe('T2I batch per-variant diagnostics', () => {
  it('records the surviving sibling media ID and the failing variant stage/code on a partial RPC refusal', async () => {
    vi.useFakeTimers();
    rpc.mockResolvedValueOnce(ok(ID_A)).mockResolvedValueOnce(rejected([8, 'PROVIDER DETAIL SECRET']));
    const { batch, records } = setup();
    const error = await settle(batch.generateT2iBatchVariants({ kind: 't2i', projectId: PROJECT, prompt: PROMPT, modelKey: 'NARWHAL', batchCount: 2 }, 'req-1'));
    expect(error).toBeInstanceOf(Error);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      capability: 't2i', batchCount: 2, outcome: 'FAILED', returnedMediaIds: [ID_A],
      variants: [
        { index: 0, stage: 'returned', ok: true, mediaId: ID_A, code: null },
        { index: 1, stage: 'response', ok: false, mediaId: null, code: 'PROVIDER_ERROR', reason: 'BATCH_RPC_ERROR', rpcPrimaryCode: 8 },
      ],
    });
    const serialized = JSON.stringify(records[0]);
    for (const secret of [PROMPT, TOKEN, 'flow-content.google', 'SECRET', 'PROVIDER DETAIL']) expect(serialized).not.toContain(secret);
  });

  it('records a pre-POST captcha failure without an RPC call for that variant', async () => {
    vi.useFakeTimers();
    let calls = 0;
    rpc.mockResolvedValueOnce(ok(ID_A));
    const { batch, records } = setup(async () => {
      calls += 1;
      if (calls === 2) throw Object.assign(new Error(`captcha said ${TOKEN}`), { code: 'CAPTCHA_REQUIRED', retryable: true });
      return TOKEN;
    });
    await settle(batch.generateT2iBatchVariants({ kind: 't2i', projectId: PROJECT, prompt: PROMPT, modelKey: 'NARWHAL', batchCount: 2 }, 'req-2'));
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(records[0].variants[1]).toMatchObject({ index: 1, stage: 'captcha', ok: false, code: 'BATCH_RPC_UNAVAILABLE', mediaId: null, rpcPrimaryCode: null });
    expect(JSON.stringify(records[0])).not.toContain(TOKEN);
  });

  it('records a complete ordered success', async () => {
    vi.useFakeTimers();
    rpc.mockResolvedValueOnce(ok(ID_A)).mockResolvedValueOnce(ok(ID_B));
    const { batch, records } = setup();
    const result = await settle(batch.generateT2iBatchVariants({ kind: 't2i', projectId: PROJECT, prompt: PROMPT, modelKey: 'NARWHAL', batchCount: 2 }, 'req-3'));
    expect((result as Array<{ mediaId: string }>).map((image) => image.mediaId)).toEqual([ID_A, ID_B]);
    expect(records[0]).toMatchObject({ outcome: 'SUCCEEDED', returnedMediaIds: [ID_A, ID_B] });
    expect(records[0].variants.every((variant) => variant.ok && variant.stage === 'returned')).toBe(true);
  });

  it('keeps allowlisted Flow UI fields and strips anything else', () => {
    const sanitized = sanitizeT2iBatchDiagnostic({
      capability: 't2i', batchCount: 2, outcome: 'FAILED', at: '2026-11-05T00:00:00.000Z',
      transport: 'FLOW_UI', uiStage: 'attribution', rpcCount: 2, matchedCount: 1,
      code: 'BATCH_PARTIAL_RESULT', reason: 'BATCH_RPC_ERROR', rpcErrorCodes: [5, 2.5, 'x'],
      returnedMediaIds: [ID_A], variants: [],
      requestShapes: [{ itemCount: 1, innerSlotTypes: ['null', 'array', PROMPT],
        items: [{ slotTypes: ['null', 'string'], aspect: 3, model: PROMPT, surface: 22, hasReferences: false, captchaSlotTypes: ['string', 'number'] }] }],
    } as unknown as T2iBatchDiagnostic);
    expect(sanitized).toMatchObject({ transport: 'FLOW_UI', uiStage: 'attribution', rpcCount: 2, matchedCount: 1,
      code: 'BATCH_PARTIAL_RESULT', reason: 'BATCH_RPC_ERROR', rpcErrorCodes: [5] });
    expect(sanitized.requestShapes?.[0]).toMatchObject({ itemCount: 1, innerSlotTypes: ['null', 'array', 'unknown'] });
    expect(sanitized.requestShapes?.[0].items[0]).toMatchObject({ aspect: 3, model: null, surface: 22 });
    expect(JSON.stringify(sanitized)).not.toContain(PROMPT);
  });

  it('defaults transport to BATCH_RPC and omits Flow UI fields for batch records', () => {
    const sanitized = sanitizeT2iBatchDiagnostic({
      capability: 't2i', batchCount: 2, outcome: 'SUCCEEDED', at: 'x', returnedMediaIds: [], variants: [],
    } as T2iBatchDiagnostic);
    expect(sanitized.transport).toBe('BATCH_RPC');
    expect(sanitized).not.toHaveProperty('uiStage');
  });

  it('drops non-allowlisted codes and non-UUID media IDs when persisting', async () => {
    const set = vi.fn(async () => undefined);
    vi.stubGlobal('chrome', { storage: { local: { set } } });
    recordT2iBatchDiagnostic({
      capability: 't2i', batchCount: 2, outcome: 'FAILED', at: '2026-11-05T00:00:00.000Z',
      returnedMediaIds: [ID_A, 'https://flow-content.google/image/x'],
      variants: [
        { index: 0, stage: 'returned', ok: true, mediaId: ID_A, code: null, reason: null, rpcPrimaryCode: null },
        { index: 1, stage: 'response', ok: false, mediaId: 'not a uuid', code: 'raw provider message', reason: 'lower case', rpcPrimaryCode: 8.5 },
      ],
    } as T2iBatchDiagnostic);
    const stored = (set.mock.calls[0] as unknown as [Record<string, T2iBatchDiagnostic>])[0]['flowgraph.debug.lastT2iBatch'];
    expect(stored.returnedMediaIds).toEqual([ID_A]);
    expect(stored.variants[1]).toMatchObject({ mediaId: null, code: 'UNKNOWN', reason: null, rpcPrimaryCode: null });
  });
});
