import { describe, expect, it, vi } from 'vitest';
import { extractClipboardImages } from '../../src/agent/clipboardImages';
import { extractDocxContent } from '../../src/agent/docxText';
import { FlowGraphAgentToolRunner, type ToolExecutionContext } from '../../src/agent/FlowGraphAgentTools';
import type { FlowEdge, FlowNode } from '../../src/ui/studio/model';

// 3 distinct minimal valid PNG payloads (different pixel bytes => distinct signatures)
const PNG_VO_TONG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x01, 0x01, 0x01,
]);
const PNG_CHU_QUAN = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x02, 0x02, 0x02, 0x02,
]);
const PNG_HO = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x03, 0x03, 0x03, 0x03, 0x03,
]);

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

const TEN_SCENE_SCRIPT = [
  'Phân cảnh 1: Ba bát không qua đồi\n- Nhân vật: Võ Tòng; Chủ quán\nPromt: "Tráng sĩ! Trên đồi có hổ, đừng đi!" / "Ta có uống rượu hổ đâu mà sợ!"',
  'Phân cảnh 2: Rời quán tiến lên chân núi\n- Nhân vật: Võ Tòng; Chủ quán\nPromt: Võ sĩ vác gậy gỗ bước ra khỏi tửu quán gỗ tiến lên chân núi rừng tre.',
  'Phân cảnh 3: Hổ cũng có cuộc sống riêng\n- Nhân vật: Hổ\nPromt: "Mới chợp mắt được chút… ai hát ngang dữ vậy?"',
  'Phân cảnh 4: Chạm mặt trên đường lên núi\n- Nhân vật: Võ Tòng; Hổ\nPromt: "Ngươi biết ta là ai không?" / "Không. Nhưng ngươi đang đứng trước cửa nhà ta."',
  'Phân cảnh 5: Cú vồ uy lực & pha né sát sạt\n- Nhân vật: Võ Tòng; Hổ\nPromt: "Khoan! Làm lại! Đoạn này ta chưa chuẩn bị!"',
  'Phân cảnh 6: Gậy gãy giữa trận\n- Nhân vật: Võ Tòng; Hổ\nPromt: "Hết đồ nghề rồi nha!" / "Còn hai món… hàng nguyên bộ!"',
  'Phân cảnh 7: Tung đòn quyền trúng đích\n- Nhân vật: Võ Tòng; Hổ\nPromt: "Ê! Từ từ! Ta có mặc áo giáp đâu!"',
  'Phân cảnh 8: Nối đòn & hổ xin nghỉ\n- Nhân vật: Võ Tòng; Hổ\nPromt: "Người ta uống say thì đi ngủ… ông uống say lại đi đánh tui!"',
  'Phân cảnh 9: Võ Tòng ngỏ lời kết nghĩa\n- Nhân vật: Võ Tòng; Hổ\nPromt: "Không đánh không quen! Từ nay là huynh đệ!"',
  'Phân cảnh 10: Cái kết tấu hài của con hổ\n- Nhân vật: Võ Tòng; Hổ\nPromt: "Huynh đệ thì lần sau qua nhà… nhớ bấm chuông!"',
];

// 19 image placements across the 10 scenes (exact pattern from user's script)
const SCENE_IMAGE_SEQUENCE: Uint8Array[] = [
  PNG_VO_TONG, PNG_CHU_QUAN, // Scene 1
  PNG_VO_TONG, PNG_CHU_QUAN, // Scene 2
  PNG_HO,                    // Scene 3
  PNG_VO_TONG, PNG_HO,       // Scene 4
  PNG_VO_TONG, PNG_HO,       // Scene 5
  PNG_VO_TONG, PNG_HO,       // Scene 6
  PNG_VO_TONG, PNG_HO,       // Scene 7
  PNG_VO_TONG, PNG_HO,       // Scene 8
  PNG_VO_TONG, PNG_HO,       // Scene 9
  PNG_VO_TONG, PNG_HO,       // Scene 10
];

