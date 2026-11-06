// Sticky Run-transport fallback: after Google Flow refuses the batch RPC path, later Runs use Flow UI.
// The refused node itself is never resubmitted (see mayFallbackFromBatch); only future Runs switch.

export const BATCH_REFUSED_KEY = 'flowgraph.transport.batchRpcRefused.v1';
// Account-level refusals tend to clear over time, so the batch path is tried again after this window.
export const BATCH_REFUSED_TTL_MS = 24 * 60 * 60 * 1000;

const REFUSAL_REASONS = new Set(['BATCH_RPC_ERROR', 'PUBLIC_ERROR_UNUSUAL_ACTIVITY']);

type TransportStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type RunTransport = 'BATCH_RPC' | 'FLOW_UI';

export function isBatchRefusal(error: { code?: string; reason?: string; message?: string } | undefined): boolean {
  if (!error) return false;
  if (error.reason && REFUSAL_REASONS.has(error.reason)) return true;
  return error.code === 'PROVIDER_ERROR' && /BATCH_RPC_ERROR|PUBLIC_ERROR_UNUSUAL_ACTIVITY/.test(error.message ?? '');
}

export function markBatchRefused(storage: TransportStorage, now = Date.now()): void {
  try {
    storage.setItem(BATCH_REFUSED_KEY, JSON.stringify({ at: now }));
  } catch {
    // Storage full or unavailable: the next Run simply tries batch again.
  }
}

export function clearBatchRefused(storage: TransportStorage): void {
  try {
    storage.removeItem(BATCH_REFUSED_KEY);
  } catch {
    // Nothing to clear.
  }
}

export function isBatchRefused(storage: TransportStorage, now = Date.now()): boolean {
  let raw: string | null;
  try {
    raw = storage.getItem(BATCH_REFUSED_KEY);
  } catch {
    return false;
  }
  if (!raw) return false;
  let at: unknown;
  try {
    at = (JSON.parse(raw) as { at?: unknown })?.at;
  } catch {
    at = undefined;
  }
  if (typeof at !== 'number' || !Number.isFinite(at) || at > now || now - at >= BATCH_REFUSED_TTL_MS) {
    clearBatchRefused(storage);
    return false;
  }
  return true;
}

/** An explicit choice always wins; otherwise a recent batch refusal routes the Run through Flow UI. */
export function resolveRunTransport(
  forceTransport: RunTransport | undefined,
  storage: TransportStorage,
  now = Date.now(),
): { transport: RunTransport | undefined; stickyFlowUi: boolean } {
  if (forceTransport) return { transport: forceTransport, stickyFlowUi: false };
  if (isBatchRefused(storage, now)) return { transport: 'FLOW_UI', stickyFlowUi: true };
  return { transport: undefined, stickyFlowUi: false };
}
