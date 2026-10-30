// swSyncTypes.ts — Realtime sync message classification (pure constants).
import type { BridgeRequest } from '../shared/bridge';

export const SYNC_WRITE_TYPES = new Set<string>([
  'FLOWGRAPH_SYNC_SET_PROMPT',
  'FLOWGRAPH_SYNC_SET_MODE',
  'FLOWGRAPH_SYNC_SET_MODEL',
  'FLOWGRAPH_SYNC_SET_ASPECT_RATIO',
  'FLOWGRAPH_SYNC_SET_BATCH',
  'FLOWGRAPH_SYNC_SET_BATCH_COUNT',
  'FLOWGRAPH_SYNC_SET_DURATION',
  'FLOWGRAPH_SYNC_SET_SEED',
  'FLOWGRAPH_SYNC_SET_RESOLUTION',
  'FLOWGRAPH_SYNC_BIND_MEDIA',
  'FLOWGRAPH_SYNC_START_FRAME',
  'FLOWGRAPH_SYNC_END_FRAME',
  'FLOWGRAPH_SYNC_REFERENCE_MEDIA',
  'FLOWGRAPH_SYNC_GENERATE',
  'FLOWGRAPH_SYNC_CANCEL',
]);

export const SYNC_RELAY_TYPES = new Set<string>(['FLOWGRAPH_SYNC_EVENT', 'FLOWGRAPH_SYNC_STATE']);

// Background-safe: never auto-activate the Flow tab when Studio canvas syncs.
export const SYNC_FOREGROUND_TYPES = new Set<string>([]);

/**
 * Sync writes are request/response for the active Flow tab; sync notifications
 * are best-effort Studio broadcasts. Keep them out of handleRequest so a
 * content-script notification is not re-routed through the request switch.
 */
export function isSyncRelayMessage(message: unknown): message is BridgeRequest {
  const type = (message as { type?: unknown } | null)?.type;
  return typeof type === 'string' && (SYNC_WRITE_TYPES.has(type) || SYNC_RELAY_TYPES.has(type));
}