/** Minimal stored (method=0) ZIP builder to synthesize real .docx buffers in tests. */
function buildStoredZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  const enc = new TextEncoder();

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const local = new Uint8Array(30 + nameBytes.length + f.data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // stored
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(f.data, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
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
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

describe('10-Scene Script + 19 Repeated Reference Images Ingestion (4 Pathways)', () => {
  it('Way 1 (HTML paste): extracts all 10 prompts and deduplicates 19 inline data:image tags into exactly 3 unique character refs', () => {
    const html = SCENE_IMAGE_SEQUENCE
      .map((bytes, idx) => `<p>${TEN_SCENE_SCRIPT[Math.min(idx, 9)]}</p><img src="data:image/png;base64,${toBase64(bytes)}" />`)
      .join('\n');
    const dt = {
      files: [] as unknown as FileList,
      items: [] as unknown as DataTransferItemList,
      getData: (type: string) => (type === 'text/html' ? html : TEN_SCENE_SCRIPT.join('\n')),
    };

    const res = extractClipboardImages(dt, 16);
    expect(res.blockedLocalFileUrls).toBe(0);
    expect(res.files).toHaveLength(3);
    expect(res.files.map((f) => f.size)).toEqual([PNG_VO_TONG.length, PNG_CHU_QUAN.length, PNG_HO.length]);
  });

  it('Way 2 (Microsoft Word RTF paste): deduplicates 19 embedded \\pngblip pictures into exactly 3 unique character refs', () => {
    const rtf = `{\\rtf1\\ansi ${SCENE_IMAGE_SEQUENCE.map((b) => `{\\pict\\pngblip\\picw10\\pich10 ${toHex(b)}}`).join(' ')}}`;
    const dt = {
      files: [] as unknown as FileList,
      items: [] as unknown as DataTransferItemList,
      getData: (type: string) => (type === 'text/rtf' ? rtf : ''),
    };

    const res = extractClipboardImages(dt, 16);
    expect(res.files).toHaveLength(3);
    expect(res.files.map((f) => f.size)).toEqual([PNG_VO_TONG.length, PNG_CHU_QUAN.length, PNG_HO.length]);
  });

  it('Way 3 (.docx upload): extracts all 10 scene prompts intact and deduplicates 19 repeated word/media/* files into 3 unique refs', async () => {
    const xmlParagraphs = TEN_SCENE_SCRIPT
      .map((scene) => `<w:p><w:r><w:t>${scene.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</w:t></w:r></w:p>`)
      .join('');
    const documentXml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${xmlParagraphs}</w:body></w:document>`;
    const zip = buildStoredZip([
      { name: 'word/document.xml', data: new TextEncoder().encode(documentXml) },
      ...SCENE_IMAGE_SEQUENCE.map((data, idx) => ({ name: `word/media/image${idx + 1}.png`, data })),
    ]);

    const extracted = await extractDocxContent(zip, 16);
    for (let i = 1; i <= 10; i++) {
      expect(extracted.text).toContain(`Phân cảnh ${i}:`);
    }
    expect(extracted.text).toContain('nhớ bấm chuông!');
    expect(extracted.images).toHaveLength(3);
    expect(extracted.images.map((i) => i.bytes.byteLength)).toEqual([PNG_VO_TONG.length, PNG_CHU_QUAN.length, PNG_HO.length]);
  });

  it('Way 4 (AI Director import_chat_image): imports all 3 deduplicated character reference images onto Canvas as uploadImage nodes', async () => {
    let nodes: FlowNode[] = [];
    let edges: FlowEdge[] = [];
    const attachments = [
      { id: 'att-vt', name: 'vo-tong.png', file: new File([PNG_VO_TONG], 'vo-tong.png', { type: 'image/png' }), mimeType: 'image/png' },
      { id: 'att-cq', name: 'chu-quan.png', file: new File([PNG_CHU_QUAN], 'chu-quan.png', { type: 'image/png' }), mimeType: 'image/png' },
      { id: 'att-ho', name: 'ho.png', file: new File([PNG_HO], 'ho.png', { type: 'image/png' }), mimeType: 'image/png' },
    ];
    const ctx: ToolExecutionContext = {
      getNodes: () => nodes,
      setNodes: (u) => { nodes = u(nodes); },
      getEdges: () => edges,
      setEdges: (u) => { edges = u(edges); },
      getActiveProject: () => ({ projectId: 'vo-tong-proj' }),
      getImageAttachments: () => attachments,
      onRequestApproval: vi.fn().mockResolvedValue(true),
    };
    const runner = new FlowGraphAgentToolRunner(ctx);

    const r1 = await runner.executeTool('import_chat_image', { index: 1, title: 'Ref · Võ Tòng' });
    const r2 = await runner.executeTool('import_chat_image', { index: 2, title: 'Ref · Chủ quán' });
    const r3 = await runner.executeTool('import_chat_image', { index: 3, title: 'Ref · Hổ' });

    expect(r1.success).toBe(true);
    expect(r2.success).toBe(true);
    expect(r3.success).toBe(true);
    expect(nodes).toHaveLength(3);
    expect(nodes.map((n) => n.data.title)).toEqual(['Ref · Võ Tòng', 'Ref · Chủ quán', 'Ref · Hổ']);
    expect(nodes.every((n) => n.data.kind === 'uploadImage' && Boolean(n.data.config.mediaId))).toBe(true);
  });
});
