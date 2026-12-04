export const MAX_DOCX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_DOCX_XML_BYTES = 50 * 1024 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;

const XML_ENTITY_RE = /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi;
const DOCX_TOKEN_RE =
  /<\/w:p>|<w:p(?:\s[^>]*)?\/>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab(?:\s[^>]*)?\/>|<w:(?:br|cr)(?:\s[^>]*)?\/>/g;
const MC_FALLBACK_RE = /<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/gi;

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

/**
 * Extracts readable plain text from Word `word/document.xml` markup.
 */
export function docxXmlToText(xml: string): string {
  const cleanedXml = xml.replace(MC_FALLBACK_RE, '');
  const paragraphs: string[] = [];
  let current = '';

  DOCX_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DOCX_TOKEN_RE.exec(cleanedXml)) !== null) {
    const token = match[0];
    if (match[1] !== undefined) {
      current += decodeXmlEntities(match[1]);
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
  flags: number;
  method: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
}

function findDocumentEntry(bytes: Uint8Array, view: DataView): ZipEntry {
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
  let documentEntry: ZipEntry | null = null;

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
    if (name.toLowerCase() === 'word/document.xml') {
      documentEntry = { flags, method, compSize, uncompSize, localOffset };
      break;
    }

    cursor = nextCursor;
  }

  if (!documentEntry) {
    throw new Error('File không có nội dung Word (word/document.xml).');
  }

  return documentEntry;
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

/**
 * Reads a `.docx` archive in memory and extracts text from `word/document.xml`.
 */
export async function extractDocxText(input: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entry = findDocumentEntry(bytes, view);

  if ((entry.flags & 1) !== 0) {
    throw new Error('File DOCX đã bị mã hóa/đặt mật khẩu.');
  }
  if (entry.uncompSize > MAX_DOCX_XML_BYTES) {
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
  let xmlBytes: Uint8Array;
  if (entry.method === 0) {
    xmlBytes = compressed;
  } else if (entry.method === 8) {
    xmlBytes = await inflateRawBytes(compressed);
  } else {
    throw new Error('DOCX dùng kiểu nén không hỗ trợ.');
  }

  if (xmlBytes.byteLength > MAX_DOCX_XML_BYTES) {
    throw new Error('Nội dung DOCX quá lớn.');
  }

  const xml = new TextDecoder('utf-8').decode(xmlBytes);
  const text = docxXmlToText(xml);
  if (!text) {
    throw new Error('DOCX không có nội dung văn bản.');
  }
  return text;
}
