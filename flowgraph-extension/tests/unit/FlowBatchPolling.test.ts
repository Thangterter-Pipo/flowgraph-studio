import { describe, expect, it } from 'vitest';
import {
  FLOW_BATCH_RPC,
  FlowBatchRpcError,
} from '../../src/adapters/google-flow/batch/FlowBatchProtocol';
import {
  FlowBatchVideoPoller,
  type FlowBatchRpcExecutor,
} from '../../src/adapters/google-flow/batch/FlowBatchPolling';

const PROJECT = '11111111-2222-3333-4444-555555555555';
const OPERATION = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const MEDIA = '12345678-1234-1234-1234-1234567890ab';
const IMAGE_URL = `https://flow-content.google/image/${MEDIA}?sig=poster`;
const VIDEO_URL = `https://flow-content.google/video/${MEDIA}?sig=video`;

function envelope(rpcId: string, payload: unknown): string {
  const chunk = JSON.stringify([['wrb.fr', rpcId, JSON.stringify(payload)]]);
  return `)]}'\n${chunk.length}\n${chunk}\n`;
}

function errorEnvelope(rpcId: string, detail: unknown): string {
  const chunk = JSON.stringify([['wrb.fr', rpcId, null, null, null, detail]]);
  return `)]}'\n${chunk.length}\n${chunk}\n`;
}

// Captured runtime ids from docs/AS29S_VIDEO_RPC_INVESTIGATION_2026-10-26.md.
const VIDEO_WORKFLOW_ID = '035082f4-64e5-4571-8e1f-41d09442681f';
const VIDEO_ASSET_ID = 'ccf32050-adcc-4054-8aa2-1f65e090062e';
const ASSET_VIDEO_URL = `https://flow-content.google/video/${VIDEO_ASSET_ID}?sig=video`;
const ASSET_IMAGE_URL = `https://flow-content.google/image/${VIDEO_ASSET_ID}?sig=poster`;

// Zzl0ze listing record: workflow id at [0], asset id at [3][4].
function listingRecord(workflowId: string, assetId: string): unknown {
  return [
    workflowId,
    null,
    null,
    ['Red fox walking in snow', [1793035492], null, null, assetId, '2EC55EF6-0000-0000-0000-000000000000', [1793035497]],
    PROJECT,
  ];
}

function operationPayload(status?: string, complaint?: string): unknown {
  const detail = complaint
    ? [null, null, null, null, null, null, null, null, [4, [null, complaint]]]
    : null;
  return [null, 50, [[OPERATION, PROJECT, 'scene', status ?? null, null, detail]]];
}

type FakeResponse = string | ((fReq: string, options?: { match?: string }) => string);

class FakeExecutor implements FlowBatchRpcExecutor {
  readonly calls: Array<{ rpcId: string; fReq: string; match?: string }> = [];
  readonly responses = new Map<string, FakeResponse>();

  async run(rpcId: string, fReq: string, options?: { match?: string }): Promise<string> {
    this.calls.push({ rpcId, fReq, match: options?.match });
    const response = this.responses.get(rpcId);
    if (typeof response === 'function') return response(fReq, options);
    if (typeof response === 'string') return response;
    throw new Error(`No fake response for ${rpcId}`);
  }
}

