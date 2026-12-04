// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  extractClipboardImages,
  extractImagesFromHtml,
  extractImagesFromRtf,
} from '../../src/agent/clipboardImages';
import { extractDocxContent } from '../../src/agent/docxText';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import * as mediaStorage from '../../src/ui/studio/mediaStorage';

const PNG_1X1_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
]);
const PNG_1X1_HEX = Array.from(PNG_1X1_BYTES, (b) => b.toString(16).padStart(2, '0')).join('');
const PNG_1X1_B64 = btoa(String.fromCharCode(...PNG_1X1_BYTES));

const JPEG_HEADER_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const JPEG_HEADER_HEX = Array.from(JPEG_HEADER_BYTES, (b) => b.toString(16).padStart(2, '0')).join('');

function buildStoreZip(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const local = new Uint8Array(30 + nameBytes.length + entry.data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // stored
    lv.setUint32(18, entry.data.length, true);
    lv.setUint32(22, entry.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(entry.data, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(20, entry.data.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralDirOffset = offset;
  const centralDirSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, centralDirOffset, true);

  const total = offset + centralDirSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

describe('Word clipboard & DOCX image extraction', () => {
  it('extracts PNG and JPEG images from Word Desktop RTF while deduplicating duplicates', () => {
    const rtf = [
      '{\\rtf1\\ansi Hello Word',
      `{\\*\\shppict{\\pict{\\*\\blipuid 01020304}\\picw100\\pich100\\pngblip ${PNG_1X1_HEX}}}`,
      `{\\nonshppict{\\pict\\pngblip ${PNG_1X1_HEX}}}`,
      `{\\pict\\jpegblip\n${JPEG_HEADER_HEX}}`,
      '{\\pict\\wmetafile8 0102030405060708090a0b0c}',
      '}',
    ].join('\n');

    const files = extractImagesFromRtf(rtf);
    expect(files).toHaveLength(2);
    expect(files[0].type).toBe('image/png');
    expect(files[0].name).toBe('word-image-1.png');
    expect(files[1].type).toBe('image/jpeg');
    expect(files[1].name).toBe('word-image-2.jpg');
  });

  it('extracts inline data:image tags from clipboard HTML and flags file:// fallback when RTF is absent', () => {
    const htmlWithData = `<p>Script</p><img src="data:image/png;base64,${PNG_1X1_B64}"><img src="data:image/png;base64,${PNG_1X1_B64}">`;
    const fromHtml = extractImagesFromHtml(htmlWithData);
    expect(fromHtml).toHaveLength(1);
    expect(fromHtml[0].type).toBe('image/png');

    const localOnly = extractClipboardImages({
      files: [] as unknown as FileList,
      items: [] as unknown as DataTransferItemList,
      getData: (type: string) => (type === 'text/html' ? '<img src="file:///C:/Temp/msohtmlclip1/clip_image001.png">' : ''),
    });
    expect(localOnly.files).toHaveLength(0);
    expect(localOnly.blockedLocalFileUrls).toBe(1);
  });

  it('extracts both text and embedded word/media images from a DOCX archive', async () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>Scene 1: Hero enters</w:t></w:r></w:p></w:body></w:document>';
    const docx = buildStoreZip([
      { name: 'word/document.xml', data: new TextEncoder().encode(xml) },
      { name: 'word/media/image1.png', data: PNG_1X1_BYTES },
      { name: 'word/media/image2.jpg', data: JPEG_HEADER_BYTES },
    ]);

    const content = await extractDocxContent(docx);
    expect(content.text).toBe('Scene 1: Hero enters');
    expect(content.images).toHaveLength(2);
    expect(content.images[0].name).toBe('image1.png');
    expect(content.images[0].mimeType).toBe('image/png');
    expect(content.images[1].name).toBe('image2.jpg');
    expect(content.images[1].mimeType).toBe('image/jpeg');
  });
});

describe('AI Director import_chat_image tool', () => {
  it('imports a user chat image as a verified local uploadImage node, persists blob to IndexedDB, and connects to target i2v', async () => {
    const setBlobSpy = vi.spyOn(mediaStorage, 'setMediaBlob').mockResolvedValue();
    let nodes: FlowNode[] = [node('10', 'i2v', 500, 200)];
    let edges: FlowEdge[] = [];

    const chatFile = new File([PNG_1X1_BYTES], 'hero-ref.png', { type: 'image/png' });
    const tools = new FlowGraphAgentToolRunner({
      getNodes: () => nodes,
      setNodes: (updater) => { nodes = updater(nodes); },
      getEdges: () => edges,
      setEdges: (updater) => { edges = updater(edges); },
      getActiveProject: () => ({ projectId: 'proj-1' }),
      onRequestApproval: async () => true,
      getImageAttachments: () => [{ id: 'att-1', name: 'hero-ref.png', file: chatFile, mimeType: 'image/png' }],
    });

    const result = await tools.executeTool('import_chat_image', {
      attachmentId: 'att-1',
      targetNodeId: '10',
      targetHandle: 'references',
    });

    expect(result.success).toBe(true);
    expect(result.kind).toBe('uploadImage');
    expect(String(result.mediaId)).toMatch(/^local-chat-/);
    expect(result.connectedTo).toEqual({ nodeId: '10', handle: 'references' });
    expect(setBlobSpy).toHaveBeenCalledOnce();
    expect(setBlobSpy.mock.calls[0]?.[0]).toBe(result.mediaId);
    expect(String(setBlobSpy.mock.calls[0]?.[1])).toMatch(/^data:image\/png;base64,/);

    const created = nodes.find((n) => n.id === result.nodeId);
    expect(created?.data.kind).toBe('uploadImage');
    expect(created?.data.config.mediaId).toBe(result.mediaId);
    expect(edges).toHaveLength(1);
    expect(edges[0].source).toBe(result.nodeId);
    expect(edges[0].target).toBe('10');
    expect(edges[0].targetHandle).toBe('references');
    setBlobSpy.mockRestore();
  });

  it('fails closed when no chat image attachments exist', async () => {
    const tools = new FlowGraphAgentToolRunner({
      getNodes: () => [],
      setNodes: () => {},
      getEdges: () => [],
      setEdges: () => {},
      getActiveProject: () => ({ projectId: 'proj-1' }),
      onRequestApproval: async () => true,
      getImageAttachments: () => [],
    });

    const result = await tools.executeTool('import_chat_image', {});
    expect(result.success).toBe(false);
    expect(result.error).toBe('NO_CHAT_IMAGE_ATTACHMENTS');
  });
});
