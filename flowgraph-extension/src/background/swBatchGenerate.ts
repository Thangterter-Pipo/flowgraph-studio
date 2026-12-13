// swBatchGenerate.ts — Flow BATCH_RPC generate + poll helpers.
// Extracted from service-worker.ts. DO NOT import service-worker.ts from here.
import {
  BridgeTimeoutError,
  timeoutable,
  type GeneratePayload,
  type MediaStatusData,
  type MediaStatusPayload,
  type NormalizedMediaRef,
} from '../shared/bridge';
import { bridgeError, projectIdFromUrl } from './swHelpers';
import { MEDIA_WAIT_VIDEO_MS } from '../shared/timeouts';
import {
  claimGenerationMediaCancellation,
  generationAbortedError,
  throwIfGenerationAborted,
  waitWhileNotAborted,
} from '../shared/generationAbort';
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

export interface FlowBatchPacer {
  waitTurn: (checkAborted?: () => void) => Promise<number>;
  recordSubmit: () => Promise<void>;
  recordComplete?: () => Promise<void>;
  observeError: (error: unknown) => Promise<void>;
  admissionCheck: () => () => void;
}

export interface SwBatchGenerateDeps {
  findFlowTab: (expectedProjectId?: string) => Promise<chrome.tabs.Tab | null>;
  recaptchaToken: (projectId: string, action?: string) => Promise<string>;
  completeGenerate: (
    requestId: string | undefined,
    result: NormalizedMediaRef,
    projectId: string,
  ) => Promise<NormalizedMediaRef>;
  emitGenerateProgress: (requestId: string | undefined, mediaId: string | undefined) => void;
  recordBatchOperation?: (requestId: string | undefined, projectId: string, operationId: string) => void;
  cancelMedia?: (projectId: string, mediaId: string) => Promise<unknown>;
  /** Receives an already-sanitized per-variant record after every dispatched T2I batch. */
  recordT2iBatchDiagnostic?: (record: T2iBatchDiagnostic) => void;
  /** Optional shared self-pacing coordinator (wired in production service worker). */
  pacer?: FlowBatchPacer;
}

const FLOW_BATCH_IMAGE_SUBMIT_OFFSETS_MS = [0, 500, 1_500, 2_500] as const;

export type T2iBatchVariantStage = 'offset' | 'captcha' | 'request' | 'response' | 'returned';

export interface T2iBatchVariantDiagnostic {
  index: number;
  stage: T2iBatchVariantStage;
  ok: boolean;
  /** Provider media ID once parsed — present even when the batch fails, so orphans are traceable. */
  mediaId: string | null;
  code: string | null;
  reason: string | null;
  /** Leading integer of a provider RPC error envelope (e.g. 8), never its message. */
  rpcPrimaryCode: number | null;
}

export type T2iCollectionUiStage = 'preflight' | 'submit' | 'attribution' | 'returned';

/** Value-free shape of the image RPC body the Flow UI itself sent (see t2iCollectionAttribution). */
export interface T2iRequestShapeDiagnostic {
  itemCount: number;
  innerSlotTypes: string[];
  items: Array<{
    slotTypes: string[];
    aspect: number | null;
    model: string | null;
    surface: number | null;
    hasReferences: boolean;
    captchaSlotTypes: string[];
  }>;
}

export interface T2iBatchDiagnostic {
  capability: 't2i';
  batchCount: number;
  outcome: 'SUCCEEDED' | 'FAILED';
  returnedMediaIds: string[];
  variants: T2iBatchVariantDiagnostic[];
  at: string;
  /** Absent on records written before the Flow UI route existed; sanitizer defaults to BATCH_RPC. */
  transport?: 'BATCH_RPC' | 'FLOW_UI';
  // Flow UI collection fields (transport FLOW_UI only).
  uiStage?: T2iCollectionUiStage;
  rpcCount?: number;
  matchedCount?: number;
  code?: string | null;
  reason?: string | null;
  rpcErrorCodes?: number[];
  requestShapes?: T2iRequestShapeDiagnostic[];
}