describe('FlowBatchVideoPoller', () => {
  it('reports success only after the media record contains a real video URL', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(FLOW_BATCH_RPC.OPERATION, envelope(
      FLOW_BATCH_RPC.OPERATION,
      operationPayload('CAE'),
    ));
    executor.responses.set(
      FLOW_BATCH_RPC.PROJECT_MEDIA,
      `["${OPERATION}",null,null,["title",1,2,null,null,"${MEDIA}"]]`,
    );
    executor.responses.set(
      FLOW_BATCH_RPC.MEDIA,
      envelope(FLOW_BATCH_RPC.MEDIA, [IMAGE_URL, VIDEO_URL]),
    );

    const poller = new FlowBatchVideoPoller(executor);
    const result = await poller.pollOperation(OPERATION, PROJECT);

    expect(result).toMatchObject({
      status: 'SUCCESSFUL',
      operationId: OPERATION,
      projectId: PROJECT,
      mediaId: MEDIA,
      url: VIDEO_URL,
      posterUrl: IMAGE_URL,
    });
  });

  it('keeps a poster-only media record pending', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(FLOW_BATCH_RPC.OPERATION, envelope(
      FLOW_BATCH_RPC.OPERATION,
      operationPayload('CAE'),
    ));
    executor.responses.set(
      FLOW_BATCH_RPC.PROJECT_MEDIA,
      `["${OPERATION}",null,null,["title",1,2,null,null,"${MEDIA}"]]`,
    );
    executor.responses.set(
      FLOW_BATCH_RPC.MEDIA,
      envelope(FLOW_BATCH_RPC.MEDIA, [IMAGE_URL]),
    );

    const poller = new FlowBatchVideoPoller(executor);
    poller.rememberOperation(OPERATION, PROJECT);
    const result = await poller.pollOperation(OPERATION, PROJECT);
    expect(result.status).toBe('PENDING');
    expect(result.mediaId).toBe(MEDIA);
    expect(result.posterUrl).toBe(IMAGE_URL);
    expect(result.url).toBeUndefined();
  });

  it('resolves image media records directly with status SUCCESSFUL and media type preserved', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(
      FLOW_BATCH_RPC.MEDIA,
      envelope(FLOW_BATCH_RPC.MEDIA, [IMAGE_URL]),
    );
    const poller = new FlowBatchVideoPoller(executor);
    const result = await poller.pollMedia(MEDIA, PROJECT, 'IMAGE');
    expect(result.status).toBe('SUCCESSFUL');
    expect(result.mediaType).toBe('IMAGE');
    expect(result.url).toBe(IMAGE_URL);
  });

  it('carries a survivable operation complaint instead of failing the job', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(FLOW_BATCH_RPC.OPERATION, envelope(
      FLOW_BATCH_RPC.OPERATION,
      operationPayload(undefined, 'Media not found.'),
    ));
    executor.responses.set(FLOW_BATCH_RPC.PROJECT_MEDIA, 'no matching operation');

    const result = await new FlowBatchVideoPoller(executor).pollOperation(OPERATION, PROJECT);
    expect(result.status).toBe('PENDING');
    expect(result.complaint).toContain('Media not found.');
  });

  it('consults the expensive project listing every third quiet poll', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(FLOW_BATCH_RPC.OPERATION, envelope(
      FLOW_BATCH_RPC.OPERATION,
      operationPayload(),
    ));
    executor.responses.set(
      FLOW_BATCH_RPC.PROJECT_MEDIA,
      `["${OPERATION}",null,null,["title",1,2,null,null,"${MEDIA}"]]`,
    );
    executor.responses.set(
      FLOW_BATCH_RPC.MEDIA,
      envelope(FLOW_BATCH_RPC.MEDIA, [VIDEO_URL]),
    );

    const poller = new FlowBatchVideoPoller(executor);
    expect((await poller.pollOperation(OPERATION, PROJECT)).status).toBe('PENDING');
    expect((await poller.pollOperation(OPERATION, PROJECT)).status).toBe('PENDING');
    expect(executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.PROJECT_MEDIA)).toHaveLength(0);

    expect((await poller.pollOperation(OPERATION, PROJECT)).status).toBe('SUCCESSFUL');
    const listingCalls = executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.PROJECT_MEDIA);
    expect(listingCalls).toHaveLength(1);
    expect(listingCalls[0].match).toBe(OPERATION);
  });

  it('caches operation -> mediaId and skips operation/listing on later rounds', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(FLOW_BATCH_RPC.OPERATION, envelope(
      FLOW_BATCH_RPC.OPERATION,
      operationPayload('CAE'),
    ));
    executor.responses.set(
      FLOW_BATCH_RPC.PROJECT_MEDIA,
      `["${OPERATION}",null,null,["title",1,2,null,null,"${MEDIA}"]]`,
    );
    executor.responses.set(
      FLOW_BATCH_RPC.MEDIA,
      envelope(FLOW_BATCH_RPC.MEDIA, [IMAGE_URL]),
    );

    const poller = new FlowBatchVideoPoller(executor);
    await poller.pollOperation(OPERATION, PROJECT);
    executor.calls.length = 0;

    await poller.pollOperation(OPERATION, PROJECT);
    expect(executor.calls.map((call) => call.rpcId)).toEqual([FLOW_BATCH_RPC.MEDIA]);
  });

  it('supports direct media-id polling for workflow-backed text video', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(
      FLOW_BATCH_RPC.MEDIA,
      envelope(FLOW_BATCH_RPC.MEDIA, [VIDEO_URL]),
    );

    const result = await new FlowBatchVideoPoller(executor).pollMedia(MEDIA, PROJECT);
    expect(result).toMatchObject({
      status: 'SUCCESSFUL',
      projectId: PROJECT,
      mediaId: MEDIA,
      url: VIDEO_URL,
    });
  });

  it('resolves a video via the Zzl0ze listing when direct as29s returns [5]', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(FLOW_BATCH_RPC.MEDIA, (fReq) => {
      if (fReq.includes(VIDEO_ASSET_ID)) {
        return envelope(FLOW_BATCH_RPC.MEDIA, [ASSET_IMAGE_URL, ASSET_VIDEO_URL]);
      }
      // Direct read of the workflow media id → [5] NOT_FOUND.
      return errorEnvelope(FLOW_BATCH_RPC.MEDIA, [5]);
    });
    executor.responses.set(
      FLOW_BATCH_RPC.PROJECT_MEDIA,
      envelope(FLOW_BATCH_RPC.PROJECT_MEDIA, listingRecord(VIDEO_WORKFLOW_ID, VIDEO_ASSET_ID)),
    );

    const result = await new FlowBatchVideoPoller(executor).pollMedia(VIDEO_WORKFLOW_ID, PROJECT);
    expect(result).toMatchObject({
      status: 'SUCCESSFUL',
      projectId: PROJECT,
      mediaId: VIDEO_WORKFLOW_ID,
      url: ASSET_VIDEO_URL,
      posterUrl: ASSET_IMAGE_URL,
    });

    const listingCalls = executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.PROJECT_MEDIA);
    const mediaCalls = executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.MEDIA);
    expect(listingCalls).toHaveLength(1);
    expect(mediaCalls).toHaveLength(2);
    expect(mediaCalls[0].fReq).toContain(VIDEO_WORKFLOW_ID);
    expect(mediaCalls[1].fReq).toContain(VIDEO_ASSET_ID);
  });

  it('keeps the image-style direct read on the fast path with no Zzl0ze round-trip', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(
      FLOW_BATCH_RPC.MEDIA,
      envelope(FLOW_BATCH_RPC.MEDIA, [IMAGE_URL, VIDEO_URL]),
    );

    const result = await new FlowBatchVideoPoller(executor).pollMedia(MEDIA, PROJECT);
    expect(result).toMatchObject({
      status: 'SUCCESSFUL',
      projectId: PROJECT,
      mediaId: MEDIA,
      url: VIDEO_URL,
    });
    expect(executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.PROJECT_MEDIA)).toHaveLength(0);
    expect(executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.MEDIA)).toHaveLength(1);
  });

  it('re-throws the original [5] error when no projectId is available (fail-closed)', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(FLOW_BATCH_RPC.MEDIA, errorEnvelope(FLOW_BATCH_RPC.MEDIA, [5]));

    await expect(new FlowBatchVideoPoller(executor).pollMedia(VIDEO_WORKFLOW_ID)).rejects.toBeInstanceOf(
      FlowBatchRpcError,
    );
    expect(executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.PROJECT_MEDIA)).toHaveLength(0);
  });

  it('re-throws the original [5] error when the listing has no matching record (fail-closed)', async () => {
    const executor = new FakeExecutor();
    executor.responses.set(FLOW_BATCH_RPC.MEDIA, errorEnvelope(FLOW_BATCH_RPC.MEDIA, [5]));
    executor.responses.set(
      FLOW_BATCH_RPC.PROJECT_MEDIA,
      envelope(FLOW_BATCH_RPC.PROJECT_MEDIA, listingRecord('other-workflow-id', VIDEO_ASSET_ID)),
    );

    await expect(
      new FlowBatchVideoPoller(executor).pollMedia(VIDEO_WORKFLOW_ID, PROJECT),
    ).rejects.toBeInstanceOf(FlowBatchRpcError);
    expect(executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.MEDIA)).toHaveLength(1);
  });

  it('keeps a poster-only direct read pending without a Zzl0ze round-trip', async () => {
    // Poster-only is the normal still-rendering state: the fallback fires only
    // on the as29s [5] throw, so a poster-only direct read must NOT consult the
    // expensive project listing and must never fabricate a URL.
    const executor = new FakeExecutor();
    executor.responses.set(FLOW_BATCH_RPC.MEDIA, envelope(FLOW_BATCH_RPC.MEDIA, [IMAGE_URL]));
    executor.responses.set(
      FLOW_BATCH_RPC.PROJECT_MEDIA,
      envelope(FLOW_BATCH_RPC.PROJECT_MEDIA, listingRecord(VIDEO_WORKFLOW_ID, VIDEO_ASSET_ID)),
    );

    const result = await new FlowBatchVideoPoller(executor).pollMedia(VIDEO_WORKFLOW_ID, PROJECT);
    expect(result.status).toBe('PENDING');
    expect(result.url).toBeUndefined();
    expect(result.posterUrl).toBe(IMAGE_URL);
    expect(executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.PROJECT_MEDIA)).toHaveLength(0);
    expect(executor.calls.filter((call) => call.rpcId === FLOW_BATCH_RPC.MEDIA)).toHaveLength(1);
  });
});
