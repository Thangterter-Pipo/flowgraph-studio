// swBatchGenerate.ts — Flow BATCH_RPC generate + poll helpers.
// Extracted from service-worker.ts. DO NOT import service-worker.ts from here.
import {
  timeoutable,
  type GeneratePayload,
  type MediaStatusData,
  type MediaStatusPayload,
  type NormalizedMediaRef,
} from '../shared/bridge';
import { bridgeError, projectIdFromUrl } from './swHelpers';
import { MEDIA_WAIT_VIDEO_MS } from '../shared/timeouts';
import { throwIfGenerationAborted, waitWhileNotAborted } from '../shared/generationAbort';
import {
  FLOW_BATCH_CAPTCHA_ACTION,
  FLOW_BATCH_CAPTCHA_SLOT,
  FLOW_BATCH_RPC,
  FlowBatchProtocolError,
  FlowBatchRpcError,
  buildFlowFirstFrameVideoRequest,
  buildFlowFirstLastVideoRequest,
  buildFlowImageRequest,
  buildFlowReferenceVideoRequest,
  buildFlowTextVideoRequest,
  firstFlowBatchPayload,
  readFlowGeneratedImages,
  resolveFlowFirstLastModelKey,
  readFlowOperation,
  readFlowTextVideoSubmit,
  type FlowBatchGeneratedImage,
} from '../adapters/google-flow/batch/FlowBatchProtocol';
import { FlowBatchVideoPoller } from '../adapters/google-flow/batch/FlowBatchPolling';
import { mayFallbackFromBatch } from '../adapters/google-flow/FlowCapabilityRouter';
import {
  FlowBatchPageTransportError,
  runFlowBatchPageRpc,
} from './FlowBatchPageTransport';

export interface SwBatchGenerateDeps {
  findFlowTab: (expectedProjectId?: string) => Promise<chrome.tabs.Tab | null>;
  recaptchaToken: (projectId: string, action?: string) => Promise<string>;
  completeGenerate: (
    requestId: string | undefined,
    result: NormalizedMediaRef,
    projectId: string,
  ) => Promise<NormalizedMediaRef>;
  emitGenerateProgress: (requestId: string | undefined, mediaId: string | undefined) => void;
}

const FLOW_BATCH_IMAGE_SUBMIT_OFFSETS_MS = [0, 500, 1_500, 2_500] as const;
const FLOW_BATCH_IMAGE_TRANSIENT_RETRY_DELAY_MS = 34_000;

export function recordBatchDiagnostic(capability: string, error: Error & { code?: string }): void {
  try {
    void chrome.storage.local.set({
      'flowgraph.debug.lastBatchError': {
        capability,
        code: String(error.code ?? 'UNKNOWN'),
        message: error.message,
        at: new Date().toISOString(),
      },
    });
  } catch {
    // Best-effort sanitized diagnostic only.
  }
}

export function toFlowBatchBridgeError(error: unknown): Error & { code?: string; retryable?: boolean; reason?: string } {
  if (error instanceof FlowBatchPageTransportError) {
    return bridgeError(error.code, error.message, true);
  }
  if (error instanceof FlowBatchProtocolError) {
    return bridgeError('BATCH_PROTOCOL_ERROR', error.message, true);
  }
  if (error instanceof FlowBatchRpcError) {
    const detailStr = JSON.stringify(error.detail);
    if (detailStr.includes('PUBLIC_ERROR_UNUSUAL_ACTIVITY')) {
      const err = bridgeError(
        'PROVIDER_ERROR',
        'Google Flow từ chối yêu cầu do phát hiện hoạt động bất thường (PUBLIC_ERROR_UNUSUAL_ACTIVITY). Hãy chuyển sang tùy chọn "Chạy qua Giao diện Flow (Flow UI)" ở nút Chạy.',
        false,
      ) as Error & { code?: string; retryable?: boolean; reason?: string };
      err.reason = 'PUBLIC_ERROR_UNUSUAL_ACTIVITY';
      return err;
    }
    // Opaque batchexecute refusals like "ogiZ0b failed: [5]" happen before the
    // provider accepts work. Studio already maps them to the Flow UI recovery
    // action — allow the same automatic fallback instead of failing closed.
    if (detailStr === '[5]' || /\b[a-zA-Z0-9]{6}\s+failed:\s*\[\d+\]/.test(error.message)) {
      const err = bridgeError('PROVIDER_ERROR', error.message, false) as Error & {
        code?: string;
        retryable?: boolean;
        reason?: string;
      };
      err.reason = 'BATCH_RPC_REJECTED';
      return err;
    }
    const transient = detailStr === '[8]';
    const err = bridgeError('PROVIDER_ERROR', error.message, transient) as Error & {
      code?: string;
      retryable?: boolean;
      reason?: string;
    };
    err.reason = 'BATCH_RPC_ERROR';
    return err;
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return error as Error & { code?: string; retryable?: boolean; reason?: string };
  }
  return bridgeError(
    'BATCH_RPC_UNAVAILABLE',
    error instanceof Error ? error.message : String(error),
    true,
  );
}

