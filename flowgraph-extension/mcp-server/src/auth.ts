import { createHash, timingSafeEqual } from 'node:crypto';

function sha256Bytes(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function timingSafeEqualSecret(a: string, b: string): boolean {
  if (!a || !b) return false;
  return timingSafeEqual(sha256Bytes(a), sha256Bytes(b));
}

export function extractBearerToken(authorizationHeader: string | string[] | undefined): string {
  const raw = Array.isArray(authorizationHeader) ? authorizationHeader[0] : authorizationHeader;
  if (typeof raw !== 'string') return '';
  const match = raw.trim().match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? '';
}

export function isAuthorizedBearerHeader(
  authorizationHeader: string | string[] | undefined,
  authEnabled: boolean,
  expectedToken: string,
): boolean {
  if (!authEnabled) return true;
  const candidate = extractBearerToken(authorizationHeader);
  const expected = expectedToken.trim();
  if (!candidate || !expected) return false;
  return timingSafeEqualSecret(candidate, expected);
}

export function isAuthorizedBridgeToken(
  candidateToken: string | undefined,
  authEnabled: boolean,
  expectedToken: string,
): boolean {
  if (!authEnabled) return true;
  const candidate = typeof candidateToken === 'string' ? candidateToken.trim() : '';
  const expected = expectedToken.trim();
  if (!candidate || !expected) return false;
  return timingSafeEqualSecret(candidate, expected);
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

function parseHostHeaderName(rawHeader: string): string | null {
  const trimmed = rawHeader.trim();
  if (!trimmed) return null;
  let hostPart: string;
  let portPart: string | undefined;

  if (trimmed.startsWith('[')) {
    const match = /^(\[[0-9a-fA-F:.]+\])(?::(\d{1,5}))?$/.exec(trimmed);
    if (!match?.[1]) return null;
    hostPart = match[1].toLowerCase();
    portPart = match[2];
  } else {
    const match = /^([^:/\s[\]]+)(?::(\d{1,5}))?$/.exec(trimmed);
    if (!match?.[1]) return null;
    hostPart = match[1].toLowerCase();
    portPart = match[2];
  }

  if (portPart !== undefined) {
    const port = Number(portPart);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  }
  return hostPart;
}

/**
 * Validates HTTP/WS `Host` header against loopback (`127.0.0.1`, `localhost`, `[::1]`)
 * and `configuredHttpHost` (with optional `:port`) to block DNS-rebinding attacks.
 */
export function isAllowedHostHeader(
  hostHeader: string | string[] | undefined,
  configuredHttpHost = '127.0.0.1',
): boolean {
  if (typeof hostHeader !== 'string') return false;
  const hostName = parseHostHeaderName(hostHeader);
  if (!hostName) return false;
  if (LOOPBACK_HOSTS.has(hostName)) return true;

  const cfg = configuredHttpHost.trim().toLowerCase();
  if (!cfg) return false;
  if (hostName === cfg) return true;
  if (cfg === '::1' && hostName === '[::1]') return true;
  if (!cfg.startsWith('[') && cfg.includes(':') && hostName === `[${cfg}]`) return true;
  return false;
}

/**
 * Validates browser `Origin` header:
 * - Non-browser clients (`originHeader === undefined`) are permitted once `Host` passes.
 * - Any request carrying an `Origin` header (including `Origin: null`) is only permitted
 *   if it comes from `chrome-extension://<id>` or an explicit entry in `allowedOrigins`.
 */
export function isAllowedOriginHeader(
  originHeader: string | string[] | undefined,
  allowedOrigins: readonly string[] = [],
): boolean {
  if (originHeader === undefined) return true;
  if (typeof originHeader !== 'string') return false;
  const origin = originHeader.trim();
  if (!origin || origin === 'null') {
    return false;
  }
  if (/^chrome-extension:\/\/[a-z0-9_-]+$/i.test(origin)) {
    return true;
  }
  return allowedOrigins.includes(origin);
}

