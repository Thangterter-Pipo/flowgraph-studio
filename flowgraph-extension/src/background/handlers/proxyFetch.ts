// Proxy fetch handler — enforces HTTPS, allowlist or granted optional host permissions,
// strips sensitive headers across redirects, and bounds response bytes and timeout.
import { makeError, makeResponse, type BridgeResponse } from '../../shared/bridge';
import { PROXY_FETCH_ALLOWED_HOSTS } from '../swConstants';

export type ProxyTargetValidationResult =
  | { ok: true; url: URL }
  | { ok: false; code: 'INVALID_INPUT' | 'FORBIDDEN'; message: string };

export interface ProxyFetchDeps {
  fetchFn?: typeof fetch;
  hasOriginPermission?: (originPattern: string) => Promise<boolean>;
}

const MAX_PROXY_RESPONSE_BYTES = 8 * 1024 * 1024;
const PROXY_TIMEOUT_MS = 180_000;
const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);
const BLOCKED_REQUEST_HEADERS = new Set(['cookie', 'host', 'origin', 'referer']);
const REDIRECT_SENSITIVE_HEADERS = new Set(['authorization', 'x-api-key', 'x-goog-api-key']);

async function defaultHasOriginPermission(originPattern: string): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.permissions?.contains) return false;
  try {
    return Boolean(await chrome.permissions.contains({ origins: [originPattern] }));
  } catch {
    return false;
  }
}

export async function validateProxyTarget(
  rawUrl: string,
  base?: URL,
  hasOriginPermission: (originPattern: string) => Promise<boolean> = defaultHasOriginPermission,
): Promise<ProxyTargetValidationResult> {
  let parsed: URL;
  try {
    parsed = base ? new URL(rawUrl, base) : new URL(rawUrl);
  } catch {
    return { ok: false, code: 'INVALID_INPUT', message: 'Proxy fetch URL is invalid.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'FORBIDDEN', message: 'Proxy fetch blocked: embedded URL credentials are not allowed.' };
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
  if (isLocal) {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, code: 'FORBIDDEN', message: `Proxy fetch blocked for unsupported scheme: ${parsed.protocol}` };
    }
    return { ok: true, url: parsed };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, code: 'FORBIDDEN', message: `Proxy fetch blocked for insecure remote scheme: ${parsed.protocol}` };
  }
  const allowlisted = PROXY_FETCH_ALLOWED_HOSTS.has(host);
  const permitted = allowlisted || (await hasOriginPermission(`${parsed.origin}/*`));
  if (!permitted) {
    return { ok: false, code: 'FORBIDDEN', message: `Proxy fetch blocked for non-allowlisted host: ${parsed.hostname}` };
  }
  return { ok: true, url: parsed };
}

export async function handleProxyFetch(
  requestId: string,
  rawPayload: unknown,
  deps: ProxyFetchDeps = {},
): Promise<BridgeResponse> {
  const payload = rawPayload as {
    url?: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } | undefined;
  if (!payload || typeof payload.url !== 'string' || !payload.url.trim()) {
    return makeError(requestId, 'INVALID_INPUT', 'Proxy fetch URL is required.', false);
  }

  const fetchFn = deps.fetchFn ?? fetch;
  const hasOriginPermission = deps.hasOriginPermission ?? defaultHasOriginPermission;

  const initialCheck = await validateProxyTarget(payload.url.trim(), undefined, hasOriginPermission);
  if (!initialCheck.ok) {
    return makeError(requestId, initialCheck.code, initialCheck.message, false);
  }

  const method = typeof payload.method === 'string' && payload.method.trim()
    ? payload.method.trim().toUpperCase()
    : 'GET';
  if (!ALLOWED_METHODS.has(method)) {
    return makeError(requestId, 'INVALID_INPUT', `Unsupported HTTP method: ${method}`, false);
  }

  const cleanHeaders: Record<string, string> = {};
  if (payload.headers && typeof payload.headers === 'object') {
    for (const [k, v] of Object.entries(payload.headers)) {
      if (BLOCKED_REQUEST_HEADERS.has(k.toLowerCase())) continue;
      if (typeof v === 'string') cleanHeaders[k] = v;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
  try {
    let currentUrl = initialCheck.url;
    let currentMethod = method;
    let currentHeaders = cleanHeaders;
    let currentBody = currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : payload.body;
    let response: Response | undefined;

    for (let hop = 0; hop <= 2; hop += 1) {
      response = await fetchFn(currentUrl.toString(), {
        method: currentMethod,
        headers: currentHeaders,
        body: currentBody,
        credentials: 'omit',
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.type === 'opaqueredirect') {
        return makeError(requestId, 'FORBIDDEN', 'Proxy fetch blocked opaque redirect.', false);
      }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === 2) {
          return makeError(requestId, 'FORBIDDEN', 'Proxy fetch blocked unsafe or excessive redirect.', false);
        }
        const nextCheck = await validateProxyTarget(location, currentUrl, hasOriginPermission);
        if (!nextCheck.ok) {
          return makeError(requestId, nextCheck.code, nextCheck.message, false);
        }
        if (nextCheck.url.hostname.toLowerCase() !== currentUrl.hostname.toLowerCase()) {
          const stripped: Record<string, string> = {};
          for (const [k, v] of Object.entries(currentHeaders)) {
            if (REDIRECT_SENSITIVE_HEADERS.has(k.toLowerCase())) continue;
            stripped[k] = v;
          }
          currentHeaders = stripped;
        }
        if (
          (response.status === 301 || response.status === 302 || response.status === 303)
          && currentMethod !== 'GET'
          && currentMethod !== 'HEAD'
        ) {
          currentMethod = 'GET';
          currentBody = undefined;
        }
        currentUrl = nextCheck.url;
        continue;
      }
      break;
    }

    if (!response) {
      return makeError(requestId, 'PROXY_FAILED', 'Proxy fetch did not produce a response.', false);
    }

    let text = '';
    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let totalBytes = 0;
      const parts: string[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_PROXY_RESPONSE_BYTES) {
            await reader.cancel().catch(() => {});
            return makeError(requestId, 'RESPONSE_TOO_LARGE', 'Proxy response exceeded 8MB limit.', false);
          }
          parts.push(decoder.decode(value, { stream: true }));
        }
      }
      parts.push(decoder.decode());
      text = parts.join('');
    } else {
      text = await response.text();
      if (text.length > MAX_PROXY_RESPONSE_BYTES) {
        return makeError(requestId, 'RESPONSE_TOO_LARGE', 'Proxy response exceeded 8MB limit.', false);
      }
    }

    return makeResponse(requestId, {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      text,
    });
  } finally {
    clearTimeout(timer);
  }
}
