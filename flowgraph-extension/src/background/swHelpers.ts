// swHelpers.ts — Pure, stateless helpers extracted from service-worker.ts.
//
// These functions touch NO module-level state (no session/token, no project id,
// no Maps/Sets) and perform no I/O, so they are safe to share and unit-test in
// isolation. DO NOT import service-worker.ts from here (circular dependency risk).

/**
 * Create a normalized bridge error carrying a stable `code` and a `retryable`
 * flag that the message router maps into a BridgeResponse. Kept free of any
 * provider/session side effects (unlike providerError, which mutates session).
 */
export function bridgeError(
  code: string,
  message: string,
  retryable: boolean,
): Error & { code: string; retryable: boolean } {
  const error = new Error(message) as Error & { code: string; retryable: boolean };
  error.code = code;
  error.retryable = retryable;
  return error;
}

/**
 * Extract the Google Flow project UUID from a page URL.
 *
 * A project surface carries the UUID in its path (`/project/<uuid>`). Reading it
 * from the real tab URL lets the worker report a definitive gate state even when
 * the content-script relay has not finished injecting after a navigation.
 */
export function projectIdFromUrl(url: string): string | undefined {
  const match = url.match(/\/project\/([0-9a-f-]{36})/i);
  return match?.[1] ?? undefined;
}

/**
 * Whether a URL is a Google Flow surface.
 *
 * Google migrated Flow from labs.google/fx to flow.google.com; both surfaces are
 * accepted so the bridge keeps working during and after the migration.
 */
/** Build a Flow project URL while preserving the Google account slot of the actual tab.
 * Never silently navigate an /u/N session to the default account. */
export function flowProjectUrlForTab(tabUrl: string, projectId: string): string {
  const page = new URL(tabUrl);
  if (page.protocol !== 'https:' || page.hostname !== 'flow.google.com' || page.port || page.username || page.password) {
    throw bridgeError('FLOW_ACCOUNT_UNVERIFIED', 'An active Google Flow account tab is required.', false);
  }
  const validId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(projectId);
  if (!validId) throw bridgeError('INVALID_PROJECT', 'A valid project ID is required.', false);
  if (/^\/404(?:\/|$)/.test(page.pathname)) {
    throw bridgeError('FLOW_ACCOUNT_UNVERIFIED', 'Flow is on a 404 page; account identity cannot be trusted.', false);
  }
  const slot = page.pathname.match(/^\/u\/(\d+)(?:\/|$)/)?.[1];
  return `https://flow.google.com/${slot === undefined ? '' : `u/${slot}/`}project/${projectId}`;
}

export function isFlowUrl(url: string): boolean {
  return url.includes('labs.google/fx') || /^https:\/\/(www\.)?flow\.google\.com\//.test(url);
}

/**
 * Normalize a FLOWGRAPH_* request type into a short telemetry action label,
 * e.g. `FLOWGRAPH_SYNC_SET_MODE` -> `sync:set:mode`, `FLOWGRAPH_GENERATE` ->
 * `generate`. Pure string transform used by focus-steal telemetry.
 */
export function focusTelemetryAction(type: string): string {
  if (type.startsWith('FLOWGRAPH_SYNC_')) {
    return `sync:${type.replace(/^FLOWGRAPH_SYNC_/, '').toLowerCase()}`;
  }
  return type.replace(/^FLOWGRAPH_/, '').toLowerCase().replaceAll('_', ':');
}

/**
 * Map a provider media-generation status enum to the normalized status the UI
 * consumes. Unknown/intermediate values collapse to 'UNKNOWN'.
 */
export function mapMediaStatus(
  st: string,
): 'ACTIVE' | 'SUCCESSFUL' | 'FAILED' | 'CANCELED' | 'UNKNOWN' {
  if (st === 'MEDIA_GENERATION_STATUS_ACTIVE' || st === 'MEDIA_GENERATION_STATUS_PROCESSING')
    return 'ACTIVE';
  if (st === 'MEDIA_GENERATION_STATUS_SUCCESSFUL' || st === 'MEDIA_GENERATION_STATUS_COMPLETE')
    return 'SUCCESSFUL';
  if (st === 'MEDIA_GENERATION_STATUS_FAILED') return 'FAILED';
  if (st === 'MEDIA_GENERATION_STATUS_CANCELED') return 'CANCELED';
  return 'UNKNOWN';
}
