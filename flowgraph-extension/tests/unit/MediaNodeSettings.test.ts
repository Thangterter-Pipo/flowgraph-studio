import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mediaNodeSettingsRows } from '../../src/ui/studio/mediaInputUi';
import { isCacheableNodeKind } from '../../src/runtime/CacheStore';

const PROJECT = '729eaa19-1c85-4cfc-89c3-5f86de2dffc5';
const UUID = '65bdee87-426f-432c-8b5c-8272bb5fb9fd';

function values(rows: ReturnType<typeof mediaNodeSettingsRows>) {
  return rows.map((row) => `${row.label}:${row.value}`).join('|');
}

describe('media node Settings', () => {
  it('shows local/ready semantics for staged Upload Image, never provider-success', () => {
    const rows = mediaNodeSettingsRows({
      kind: 'uploadImage',
      status: 'idle',
      config: { mediaId: 'dropped-1', fileName: 'hero.png' },
      result: { mediaId: 'dropped-1', type: 'image', previewUrl: 'blob:secret', fileName: 'hero.png' },
    });
    const text = values(rows);
    expect(text).toContain('Nguồn:Tệp cục bộ');
    expect(text).toContain('Tệp:hero.png');
    expect(text).toContain('Trạng thái:Sẵn sàng tải lên');
    expect(text).not.toContain('Media Flow có sẵn');
    expect(text).not.toContain('blob:');
    expect(text).not.toContain('https://');
  });

  it('guides empty Upload Image without uploading from Settings', () => {
    const rows = mediaNodeSettingsRows({ kind: 'uploadImage', status: 'idle', config: {} });
    expect(values(rows)).toContain('Thao tác:Kéo ảnh vào đây / Chọn tệp');
    const nodeSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/WorkflowNode.tsx'), 'utf8');
    expect(nodeSrc).toContain('mediaNodeSettingsRows');
    expect(nodeSrc).not.toMatch(/settings[\s\S]{0,200}uploadImage\(/i);
  });

  it('summarizes bound provider inputs from trusted state and never from current', () => {
    const bound = mediaNodeSettingsRows({
      kind: 'imageInput',
      status: 'idle',
      config: { mediaId: UUID, mediaType: 'IMAGE', projectId: PROJECT },
      result: { mediaId: UUID, type: 'image', previewUrl: 'https://signed.example/x?token=1', projectId: PROJECT },
    });
    const text = values(bound);
    expect(text).toContain('Nguồn:Media Flow có sẵn');
    expect(text).toContain('Loại:IMAGE');
    expect(text).toContain(`Media:${UUID.slice(0, 8)}`);
    expect(text).toContain(`Dự án:${PROJECT.slice(0, 8)}`);
    expect(text).not.toContain('signed.example');
    expect(text).not.toContain('current');

    const fakeCurrent = mediaNodeSettingsRows({
      kind: 'mediaInput',
      config: { mediaId: UUID, mediaType: 'VIDEO', projectId: 'current' },
    });
    expect(values(fakeCurrent)).not.toMatch(/Dự án:current/);
    expect(values(fakeCurrent)).toContain('Nguồn gốc:Chưa tin cậy');
  });

  it('guides unbound provider inputs toward Choose existing Flow media', () => {
    const rows = mediaNodeSettingsRows({ kind: 'videoInput', status: 'idle', config: { mediaType: 'VIDEO' } });
    expect(values(rows)).toContain('Thao tác:Chọn media Flow có sẵn');
    expect(values(rows)).toContain('Loại:VIDEO');
  });

  it('identifies Output Preview as a run target with safe metadata', () => {
    const empty = mediaNodeSettingsRows({ kind: 'preview', status: 'idle' });
    expect(values(empty)).toContain('Vai trò:Xem trước / Điểm chạy');
    expect(values(empty)).toContain('Trạng thái:Trống');
    expect(values(empty)).toContain('Ghi chú:Điểm thực thi, truyền tiếp');

    const connected = mediaNodeSettingsRows({
      kind: 'preview',
      status: 'success',
      result: { mediaId: UUID, type: 'video', previewUrl: 'https://cdn/x?sig=1', projectId: PROJECT },
    });
    const text = values(connected);
    expect(text).toContain('Trạng thái:Đã nối');
    expect(text).toContain('Loại:VIDEO');
    expect(text).toContain(`Media:${UUID.slice(0, 8)}`);
    expect(text).toContain(`Dự án:${PROJECT.slice(0, 8)}`);
    expect(text).not.toContain('https://');
    expect(isCacheableNodeKind('preview')).toBe(false);
  });
});
