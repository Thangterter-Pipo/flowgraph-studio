export const MAX_DOCX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_DOCX_XML_BYTES = 50 * 1024 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;

const XML_ENTITY_RE = /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi;
const DOCX_TOKEN_RE =
  /<\/w:p>|<w:p(?:\s[^>]*)?\/>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab(?:\s[^>]*)?\/>|<w:(?:br|cr)(?:\s[^>]*)?\/>|<a:blip\b[^>]*\br:embed="([^"]+)"[^>]*\/?>|<v:imagedata\b[^>]*\br:id="([^"]+)"[^>]*\/?>/gi;
const MC_FALLBACK_RE = /<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/gi;
const RELATIONSHIP_TAG_RE = /<Relationship\b[^>]*>/gi;
const ATTR_ID_RE = /\bId="([^"]+)"/i;
const ATTR_TARGET_RE = /\bTarget="([^"]+)"/i;

function decodeXmlEntities(text: string): string {
  return text.replace(XML_ENTITY_RE, (full, rawEntity: string) => {
    const entity = rawEntity.toLowerCase();
    if (entity === 'amp') return '&';
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";

    const codePoint = entity.startsWith('#x')
      ? Number.parseInt(entity.slice(2), 16)
      : Number.parseInt(entity.slice(1), 10);

    if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
      return full;
    }
    try {
      return String.fromCodePoint(codePoint);
    } catch {
      return full;
    }
  });
}

function normalizeDocxTarget(target: string): string {
  const cleaned = target.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^(?:\.\.\/)+/, '');
  const lower = cleaned.toLowerCase();
  const wordIdx = lower.indexOf('word/');
  return wordIdx >= 0 ? lower.slice(wordIdx + 5) : lower;
}

function parseDocumentRels(relsXml: string): Map<string, string> {
  const map = new Map<string, string>();
  RELATIONSHIP_TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = RELATIONSHIP_TAG_RE.exec(relsXml)) !== null) {
    const tag = match[0];
    const id = ATTR_ID_RE.exec(tag)?.[1];
    const target = ATTR_TARGET_RE.exec(tag)?.[1];
    if (id && target) {
      map.set(id, normalizeDocxTarget(target));
    }
  }
  return map;
}

/**
 * Detects whether extracted document text is a multi-scene video script / prompt sheet
 * so dropping a `.docx` script without extra typing can immediately build the workflow.
 */
export function looksLikeVideoScriptDocument(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 40) return false;
  const sceneHeaders = trimmed.match(/(?:^|\n)\s*(?:[-*•]\s*)?(?:phân\s*cảnh|cảnh|scene|shot|sc)\s*#?\s*\d+\b/gim) ?? [];
  if (sceneHeaders.length >= 2) return true;
  const hasPromptHeading = /(?:^|\n)\s*(?:[-*•]\s*)?promp?t\s*:/im.test(trimmed);
  const hasVideoCues = /\b(?:video|16:9|9:16|1:1|\d+\s*(?:giây|s|sec|seconds)|nhân\s*vật\s*:)/i.test(trimmed);
  return hasPromptHeading && hasVideoCues && (sceneHeaders.length >= 1 || trimmed.length >= 120);
}

/**
 * Extracts readable plain text from Word `word/document.xml` markup.
 * When `rIdToImageName` is provided, inserts inline `[Ảnh: <name>]` markers at the exact
 * paragraph locations where embedded pictures appear so the AI maps each image to its scene.
 */