const T2I_DIAGNOSTIC_CODES = new Set([
  'PROVIDER_ERROR', 'BATCH_PROTOCOL_ERROR', 'BATCH_RPC_UNAVAILABLE', 'BATCH_HTTP_ERROR', 'NO_AT_TOKEN',
  'NO_INJECTION_RESULT', 'BATCH_OUTCOME_UNKNOWN', 'CAPTCHA_REQUIRED', 'CANCELLED', 'AUTH_EXPIRED',
  'NO_FLOW_TAB', 'INVALID_INPUT',
  // Flow UI collection outcomes.
  'BATCH_PARTIAL_RESULT', 'MEDIA_FAILED', 'TIMEOUT', 'UI_NOT_READY', 'PROJECT_MISMATCH', 'FLOW_TAB_LOST',
]);
const T2I_UI_STAGES = new Set<T2iCollectionUiStage>(['preflight', 'submit', 'attribution', 'returned']);
const SLOT_TYPES = new Set(['null', 'array', 'object', 'string', 'number', 'boolean', 'undefined']);
const IMAGE_MODEL_WIRE_RE = /^[A-Z][A-Z0-9_]{1,95}$/;

const safeInt = (value: unknown): number | null => (Number.isInteger(value) ? value as number : null);
const safeSlotTypes = (value: unknown, max: number): string[] =>
  (Array.isArray(value) ? value.slice(0, max) : []).map((slot) => (SLOT_TYPES.has(String(slot)) ? String(slot) : 'unknown'));

function sanitizeRequestShapes(value: unknown): T2iRequestShapeDiagnostic[] {
  return (Array.isArray(value) ? value.slice(0, 4) : []).map((raw) => {
    const shape = (raw && typeof raw === 'object' ? raw : {}) as Partial<T2iRequestShapeDiagnostic>;
    return {
      itemCount: safeInt(shape.itemCount) ?? 0,
      innerSlotTypes: safeSlotTypes(shape.innerSlotTypes, 12),
      items: (Array.isArray(shape.items) ? shape.items.slice(0, 8) : []).map((item) => ({
        slotTypes: safeSlotTypes(item?.slotTypes, 20),
        aspect: safeInt(item?.aspect),
        model: typeof item?.model === 'string' && IMAGE_MODEL_WIRE_RE.test(item.model) && item.model.length <= 32 ? item.model : null,
        surface: safeInt(item?.surface),
        hasReferences: item?.hasReferences === true,
        captchaSlotTypes: safeSlotTypes(item?.captchaSlotTypes, 4),
      })),
    };
  });
}
const T2I_DIAGNOSTIC_REASONS = new Set([
  'BATCH_RPC_ERROR', 'BATCH_PROTOCOL_ERROR', 'BATCH_RPC_UNAVAILABLE', 'BATCH_HTTP_ERROR', 'NO_AT_TOKEN',
  'NO_INJECTION_RESULT', 'PUBLIC_ERROR_UNUSUAL_ACTIVITY',
]);
const T2I_DIAGNOSTIC_STAGES = new Set<T2iBatchVariantStage>(['offset', 'captcha', 'request', 'response', 'returned']);
const MEDIA_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const safeMediaId = (value: unknown): string | null => (typeof value === 'string' && MEDIA_UUID_RE.test(value) ? value : null);

