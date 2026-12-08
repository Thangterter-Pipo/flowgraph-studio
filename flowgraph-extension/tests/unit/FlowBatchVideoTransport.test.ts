import { afterEach, describe, expect, it, vi } from 'vitest';
import { FLOW_BATCH_RPC } from '../../src/adapters/google-flow/batch/FlowBatchProtocol';
import {
  getGenerationMediaIds,
  markGenerationAborted,
  resetGenerationAbortState,
  trackGenerationMedia,
  trackGenerationStart,
} from '../../src/shared/generationAbort';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../src/background/FlowBatchPageTransport', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/background/FlowBatchPageTransport')>();
  return { ...original, runFlowBatchPageRpc: rpc };
});

import { createFlowBatchGenerate } from '../../src/background/swBatchGenerate';

const PROJECT = '11111111-2222-3333-4444-555555555555';
const START_IMG = '22222222-3333-4444-8555-666666666666';
const END_IMG = '33333333-4444-4555-8666-777777777777';
const REF_IMG = '44444444-5555-4666-8777-888888888888';
const MEDIA_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const OPERATION_ID = 'ffffffff-1111-4222-8333-444444444444';

function envelope(rpcId: string, payload: unknown): { status: number; text: string } {
  const chunk = JSON.stringify([['wrb.fr', rpcId, JSON.stringify(payload)]]);
  return { status: 200, text: `)]}'\n${chunk.length}\n${chunk}\n` };
}

function operationSubmitEnvelope(rpcId: string, opId = OPERATION_ID) {
  return envelope(rpcId, [null, 50, [[opId, PROJECT, 'scene', null, null, null]]]);
}

afterEach(() => {
  vi.useRealTimers();
  rpc.mockReset();
  resetGenerationAbortState();
});

