import {
  FLOW_BATCH_RPC,
  buildFlowMediaRequest,
  firstFlowBatchPayload,
} from '../adapters/google-flow/batch/FlowBatchProtocol';

type ReadMedia = (rpcId: string, request: string, mediaId: string) => Promise<string>;

function hasMediaUrl(value: unknown, mediaId: string | undefined, kind: 'image' | 'video'): boolean {
  if (typeof value === 'string') {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname === 'flow-content.google'
        && (mediaId ? url.pathname === `/${kind}/${mediaId}` : url.pathname.startsWith(`/${kind}/`));
    } catch { return false; }
  }
  return Array.isArray(value) && value.some(child => hasMediaUrl(child, mediaId, kind));
}

/** Only the provider's exact media record can attest image/project membership. */
export async function verifyT2iProviderMembership(
  projectId: string,
  mediaIds: string[],
  readMedia: ReadMedia,
): Promise<boolean> {
  if (!projectId || !mediaIds.length || mediaIds.some(id => !id?.trim())
    || new Set(mediaIds).size !== mediaIds.length) return false;
  try {
    for (const id of mediaIds) {
      const raw = await readMedia(FLOW_BATCH_RPC.MEDIA, buildFlowMediaRequest(id), id);
      const record = firstFlowBatchPayload(raw, FLOW_BATCH_RPC.MEDIA);
      if (!Array.isArray(record) || record[0] !== id || record[1] !== projectId
        || !hasMediaUrl(record, id, 'image') || hasMediaUrl(record, undefined, 'video')) return false;
    }
    return true;
  } catch {
    // Provider errors and bodies are never carried across the bridge.
    return false;
  }
}
