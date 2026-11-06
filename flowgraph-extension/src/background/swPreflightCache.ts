// swPreflightCache.ts - small in-memory caches that remove redundant preflight
// work (redundancy audit 2026-10-30). Kept separate from service-worker.ts so
// the policy is unit tested.

// Batch/RPC generation needs a labs.google session. When that route fails with
// a fallback-eligible error (e.g. auth/session HTTP 410), every later node would
// re-probe it before falling back to Flow UI. Skip it for a cooldown instead.
export const BATCH_ROUTE_COOLDOWN_MS = 10 * 60 * 1000;
let batchRouteDownUntil = 0;

export function batchRouteAllowed(now = Date.now()): boolean {
  return now >= batchRouteDownUntil;
}

export function noteBatchRouteUnavailable(now = Date.now()): void {
  batchRouteDownUntil = now + BATCH_ROUTE_COOLDOWN_MS;
}

export function resetBatchRouteCircuit(): void {
  batchRouteDownUntil = 0;
}

// A model switch costs ~1-8s because the compact chip hides the model name and
// Settings must be opened to read it. Within one generation the model is
// verified in preflight and again right before Generate; reuse a very recent
// proof for the same tab, model and URL. Mode switches clear it.
export const MODEL_PROOF_TTL_MS = 20_000;
type ModelProof = { tabId: number; model: string; url: string; at: number };
let modelProof: ModelProof | null = null;

export function rememberModelProof(proof: ModelProof): void {
  modelProof = proof;
}

export function hasFreshModelProof(tabId: number, model: string, url: string, now = Date.now()): boolean {
  return Boolean(modelProof)
    && modelProof!.tabId === tabId
    && modelProof!.model === model
    && modelProof!.url === url
    && now - modelProof!.at < MODEL_PROOF_TTL_MS;
}

export function clearModelProof(): void {
  modelProof = null;
}