function isTransientFlowBatchImageError(error: unknown): boolean {
  return error instanceof FlowBatchRpcError && JSON.stringify(error.detail) === '[8]';
}

async function waitForBatchOffset(ms: number, requestId?: string): Promise<void> {
  if (ms <= 0) return;
  if (requestId) {
    await waitWhileNotAborted(ms, requestId);
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function assertSingleBatchVideoSettingsSupported(payload: GeneratePayload, label: string): void {
  const count = Math.max(1, Math.floor(payload.batchCount ?? 1));
  if (count > 1) {
    throw bridgeError(
      'BATCH_RPC_UNAVAILABLE',
      `${label} batch transport currently preserves x1 only; requested x${count} must use the verified Flow UI path.`,
      true,
    );
  }
  if (payload.seed !== undefined) {
    throw bridgeError(
      'BATCH_RPC_UNAVAILABLE',
      `${label} batch capture does not prove a seed slot; explicit seed must use the verified Flow UI path.`,
      true,
    );
  }
  const resolution = String(payload.targetResolution ?? '').trim().toLowerCase();
  if (resolution && resolution !== '720p') {
    throw bridgeError(
      'BATCH_RPC_UNAVAILABLE',
      `${label} batch transport is enabled only for captured 720p/default payloads; requested ${payload.targetResolution} must use the verified Flow UI path.`,
      true,
    );
  }
}

export function createFlowBatchGenerate(deps: SwBatchGenerateDeps) {
  const flowBatchPollers = new Map<number, FlowBatchVideoPoller>();

  function flowBatchPollerForTab(tabId: number): FlowBatchVideoPoller {
    const existing = flowBatchPollers.get(tabId);
    if (existing) return existing;
    const created = new FlowBatchVideoPoller({
      run: async (rpcId, fReq, options) => (
        await runFlowBatchPageRpc({
          tabId,
          rpcId,
          fReq,
          match: options?.match,
        })
      ).text,
    });
    flowBatchPollers.set(tabId, created);
    return created;
  }

  async function submitFlowBatchImageVariant(
    tabId: number,
    payload: GeneratePayload,
    variantIndex: number,
    launchOffsetMs: number,
    requestId?: string,
  ): Promise<FlowBatchGeneratedImage> {
    await waitForBatchOffset(launchOffsetMs, requestId);
    throwIfGenerationAborted(requestId);

    const captchaToken = await deps.recaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.IMAGE);
    throwIfGenerationAborted(requestId);

    const seed = payload.seed !== undefined ? payload.seed + variantIndex * 9_973 : undefined;
    const fReq = buildFlowImageRequest({
      prompt: payload.prompt ?? '',
      projectId: payload.projectId,
      model: payload.modelKey,
      aspect: payload.aspectRatio ?? '16:9',
      seed,
      referenceMediaIds: (payload.imageRefs ?? []).map((reference) => reference.mediaId),
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    const result = await timeoutable(
      runFlowBatchPageRpc({
        tabId,
        rpcId: FLOW_BATCH_RPC.GENERATE_IMAGE,
        fReq,
      }),
      120_000,
    );
    throwIfGenerationAborted(requestId);

    const providerPayload = firstFlowBatchPayload(result.text, FLOW_BATCH_RPC.GENERATE_IMAGE);
    const generated = readFlowGeneratedImages(providerPayload);
    if (!generated.length) {
      throw new FlowBatchProtocolError('Image generation returned no flow-content.google image URL.');
    }
    return generated[0];
  }

  async function waitForFlowBatchOperationMedia(
    tabId: number,
    operationId: string,
    projectId: string,
    requestId?: string,
  ): Promise<{ mediaId: string; previewUrl?: string }> {
    const poller = flowBatchPollerForTab(tabId);
    poller.rememberOperation(operationId, projectId);
    const deadline = Date.now() + MEDIA_WAIT_VIDEO_MS;
    let complaint = '';

    while (Date.now() <= deadline) {
      throwIfGenerationAborted(requestId);
      const result = await poller.pollOperation(operationId, projectId);
      complaint = result.complaint ?? complaint;
      if (result.mediaId) {
        deps.emitGenerateProgress(requestId, result.mediaId);
        return {
          mediaId: result.mediaId,
          previewUrl: result.url,
        };
      }
      await waitForBatchOffset(3_000, requestId);
    }

    throw bridgeError(
      'TIMEOUT',
      `Flow batch operation ${operationId} did not expose a media id before the video deadline${complaint ? `: ${complaint}` : '.'}`,
      true,
    );
  }

  async function completeOperationBackedBatchVideo(
    tabId: number,
    payload: GeneratePayload,
    rpcId: string,
    responseText: string,
    requestId?: string,
  ): Promise<NormalizedMediaRef> {
    const operation = readFlowOperation(firstFlowBatchPayload(responseText, rpcId));
    const media = await waitForFlowBatchOperationMedia(
      tabId,
      operation.operationId,
      operation.projectId ?? payload.projectId,
      requestId,
    );
    return deps.completeGenerate(requestId, {
      mediaId: media.mediaId,
      type: 'VIDEO',
      projectId: operation.projectId ?? payload.projectId,
      workflowId: operation.operationId,
      previewUrl: media.previewUrl,
    }, payload.projectId);
  }

  async function generateT2iViaBatch(
    payload: GeneratePayload,
    requestId?: string,
  ): Promise<NormalizedMediaRef> {
    const prompt = (payload.prompt ?? '').trim();
    if (!prompt) throw bridgeError('INVALID_INPUT', 'Text-to-Image requires a non-empty prompt.', false);

    const tab = await deps.findFlowTab(payload.projectId);
    if (!tab?.id) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
    const liveProjectId = projectIdFromUrl(tab.url ?? '');
    if (!liveProjectId || liveProjectId !== payload.projectId) {
      throw bridgeError(
        'PROJECT_MISMATCH',
        `Active Google Flow tab project (${liveProjectId || 'none'}) does not match request projectId (${payload.projectId}).`,
        false,
      );
    }

    const count = Math.min(4, Math.max(1, Math.floor(payload.batchCount ?? 1)));
    const indices = Array.from({ length: count }, (_unused, index) => index);
    const firstWave = await Promise.allSettled(
      indices.map((index) => submitFlowBatchImageVariant(
        tab.id!,
        payload,
        index,
        FLOW_BATCH_IMAGE_SUBMIT_OFFSETS_MS[index] ?? 0,
        requestId,
      )),
    );

    const results = [...firstWave];
    const retryIndices = results
      .map((result, index) => ({ result, index }))
      .filter(({ result }) => result.status === 'rejected' && isTransientFlowBatchImageError(result.reason))
      .map(({ index }) => index);

    if (retryIndices.length) {
      await waitForBatchOffset(FLOW_BATCH_IMAGE_TRANSIENT_RETRY_DELAY_MS, requestId);
      const retried = await Promise.allSettled(
        retryIndices.map((index, position) => submitFlowBatchImageVariant(
          tab.id!,
          payload,
          index,
          FLOW_BATCH_IMAGE_SUBMIT_OFFSETS_MS[position] ?? 0,
          requestId,
        )),
      );
      retryIndices.forEach((index, position) => {
        results[index] = retried[position];
      });
    }

    const primary = results.find(
      (result): result is PromiseFulfilledResult<FlowBatchGeneratedImage> => result.status === 'fulfilled',
    );
    if (!primary) {
      const failure = results.find(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      throw failure?.reason ?? new FlowBatchProtocolError('All image variants failed.');
    }

    return deps.completeGenerate(requestId, {
      mediaId: primary.value.mediaId,
      type: 'IMAGE',
      projectId: payload.projectId,
      previewUrl: primary.value.url,
      mimeType: 'image/jpeg',
    }, payload.projectId);
  }

  async function generateT2vViaBatch(
    payload: GeneratePayload,
    requestId?: string,
  ): Promise<NormalizedMediaRef> {
    const prompt = (payload.prompt ?? '').trim();
    if (!prompt) throw bridgeError('INVALID_INPUT', 'Text-to-Video requires a non-empty prompt.', false);
    assertSingleBatchVideoSettingsSupported(payload, 'Omni Text-to-Video');

    const tab = await deps.findFlowTab(payload.projectId);
    if (!tab?.id) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
    const liveProjectId = projectIdFromUrl(tab.url ?? '');
    if (!liveProjectId || liveProjectId !== payload.projectId) {
      throw bridgeError(
        'PROJECT_MISMATCH',
        `Active Google Flow tab project (${liveProjectId || 'none'}) does not match request projectId (${payload.projectId}).`,
        false,
      );
    }

    throwIfGenerationAborted(requestId);
    const captchaToken = await deps.recaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
    throwIfGenerationAborted(requestId);

    const fReq = buildFlowTextVideoRequest({
      prompt,
      projectId: payload.projectId,
      model: payload.modelKey,
      aspect: payload.aspectRatio ?? '16:9',
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    const result = await timeoutable(
      runFlowBatchPageRpc({
        tabId: tab.id,
        rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_TEXT,
        fReq,
      }),
      120_000,
    );
    throwIfGenerationAborted(requestId);

    const submitted = readFlowTextVideoSubmit(
      firstFlowBatchPayload(result.text, FLOW_BATCH_RPC.GENERATE_VIDEO_TEXT),
    );
    deps.emitGenerateProgress(requestId, submitted.mediaId);

    return deps.completeGenerate(requestId, {
      mediaId: submitted.mediaId,
      type: 'VIDEO',
      projectId: submitted.projectId ?? payload.projectId,
      workflowId: submitted.workflowId,
    }, payload.projectId);
  }

  async function generateI2vViaBatch(
    payload: GeneratePayload,
    requestId?: string,
  ): Promise<NormalizedMediaRef> {
    const prompt = (payload.prompt ?? '').trim();
    if (!prompt) throw bridgeError('INVALID_INPUT', 'Image-to-Video requires a non-empty prompt.', false);
    if (!payload.startImage?.mediaId) {
      throw bridgeError('INVALID_INPUT', 'Image-to-Video batch transport requires a start image mediaId.', false);
    }
    assertSingleBatchVideoSettingsSupported(payload, 'Omni Image-to-Video');

    const tab = await deps.findFlowTab(payload.projectId);
    if (!tab?.id) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
    const liveProjectId = projectIdFromUrl(tab.url ?? '');
    if (liveProjectId !== payload.projectId) {
      throw bridgeError(
        'PROJECT_MISMATCH',
        `Active Google Flow tab project (${liveProjectId || 'none'}) does not match request projectId (${payload.projectId}).`,
        false,
      );
    }

    throwIfGenerationAborted(requestId);
    const captchaToken = await deps.recaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
    const fReq = buildFlowFirstFrameVideoRequest({
      prompt,
      projectId: payload.projectId,
      sourceMediaId: payload.startImage.mediaId,
      model: payload.modelKey,
      aspect: payload.aspectRatio ?? '16:9',
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    const result = await timeoutable(
      runFlowBatchPageRpc({
        tabId: tab.id,
        rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO,
        fReq,
      }),
      120_000,
    );
    throwIfGenerationAborted(requestId);
    return completeOperationBackedBatchVideo(
      tab.id,
      payload,
      FLOW_BATCH_RPC.GENERATE_VIDEO,
      result.text,
      requestId,
    );
  }

  async function generateInterpolationViaBatch(
    payload: GeneratePayload,
    requestId?: string,
  ): Promise<NormalizedMediaRef> {
    const prompt = (payload.prompt ?? '').trim();
    if (!prompt) throw bridgeError('INVALID_INPUT', 'First+Last video requires a non-empty prompt.', false);
    if (!payload.startImage?.mediaId || !payload.endImage?.mediaId) {
      throw bridgeError('INVALID_INPUT', 'First+Last batch transport requires both start and end image mediaIds.', false);
    }
    assertSingleBatchVideoSettingsSupported(payload, 'Omni First+Last');

    const tab = await deps.findFlowTab(payload.projectId);
    if (!tab?.id) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
    const liveProjectId = projectIdFromUrl(tab.url ?? '');
    if (liveProjectId !== payload.projectId) {
      throw bridgeError(
        'PROJECT_MISMATCH',
        `Active Google Flow tab project (${liveProjectId || 'none'}) does not match request projectId (${payload.projectId}).`,
        false,
      );
    }

    throwIfGenerationAborted(requestId);
    const captchaToken = await deps.recaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
    const fReq = buildFlowFirstLastVideoRequest({
      prompt,
      projectId: payload.projectId,
      startMediaId: payload.startImage.mediaId,
      endMediaId: payload.endImage.mediaId,
      model: resolveFlowFirstLastModelKey(payload.modelKey),
      aspect: payload.aspectRatio ?? '16:9',
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    const result = await timeoutable(
      runFlowBatchPageRpc({
        tabId: tab.id,
        rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_FIRST_LAST,
        fReq,
      }),
      120_000,
    );
    throwIfGenerationAborted(requestId);
    return completeOperationBackedBatchVideo(
      tab.id,
      payload,
      FLOW_BATCH_RPC.GENERATE_VIDEO_FIRST_LAST,
      result.text,
      requestId,
    );
  }

  async function generateReferenceVideoViaBatch(
    payload: GeneratePayload,
    requestId?: string,
  ): Promise<NormalizedMediaRef> {
    const prompt = (payload.prompt ?? '').trim();
    const referenceMediaIds = (payload.imageRefs ?? []).map((reference) => reference.mediaId).filter(Boolean);
    if (!prompt) throw bridgeError('INVALID_INPUT', 'Reference Video requires a non-empty prompt.', false);
    if (!referenceMediaIds.length) {
      throw bridgeError('INVALID_INPUT', 'Reference Video batch transport requires at least one reference mediaId.', false);
    }
    assertSingleBatchVideoSettingsSupported(payload, 'Omni Reference Video');

    const tab = await deps.findFlowTab(payload.projectId);
    if (!tab?.id) throw bridgeError('NO_FLOW_TAB', 'No Google Flow tab is open.', false);
    const liveProjectId = projectIdFromUrl(tab.url ?? '');
    if (liveProjectId !== payload.projectId) {
      throw bridgeError(
        'PROJECT_MISMATCH',
        `Active Google Flow tab project (${liveProjectId || 'none'}) does not match request projectId (${payload.projectId}).`,
        false,
      );
    }

    throwIfGenerationAborted(requestId);
    const captchaToken = await deps.recaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
    const fReq = buildFlowReferenceVideoRequest({
      prompt,
      projectId: payload.projectId,
      referenceMediaIds,
      model: payload.modelKey,
      aspect: payload.aspectRatio ?? '16:9',
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    const result = await timeoutable(
      runFlowBatchPageRpc({
        tabId: tab.id,
        rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_REFERENCES,
        fReq,
      }),
      120_000,
    );
    throwIfGenerationAborted(requestId);
    return completeOperationBackedBatchVideo(
      tab.id,
      payload,
      FLOW_BATCH_RPC.GENERATE_VIDEO_REFERENCES,
      result.text,
      requestId,
    );
  }

  async function pollFlowBatchMediaStatus(
    payload: MediaStatusPayload,
  ): Promise<MediaStatusData | undefined> {
    const tab = await deps.findFlowTab(payload.projectId);
    if (!tab?.id) return undefined;
    const liveProjectId = projectIdFromUrl(tab.url ?? '');
    if (liveProjectId !== payload.projectId) return undefined;

    try {
      const result = await flowBatchPollerForTab(tab.id).pollMedia(
        payload.mediaId,
        payload.projectId,
      );
      if (result.status === 'SUCCESSFUL' && result.url) {
        return {
          status: 'SUCCESSFUL',
          media: {
            mediaId: payload.mediaId,
            type: 'VIDEO',
            projectId: payload.projectId,
            previewUrl: result.url,
          },
        };
      }
      return {
        status: 'ACTIVE',
      };
    } catch (error) {
      const normalized = toFlowBatchBridgeError(error);
      const code = String(normalized.code ?? 'BATCH_RPC_UNAVAILABLE');
      return mayFallbackFromBatch(code) ? undefined : {
        status: 'FAILED',
        errorMessage: normalized.message,
      };
    }
  }

  return {
    generateT2iViaBatch,
    generateT2vViaBatch,
    generateI2vViaBatch,
    generateInterpolationViaBatch,
    generateReferenceVideoViaBatch,
    pollFlowBatchMediaStatus,
  };
}

export type FlowBatchGenerateApi = ReturnType<typeof createFlowBatchGenerate>;
