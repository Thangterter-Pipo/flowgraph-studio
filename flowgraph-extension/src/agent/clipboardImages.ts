import { classifyDirectorMedia, DIRECTOR_MEDIA_LIMITS } from './directorMedia';

const DATA_IMG_RE = /<img\b[^>]*\bsrc\s*=\s*(?:"(data:image\/(png|jpeg|jpg|webp|gif);base64,[^"]+)"|'(data:image\/(png|jpeg|jpg|webp|gif);base64,[^']+)')/gi;
const LOCAL_FILE_IMG_RE = /<img\b[^>]*\bsrc\s*=\s*(?:"file:\/\/[^"]+"|'file:\/\/[^']+')/gi;

function bytesSignature(bytes: Uint8Array): string {
  // Fast deterministic fingerprint (size + first/middle/last 16 bytes) for deduplicating
  // Word's \shppict + \nonshppict duplicate images without heavy crypto overhead.
  const n = bytes.byteLength;
  const pick = (offset: number) => {
    const start = Math.max(0, Math.min(n, offset));
    const end = Math.min(n, start + 16);
    let out = '';
    for (let i = start; i < end; i += 1) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  };
  return `${n}:${pick(0)}:${pick(Math.floor(n / 2))}:${pick(n - 16)}`;
}

function decodeBase64ToBytes(b64: string): Uint8Array | null {
  try {
    const cleaned = b64.replace(/\s+/g, '');
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function decodeHexToBytes(hex: string): Uint8Array | null {
  const cleaned = hex.replace(/[^0-9a-fA-F]/g, '');
  if (cleaned.length < 16 || cleaned.length % 2 !== 0) return null;
  const len = cleaned.length / 2;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function hasValidImageMagic(bytes: Uint8Array, mime: string): boolean {
  if (bytes.byteLength < 8) return false;
  if (mime === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mime === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  return true;
}

/**
 * Extracts inline `data:image/...;base64,...` images from clipboard HTML
 * (Google Docs, Word Online, Notion, web pages).
 */
export function extractImagesFromHtml(html: string, maxImages: number = DIRECTOR_MEDIA_LIMITS.maxImages): File[] {
  if (!html || maxImages <= 0) return [];
  const files: File[] = [];
  const seen = new Set<string>();
  DATA_IMG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DATA_IMG_RE.exec(html)) !== null && files.length < maxImages) {
    const dataUri = match[1] ?? match[3];
    const subtype = (match[2] ?? match[4] ?? 'png').toLowerCase();
    if (!dataUri) continue;
    const commaIdx = dataUri.indexOf(',');
    if (commaIdx < 0) continue;
    const bytes = decodeBase64ToBytes(dataUri.slice(commaIdx + 1));
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > DIRECTOR_MEDIA_LIMITS.maxImageBytes) continue;
    const sig = bytesSignature(bytes);
    if (seen.has(sig)) continue;
    seen.add(sig);
    const mime = subtype === 'jpg' ? 'image/jpeg' : `image/${subtype}`;
    const ext = subtype === 'jpeg' ? 'jpg' : subtype;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    files.push(new File([copy], `pasted-image-${files.length + 1}.${ext}`, { type: mime }));
  }
  return files;
}

/**
 * Extracts PNG/JPEG images embedded in Microsoft Word Desktop clipboard `text/rtf`
 * (`{\pict ... \pngblip ... <hex>}` / `{\pict ... \jpegblip ... <hex>}`).
 */
export function extractImagesFromRtf(rtf: string, maxImages: number = DIRECTOR_MEDIA_LIMITS.maxImages): File[] {
  if (!rtf || maxImages <= 0 || !rtf.includes('\\pict')) return [];
  const files: File[] = [];
  const seen = new Set<string>();

  let searchFrom = 0;
  while (files.length < maxImages) {
    const pictIdx = rtf.indexOf('\\pict', searchFrom);
    if (pictIdx < 0) break;
    // Ensure `\pict` is a control word boundary (not `\picture` or `\pict...` word)
    const afterChar = rtf[pictIdx + 5] ?? '';
    if (/[a-zA-Z]/.test(afterChar)) {
      searchFrom = pictIdx + 5;
      continue;
    }

    // Find the enclosing `{` immediately preceding `\pict` (skipping `\*` / whitespace if any)
    let openBrace = pictIdx - 1;
    while (openBrace >= 0 && rtf[openBrace] !== '{' && pictIdx - openBrace < 16) openBrace -= 1;
    if (openBrace < 0 || rtf[openBrace] !== '{') {
      searchFrom = pictIdx + 5;
      continue;
    }

    // Walk balanced braces to find the end of this `{\pict ... }` group, collecting
    // only top-level text inside the group (skipping nested sub-groups like `{\*\blipuid ...}`).
    let depth = 0;
    let closeBrace = -1;
    let topLevelBody = '';
    for (let i = openBrace; i < rtf.length; i += 1) {
      const ch = rtf[i];
      if (ch === '\\' && i + 1 < rtf.length && (rtf[i + 1] === '{' || rtf[i + 1] === '}' || rtf[i + 1] === '\\')) {
        if (depth === 1) topLevelBody += ch + rtf[i + 1];
        i += 1;
        continue;
      }
      if (ch === '{') {
        depth += 1;
        continue;
      }
      if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          closeBrace = i;
          break;
        }
        continue;
      }
      if (depth === 1) topLevelBody += ch;
    }

    if (closeBrace < 0) break;
    searchFrom = closeBrace + 1;

    const isPng = /\\pngblip(?![a-zA-Z])/.test(topLevelBody);
    const isJpeg = !isPng && /\\jpegblip(?![a-zA-Z])/.test(topLevelBody);
    if (!isPng && !isJpeg) continue;

    // Strip RTF control words (`\word-123 `) from the top-level body; what remains is hex payload.
    const hexOnly = topLevelBody.replace(/\\[a-zA-Z]+-?\d*\s?/g, '').replace(/\s+/g, '');
    const bytes = decodeHexToBytes(hexOnly);
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > DIRECTOR_MEDIA_LIMITS.maxImageBytes) continue;

    const mime = isPng ? 'image/png' : 'image/jpeg';
    if (!hasValidImageMagic(bytes, mime)) continue;

    const sig = bytesSignature(bytes);
    if (seen.has(sig)) continue;
    seen.add(sig);

    const ext = isPng ? 'png' : 'jpg';
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    files.push(new File([copy], `word-image-${files.length + 1}.${ext}`, { type: mime }));
  }

  return files;
}

