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
      if (expectedType === 'IMAGE') {
        const imgFallback = await this.resolveImageViaListing(mediaId, projectId);
        if (imgFallback?.image) {
          return {
            status: 'SUCCESSFUL',
            projectId,
            mediaId,
            mediaType: 'IMAGE',
            url: imgFallback.image,
            posterUrl: imgFallback.image,
          };
        }
      }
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

    if (expectedType === 'IMAGE') {
      const isBareUnsignedFlowImage = Boolean(
        direct.image
        && direct.image.startsWith('https://flow-content.google/image/')
        && !direct.image.includes('?'),
      );
      if (!direct.image || isBareUnsignedFlowImage) {
        const imgFallback = await this.resolveImageViaListing(mediaId, projectId);
        if (imgFallback?.image) {
          return {
            status: 'SUCCESSFUL',
            projectId,
            mediaId,
            mediaType: 'IMAGE',
            url: imgFallback.image,
            posterUrl: imgFallback.image,
          };
        }
      }
      if (direct.image) {
        return {
          status: 'SUCCESSFUL',
          projectId,
          mediaId,
          mediaType: 'IMAGE',
          url: direct.image,
          posterUrl: direct.image,
        };
      }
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

  private async resolveImageViaListing(
    mediaId: string,
    projectId?: string,
  ): Promise<FlowBatchMediaUrls | undefined> {
    if (!projectId) return undefined;
    try {
      const raw = await this.executor.run(
        FLOW_BATCH_RPC.PROJECT_MEDIA,
        buildFlowProjectMediaRequest(projectId),
      );
      const listing = firstFlowBatchPayload(raw, FLOW_BATCH_RPC.PROJECT_MEDIA);
      if (!Array.isArray(listing)) return undefined;
      const targetLower = mediaId.toLowerCase();
      const assets = Array.isArray(listing[2]) ? listing[2] : [];
      const exactRecord = assets.find(
        (rec): rec is unknown[] =>
          Array.isArray(rec)
          && rec[1] === projectId
          && typeof rec[0] === 'string'
          && rec[0].toLowerCase() === targetLower,
      );
      if (exactRecord) {
        // Also check if record[2] holds a distinct underlying media asset UUID for as29s.
        const secondaryId = typeof exactRecord[2] === 'string' && /^[0-9a-f-]{36}$/i.test(exactRecord[2])
          ? exactRecord[2]
          : undefined;
        if (secondaryId && secondaryId.toLowerCase() !== targetLower) {
          const secondaryUrls = await this.readMedia(secondaryId).catch(() => undefined);
          if (secondaryUrls?.image && (!secondaryUrls.image.startsWith('https://flow-content.google/image/') || secondaryUrls.image.includes('?'))) {
            return { mediaId, image: secondaryUrls.image };
          }
        }
        const fromRecord = readFlowMediaUrls(exactRecord, mediaId);
        if (fromRecord.image) return fromRecord;
      }
      const mappedAssetId = findFlowVideoAssetId(listing, mediaId);
      if (mappedAssetId && mappedAssetId.toLowerCase() !== targetLower) {
        const urls = await this.readMedia(mappedAssetId).catch(() => undefined);
        if (urls?.image) return { mediaId, image: urls.image };
      }
      return undefined;
    } catch {
      return undefined;
    }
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