/** Allowlist-only copy: codes, stages, UUID media IDs and integers. Never messages, URLs, prompts or tokens. */
export function sanitizeT2iBatchDiagnostic(record: T2iBatchDiagnostic): T2iBatchDiagnostic {
  const base: T2iBatchDiagnostic = {
    capability: 't2i',
    batchCount: Number.isInteger(record.batchCount) ? record.batchCount : 0,
    outcome: record.outcome === 'SUCCEEDED' ? 'SUCCEEDED' : 'FAILED',
    returnedMediaIds: (record.returnedMediaIds ?? []).map(safeMediaId).filter((id): id is string => id !== null),
    variants: (record.variants ?? []).map((variant, position) => ({
      index: Number.isInteger(variant.index) ? variant.index : position,
      stage: T2I_DIAGNOSTIC_STAGES.has(variant.stage) ? variant.stage : 'offset',
      ok: variant.ok === true,
      mediaId: safeMediaId(variant.mediaId),
      code: variant.code === null ? null : T2I_DIAGNOSTIC_CODES.has(String(variant.code)) ? String(variant.code) : 'UNKNOWN',
      reason: typeof variant.reason === 'string' && T2I_DIAGNOSTIC_REASONS.has(variant.reason) ? variant.reason : null,
      rpcPrimaryCode: Number.isInteger(variant.rpcPrimaryCode) ? variant.rpcPrimaryCode : null,
    })),
    at: typeof record.at === 'string' ? record.at : new Date().toISOString(),
  };
  if (record.transport !== 'FLOW_UI') return { ...base, transport: 'BATCH_RPC' };
  return {
    ...base,
    transport: 'FLOW_UI',
    uiStage: record.uiStage && T2I_UI_STAGES.has(record.uiStage) ? record.uiStage : 'preflight',
    rpcCount: safeInt(record.rpcCount) ?? 0,
    matchedCount: safeInt(record.matchedCount) ?? 0,
    code: record.code === null || record.code === undefined ? null
      : T2I_DIAGNOSTIC_CODES.has(String(record.code)) ? String(record.code) : 'UNKNOWN',
    reason: typeof record.reason === 'string' && (T2I_DIAGNOSTIC_REASONS.has(record.reason) || COLLECTION_REASONS.has(record.reason))
      ? record.reason : null,
    rpcErrorCodes: (Array.isArray(record.rpcErrorCodes) ? record.rpcErrorCodes.slice(0, 8) : [])
      .filter((code): code is number => Number.isInteger(code)),
    requestShapes: sanitizeRequestShapes(record.requestShapes),
  };
}

// Attribution failure reasons from selectAttributedImageCollection.
const COLLECTION_REASONS = new Set([
  'TOO_MANY_REQUESTS', 'TOO_MANY_MATCHES', 'ID_IN_MULTIPLE_RESPONSES', 'UNVERIFIED_REQUEST', 'MATCH_WITHOUT_RESPONSE',
]);

/** Persist the sanitized last T2I batch record under its own key (best effort). */
export function recordT2iBatchDiagnostic(record: T2iBatchDiagnostic): void {
  try {
    void chrome.storage.local.set({ 'flowgraph.debug.lastT2iBatch': sanitizeT2iBatchDiagnostic(record) });
  } catch {
    // Diagnostics must never affect generation.
  }
}

function rpcPrimaryCodeOf(error: unknown): number | null {
  if (!(error instanceof FlowBatchRpcError)) return null;
  const detail = error.detail;
  if (Number.isInteger(detail)) return detail as number;
  return Array.isArray(detail) && Number.isInteger(detail[0]) ? detail[0] as number : null;
}

export function recordBatchDiagnostic(capability: string, error: Error & { code?: string }): void {
  try {
    const allowedCapabilities = new Set(['t2v', 'i2v', 'interpolation', 'reference']);
    const allowedCodes = new Set([
      'PROVIDER_ERROR', 'BATCH_PROTOCOL_ERROR', 'BATCH_RPC_UNAVAILABLE',
      'BATCH_HTTP_ERROR', 'NO_AT_TOKEN', 'NO_INJECTION_RESULT',
      'BATCH_OUTCOME_UNKNOWN',
    ]);
    const safeCapability = allowedCapabilities.has(capability) ? capability : 'UNKNOWN';
    const candidateCode = String(error.code ?? 'UNKNOWN');
    const safeCode = allowedCodes.has(candidateCode) ? candidateCode : 'UNKNOWN';
    const reason = 'reason' in error && typeof error.reason === 'string' && [
      'BATCH_RPC_ERROR', 'BATCH_PROTOCOL_ERROR', 'BATCH_RPC_UNAVAILABLE',
      'BATCH_HTTP_ERROR', 'NO_AT_TOKEN', 'NO_INJECTION_RESULT',
    ].includes(error.reason) ? error.reason : undefined;
    void chrome.storage.local.set({
      'flowgraph.debug.lastBatchError': {
        capability: safeCapability,
        code: safeCode,
        ...(reason ? { reason } : {}),
        at: new Date().toISOString(),
      },
    });
  } catch {
    // Best-effort sanitized diagnostic only.
  }
}

