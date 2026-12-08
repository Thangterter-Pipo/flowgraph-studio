import { lookup } from 'node:dns/promises';
import { readFileSync, statSync } from 'node:fs';
import { isIP } from 'node:net';
import { basename, extname, resolve } from 'node:path';
import { BridgeInvocationError } from './studioBridgeTypes.js';

export const MAX_MCP_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_MCP_AUDIO_BYTES = 35 * 1024 * 1024;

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

function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (isIP(clean) === 4) {
    const parts = clean.split('.').map(Number);
    const a = parts[0] ?? -1;
    const b = parts[1] ?? -1;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (isIP(clean) === 6) {
    const lower = clean.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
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
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new BridgeInvocationError(
      'BLOCKED_PRIVATE_MEDIA_URL',
      `Refusing to fetch media from private/local host "${host}". Pass a local filePath instead of a loopback URL.`,
    );
  }
  if (isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new BridgeInvocationError(
        'BLOCKED_PRIVATE_MEDIA_URL',
        `Refusing to fetch media from private/loopback IP "${host}".`,
      );
    }
    return parsed;
  }
  try {
    const resolved = await lookup(host, { all: true });
    if (!resolved.length || resolved.some((entry) => isPrivateOrBlockedIp(entry.address))) {
      throw new BridgeInvocationError(
        'BLOCKED_PRIVATE_MEDIA_URL',
        `Resolved IP for "${host}" points to a restricted private or loopback network.`,
      );
    }
  } catch (error) {
    if (error instanceof BridgeInvocationError) throw error;
    throw new BridgeInvocationError(
      'MEDIA_URL_DNS_FAILED',
      `Could not resolve media host "${host}".`,
    );
  }
  return parsed;
}

export interface PreparedStudioMediaPayload {
  dataUrl: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
}

export async function prepareMediaPayloadForStudio(args: Record<string, unknown>): Promise<PreparedStudioMediaPayload> {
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
    const absPath = resolve(filePath);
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

  const targetUrl = await assertPublicHttpUrl(url);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  let buf: Buffer;
  let headerMime = '';
  try {
    const resp = await fetch(targetUrl.href, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new BridgeInvocationError(
        'MEDIA_FETCH_FAILED',
        `Failed to fetch media URL (HTTP ${resp.status}).`,
      );
    }
    headerMime = normalizeMime(resp.headers.get('content-type') ?? undefined);
    const contentLength = Number(resp.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_MCP_AUDIO_BYTES) {
      throw new BridgeInvocationError(
        'MEDIA_SIZE_LIMIT_EXCEEDED',
        `Remote media Content-Length (${contentLength} bytes) exceeds 35 MB cap.`,
      );
    }
    const ab = await resp.arrayBuffer();
    buf = Buffer.from(ab);
  } catch (error) {
    if (error instanceof BridgeInvocationError) throw error;
    throw new BridgeInvocationError(
      'MEDIA_FETCH_FAILED',
      error instanceof Error ? error.message : 'Unable to fetch remote media URL.',
    );
  } finally {
    clearTimeout(timeout);
  }

  const urlExt = extname(targetUrl.pathname).toLowerCase();
  const urlExtMime = normalizeMime(EXT_TO_MIME[urlExt]);
  const sniffed = sniffMimeFromMagic(buf);
  const finalMime =
    sniffed || (ALLOWED_IMAGE_MIMES.has(headerMime) || ALLOWED_AUDIO_MIMES.has(headerMime) ? headerMime : '') || explicitMime || urlExtMime;
  assertSupportedMediaType(finalMime, buf.length);
  const urlName = decodeURIComponent(basename(targetUrl.pathname) || '') || `remote-media-${Date.now()}`;
  return {
    dataUrl: `data:${finalMime};base64,${buf.toString('base64')}`,
    fileName: explicitName || urlName,
    mimeType: finalMime,
    byteSize: buf.length,
  };
}
