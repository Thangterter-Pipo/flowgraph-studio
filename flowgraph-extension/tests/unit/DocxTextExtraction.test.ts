import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { docxXmlToText, extractDocxContent, extractDocxText, looksLikeVideoScriptDocument } from '../../src/agent/docxText';

interface MockZipEntry {
  name: string;
  content: string;
  method?: 0 | 8;
  flags?: number;
}

function buildZip(entries: MockZipEntry[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const rawBytes = enc.encode(entry.content);
    const method = entry.method ?? 8;
    const flags = entry.flags ?? 0;
    const compressed = method === 8 ? new Uint8Array(deflateRawSync(rawBytes)) : rawBytes;

    const local = new Uint8Array(30 + nameBytes.length + compressed.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, compressed.length, true);
    lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(compressed, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const output = new Uint8Array(offset + centralSize + eocd.length);
  let pos = 0;
  for (const part of localParts) {
    output.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    output.set(part, pos);
    pos += part.length;
  }
  output.set(eocd, pos);
  return output;
}

describe('extractDocxText', () => {
  it('extracts deflated Vietnamese paragraphs, tabs, breaks, and entities while ignoring w:tabs stops', async () => {
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
      '<w:body>',
      '<w:p>',
      '<w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>',
      '<w:r><w:t>C&#7853;p nh&#7853;t &amp; &lt;test&gt;</w:t><w:tab/><w:t>cột 2</w:t></w:r>',
      '<w:r><w:br/><w:t>Dòng phụ</w:t></w:r>',
      '</w:p>',
      '<w:p/>',
      '<w:p><w:r><w:t>Đoạn hai tiếng Việt</w:t></w:r></w:p>',
      '</w:body>',
      '</w:document>',
    ].join('');

    const zip = buildZip([
      { name: '[Content_Types].xml', content: '<Types/>', method: 8 },
      { name: 'word/document.xml', content: xml, method: 8 },
    ]);

    await expect(extractDocxText(zip)).resolves.toBe(
      'Cập nhật & <test>\tcột 2\nDòng phụ\n\nĐoạn hai tiếng Việt',
    );
  });

  it('supports stored (uncompressed method 0) word/document.xml entries', async () => {
    const zip = buildZip([
      {
        name: 'word/document.xml',
        content: '<w:document><w:body><w:p><w:r><w:t>Stored XML</w:t></w:r></w:p></w:body></w:document>',
        method: 0,
      },
    ]);

    await expect(extractDocxText(zip)).resolves.toBe('Stored XML');
  });

  it('rejects non-ZIP random bytes', async () => {
    const garbage = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]);
    await expect(extractDocxText(garbage)).rejects.toThrow('Không phải file DOCX hợp lệ.');
  });

  it('rejects ZIP archives missing word/document.xml', async () => {
    const zip = buildZip([{ name: 'readme.txt', content: 'hello', method: 8 }]);
    await expect(extractDocxText(zip)).rejects.toThrow('File không có nội dung Word (word/document.xml).');
  });

  it('rejects encrypted DOCX entries', async () => {
    const zip = buildZip([
      {
        name: 'word/document.xml',
        content: '<w:document><w:body><w:p><w:r><w:t>Secret</w:t></w:r></w:p></w:body></w:document>',
        method: 0,
        flags: 1,
      },
    ]);
    await expect(extractDocxText(zip)).rejects.toThrow('File DOCX đã bị mã hóa/đặt mật khẩu.');
  });

  it('rejects DOCX documents containing no w:t text', async () => {
    const zip = buildZip([
      {
        name: 'word/document.xml',
        content: '<w:document><w:body><w:p><w:pPr/></w:p></w:body></w:document>',
        method: 8,
      },
    ]);
    await expect(extractDocxText(zip)).rejects.toThrow('DOCX không có nội dung văn bản.');
  });

  it('docxXmlToText handles double-encoded amp safely without double decoding', () => {
    expect(docxXmlToText('<w:p><w:r><w:t>&amp;lt;tag&amp;gt;</w:t></w:r></w:p>')).toBe('&lt;tag&gt;');
  });

  it('extractDocxContent maps document.xml.rels image embeds inline and canonicalizes duplicate image files', async () => {
    const imgA = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
    const imgB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 5, 6, 7, 8, 9]);
    const relsXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>',
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image2.png"/>',
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image3.png"/>',
      '</Relationships>',
    ].join('');
    const docXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      '<w:body>',
      '<w:p><w:r><w:t>Phân cảnh 1: Võ Tòng và Chủ quán</w:t></w:r></w:p>',
      '<w:p><w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing><w:drawing><a:blip r:embed="rId2"/></w:drawing></w:r></w:p>',
      '<w:p><w:r><w:t>Phân cảnh 2: Lặp lại ảnh Võ Tòng</w:t></w:r></w:p>',
      '<w:p><w:r><w:drawing><a:blip r:embed="rId3"/></w:drawing></w:r></w:p>',
      '</w:body></w:document>',
    ].join('');

    const enc = new TextEncoder();
    const rawEntries = [
      { name: 'word/document.xml', data: enc.encode(docXml) },
      { name: 'word/_rels/document.xml.rels', data: enc.encode(relsXml) },
      { name: 'word/media/image1.png', data: imgA },
      { name: 'word/media/image2.png', data: imgB },
      // Duplicate of imgA under a different media filename should canonicalize back to image1.png
      { name: 'word/media/image3.png', data: imgA },
    ];
    const localParts: Uint8Array[] = [];
    const centralParts: Uint8Array[] = [];
    let offset = 0;
    for (const entry of rawEntries) {
      const nameBytes = enc.encode(entry.name);
      const local = new Uint8Array(30 + nameBytes.length + entry.data.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(8, 0, true);
      lv.setUint32(18, entry.data.length, true);
      lv.setUint32(22, entry.data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);
      local.set(entry.data, 30 + nameBytes.length);
      localParts.push(local);
      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(10, 0, true);
      cv.setUint32(20, entry.data.length, true);
      cv.setUint32(24, entry.data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);
      centralParts.push(central);
      offset += local.length;
    }
    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, rawEntries.length, true);
    ev.setUint16(10, rawEntries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    const zip = new Uint8Array(offset + centralSize + eocd.length);
    let pos = 0;
    for (const part of [...localParts, ...centralParts, eocd]) {
      zip.set(part, pos);
      pos += part.length;
    }

    const res = await extractDocxContent(zip, 16);
    expect(res.images.map((i) => i.name)).toEqual(['image1.png', 'image2.png']);
    expect(res.text).toContain('Phân cảnh 1: Võ Tòng và Chủ quán\n[Ảnh: image1.png] [Ảnh: image2.png]');
    expect(res.text).toContain('Phân cảnh 2: Lặp lại ảnh Võ Tòng\n[Ảnh: image1.png]');
  });

  it('looksLikeVideoScriptDocument distinguishes multi-scene prompt scripts from ordinary notes', () => {
    expect(looksLikeVideoScriptDocument('Nội dung kịch bản')).toBe(false);
    expect(looksLikeVideoScriptDocument('Chương 1: Giới thiệu công ty.\nChương 2: Báo cáo doanh thu quý 4.')).toBe(false);
    expect(looksLikeVideoScriptDocument(
      'Phân cảnh 1: Ba bát không qua đồi\n- Nhân vật: Võ Tòng; Chủ quán\nPromt:\nVideo ngang 16:9 dài 8 giây\nPhân cảnh 2: Rời quán tiến lên chân núi',
    )).toBe(true);
    expect(looksLikeVideoScriptDocument(
      'Scene 1: Opening\nPrompt: 16:9 8s cinematic video of a cat cooking fish in a cozy kitchen with warm sunlight and natural foley audio.',
    )).toBe(true);
  });
});