export function toFlowBatchBridgeError(error: unknown): Error & { code?: string; retryable?: boolean; reason?: string } {
  if (error instanceof FlowBatchPageTransportError) {
    return bridgeError(error.code, error.message, error.code === 'NO_AT_TOKEN');
  }
  if (error instanceof FlowBatchProtocolError) {
    return bridgeError('BATCH_PROTOCOL_ERROR', error.message, false);
  }
  if (error instanceof FlowBatchRpcError) {
    // An RPC envelope proves the request reached the provider. Even an opaque
    // refusal such as [5] or PUBLIC_ERROR_UNUSUAL_ACTIVITY is not enough proof
    // that no work was accepted; never submit the same operation via Flow UI.
    const unusual = String(JSON.stringify(error.detail)).includes('PUBLIC_ERROR_UNUSUAL_ACTIVITY');
    const err = bridgeError('PROVIDER_ERROR', unusual
      ? 'PUBLIC_ERROR_UNUSUAL_ACTIVITY: Google Flow refused the batch request; inspect Flow before retrying.'
      : 'BATCH_RPC_ERROR: Google Flow returned an RPC error; inspect Flow before retrying.', false) as Error & {
      code?: string;
      retryable?: boolean;
      reason?: string;
    };
    err.reason = unusual ? 'PUBLIC_ERROR_UNUSUAL_ACTIVITY' : 'BATCH_RPC_ERROR';
    return err;
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return error as Error & { code?: string; retryable?: boolean; reason?: string };
  }
  return bridgeError('BATCH_OUTCOME_UNKNOWN', error instanceof Error ? error.message : String(error), false);
}

/**
 * The captcha token is fetched before any batch request is built, so its own
 * failures prove nothing was posted. Report them as BATCH_RPC_UNAVAILABLE, the
 * pre-POST code that may safely fall back to Flow UI in the same run.
 */
