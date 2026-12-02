import {
  FLOW_BATCH_RPC,
  FlowBatchProtocolError,
  buildFlowMediaRequest,
  buildFlowOperationRequest,
  buildFlowProjectMediaRequest,
  findFlowMediaId,
  findFlowMediaIdInText,
  findFlowVideoAssetId,
  firstFlowBatchPayload,
  readFlowMediaUrls,
  readFlowOperation,
  type FlowBatchMediaUrls,
} from './FlowBatchProtocol';

export interface FlowBatchRpcExecutor {
  run(
    rpcId: string,
    fReq: string,
    options?: { match?: string },
  ): Promise<string>;
}

export interface FlowBatchVideoPollResult {
  status: 'PENDING' | 'SUCCESSFUL';
  operationId?: string;
  projectId?: string;
  mediaId?: string;
  mediaType?: 'IMAGE' | 'VIDEO';
  url?: string;
  posterUrl?: string;
  complaint?: string;
}

const MAX_TRACKED_OPERATIONS = 512;

function setBounded<K, V>(map: Map<K, V>, key: K, value: V, maxEntries = MAX_TRACKED_OPERATIONS): void {
  if (!map.has(key) && map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

/**
 * Stateful poll coordinator for Flow's migrated batch transport.
 *
 * Flow exposes three eventually-consistent signals for operation-backed video:
 * operation status, project listing, and the media record. The listing is the
 * authority for operation -> mediaId, while the media record is the authority
 * for "video is actually fetchable". A poster-only media record is still
 * pending.
 */
export class FlowBatchVideoPoller {
  private readonly operationProjects = new Map<string, string>();
  private readonly operationMedia = new Map<string, string>();
  private readonly operationPolls = new Map<string, number>();

  constructor(private readonly executor: FlowBatchRpcExecutor) {}

  rememberOperation(operationId: string, projectId: string): void {
    if (!operationId) return;
    setBounded(this.operationProjects, operationId, projectId);
  }

  async pollMedia(mediaId: string, projectId?: string, expectedType?: 'IMAGE' | 'VIDEO'): Promise<FlowBatchVideoPollResult> {
    let direct: FlowBatchMediaUrls;
    try {
      direct = await this.readMedia(mediaId);
    } catch (error) {
      const fallback = await this.resolveVideoViaListing(mediaId, projectId);
      if (fallback) {
        return {
          status: 'SUCCESSFUL',
          projectId,
          mediaId,
          mediaType: 'VIDEO',
          url: fallback.video,
          posterUrl: fallback.image,
        };
      }
      throw error;
    }

    if (direct.video) {
      return {
        status: 'SUCCESSFUL',
        projectId,
        mediaId,
        mediaType: 'VIDEO',
        url: direct.video,
        posterUrl: direct.image,
      };
    }

    if (direct.image && expectedType === 'IMAGE') {
      return {
        status: 'SUCCESSFUL',
        projectId,
        mediaId,
        mediaType: 'IMAGE',
        url: direct.image,
        posterUrl: direct.image,
      };
    }

    return {
      status: 'PENDING',
      projectId,
      mediaId,
      posterUrl: direct.image,
    };
  }

  private async readMedia(id: string): Promise<FlowBatchMediaUrls> {
    const raw = await this.executor.run(
      FLOW_BATCH_RPC.MEDIA,
      buildFlowMediaRequest(id),
    );
    const payload = firstFlowBatchPayload(raw, FLOW_BATCH_RPC.MEDIA);
    return readFlowMediaUrls(payload, id);
  }

  /**
   * Single-shot video fallback: resolve the asset id for a workflow media id via
   * the Zzl0ze listing, then read the asset. Returns the urls only when a real
   * video URL is present; otherwise undefined (fail-closed, never fabricated).
   */
  private async resolveVideoViaListing(
    mediaId: string,
    projectId?: string,
  ): Promise<FlowBatchMediaUrls | undefined> {
    if (!projectId) return undefined;

    let assetId: string | undefined;
    try {
      const raw = await this.executor.run(
        FLOW_BATCH_RPC.PROJECT_MEDIA,
        buildFlowProjectMediaRequest(projectId),
      );
      assetId = findFlowVideoAssetId(
        firstFlowBatchPayload(raw, FLOW_BATCH_RPC.PROJECT_MEDIA),
        mediaId,
      );
    } catch {
      // A listing parse/RPC failure degrades to no fallback rather than
      // propagating past the single-shot resolver.
      return undefined;
    }
    if (!assetId) return undefined;

    const urls = await this.readMedia(assetId);
    return urls.video ? urls : undefined;
  }

  async pollOperation(
    operationId: string,
    fallbackProjectId?: string,
  ): Promise<FlowBatchVideoPollResult> {
    const cachedMediaId = this.operationMedia.get(operationId);
    if (cachedMediaId) {
      const result = await this.pollMedia(
        cachedMediaId,
        this.operationProjects.get(operationId) ?? fallbackProjectId,
      );
      return { ...result, operationId };
    }

    const round = (this.operationPolls.get(operationId) ?? 0) + 1;
    setBounded(this.operationPolls, operationId, round);

    let projectId = this.operationProjects.get(operationId) ?? fallbackProjectId;
    let complaint: string | undefined;
    let shouldConsultListing = round % 3 === 0;

    let operation: ReturnType<typeof readFlowOperation> | undefined;
    try {
      const raw = await this.executor.run(
        FLOW_BATCH_RPC.OPERATION,
        buildFlowOperationRequest(operationId),
      );
      operation = readFlowOperation(
        firstFlowBatchPayload(raw, FLOW_BATCH_RPC.OPERATION),
      );
    } catch {
      // Old/decayed operation handles can stop returning useful poll records
      // while the project listing still knows the finished media.
      shouldConsultListing = true;
    }

    if (operation) {
      if (fallbackProjectId && operation.projectId && operation.projectId !== fallbackProjectId) {
        throw new FlowBatchProtocolError(
          `Operation ${operationId} belongs to project ${operation.projectId}, expected ${fallbackProjectId}`,
        );
      }
      complaint = operation.error;
      projectId = operation.projectId ?? projectId;
      if (projectId) this.rememberOperation(operationId, projectId);
      // CAE is the observed terminal state. A complaint is explicitly not
      // terminal: completed jobs have been observed to complain "Media not found."
      // before the project listing exposes their media id.
      shouldConsultListing = shouldConsultListing
        || operation.status === 'CAE'
        || Boolean(operation.error);
    }

    if (!shouldConsultListing || !projectId) {
      return {
        status: 'PENDING',
        operationId,
        projectId,
        complaint,
      };
    }

    const mediaId = await this.findMediaId(operationId, projectId);
    if (!mediaId) {
      return {
        status: 'PENDING',
        operationId,
        projectId,
        complaint,
      };
    }

    setBounded(this.operationMedia, operationId, mediaId);
    this.operationPolls.delete(operationId);
    const result = await this.pollMedia(mediaId, projectId);
    return {
      ...result,
      operationId,
      complaint,
    };
  }

  private async findMediaId(operationId: string, projectId: string): Promise<string | undefined> {
    const raw = await this.executor.run(
      FLOW_BATCH_RPC.PROJECT_MEDIA,
      buildFlowProjectMediaRequest(projectId),
      { match: operationId },
    );

    // FlowBatchPageTransport can return only the ~800-byte match window for
    // the huge project listing. Try the raw scanner first; if an executor
    // returned a complete envelope, parse it as a fallback.
    const fromWindow = findFlowMediaIdInText(raw, operationId);
    if (fromWindow) return fromWindow;

    try {
      return findFlowMediaId(
        firstFlowBatchPayload(raw, FLOW_BATCH_RPC.PROJECT_MEDIA),
        operationId,
      );
    } catch {
      return undefined;
    }
  }
}