export function docxXmlToText(xml: string, rIdToImageName?: ReadonlyMap<string, string>): string {
  const cleanedXml = xml.replace(MC_FALLBACK_RE, '');
  const paragraphs: string[] = [];
  let current = '';

  DOCX_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DOCX_TOKEN_RE.exec(cleanedXml)) !== null) {
    const token = match[0];
    if (match[1] !== undefined) {
      current += decodeXmlEntities(match[1]);
    } else if (match[2] !== undefined || match[3] !== undefined) {
      const rId = match[2] ?? match[3];
      const imageName = rId ? rIdToImageName?.get(rId) : undefined;
      if (imageName) {
        const sep = current.length > 0 && !/[\s\n]$/.test(current) ? ' ' : '';
        current += `${sep}[Ảnh: ${imageName}]`;
      }
    } else if (token.startsWith('<w:tab')) {
      current += '\t';
    } else if (token.startsWith('<w:br') || token.startsWith('<w:cr')) {
      current += '\n';
    } else {
      paragraphs.push(current);
      current = '';
    }
  }

  if (current) {
    paragraphs.push(current);
  }

  return paragraphs
    .join('\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface ZipEntry {
  name: string;
  flags: number;
  method: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
}

const DOCX_IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

function readCentralDirectoryEntries(bytes: Uint8Array, view: DataView): ZipEntry[] {
  if (bytes.length < 22) {
    throw new Error('Không phải file DOCX hợp lệ.');
  }

  const minOffset = Math.max(0, bytes.length - 22 - 65535);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Không phải file DOCX hợp lệ.');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  if (centralDirOffset > bytes.length) {
    throw new Error('Không phải file DOCX hợp lệ.');
  }

  const nameDecoder = new TextDecoder('utf-8');
  let cursor = centralDirOffset;
  const entries: ZipEntry[] = [];

  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== CENTRAL_DIR_SIGNATURE) {
      throw new Error('Không phải file DOCX hợp lệ.');
    }

    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const uncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);

    const nextCursor = cursor + 46 + nameLen + extraLen + commentLen;
    if (nextCursor > bytes.length) {
      throw new Error('Không phải file DOCX hợp lệ.');
    }

    const name = nameDecoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    entries.push({ name, flags, method, compSize, uncompSize, localOffset });
    cursor = nextCursor;
  }

  return entries;
}

async function readZipEntryBytes(bytes: Uint8Array, view: DataView, entry: ZipEntry, maxBytes = MAX_DOCX_XML_BYTES): Promise<Uint8Array> {
  if ((entry.flags & 1) !== 0) {
    throw new Error('File DOCX đã bị mã hóa/đặt mật khẩu.');
  }
  if (entry.uncompSize > maxBytes) {
    throw new Error('Nội dung DOCX quá lớn.');
  }
  if (
    entry.localOffset + 30 > bytes.length ||
    view.getUint32(entry.localOffset, true) !== LOCAL_FILE_SIGNATURE
  ) {
    throw new Error('Không phải file DOCX hợp lệ.');
  }

  const localNameLen = view.getUint16(entry.localOffset + 26, true);
  const localExtraLen = view.getUint16(entry.localOffset + 28, true);
  const dataStart = entry.localOffset + 30 + localNameLen + localExtraLen;
  if (dataStart > bytes.length || entry.compSize > bytes.length - dataStart) {
    throw new Error('Không phải file DOCX hợp lệ.');
  }

  const compressed = bytes.subarray(dataStart, dataStart + entry.compSize);
  let out: Uint8Array;
  if (entry.method === 0) {
    out = compressed;
  } else if (entry.method === 8) {
    out = await inflateRawBytes(compressed);
  } else {
    throw new Error('DOCX dùng kiểu nén không hỗ trợ.');
  }

  if (out.byteLength > maxBytes) {
    throw new Error('Nội dung DOCX quá lớn.');
  }
  return out;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  const payload = new Uint8Array(compressed);
  const stream = new Blob([payload])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_DOCX_XML_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error('Nội dung DOCX quá lớn.');
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  } catch (err) {
    if (err instanceof Error && err.message === 'Nội dung DOCX quá lớn.') throw err;
    throw new Error('Không thể giải nén file DOCX.');
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
}

