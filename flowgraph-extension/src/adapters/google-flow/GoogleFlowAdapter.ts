// GoogleFlowAdapter (FG-0501) — normalized provider boundary for the runtime.
// The runtime never sees raw Google request shapes: every call here builds a
// normalized payload, sends it over the bridge to the service worker (which owns
// secrets), and returns normalized MediaRef / status objects.
import {
  makeError,
  makeRequest,
  type AccountStatus,
  type BridgeResponse,
  type CreditsData,
  type FlowStatus,
  type GeneratePayload,
  type MediaStatusData,
  type MediaStatusPayload,
  type NormalizedMediaRef,
  type ProjectCreateData,
  type ProjectListData,
  type RequestType,
} from '../../shared/bridge';
import type { FlowSyncEvent } from '../../shared/sync/FlowSyncTypes';
import { DOWNLOAD_BRIDGE_CEILING_MS, GENERATE_BRIDGE_CEILING_MS } from '../../shared/timeouts';
import { cancelledError, raceWithSignal } from '../../runtime/ExecutionContext';
import { ABORT_GENERATE_TYPE, applyGenerateProgress } from '../../shared/generationAbort';
import {
  readCachedProviderVideoDataUrl,
  saveCachedProviderVideoDataUrl,
} from '../../runtime/assets/ProviderMediaCache';

export type { AccountStatus, CreditsData, FlowStatus, GeneratePayload, NormalizedMediaRef, ProjectCreateData, ProjectListData };

export interface GenerateCallOptions {
  abortSignal?: AbortSignal;
  /** Early real provider media/job id. Never pass a graph nodeId here. */
  onMediaId?: (mediaId: string) => void;
}

export type GenerateAbort = AbortSignal | GenerateCallOptions;

export function resolveGenerateCall(abortOrOptions?: GenerateAbort): GenerateCallOptions {
  if (!abortOrOptions) return {};
  if (typeof AbortSignal !== 'undefined' && abortOrOptions instanceof AbortSignal) {
    return { abortSignal: abortOrOptions };
  }
  return abortOrOptions as GenerateCallOptions;
}

export interface GoogleFlowAdapter {
  /** Account + Flow + active project health check. */
  healthCheck(): Promise<{ account: AccountStatus; flow: FlowStatus; credits?: CreditsData }>;
  listProjects(): Promise<ProjectListData>;
  createProject(title?: string): Promise<ProjectCreateData>;
  selectProject(projectId: string): Promise<{ projectId: string; selectedAt: string }>;
  uploadImage(payload: { projectId: string; imageBytesBase64: string; mimeType: string; fileName: string; autoConfirmGeneratedImageRights?: boolean }): Promise<NormalizedMediaRef>;
  generate(payload: GeneratePayload, abortOrOptions?: GenerateAbort): Promise<NormalizedMediaRef>;
  generateBatch?(payload: GeneratePayload, abortOrOptions?: GenerateAbort): Promise<NormalizedMediaRef[]>;
  waitForMedia(payload: MediaStatusPayload): Promise<MediaStatusData>;
  resolvePreviewUrl(mediaId: string, projectId: string, mediaType?: 'IMAGE' | 'VIDEO'): Promise<string | undefined>;
  captureStitchVideo?(mediaId: string, projectId: string, options?: { keepOnEditor?: boolean }): Promise<{ mediaId: string; projectId: string; mimeType: string; dataUrl: string }>;
  captureImageBytes?(mediaId: string, projectId: string, url?: string): Promise<{ mediaId: string; projectId: string; mimeType: string; dataUrl: string }>;
  captureUpscaledVideo?(mediaId: string, projectId: string, resolution: '270p' | '720p' | '1080p' | '4K'):
    Promise<{ mediaId: string; projectId: string; mimeType: string; dataUrl: string }>;
  downloadMedia(payload: { mediaId: string; projectId: string; fileName?: string; mediaType?: 'IMAGE' | 'VIDEO'; url?: string }): Promise<{ ok: boolean; downloadId?: number; filename?: string; error?: string }>;
  cancel(payload: { projectId: string; mediaId: string }): Promise<Record<string, unknown>>;
}

// The UI never sends secrets. The service worker holds them in memory.
export interface BridgeTransport {
  request<T = unknown>(type: RequestType, payload?: unknown, requestId?: string): Promise<BridgeResponse<T>>;
}

