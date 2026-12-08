import { lookup as dnsLookup } from 'node:dns/promises';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { request as httpRequest, type ClientRequestArgs, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { basename, extname, isAbsolute, relative, resolve } from 'node:path';
import { BridgeInvocationError } from './studioBridgeTypes.js';

export const MAX_MCP_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_MCP_AUDIO_BYTES = 35 * 1024 * 1024;

export interface MediaLoadOptions {
  transport?: 'stdio' | 'http';
  allowedMediaDir?: string;
  dnsLookupFn?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  /** Unit-test-only observer invoked inside http.request's custom lookup callback. */
  onPinnedLookupForTest?: (pinnedAddress: string, pinnedFamily: 4 | 6) => string | void;
  timeoutMs?: number;
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'audio/aac',
  'audio/flac',
]);

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.m4v': 'video/x-m4v',
  '.webm': 'video/webm',
};

function normalizeMime(raw?: string): string {
  const clean = (raw || '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (clean === 'image/jpg') return 'image/jpeg';
  if (clean === 'audio/mp3') return 'audio/mpeg';
  if (clean === 'audio/x-wav' || clean === 'audio/wave') return 'audio/wav';
  if (clean === 'audio/x-m4a' || clean === 'audio/m4a') return 'audio/mp4';
  return clean;
}

function sniffMimeFromMagic(buf: Buffer): string | undefined {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf.length >= 6 && buf.subarray(0, 4).toString('ascii') === 'GIF8') {
    return 'image/gif';
  }
  if (
    buf.length >= 12
    && buf.subarray(0, 4).toString('ascii') === 'RIFF'
    && buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    buf.length >= 12
    && buf.subarray(0, 4).toString('ascii') === 'RIFF'
    && buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'audio/ogg';
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'fLaC') {
    return 'audio/flac';
  }
  if (
    (buf.length >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3')
    || (buf.length >= 2 && buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0)
  ) {
    return 'audio/mpeg';
  }
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'M4A ') return 'audio/mp4';
    return 'video/mp4';
  }
  return undefined;
}

function assertSupportedMediaType(mimeType: string, byteLength: number): void {
  if (mimeType.startsWith('video/')) {
    throw new BridgeInvocationError(
      'LOCAL_VIDEO_UPLOAD_UNSUPPORTED',
      `FlowGraph Studio / Google Flow does not support uploading local video files (${mimeType}) directly as video inputs.`,
      'Upload PNG/JPEG/WEBP/GIF images (for uploadImage, i2v, reference, or interpolation) or MP3/WAV/OGG/M4A/FLAC/AAC audio stems (for prepare_master). To use a video frame, extract a PNG/JPEG frame first.',
    );
  }
  if (ALLOWED_IMAGE_MIMES.has(mimeType)) {
    if (byteLength <= 0 || byteLength > MAX_MCP_IMAGE_BYTES) {
      throw new BridgeInvocationError(
        'MEDIA_SIZE_LIMIT_EXCEEDED',
        `Image size (${byteLength} bytes) must be between 1 byte and ${MAX_MCP_IMAGE_BYTES} bytes (20 MB).`,
      );
    }
    return;
  }
  if (ALLOWED_AUDIO_MIMES.has(mimeType)) {
    if (byteLength <= 0 || byteLength > MAX_MCP_AUDIO_BYTES) {
      throw new BridgeInvocationError(
        'MEDIA_SIZE_LIMIT_EXCEEDED',
        `Audio size (${byteLength} bytes) must be between 1 byte and ${MAX_MCP_AUDIO_BYTES} bytes (35 MB).`,
      );
    }
    return;
  }
  throw new BridgeInvocationError(
    'UNSUPPORTED_MEDIA_TYPE',
    `Unsupported media type "${mimeType || 'unknown'}".`,
    'Supported image types: PNG, JPEG, WEBP, GIF. Supported audio stem types: MP3, WAV, OGG, M4A, AAC, FLAC, WEBM audio.',
  );
}

function isPrivateOrBlockedIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  // Carrier-Grade NAT / Tailscale (100.64.0.0/10 -> 100.64.0.0..100.127.255.255)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // Link-local / cloud metadata (169.254.0.0/16)
  if (a === 169 && b === 254) return true;
  // RFC1918 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) return true;
  // IETF protocol assignments & TEST-NET-1
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  // RFC1918 192.168.0.0/16
  if (a === 192 && b === 168) return true;
  // Benchmark 198.18.0.0/15 & TEST-NET-2 198.51.100.0/24
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true;
  // TEST-NET-3 203.0.113.0/24
  if (a === 203 && b === 0 && c === 113) return true;
  // Multicast / reserved / broadcast (224.0.0.0/4+)
  if (a >= 224) return true;
  return false;
}

export function parseIpv6Hextets(rawIp: string): number[] | null {
  let clean = rawIp.trim().toLowerCase();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  if (!clean || clean.includes('%')) return null;

  // Expand trailing embedded IPv4 dotted-quad (e.g. ::ffff:127.0.0.1 or 0:0:0:0:0:ffff:100.64.0.1)
  const dotIdx = clean.indexOf('.');
  if (dotIdx >= 0) {
    const lastColon = clean.lastIndexOf(':', dotIdx);
    if (lastColon < 0) return null;
    const ipv4Part = clean.slice(lastColon + 1);
    if (isIP(ipv4Part) !== 4) return null;
    const octets = ipv4Part.split('.').map(Number);
    const hi = ((octets[0]! << 8) | octets[1]!).toString(16);
    const lo = ((octets[2]! << 8) | octets[3]!).toString(16);
    clean = `${clean.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const dblParts = clean.split('::');
  if (dblParts.length > 2) return null;
  const left = dblParts[0] ? dblParts[0].split(':') : [];
  const right = dblParts.length === 2 && dblParts[1] ? dblParts[1].split(':') : [];

  let groups: string[];
  if (dblParts.length === 1) {
    if (left.length !== 8) return null;
    groups = left;
  } else {
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  }

  if (groups.length !== 8) return null;
  const hextets: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    hextets.push(Number.parseInt(g, 16));
  }
  return hextets;
}

function isEmbeddedIpv4HextetsBlocked(hi: number, lo: number): boolean {
  return isPrivateOrBlockedIpv4Octets((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
}

export function isPrivateOrBlockedIp(ip: string): boolean {
  let clean = ip.trim();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  if (!clean || clean.includes('%')) return true;

  if (isIP(clean) === 4) {
    const parts = clean.split('.').map(Number);
    return isPrivateOrBlockedIpv4Octets(
      parts[0] ?? -1,
      parts[1] ?? -1,
      parts[2] ?? -1,
      parts[3] ?? -1,
    );
  }

  const h = parseIpv6Hextets(clean);
  if (!h || h.length !== 8) return true;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];

  // ::/128 (unspecified) and ::1/128 (loopback)
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0 && h6 === 0 && (h7 === 0 || h7 === 1)) {
    return true;
  }
  // IPv4-mapped IPv6 ::ffff:0:0/96 (canonical, expanded 0:0:0:0:0:ffff:..., or hex ::ffff:7f00:1)
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return isEmbeddedIpv4HextetsBlocked(h6, h7);
  }
  // SIIT IPv4-translated ::ffff:0:0:0/96
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0xffff && h5 === 0) {
    return isEmbeddedIpv4HextetsBlocked(h6, h7);
  }
  // IPv4-compatible ::/96
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    return isEmbeddedIpv4HextetsBlocked(h6, h7);
  }
  // NAT64 64:ff9b::/96 and 64:ff9b:1::/48
  if (
    h0 === 0x0064
    && h1 === 0xff9b
    && ((h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) || h2 === 1)
  ) {
    return isEmbeddedIpv4HextetsBlocked(h6, h7);
  }
  // 6to4 2002::/16 (embeds IPv4 in h1:h2)
  if (h0 === 0x2002) {
    return isEmbeddedIpv4HextetsBlocked(h1, h2);
  }
  // Unique Local fc00::/7
  if ((h0 & 0xfe00) === 0xfc00) return true;
  // Link-Local fe80::/10 and deprecated Site-Local fec0::/10
  if ((h0 & 0xffc0) === 0xfe80 || (h0 & 0xffc0) === 0xfec0) return true;
  // Multicast ff00::/8
  if ((h0 & 0xff00) === 0xff00) return true;
  // Documentation 2001:db8::/32
  if (h0 === 0x2001 && h1 === 0x0db8) return true;

  return false;
}

interface PinnedPublicTarget {
  url: URL;
  bareHost: string;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
}

async function resolveAndPinPublicHttpUrl(
  rawUrl: string,
  customLookup?: MediaLoadOptions['dnsLookupFn'],
): Promise<PinnedPublicTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BridgeInvocationError('INVALID_MEDIA_URL', `Invalid media URL: "${rawUrl}".`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BridgeInvocationError(
      'INVALID_MEDIA_URL',
      `Unsupported URL protocol "${parsed.protocol}". Only http: and https: URLs are allowed.`,
    );
  }
  if (parsed.username || parsed.password) {
    throw new BridgeInvocationError('INVALID_MEDIA_URL', 'Media URLs containing embedded credentials are not allowed.');
  }
  const rawHost = parsed.hostname.toLowerCase();
  const bareHost = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  if (!bareHost || bareHost === 'localhost' || bareHost.endsWith('.local') || bareHost.endsWith('.internal')) {
    throw new BridgeInvocationError(
      'BLOCKED_PRIVATE_MEDIA_URL',
      `Refusing to fetch media from private/local host "${rawHost}". Pass a local filePath instead of a loopback URL.`,
    );
  }
  const literalFamily = isIP(bareHost);
  if (literalFamily === 4 || literalFamily === 6) {
    if (isPrivateOrBlockedIp(bareHost)) {
      throw new BridgeInvocationError(
        'BLOCKED_PRIVATE_MEDIA_URL',
        `Refusing to fetch media from private/loopback IP "${rawHost}".`,
      );
    }
    return {
      url: parsed,
      bareHost,
      pinnedAddress: bareHost,
      pinnedFamily: literalFamily,
    };
  }
  try {
    const lookupFn = customLookup ?? ((host: string) => dnsLookup(host, { all: true }));
    const resolved = await lookupFn(bareHost);
    if (!resolved.length || resolved.some((entry) => isPrivateOrBlockedIp(entry.address))) {
      throw new BridgeInvocationError(
        'BLOCKED_PRIVATE_MEDIA_URL',
        `Resolved IP for "${bareHost}" points to a restricted private or loopback network.`,
      );
    }
    const chosen = resolved[0]!;
    const family: 4 | 6 = chosen.family === 6 || isIP(chosen.address) === 6 ? 6 : 4;
    return {
      url: parsed,
      bareHost,
      pinnedAddress: chosen.address,
      pinnedFamily: family,
    };
  } catch (error) {
    if (error instanceof BridgeInvocationError) throw error;
    throw new BridgeInvocationError(
      'MEDIA_URL_DNS_FAILED',
      `Could not resolve media host "${bareHost}".`,
    );
  }
}

function downloadPinnedHttpMedia(
  target: PinnedPublicTarget,
  options?: MediaLoadOptions,
): Promise<{ buf: Buffer; headerMime: string }> {
  const isHttps = target.url.protocol === 'https:';
  const defaultPort = isHttps ? 443 : 80;
  const port = target.url.port ? Number(target.url.port) : defaultPort;
  const timeoutMs = options?.timeoutMs ?? 30000;

  return new Promise((resolveDownload, rejectDownload) => {
    let settled = false;
    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectDownload(err);
    };
    const finishOk = (buf: Buffer, headerMime: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveDownload({ buf, headerMime });
    };

    const pinnedLookup: ClientRequestArgs['lookup'] = (_hostname, opts, cb) => {
      const overrideAddr = options?.onPinnedLookupForTest?.(target.pinnedAddress, target.pinnedFamily);
      const effectiveAddr = typeof overrideAddr === 'string' && overrideAddr ? overrideAddr : target.pinnedAddress;
      const effectiveFamily: 4 | 6 = effectiveAddr === target.pinnedAddress
        ? target.pinnedFamily
        : (isIP(effectiveAddr) === 6 ? 6 : 4);
      const lookupOpts = typeof opts === 'object' && opts !== null ? opts : {};
      const callback = typeof opts === 'function' ? opts : cb;
      if ((lookupOpts as { all?: boolean }).all) {
        (
          callback as unknown as (
            err: NodeJS.ErrnoException | null,
            addresses: Array<{ address: string; family: number }>,
          ) => void
        )(null, [{ address: effectiveAddr, family: effectiveFamily }]);
      } else {
        (
          callback as (
            err: NodeJS.ErrnoException | null,
            address: string,
            family: number,
          ) => void
        )(null, effectiveAddr, effectiveFamily);
      }
    };

    const reqOptions = {
      protocol: target.url.protocol,
      hostname: target.bareHost,
      port,
      method: 'GET',
      path: `${target.url.pathname}${target.url.search}`,
      headers: {
        Host: target.url.host,
        Accept: '*/*',
      },
      agent: false,
      lookup: pinnedLookup,
      ...(isHttps
        ? {
            rejectUnauthorized: true,
            ...(isIP(target.bareHost) === 0 ? { servername: target.bareHost } : {}),
          }
        : {}),
    };

    const req = (isHttps ? httpsRequest : httpRequest)(reqOptions, (res: IncomingMessage) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) {
        res.destroy();
        req.destroy();
        finishError(
          new BridgeInvocationError(
            'MEDIA_FETCH_FAILED',
            `Redirects are blocked when fetching remote media URL (HTTP ${status}).`,
          ),
        );
        return;
      }
      if (status < 200 || status >= 300) {
        res.destroy();
        req.destroy();
        finishError(
          new BridgeInvocationError(
            'MEDIA_FETCH_FAILED',
            `Failed to fetch media URL (HTTP ${status}).`,
          ),
        );
        return;
      }

      const rawCt = Array.isArray(res.headers['content-type'])
        ? res.headers['content-type'][0]
        : res.headers['content-type'];
      const headerMime = normalizeMime(rawCt);
      const streamCap = ALLOWED_IMAGE_MIMES.has(headerMime) ? MAX_MCP_IMAGE_BYTES : MAX_MCP_AUDIO_BYTES;

      const rawCl = Array.isArray(res.headers['content-length'])
        ? res.headers['content-length'][0]
        : res.headers['content-length'];
      const contentLength = rawCl !== undefined ? Number(rawCl) : 0;
      if (Number.isFinite(contentLength) && contentLength > streamCap) {
        res.destroy();
        req.destroy();
        finishError(
          new BridgeInvocationError(
            'MEDIA_SIZE_LIMIT_EXCEEDED',
            `Remote media Content-Length (${contentLength} bytes) exceeds ${streamCap} bytes cap.`,
          ),
        );
        return;
      }

      const chunks: Buffer[] = [];
      let received = 0;

      res.on('data', (chunk: Buffer | string) => {
        if (settled) return;
        const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        received += bufChunk.length;
        if (received > streamCap) {
          res.destroy();
          req.destroy();
          finishError(
            new BridgeInvocationError(
              'MEDIA_SIZE_LIMIT_EXCEEDED',
              `Remote media stream exceeded ${streamCap} bytes cap; download aborted.`,
            ),
          );
          return;
        }
        chunks.push(bufChunk);
      });

      res.on('end', () => {
        finishOk(Buffer.concat(chunks), headerMime);
      });

      res.on('error', (err) => {
        finishError(
          err instanceof BridgeInvocationError
            ? err
            : new BridgeInvocationError('MEDIA_FETCH_FAILED', err.message || 'Remote media stream failed.'),
        );
      });
    });

    const timer = setTimeout(() => {
      req.destroy();
      finishError(
        new BridgeInvocationError(
          'MEDIA_FETCH_FAILED',
          `Remote media download timed out after ${timeoutMs}ms.`,
        ),
      );
    }, timeoutMs);

    req.on('error', (err) => {
      finishError(
        err instanceof BridgeInvocationError
          ? err
          : new BridgeInvocationError('MEDIA_FETCH_FAILED', err.message || 'Unable to fetch remote media URL.'),
      );
    });

    req.end();
  });
}

function resolveValidatedLocalFilePath(rawFilePath: string, options?: MediaLoadOptions): string {
  const transport = options?.transport ?? 'stdio';
  const allowedDirRaw = (options?.allowedMediaDir ?? '').trim();

  if (transport === 'http' && !allowedDirRaw) {
    throw new BridgeInvocationError(
      'FILEPATH_DISABLED_ON_HTTP',
      'Local host filePath reads are disabled over HTTP MCP transport unless MCP_ALLOWED_MEDIA_DIR is configured.',
      'Pass inline dataUrl or a public https:// url, or start the HTTP MCP server with MCP_ALLOWED_MEDIA_DIR set to an explicit media sandbox directory.',
    );
  }

  const candidateAbs = resolve(rawFilePath);
  let targetReal: string;
  try {
    targetReal = realpathSync(candidateAbs);
  } catch {
    throw new BridgeInvocationError(
      'MEDIA_FILE_NOT_FOUND',
      `File not found or inaccessible: "${candidateAbs}".`,
      'Check the filePath spelling on disk and verify permissions.',
    );
  }

  if (allowedDirRaw) {
    let allowedRootReal: string;
    try {
      allowedRootReal = realpathSync(resolve(allowedDirRaw));
    } catch {
      throw new BridgeInvocationError(
        'ALLOWED_MEDIA_DIR_INVALID',
        'Configured MCP_ALLOWED_MEDIA_DIR does not exist or is inaccessible.',
      );
    }
    const normRoot = process.platform === 'win32' ? allowedRootReal.toLowerCase() : allowedRootReal;
    const normTarget = process.platform === 'win32' ? targetReal.toLowerCase() : targetReal;
    const rel = relative(normRoot, normTarget);
    const isInside = Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
    if (!isInside) {
      throw new BridgeInvocationError(
        'FILEPATH_OUTSIDE_ALLOWED_DIR',
        'Requested filePath resolves outside the configured MCP_ALLOWED_MEDIA_DIR.',
        'Place media files inside MCP_ALLOWED_MEDIA_DIR or pass inline dataUrl / public https:// url.',
      );
    }
  }

  return targetReal;
}

export interface PreparedStudioMediaPayload {
  dataUrl: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
}

export async function prepareMediaPayloadForStudio(
  args: Record<string, unknown>,
  options?: MediaLoadOptions,
): Promise<PreparedStudioMediaPayload> {
  const filePath = typeof args.filePath === 'string' ? args.filePath.trim() : '';
  const url = typeof args.url === 'string' ? args.url.trim() : '';
  const dataUrl = typeof args.dataUrl === 'string' ? args.dataUrl.trim() : '';
  const providedSources = [filePath, url, dataUrl].filter(Boolean);

  if (providedSources.length !== 1) {
    throw new BridgeInvocationError(
      'INVALID_MEDIA_SOURCE',
      'Provide exactly one of "filePath", "url", or "dataUrl".',
      'Pass filePath for a file on disk, url for an https:// media asset, or dataUrl for inline base64 media.',
    );
  }

  const explicitMime = normalizeMime(typeof args.mimeType === 'string' ? args.mimeType : undefined);
  const explicitName = typeof args.fileName === 'string' ? args.fileName.trim() : '';

  if (dataUrl) {
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
    if (!match?.[1] || !match[2]) {
      throw new BridgeInvocationError(
        'INVALID_DATA_URL',
        'dataUrl must match "data:<mimeType>;base64,<base64Bytes>".',
      );
    }
    const cleanBase64 = match[2].replace(/\s+/g, '');
    const buf = Buffer.from(cleanBase64, 'base64');
    const sniffed = sniffMimeFromMagic(buf);
    const declared = normalizeMime(match[1]);
    const finalMime = sniffed && (declared === 'application/octet-stream' || !ALLOWED_AUDIO_MIMES.has(declared))
      ? sniffed
      : declared || explicitMime || sniffed || '';
    if (sniffed?.startsWith('video/') && !ALLOWED_AUDIO_MIMES.has(finalMime)) {
      assertSupportedMediaType(sniffed, buf.length);
    }
    assertSupportedMediaType(finalMime, buf.length);
    const defaultExt = finalMime.startsWith('audio/') ? '.mp3' : '.png';
    const fileName = explicitName || `mcp-media-${Date.now()}${defaultExt}`;
    return {
      dataUrl: `data:${finalMime};base64,${buf.toString('base64')}`,
      fileName,
      mimeType: finalMime,
      byteSize: buf.length,
    };
  }

  if (filePath) {
    const absPath = resolveValidatedLocalFilePath(filePath, options);
    let stat;
    try {
      stat = statSync(absPath);
    } catch {
      throw new BridgeInvocationError(
        'MEDIA_FILE_NOT_FOUND',
        `File not found or inaccessible: "${absPath}".`,
        'Check the filePath spelling on disk and verify permissions.',
      );
    }
    if (!stat.isFile()) {
      throw new BridgeInvocationError('MEDIA_NOT_A_FILE', `Path is not a regular file: "${absPath}".`);
    }
    if (stat.size <= 0 || stat.size > MAX_MCP_AUDIO_BYTES) {
      throw new BridgeInvocationError(
        'MEDIA_SIZE_LIMIT_EXCEEDED',
        `File "${basename(absPath)}" size (${stat.size} bytes) must be 1 byte..35 MB.`,
      );
    }

    const buf = readFileSync(absPath);
    const ext = extname(absPath).toLowerCase();
    const extMime = normalizeMime(EXT_TO_MIME[ext]);
    const sniffed = sniffMimeFromMagic(buf);
    const finalMime =
      explicitMime && ALLOWED_AUDIO_MIMES.has(explicitMime) && ext === '.webm'
        ? explicitMime
        : sniffed || explicitMime || extMime;
    assertSupportedMediaType(finalMime, buf.length);
    const fileName = explicitName || basename(absPath);
    return {
      dataUrl: `data:${finalMime};base64,${buf.toString('base64')}`,
      fileName,
      mimeType: finalMime,
      byteSize: buf.length,
    };
  }

  const pinnedTarget = await resolveAndPinPublicHttpUrl(url, options?.dnsLookupFn);
  const { buf, headerMime } = await downloadPinnedHttpMedia(pinnedTarget, options);

  const urlExt = extname(pinnedTarget.url.pathname).toLowerCase();
  const urlExtMime = normalizeMime(EXT_TO_MIME[urlExt]);
  const sniffed = sniffMimeFromMagic(buf);
  const finalMime =
    sniffed
    || (ALLOWED_IMAGE_MIMES.has(headerMime) || ALLOWED_AUDIO_MIMES.has(headerMime) ? headerMime : '')
    || explicitMime
    || urlExtMime;
  assertSupportedMediaType(finalMime, buf.length);
  const urlName = decodeURIComponent(basename(pinnedTarget.url.pathname) || '') || `remote-media-${Date.now()}`;
  return {
    dataUrl: `data:${finalMime};base64,${buf.toString('base64')}`,
    fileName: explicitName || urlName,
    mimeType: finalMime,
    byteSize: buf.length,
  };
}