export function toCaptchaStageError(error: unknown): unknown {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined;
  const preSubmit = error instanceof BridgeTimeoutError || code === 'CAPTCHA_REQUIRED' || code === undefined;
  if (!preSubmit) return error;
  const detail = error instanceof BridgeTimeoutError ? 'timed out'
    : code === 'CAPTCHA_REQUIRED' ? 'not available' : 'failed';
  return bridgeError('BATCH_RPC_UNAVAILABLE', `BATCH_RPC_UNAVAILABLE: reCAPTCHA token ${detail} before submit; nothing was sent.`, true);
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
  const batchCaptchaToken = async (projectId: string, action: string): Promise<string> => {
    try {
      return await deps.recaptchaToken(projectId, action);
    } catch (error) {
      throw toCaptchaStageError(error);
    }
  };

  const flowBatchPollers = new Map<number, FlowBatchVideoPoller>();

  interface ActiveBatchPoll {
    tabId: number;
    projectId: string;
    requestId?: string;
    operationId?: string;
    mediaId?: string;
    stopped: boolean;
  }

  const activeBatchPolls = new Set<ActiveBatchPoll>();
  const stoppedBatchMediaIds = new Set<string>();
  const stoppedBatchOperationIds = new Set<string>();
  const MAX_STOPPED_BATCH_TARGETS = 256;

  function addBoundedTarget(set: Set<string>, id: string | undefined): void {
    if (!id) return;
    if (!set.has(id) && set.size >= MAX_STOPPED_BATCH_TARGETS) {
      const oldest = set.values().next().value;
      if (oldest !== undefined) set.delete(oldest);
    }
    set.add(id);
  }

  function stopBatchPolling(filter?: {
    requestId?: string;
    projectId?: string;
    mediaId?: string;
    operationId?: string;
    tabId?: number;
  }): number {
    if (filter?.mediaId) addBoundedTarget(stoppedBatchMediaIds, filter.mediaId);
    if (filter?.operationId) addBoundedTarget(stoppedBatchOperationIds, filter.operationId);
    let stoppedCount = 0;
    const hasSpecificId = Boolean(filter?.requestId || filter?.mediaId || filter?.operationId);
    for (const poll of [...activeBatchPolls]) {
      const matches = !filter
        || (Boolean(filter.requestId) && poll.requestId === filter.requestId)
        || (Boolean(filter.mediaId) && poll.mediaId === filter.mediaId)
        || (Boolean(filter.operationId) && poll.operationId === filter.operationId)
        || (!hasSpecificId && filter.tabId !== undefined && poll.tabId === filter.tabId)
        || (!hasSpecificId && Boolean(filter.projectId) && poll.projectId === filter.projectId);
      if (!matches) continue;
      poll.stopped = true;
      addBoundedTarget(stoppedBatchOperationIds, poll.operationId);
      addBoundedTarget(stoppedBatchMediaIds, poll.mediaId);
      activeBatchPolls.delete(poll);
      stoppedCount += 1;
    }
    if (filter?.tabId !== undefined && !hasSpecificId) {
      flowBatchPollers.delete(filter.tabId);
    }
    return stoppedCount;
  }

  async function abortWithRecordedBatchDetails(
    requestId: string | undefined,
    projectId: string,
    details: { mediaId?: string; operationId?: string; stopped?: boolean },
  ): Promise<void> {
    try {
      throwIfGenerationAborted(requestId);
      if (
        details.stopped
        || (details.mediaId && stoppedBatchMediaIds.has(details.mediaId))
        || (details.operationId && stoppedBatchOperationIds.has(details.operationId))
      ) {
        throw generationAbortedError();
      }
    } catch (error) {
      stopBatchPolling({
        requestId,
        projectId,
        mediaId: details.mediaId,
        operationId: details.operationId,
      });
      if (details.mediaId && deps.cancelMedia) {
        const canCancel = requestId ? claimGenerationMediaCancellation(requestId, details.mediaId) : true;
        if (canCancel) {
          await deps.cancelMedia(projectId, details.mediaId).catch(() => undefined);
        }
      }
      if (error && typeof error === 'object') {
        Object.assign(error, {
          ...(details.mediaId ? { mediaId: details.mediaId } : {}),
          ...(details.operationId ? { operationId: details.operationId } : {}),
        });
      }
      throw error;
    }
  }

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
    trace?: { stage: T2iBatchVariantStage; mediaId: string | null },
  ): Promise<FlowBatchGeneratedImage> {
    // `trace.stage` is the step in progress; on rejection it names where the variant stopped.
    const mark = (stage: T2iBatchVariantStage) => { if (trace) trace.stage = stage; };
    mark('offset');
    if (deps.pacer) {
      if (variantIndex > 0) {
        await deps.pacer.waitTurn(() => throwIfGenerationAborted(requestId));
      } else {
        deps.pacer.admissionCheck()();
      }
    } else {
      await waitForBatchOffset(launchOffsetMs, requestId);
    }
    throwIfGenerationAborted(requestId);

    mark('captcha');
    const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.IMAGE);
    throwIfGenerationAborted(requestId);

    mark('request');
    const seed = payload.seed !== undefined ? payload.seed + variantIndex * 9_973 : undefined;
    const fReq = buildFlowImageRequest({
      prompt: payload.prompt ?? '',
      projectId: payload.projectId,
      model: payload.modelKey,
      aspect: payload.aspectRatio ?? '16:9',
      seed,
      referenceMediaIds: (payload.imageRefs ?? []).map((reference) => reference.mediaId),
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    let result: { status: number; text: string };
    try {
      deps.pacer?.admissionCheck()();
      if (deps.pacer) await deps.pacer.recordSubmit();
      result = await timeoutable(
        runFlowBatchPageRpc({
          tabId,
          rpcId: FLOW_BATCH_RPC.GENERATE_IMAGE,
          fReq,
        }),
        120_000,
      );
      mark('response');
      const providerPayload = firstFlowBatchPayload(result.text, FLOW_BATCH_RPC.GENERATE_IMAGE);
      const generated = readFlowGeneratedImages(providerPayload);
      if (generated.length !== 1) {
        throw new FlowBatchProtocolError(
          generated.length === 0
            ? 'Image generation returned no flow-content.google image URL.'
            : `Image generation returned ambiguous multiple media identities for one variant (${generated.length}).`,
        );
      }
      if (trace) trace.mediaId = generated[0].mediaId;
      deps.emitGenerateProgress(requestId, generated[0].mediaId);
      if (requestId && deps.cancelMedia) {
        try {
          throwIfGenerationAborted(requestId);
        } catch (error) {
          if (claimGenerationMediaCancellation(requestId, generated[0].mediaId)) {
            await deps.cancelMedia(payload.projectId, generated[0].mediaId).catch(() => undefined);
          }
          throw error;
        }
      } else {
        throwIfGenerationAborted(requestId);
      }
      mark('returned');
      return generated[0];
    } catch (error) {
      if (deps.pacer) await deps.pacer.observeError(toFlowBatchBridgeError(error));
      throw error;
    }
  }

  async function waitForFlowBatchOperationMedia(
    tabId: number,
    operationId: string,
    projectId: string,
    requestId?: string,
  ): Promise<{ mediaId: string; previewUrl?: string }> {
    const poller = flowBatchPollerForTab(tabId);
    poller.rememberOperation(operationId, projectId);
    await abortWithRecordedBatchDetails(requestId, projectId, { operationId });

    const pollEntry: ActiveBatchPoll = {
      tabId,
      projectId,
      requestId,
      operationId,
      stopped: false,
    };
    activeBatchPolls.add(pollEntry);
    const deadline = Date.now() + MEDIA_WAIT_VIDEO_MS;
    let complaint = '';

    try {
      while (Date.now() <= deadline) {
        await abortWithRecordedBatchDetails(requestId, projectId, {
          operationId,
          mediaId: pollEntry.mediaId,
          stopped: pollEntry.stopped,
        });
        const result = await poller.pollOperation(operationId, projectId);
        complaint = result.complaint ?? complaint;
        if (result.mediaId) {
          pollEntry.mediaId = result.mediaId;
          deps.emitGenerateProgress(requestId, result.mediaId);
          await abortWithRecordedBatchDetails(requestId, projectId, {
            operationId,
            mediaId: result.mediaId,
            stopped: pollEntry.stopped,
          });
          return {
            mediaId: result.mediaId,
            previewUrl: result.url,
          };
        }
        const sleepDeadline = Date.now() + 3_000;
        while (Date.now() < sleepDeadline) {
          await abortWithRecordedBatchDetails(requestId, projectId, {
            operationId,
            mediaId: pollEntry.mediaId,
            stopped: pollEntry.stopped,
          });
          const slice = Math.min(200, sleepDeadline - Date.now());
          if (slice <= 0) break;
          await waitForBatchOffset(slice, requestId).catch(async (err) => {
            await abortWithRecordedBatchDetails(requestId, projectId, {
              operationId,
              mediaId: pollEntry.mediaId,
              stopped: true,
            });
            throw err;
          });
        }
      }
    } finally {
      activeBatchPolls.delete(pollEntry);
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
    const effectiveProjectId = operation.projectId ?? payload.projectId;
    flowBatchPollerForTab(tabId).rememberOperation(operation.operationId, effectiveProjectId);
    deps.recordBatchOperation?.(requestId, effectiveProjectId, operation.operationId);
    const media = await waitForFlowBatchOperationMedia(
      tabId,
      operation.operationId,
      effectiveProjectId,
      requestId,
    );
    return deps.completeGenerate(requestId, {
      mediaId: media.mediaId,
      type: 'VIDEO',
      projectId: effectiveProjectId,
      workflowId: operation.operationId,
      previewUrl: media.previewUrl,
    }, payload.projectId);
  }

  async function generateT2iBatchVariants(
    payload: GeneratePayload,
    requestId?: string,
  ): Promise<NormalizedMediaRef[]> {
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

    const count = payload.batchCount ?? 1;
    if (!Number.isInteger(count) || count < 1 || count > 4) {
      throw bridgeError('INVALID_INPUT', 'Image batch count must be an integer from 1 to 4.', false);
    }
    const indices = Array.from({ length: count }, (_unused, index) => index);
    const traces = indices.map(() => ({ stage: 'offset' as T2iBatchVariantStage, mediaId: null as string | null }));
    const firstWave = await Promise.allSettled(
      indices.map((index) => submitFlowBatchImageVariant(
        tab.id!,
        payload,
        index,
        FLOW_BATCH_IMAGE_SUBMIT_OFFSETS_MS[index] ?? 0,
        requestId,
        traces[index],
      )),
    );

    const failures = firstWave.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (deps.recordT2iBatchDiagnostic) {
      try {
        const variants = firstWave.map((result, index): T2iBatchVariantDiagnostic => {
          if (result.status === 'fulfilled') {
            return { index, stage: 'returned', ok: true, mediaId: result.value.mediaId, code: null, reason: null, rpcPrimaryCode: null };
          }
          const mapped = toFlowBatchBridgeError(result.reason);
          return {
            index, stage: traces[index].stage, ok: false, mediaId: traces[index].mediaId,
            code: String(mapped.code ?? 'BATCH_OUTCOME_UNKNOWN'), reason: mapped.reason ?? null,
            rpcPrimaryCode: rpcPrimaryCodeOf(result.reason),
          };
        });
        deps.recordT2iBatchDiagnostic(sanitizeT2iBatchDiagnostic({
          capability: 't2i', batchCount: count, outcome: failures.length ? 'FAILED' : 'SUCCEEDED',
          returnedMediaIds: variants.map((variant) => variant.mediaId).filter((id): id is string => Boolean(id)),
          variants, at: new Date().toISOString(),
        }));
      } catch {
        // Diagnostics must never change the batch outcome.
      }
    }
    if (failures.length) {
      // A pre-POST failure in one variant cannot authorize replaying the whole
      // batch when a sibling's outcome is post-dispatch or unknown. A partial
      // success also cannot be published as the entire requested batch.
      const unsafe = failures.find((result) => {
        const mapped = toFlowBatchBridgeError(result.reason);
        return !mayFallbackFromBatch(String(mapped.code ?? 'BATCH_OUTCOME_UNKNOWN'), mapped.reason);
      });
      if (unsafe) throw unsafe.reason;
      if (failures.length !== firstWave.length) {
        throw bridgeError('BATCH_PARTIAL_RESULT', 'Image batch had a partial outcome; inspect Flow before any retry.', false);
      }
      throw failures[0].reason;
    }

    const images = firstWave.map((result) => (result as PromiseFulfilledResult<FlowBatchGeneratedImage>).value);
    if (images.length !== count || new Set(images.map((image) => image.mediaId)).size !== count) {
      throw bridgeError('BATCH_PROTOCOL_ERROR', 'Image batch returned duplicate or missing media identities.', false);
    }
    return images.map((image) => ({
      mediaId: image.mediaId, type: 'IMAGE' as const, projectId: payload.projectId,
      previewUrl: image.url, mimeType: 'image/jpeg',
    }));
  }

  async function generateT2iViaBatch(payload: GeneratePayload, requestId?: string): Promise<NormalizedMediaRef> {
    if (payload.batchCount !== undefined && payload.batchCount !== 1) {
      throw bridgeError('INVALID_INPUT', 'BATCH_OUTPUT_NOT_SUPPORTED: scalar image result requires x1.', false);
    }
    const images = await generateT2iBatchVariants(payload, requestId);
    return deps.completeGenerate(requestId, images[0], payload.projectId);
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
    deps.pacer?.admissionCheck()();
    const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
    throwIfGenerationAborted(requestId);

    const fReq = buildFlowTextVideoRequest({
      prompt,
      projectId: payload.projectId,
      model: payload.modelKey,
      aspect: payload.aspectRatio ?? '16:9',
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    let result: { status: number; text: string };
    try {
      deps.pacer?.admissionCheck()();
      if (deps.pacer) await deps.pacer.recordSubmit();
      result = await timeoutable(
        runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_TEXT,
          fReq,
        }),
        120_000,
      );
      const submitted = readFlowTextVideoSubmit(
        firstFlowBatchPayload(result.text, FLOW_BATCH_RPC.GENERATE_VIDEO_TEXT),
      );
      const effectiveProjectId = submitted.projectId ?? payload.projectId;
      deps.emitGenerateProgress(requestId, submitted.mediaId);
      await abortWithRecordedBatchDetails(requestId, effectiveProjectId, {
        mediaId: submitted.mediaId,
        operationId: submitted.workflowId,
      });

      return deps.completeGenerate(requestId, {
        mediaId: submitted.mediaId,
        type: 'VIDEO',
        projectId: effectiveProjectId,
        workflowId: submitted.workflowId,
      }, payload.projectId);
    } catch (error) {
      if (deps.pacer) await deps.pacer.observeError(toFlowBatchBridgeError(error));
      throw error;
    }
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
    deps.pacer?.admissionCheck()();
    const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
    throwIfGenerationAborted(requestId);
    const fReq = buildFlowFirstFrameVideoRequest({
      prompt,
      projectId: payload.projectId,
      sourceMediaId: payload.startImage.mediaId,
      model: payload.modelKey,
      aspect: payload.aspectRatio ?? '16:9',
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    try {
      deps.pacer?.admissionCheck()();
      if (deps.pacer) await deps.pacer.recordSubmit();
      const result = await timeoutable(
        runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO,
          fReq,
        }),
        120_000,
      );
      return await completeOperationBackedBatchVideo(
        tab.id,
        payload,
        FLOW_BATCH_RPC.GENERATE_VIDEO,
        result.text,
        requestId,
      );
    } catch (error) {
      if (deps.pacer) await deps.pacer.observeError(toFlowBatchBridgeError(error));
      throw error;
    }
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
    deps.pacer?.admissionCheck()();
    const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
    throwIfGenerationAborted(requestId);
    const fReq = buildFlowFirstLastVideoRequest({
      prompt,
      projectId: payload.projectId,
      startMediaId: payload.startImage.mediaId,
      endMediaId: payload.endImage.mediaId,
      model: resolveFlowFirstLastModelKey(payload.modelKey),
      aspect: payload.aspectRatio ?? '16:9',
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    try {
      deps.pacer?.admissionCheck()();
      if (deps.pacer) await deps.pacer.recordSubmit();
      const result = await timeoutable(
        runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_FIRST_LAST,
          fReq,
        }),
        120_000,
      );
      return await completeOperationBackedBatchVideo(
        tab.id,
        payload,
        FLOW_BATCH_RPC.GENERATE_VIDEO_FIRST_LAST,
        result.text,
        requestId,
      );
    } catch (error) {
      if (deps.pacer) await deps.pacer.observeError(toFlowBatchBridgeError(error));
      throw error;
    }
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
    deps.pacer?.admissionCheck()();
    const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
    throwIfGenerationAborted(requestId);
    const fReq = buildFlowReferenceVideoRequest({
      prompt,
      projectId: payload.projectId,
      referenceMediaIds,
      model: payload.modelKey,
      aspect: payload.aspectRatio ?? '16:9',
    }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);

    try {
      deps.pacer?.admissionCheck()();
      if (deps.pacer) await deps.pacer.recordSubmit();
      const result = await timeoutable(
        runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_REFERENCES,
          fReq,
        }),
        120_000,
      );
      return await completeOperationBackedBatchVideo(
        tab.id,
        payload,
        FLOW_BATCH_RPC.GENERATE_VIDEO_REFERENCES,
        result.text,
        requestId,
      );
    } catch (error) {
      if (deps.pacer) await deps.pacer.observeError(toFlowBatchBridgeError(error));
      throw error;
    }
  }

  async function pollFlowBatchMediaStatus(
    payload: MediaStatusPayload,
    expectedType?: 'IMAGE' | 'VIDEO',
  ): Promise<MediaStatusData | undefined> {
    if (stoppedBatchMediaIds.has(payload.mediaId)) {
      return { status: 'CANCELED' };
    }
    const tab = await deps.findFlowTab(payload.projectId);
    if (!tab?.id) return undefined;
    const liveProjectId = projectIdFromUrl(tab.url ?? '');
    if (liveProjectId !== payload.projectId) return undefined;

    try {
      const result = await flowBatchPollerForTab(tab.id).pollMedia(
        payload.mediaId,
        payload.projectId,
        expectedType ?? payload.mediaType,
      );
      if (result.status === 'SUCCESSFUL' && result.url) {
        return {
          status: 'SUCCESSFUL',
          media: {
            mediaId: payload.mediaId,
            type: result.mediaType ?? (result.url.includes('/video/') ? 'VIDEO' : 'IMAGE'),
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
    generateT2iBatchVariants,
    generateT2vViaBatch,
    generateI2vViaBatch,
    generateInterpolationViaBatch,
    generateReferenceVideoViaBatch,
    pollFlowBatchMediaStatus,
    stopBatchPolling,
  };
}

export type FlowBatchGenerateApi = ReturnType<typeof createFlowBatchGenerate>;