function timeout<T>(source: () => Promise<T>, maxMs: number, abortSignal?: AbortSignal): Promise<T> {
  if (abortSignal?.aborted) {
    return Promise.reject(cancelledError());
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      abortSignal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(cancelledError());
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(makeBridgeError('TIMEOUT', 'Provider request timed out', true));
    }, maxMs);
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    let pending: Promise<T>;
    try {
      pending = Promise.resolve(source());
    } catch (error) {
      settled = true;
      cleanup();
      reject(error);
      return;
    }
    pending.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      },
    );
  });
}

function makeBridgeError(code: string, message: string, retryable: boolean, reason?: string) {
  const error = new Error(message) as Error & { code: string; retryable: boolean; reason?: string };
  error.code = code;
  error.retryable = retryable;
  if (reason) error.reason = reason;
  return error;
}

function unwrapBridgeResponse<T>(
  response: BridgeResponse<T> | undefined,
  options: { unavailableMessage: string; unavailableRetryable: boolean; fallbackMessage: string; preserveRetryable: boolean },
): T {
  if (!response) {
    throw makeBridgeError('BRIDGE_UNAVAILABLE', options.unavailableMessage, options.unavailableRetryable);
  }
  if (!response.ok) {
    throw makeBridgeError(
      response.error?.code ?? 'PROVIDER_ERROR',
      response.error?.message ?? options.fallbackMessage,
      options.preserveRetryable ? (response.error?.retryable ?? false) : false,
      response.error?.reason,
    );
  }
  return response.data as T;
}

/** Real adapter driven by chrome.runtime messaging (works in the extension context). */
export class RealGoogleFlowAdapter implements GoogleFlowAdapter {
  private readonly transport: BridgeTransport;
  // ordinary bridge calls (status, credits, sync writes) should fail fast.
  private readonly requestTimeoutMs = 120_000;
  private readonly syncRequestTimeoutMs = 20_000;
  // A real UI generation is bounded by the worker's own submit-verify loop, media
  // wait, and video-tile editor recovery. Live run 54058dc8 proved a 300s ceiling
  // could fire *while the worker was still working*, which surfaced a healthy
  // in-progress generation as `PROVIDER_ERROR: Provider request timed out` on node
  // 2 and discarded the specific error the worker was about to raise. Generation
  // therefore gets its own ceiling, derived in shared/timeouts.ts so it always sits
  // above every worker-side deadline.
  private readonly generateTimeoutMs = GENERATE_BRIDGE_CEILING_MS;
  // Downloading a video reuses the same trusted-click resolve loop as generate,
  // so it needs its own ceiling too. The generic 120s default masked a healthy
  // but slow download as a generic TIMEOUT on live run 30c818fa.
  private readonly downloadTimeoutMs = DOWNLOAD_BRIDGE_CEILING_MS;