export interface ExtractedDocxImage {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface ExtractedDocxContent {
  text: string;
  images: ExtractedDocxImage[];
}

/**
 * Reads a `.docx` archive in memory and extracts both text (`word/document.xml`)
 * and embedded raster images (`word/media/*.{png,jpg,jpeg,webp,gif}`).
 */
export async function extractDocxContent(
  input: ArrayBuffer | Uint8Array,
  maxImages = 16,
  maxImageBytes = 15 * 1024 * 1024,
): Promise<ExtractedDocxContent> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = readCentralDirectoryEntries(bytes, view);
  const docEntry = entries.find((e) => e.name.toLowerCase() === 'word/document.xml');
  if (!docEntry) {
    throw new Error('File không có nội dung Word (word/document.xml).');
  }

  const xmlBytes = await readZipEntryBytes(bytes, view, docEntry, MAX_DOCX_XML_BYTES);
  const xml = new TextDecoder('utf-8').decode(xmlBytes);

  const images: ExtractedDocxImage[] = [];
  const sigToCanonicalName = new Map<string, string>();
  const targetToCanonicalName = new Map<string, string>();
  const quickBytesSig = (b: Uint8Array): string => {
    let hash = 2166136261;
    const step = Math.max(1, Math.floor(b.byteLength / 2048));
    for (let i = 0; i < b.byteLength; i += step) {
      hash ^= b[i];
      hash = Math.imul(hash, 16777619);
    }
    return `${b.byteLength}:${(hash >>> 0).toString(16)}`;
  };
  if (maxImages > 0) {
    const mediaEntries = entries
      .filter((e) => e.name.toLowerCase().startsWith('word/media/'))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const entry of mediaEntries) {
      const baseName = entry.name.split('/').pop() || '';
      const ext = baseName.split('.').pop()?.toLowerCase() || '';
      const mimeType = DOCX_IMAGE_MIME[ext];
      if (!mimeType) continue;
      if (entry.uncompSize <= 0 || entry.uncompSize > maxImageBytes) continue;
      try {
        const imgBytes = await readZipEntryBytes(bytes, view, entry, maxImageBytes);
        if (imgBytes.byteLength > 0) {
          const sig = quickBytesSig(imgBytes);
          const existingCanonical = sigToCanonicalName.get(sig);
          if (existingCanonical) {
            targetToCanonicalName.set(normalizeDocxTarget(entry.name), existingCanonical);
            continue;
          }
          if (images.length >= maxImages) continue;
          sigToCanonicalName.set(sig, baseName);
          targetToCanonicalName.set(normalizeDocxTarget(entry.name), baseName);
          images.push({ name: baseName, mimeType, bytes: imgBytes });
        }
      } catch {
        // Best-effort per embedded image; keep text and remaining images.
      }
    }
  }

  let rIdToImageName: Map<string, string> | undefined;
  if (targetToCanonicalName.size > 0) {
    const relsEntry = entries.find((e) => e.name.toLowerCase() === 'word/_rels/document.xml.rels');
    if (relsEntry) {
      try {
        const relsBytes = await readZipEntryBytes(bytes, view, relsEntry, MAX_DOCX_XML_BYTES);
        const relsXml = new TextDecoder('utf-8').decode(relsBytes);
        const relTargets = parseDocumentRels(relsXml);
        const resolved = new Map<string, string>();
        for (const [rId, target] of relTargets.entries()) {
          const canonical = targetToCanonicalName.get(target);
          if (canonical) resolved.set(rId, canonical);
        }
        if (resolved.size > 0) rIdToImageName = resolved;
      } catch {
        // Best-effort rels resolution; fall back to plain text extraction.
      }
    }
  }

  const text = docxXmlToText(xml, rIdToImageName);

  if (!text && images.length === 0) {
    throw new Error('DOCX không có nội dung văn bản.');
  }
  return { text, images };
}

/**
 * Reads a `.docx` archive in memory and extracts text from `word/document.xml`.
 */
export async function extractDocxText(input: ArrayBuffer | Uint8Array): Promise<string> {
  const { text } = await extractDocxContent(input, 0);
  if (!text) {
    throw new Error('DOCX không có nội dung văn bản.');
  }
  return text;
}
