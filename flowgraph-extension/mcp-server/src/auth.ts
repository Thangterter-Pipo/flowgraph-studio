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