  constructor(transport?: BridgeTransport) {
    this.transport = transport ?? {
      request: <T>(type: RequestType, payload?: unknown, givenId?: string) => new Promise<BridgeResponse<T>>((resolve) => {
        const inExtension = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.sendMessage);
        if (!inExtension) {
          resolve(makeError(makeRequest<T>(type, payload).requestId, 'BRIDGE_UNAVAILABLE', 'FlowGraph đang chạy ở chế độ preview web. Hãy mở Sidepanel từ Chrome Extension để kết nối Google Flow và Project thật.'));
          return;
        }
        const requestId = givenId ?? crypto.randomUUID();
        const message = makeRequest(type, payload, requestId);
        try {
          chrome.runtime.sendMessage(message, (response: BridgeResponse<T>) => {
            if (chrome.runtime.lastError) {
              resolve(makeError(requestId, 'BRIDGE_UNAVAILABLE', chrome.runtime.lastError.message ?? 'Service worker not reachable'));
              return;
            }
            resolve(response ?? makeError(requestId, 'BRIDGE_UNAVAILABLE', 'No response from service worker'));
          });
        } catch {
          resolve(makeError(requestId, 'BRIDGE_UNAVAILABLE', 'Service worker message send failed'));
        }
      }),
    };
  }

  private sendAbortRequest(requestId: string): void {
    try {
      void Promise.resolve(this.transport.request(ABORT_GENERATE_TYPE, { requestId })).catch(() => undefined);
    } catch {
      // Best-effort abort notification must never throw synchronously inside an event handler.
    }
  }

  private async call<T>(type: RequestType, payload?: unknown, maxMs = this.requestTimeoutMs, abortSignal?: AbortSignal): Promise<T> {
    if (abortSignal?.aborted) throw cancelledError();
    const work = timeout(() => this.transport.request<T>(type, payload), maxMs, abortSignal);
    const response = await raceWithSignal(work, abortSignal);
    return unwrapBridgeResponse(response, {
      unavailableMessage: 'No response from service worker.',
      unavailableRetryable: true,
      fallbackMessage: 'Provider error',
      preserveRetryable: true,
    });
  }

  async healthCheck() {
    const account = await this.call<AccountStatus>('FLOWGRAPH_ACCOUNT_STATUS');
    const flow = await this.call<FlowStatus>('FLOWGRAPH_FLOW_STATUS');
    const credits = account.state === 'CONNECTED'
      ? await this.call<CreditsData>('FLOWGRAPH_CREDITS').catch(() => undefined)
      : undefined;
    return { account, flow, credits };
  }

  listProjects() {
    return this.call<ProjectListData>('FLOWGRAPH_PROJECT_LIST');
  }

  createProject(title = '') {
    return this.call<ProjectCreateData>('FLOWGRAPH_PROJECT_CREATE', { projectTitle: title });
  }

  selectProject(projectId: string) {
    return this.call<{ projectId: string; selectedAt: string }>('FLOWGRAPH_PROJECT_SELECT', { projectId });
  }

  uploadImage(payload: { projectId: string; imageBytesBase64: string; mimeType: string; fileName: string; autoConfirmGeneratedImageRights?: boolean }) {
    return this.call<NormalizedMediaRef>('FLOWGRAPH_MEDIA_UPLOAD', payload);
  }

  async generate(payload: GeneratePayload, abortOrOptions?: GenerateAbort) {
    const { abortSignal, onMediaId } = resolveGenerateCall(abortOrOptions);
    if (abortSignal?.aborted) throw cancelledError();
    const requestId = crypto.randomUUID();
    const onProgress = (message: unknown) => applyGenerateProgress(message, requestId, onMediaId);
    const runtime = typeof chrome !== 'undefined' ? chrome.runtime : undefined;
    if (runtime?.onMessage) runtime.onMessage.addListener(onProgress);
    const sendAbort = () => this.sendAbortRequest(requestId);
    abortSignal?.addEventListener('abort', sendAbort, { once: true });
    try {
      const work = timeout(() => this.transport.request<NormalizedMediaRef>('FLOWGRAPH_GENERATE', payload, requestId), this.generateTimeoutMs, abortSignal);
      const response = await raceWithSignal(work, abortSignal);
      const ref = unwrapBridgeResponse(response, {
        unavailableMessage: 'No response from service worker.',
        unavailableRetryable: true,
        fallbackMessage: 'Provider error',
        preserveRetryable: true,
      });
      if (ref?.mediaId) onMediaId?.(ref.mediaId);
      return ref;
    } finally {
      abortSignal?.removeEventListener('abort', sendAbort);
      runtime?.onMessage?.removeListener(onProgress);
    }
  }

  async generateBatch(payload: GeneratePayload, abortOrOptions?: GenerateAbort): Promise<NormalizedMediaRef[]> {
    const count = payload.batchCount;
    if (payload.kind !== 't2i' || typeof count !== 'number' || !Number.isInteger(count) || count < 2 || count > 4) {
      throw makeBridgeError('INVALID_INPUT', 'Batch collection requires T2I x2–x4.', false);
    }
    const { abortSignal, onMediaId } = resolveGenerateCall(abortOrOptions);
    if (abortSignal?.aborted) throw cancelledError();
    const requestId = crypto.randomUUID();
    const sendAbort = () => this.sendAbortRequest(requestId);
    abortSignal?.addEventListener('abort', sendAbort, { once: true });
    try {
      const work = timeout(() => this.transport.request<{ images: NormalizedMediaRef[] }>('FLOWGRAPH_GENERATE_BATCH', payload, requestId), this.generateTimeoutMs, abortSignal);
      const response = await raceWithSignal(work, abortSignal);
      const data = unwrapBridgeResponse(response, {
        unavailableMessage: 'No batch response from service worker.',
        unavailableRetryable: false,
        fallbackMessage: 'Batch provider error',
        preserveRetryable: false,
      });
      const images = data?.images;
      if (!Array.isArray(images) || images.length !== count || new Set(images.map((image) => image?.mediaId)).size !== count
        || images.some((image) => !image || typeof image.mediaId !== 'string' || !image.mediaId.trim()
          || image.type !== 'IMAGE' || image.projectId !== payload.projectId)) {
        throw makeBridgeError('BATCH_PROTOCOL_ERROR', 'Batch response lacks complete unique project image identities.', false);
      }
      for (const image of images) onMediaId?.(image.mediaId);
      return images;
    } finally {
      abortSignal?.removeEventListener('abort', sendAbort);
    }
  }

  waitForMedia(payload: MediaStatusPayload) {
    return this.call<MediaStatusData>('FLOWGRAPH_MEDIA_STATUS', payload);
  }

  async captureStitchVideo(mediaId: string, projectId: string, options?: { keepOnEditor?: boolean }) {
    const cachedDataUrl = await readCachedProviderVideoDataUrl(projectId, mediaId);
    if (cachedDataUrl) {
      return { mediaId, projectId, mimeType: 'video/mp4', dataUrl: cachedDataUrl };
    }
    const captured = await this.call<{ mediaId: string; projectId: string; mimeType: string; dataUrl: string }>(
      'FLOWGRAPH_STITCH_CAPTURE',
      options?.keepOnEditor ? { mediaId, projectId, keepOnEditor: true } : { mediaId, projectId },
      this.downloadTimeoutMs,
    );
    if (captured.mediaId === mediaId
      && captured.projectId === projectId
      && captured.dataUrl?.startsWith('data:video/mp4;base64,')) {
      void saveCachedProviderVideoDataUrl(projectId, mediaId, captured.dataUrl);
    }
    return captured;
  }

  captureImageBytes(mediaId: string, projectId: string, url?: string) {
    return this.call<{ mediaId: string; projectId: string; mimeType: string; dataUrl: string }>(
      'FLOWGRAPH_IMAGE_CAPTURE',
      { mediaId, projectId, url },
      this.downloadTimeoutMs,
    );
  }

  captureUpscaledVideo(mediaId: string, projectId: string, targetResolution: '270p' | '720p' | '1080p' | '4K') {
    return this.call<{ mediaId: string; projectId: string; mimeType: string; dataUrl: string }>(
      'FLOWGRAPH_STITCH_CAPTURE',
      { mediaId, projectId, targetResolution },
      this.downloadTimeoutMs,
    );
  }

  async resolvePreviewUrl(mediaId: string, projectId: string, mediaType?: 'IMAGE' | 'VIDEO'): Promise<string | undefined> {
    const status = await this.call<MediaStatusData>('FLOWGRAPH_MEDIA_STATUS', { mediaId, projectId, mediaType });
    return status.media?.previewUrl;
  }

  async downloadMedia(payload: { mediaId: string; projectId: string; fileName?: string; mediaType?: 'IMAGE' | 'VIDEO'; url?: string }) {
    const result = await this.call<{ ok: boolean; downloadId?: number; filename?: string; error?: string }>(
      'FLOWGRAPH_MEDIA_DOWNLOAD',
      payload,
      this.downloadTimeoutMs,
    );
    if (!result.ok) throw makeBridgeError('MEDIA_FAILED', result.error ?? 'Download failed', false);
    return result;
  }

  cancel(payload: { projectId: string; mediaId: string }) {
    return this.call<Record<string, unknown>>('FLOWGRAPH_CANCEL', payload);
  }

  writeSync(event: FlowSyncEvent) {
    const typeByField: Partial<Record<Exclude<FlowSyncEvent['field'], undefined>, RequestType>> = {
      prompt: 'FLOWGRAPH_SYNC_SET_PROMPT',
      mode: 'FLOWGRAPH_SYNC_SET_MODE',
      model: 'FLOWGRAPH_SYNC_SET_MODEL',
      aspectRatio: 'FLOWGRAPH_SYNC_SET_ASPECT_RATIO',
      batchCount: 'FLOWGRAPH_SYNC_SET_BATCH',
      durationSeconds: 'FLOWGRAPH_SYNC_SET_DURATION',
      seed: 'FLOWGRAPH_SYNC_SET_SEED',
      targetResolution: 'FLOWGRAPH_SYNC_SET_RESOLUTION',
      startImage: 'FLOWGRAPH_SYNC_START_FRAME',
      endImage: 'FLOWGRAPH_SYNC_END_FRAME',
      referenceMedia: 'FLOWGRAPH_SYNC_REFERENCE_MEDIA',
    };
    if (event.field === undefined) {
      return Promise.resolve({ ok: false, message: 'Sync event carried no field.' });
    }
    const type = typeByField[event.field];
    if (!type) return Promise.resolve({ ok: false, message: `No sync write for ${event.field}.` });
    return this.call<Record<string, unknown>>(
      type,
      {
        syncId: event.syncId,
        projectId: event.projectId,
        nodeId: event.nodeId,
        value: event.value,
        sequence: event.sequence,
        originEventId: event.originEventId,
      },
      this.syncRequestTimeoutMs,
    );
  }
}

// Static imports re-exported so executors can type payloads without bridge imports.
export { makeRequest as buildBridgeRequest } from '../../shared/bridge';
export type { MediaStatusData as BridgeMediaStatus } from '../../shared/bridge';