export interface ClipboardImageExtractionResult {
  files: File[];
  blockedLocalFileUrls: number;
}

/**
 * Extracts all pasteable media files from a clipboard paste event:
 * 1) Direct clipboard files (`clipboardData.files` and `clipboardData.items`)
 * 2) Inline `data:image/...` tags in `text/html`
 * 3) Embedded `\pngblip`/`\jpegblip` images in Microsoft Word `text/rtf`
 */
export function extractClipboardImages(
  clipboardData: Pick<DataTransfer, 'files' | 'items' | 'getData'>,
  maxImages: number = DIRECTOR_MEDIA_LIMITS.maxImages,
): ClipboardImageExtractionResult {
  const collected: File[] = [];
  const seenKey = new Set<string>();
  const seenContentSig = new Set<string>();

  const pushFile = (file: File | null | undefined, dedupeByContent = false) => {
    if (!file || collected.length >= maxImages) return;
    if (!classifyDirectorMedia(file)) return;
    const key = `${file.name}:${file.size}:${file.type}`;
    const contentSig = `${file.size}:${file.type}`;
    if (seenKey.has(key)) return;
    if (dedupeByContent && seenContentSig.has(contentSig)) return;
    seenKey.add(key);
    seenContentSig.add(contentSig);
    collected.push(file);
  };

  for (const file of Array.from(clipboardData.files ?? [])) {
    pushFile(file);
  }
  for (const item of Array.from(clipboardData.items ?? [])) {
    if (item.kind === 'file') {
      pushFile(item.getAsFile());
    }
  }

  const hasDirectFiles = collected.length > 0;
  const html = typeof clipboardData.getData === 'function' ? clipboardData.getData('text/html') : '';
  const rtf = typeof clipboardData.getData === 'function' ? clipboardData.getData('text/rtf') : '';

  if (collected.length < maxImages && html) {
    const htmlFiles = extractImagesFromHtml(html, maxImages);
    // When user copies a single image from a browser/app, clipboard carries both
    // the direct binary file (`image.png`) and an identical HTML `<img src="data:...">`.
    // Skip single-image HTML duplicates when direct file(s) were already extracted.
    if (!hasDirectFiles || htmlFiles.length > 1) {
      for (const file of htmlFiles) {
        pushFile(file, true);
      }
    }
  }
  if (collected.length < maxImages && rtf) {
    const rtfFiles = extractImagesFromRtf(rtf, maxImages);
    if (!hasDirectFiles || rtfFiles.length > 1) {
      for (const file of rtfFiles) {
        pushFile(file, true);
      }
    }
  }

  let blockedLocalFileUrls = 0;
  if (collected.length === 0 && html) {
    LOCAL_FILE_IMG_RE.lastIndex = 0;
    const matches = html.match(LOCAL_FILE_IMG_RE);
    blockedLocalFileUrls = matches?.length ?? 0;
  }

  return { files: collected, blockedLocalFileUrls };
}