describe('FlowBatchVideoTransport abort & poller teardown (Finding #2)', () => {
  it.each([
    {
      name: 'generateI2vViaBatch',
      invoke: (batch: ReturnType<typeof createFlowBatchGenerate>, reqId: string) =>
        batch.generateI2vViaBatch({
          kind: 'i2v',
          projectId: PROJECT,
          prompt: 'ocean waves',
          modelKey: 'abra_i2v_8s',
          startImage: { mediaId: START_IMG },
        }, reqId),
    },
    {
      name: 'generateInterpolationViaBatch',
      invoke: (batch: ReturnType<typeof createFlowBatchGenerate>, reqId: string) =>
        batch.generateInterpolationViaBatch({
          kind: 'interpolation',
          projectId: PROJECT,
          prompt: 'morphing clouds',
          modelKey: 'abra_i2v_8s',
          startImage: { mediaId: START_IMG },
          endImage: { mediaId: END_IMG },
        }, reqId),
    },
    {
      name: 'generateReferenceVideoViaBatch',
      invoke: (batch: ReturnType<typeof createFlowBatchGenerate>, reqId: string) =>
        batch.generateReferenceVideoViaBatch({
          kind: 'reference',
          projectId: PROJECT,
          prompt: 'character walking',
          modelKey: 'abra_r2v_8s',
          imageRefs: [{ mediaId: REF_IMG }],
        }, reqId),
    },
  ])('$name checks throwIfGenerationAborted after batchCaptchaToken BEFORE sending RPC POST', async ({ invoke }) => {
    const reqId = 'abort-during-captcha';
    trackGenerationStart(reqId, PROJECT);
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 9, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => {
        markGenerationAborted(reqId);
        return 'captcha-token';
      },
      completeGenerate: vi.fn(),
      emitGenerateProgress: vi.fn(),
    });

    await expect(invoke(batch, reqId)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('generateT2vViaBatch parses and records submitted mediaId/workflowId before throwing CANCELLED when aborted during POST', async () => {
    const reqId = 't2v-abort-during-post';
    trackGenerationStart(reqId, PROJECT);
    let resolveRpc!: (val: { status: number; text: string }) => void;
    rpc.mockImplementationOnce(() => new Promise((r) => { resolveRpc = r; }));

    const cancelledMedia: string[] = [];
    const completeGenerate = vi.fn();
    const emitGenerateProgress = vi.fn((rId?: string, mId?: string) => {
      trackGenerationMedia(rId, mId);
    });
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 9, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'captcha-token',
      completeGenerate,
      emitGenerateProgress,
      cancelMedia: async (_proj, mId) => { cancelledMedia.push(mId); },
    });

    const pending = batch.generateT2vViaBatch({
      kind: 't2v',
      projectId: PROJECT,
      prompt: 'red fox in snow',
      modelKey: 'abra_t2v_8s',
    }, reqId);

    while (!rpc.mock.calls.length) await new Promise((r) => setTimeout(r, 1));
    markGenerationAborted(reqId);
    resolveRpc(envelope(FLOW_BATCH_RPC.GENERATE_VIDEO_TEXT, [null, null, null, [[MEDIA_ID, PROJECT, 'wf-77', 'PENDING']]]));

    await expect(pending).rejects.toMatchObject({
      code: 'CANCELLED',
      mediaId: MEDIA_ID,
      operationId: 'wf-77',
    });
    expect(emitGenerateProgress).toHaveBeenCalledWith(reqId, MEDIA_ID);
    expect(getGenerationMediaIds(reqId)).toEqual([MEDIA_ID]);
    expect(cancelledMedia).toEqual([MEDIA_ID]);
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'generateI2vViaBatch',
      rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO,
      invoke: (batch: ReturnType<typeof createFlowBatchGenerate>, reqId: string) =>
        batch.generateI2vViaBatch({
          kind: 'i2v',
          projectId: PROJECT,
          prompt: 'ocean waves',
          modelKey: 'abra_i2v_8s',
          startImage: { mediaId: START_IMG },
        }, reqId),
    },
    {
      name: 'generateInterpolationViaBatch',
      rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_FIRST_LAST,
      invoke: (batch: ReturnType<typeof createFlowBatchGenerate>, reqId: string) =>
        batch.generateInterpolationViaBatch({
          kind: 'interpolation',
          projectId: PROJECT,
          prompt: 'morphing clouds',
          modelKey: 'abra_i2v_8s',
          startImage: { mediaId: START_IMG },
          endImage: { mediaId: END_IMG },
        }, reqId),
    },
    {
      name: 'generateReferenceVideoViaBatch',
      rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_REFERENCES,
      invoke: (batch: ReturnType<typeof createFlowBatchGenerate>, reqId: string) =>
        batch.generateReferenceVideoViaBatch({
          kind: 'reference',
          projectId: PROJECT,
          prompt: 'character walking',
          modelKey: 'abra_r2v_8s',
          imageRefs: [{ mediaId: REF_IMG }],
        }, reqId),
    },
  ])('$name parses and records operationId before throwing CANCELLED when aborted during POST', async ({ rpcId, invoke }) => {
    const reqId = `op-abort-${rpcId}`;
    trackGenerationStart(reqId, PROJECT);
    let resolveRpc!: (val: { status: number; text: string }) => void;
    rpc.mockImplementationOnce(() => new Promise((r) => { resolveRpc = r; }));

    const recordedOps: Array<{ requestId?: string; projectId: string; operationId: string }> = [];
    const completeGenerate = vi.fn();
    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 9, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'captcha-token',
      completeGenerate,
      emitGenerateProgress: vi.fn(),
      recordBatchOperation: (requestId, projectId, operationId) => {
        recordedOps.push({ requestId, projectId, operationId });
      },
    });

    const pending = invoke(batch, reqId);
    while (!rpc.mock.calls.length) await new Promise((r) => setTimeout(r, 1));
    markGenerationAborted(reqId);
    resolveRpc(operationSubmitEnvelope(rpcId, OPERATION_ID));

    await expect(pending).rejects.toMatchObject({
      code: 'CANCELLED',
      operationId: OPERATION_ID,
    });
    expect(recordedOps).toEqual([{ requestId: reqId, projectId: PROJECT, operationId: OPERATION_ID }]);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(completeGenerate).not.toHaveBeenCalled();
  });

  it('stops an active batch operation poller immediately via stopBatchPolling and marks stopped mediaId CANCELED', async () => {
    const reqId = 'active-poller-stop';
    trackGenerationStart(reqId, PROJECT);
    rpc
      .mockResolvedValueOnce(operationSubmitEnvelope(FLOW_BATCH_RPC.GENERATE_VIDEO, OPERATION_ID))
      .mockResolvedValue(envelope(FLOW_BATCH_RPC.OPERATION, [null, 50, [[OPERATION_ID, PROJECT, 'scene', null, null, null]]]));

    const batch = createFlowBatchGenerate({
      findFlowTab: async () => ({ id: 9, url: `https://flow.google.com/project/${PROJECT}` }) as chrome.tabs.Tab,
      recaptchaToken: async () => 'captcha-token',
      completeGenerate: vi.fn(),
      emitGenerateProgress: vi.fn(),
    });

    const pending = batch.generateI2vViaBatch({
      kind: 'i2v',
      projectId: PROJECT,
      prompt: 'ocean waves',
      modelKey: 'abra_i2v_8s',
      startImage: { mediaId: START_IMG },
    }, reqId);

    while (rpc.mock.calls.length < 2) await new Promise((r) => setTimeout(r, 5));
    const stopped = batch.stopBatchPolling({ requestId: reqId, mediaId: MEDIA_ID });
    expect(stopped).toBe(1);
    await expect(pending).rejects.toMatchObject({
      code: 'CANCELLED',
      operationId: OPERATION_ID,
    });

    const callsAfterStop = rpc.mock.calls.length;
    const status = await batch.pollFlowBatchMediaStatus({ projectId: PROJECT, mediaId: MEDIA_ID, mediaType: 'VIDEO' });
    expect(status).toEqual({ status: 'CANCELED' });
    expect(rpc.mock.calls.length).toBe(callsAfterStop);
  });
});
