// Shared sanitization, secret-redaction, and URL-scheme helpers.
// Pure module: zero chrome.*, DOM, or external imports.

const PRIVATE_KEY_RE =
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g;
const AUTH_SCHEME_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const API_KEY_TOKEN_RE =
  /\b(?:sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{25,}|ya29\.[A-Za-z0-9._-]{15,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;
const COOKIE_PREFIX_RE = /\b(?:__Secure|__Host)-[A-Za-z0-9_.-]+=[^\s;,"']+/gi;
const KV_SECRET_RE =
  /(^|[\s;,{(])(["']?(?:cookie|set-cookie|authorization|x-api-key|access_token|refresh_token|id_token|recaptchaToken|mcpAuthToken|mcp_auth_token|aiApiKey|ai_api_key|apiKey|api_key)["']?\s*[:=]\s*["']?)([^\s,;}"']+)/gi;
const SIGNED_QUERY_PARAM_RE =
  /([?&](?:token|access_token|refresh_token|id_token|api_key|apikey|key|auth|signature|x-goog-signature|googleaccessid|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^&\s"'<>]+/gi;

function isInvisibleOrDisallowedControl(code: number, preserveNewlines: boolean): boolean {
  if (preserveNewlines && (code === 0x09 || code === 0x0a || code === 0x0d)) {
    return false;
  }
  if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
    return true;
  }
  return (
    code === 0x00ad ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    code === 0xfeff
  );
}

/**
 * Strip ASCII/C1 control characters and invisible Unicode formatting/BiDi override
 * codepoints (such as zero-width spaces and Trojan Source directional overrides).
 */
export function stripInvisibleAndControlChars(
  input: string,
  options: { preserveNewlines?: boolean } = {},
): string {
  const preserveNewlines = options.preserveNewlines === true;
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (!isInvisibleOrDisallowedControl(code, preserveNewlines)) {
      out += input[i];
    }
  }
  return out;
}

/**
 * Redact accidental bearer tokens, API keys, JWTs, cookies, and signed-URL
 * query credentials from error messages and diagnostics before crossing boundaries.
 */
export function redactSensitiveText(input: string): string {
  const cleaned = stripInvisibleAndControlChars(String(input ?? ''), { preserveNewlines: true });
  return cleaned
    .replace(PRIVATE_KEY_RE, '[REDACTED_PRIVATE_KEY]')
    .replace(JWT_RE, '[REDACTED_JWT]')
    .replace(AUTH_SCHEME_RE, '$1 [REDACTED]')
    .replace(API_KEY_TOKEN_RE, '[REDACTED_KEY]')
    .replace(COOKIE_PREFIX_RE, '[REDACTED_COOKIE]')
    .replace(KV_SECRET_RE, '$1$2[REDACTED]')
    .replace(SIGNED_QUERY_PARAM_RE, '$1[REDACTED]');
}

/**
 * Validate a strict HTTPS URL with no embedded credentials or unexpected ports,
 * optionally restricted to an explicit lowercase hostname allowlist.
 */
export function isSafeHttpsUrl(rawUrl: string, allowedHosts?: ReadonlySet<string>): boolean {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
    return false;
  }
  if (allowedHosts && !allowedHosts.has(parsed.hostname.toLowerCase())) {
    return false;
  }
  return true;
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_DATA_MEDIA_RE = /^data:(?:video\/(?:mp4|webm)|audio\/(?:mpeg|mp3|wav|ogg|webm));base64,[A-Za-z0-9+/=]+$/i;

/**
 * Allowlist safe media URLs for UI rendering/opening (`https:`, `blob:`, strict
 * raster/video/audio base64 `data:` URIs, or extension-relative paths). Blocks
 * `javascript:`, `vbscript:`, `file:`, `data:text/html`, and `data:image/svg+xml`.
 */
export function isSafeMediaDisplayUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('./') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed === stripInvisibleAndControlChars(trimmed);
  }
  if (trimmed.startsWith('blob:')) {
    return !/\s/.test(trimmed) && trimmed === stripInvisibleAndControlChars(trimmed);
  }
  if (trimmed.startsWith('data:')) {
    return SAFE_DATA_IMAGE_RE.test(trimmed) || SAFE_DATA_MEDIA_RE.test(trimmed);
  }
  return isSafeHttpsUrl(trimmed);
}
