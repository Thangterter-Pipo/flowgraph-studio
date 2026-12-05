export type PortDataType =
  | 'PROMPT'
  | 'TEXT'
  | 'IMAGE'
  | 'IMAGE_LIST'
  | 'VIDEO'
  | 'AUDIO'
  | 'CHARACTER'
  | 'CHARACTER_LIST'
  | 'BOOLEAN'
  | 'NUMBER'
  | 'FILE'
  | 'MEDIA'
  | 'ANY';

export interface NodePortDefinition {
  id: string;
  label: string;
  note: string;
  type: PortDataType;
  role?: string;
  required?: boolean;
  multiple?: boolean;
  connectable?: boolean;
  configKey?: string;
}

export interface NodePortSpec {
  inputs: NodePortDefinition[];
  outputs: NodePortDefinition[];
}

const p = (
  id: string,
  label: string,
  type: PortDataType,
  note: string,
  options: Partial<Omit<NodePortDefinition, 'id' | 'label' | 'type' | 'note'>> = {},
): NodePortDefinition => ({ id, label, type, note, connectable: true, ...options });

export const nodePortCatalog: Record<string, NodePortSpec> = {
  prompt: {
    inputs: [],
    outputs: [p('prompt', 'Prompt', 'PROMPT', 'Prompt thô')],
  },
  gemini: {
    inputs: [p('prompt', 'Prompt', 'PROMPT', 'Prompt thô', { required: true })],
    outputs: [p('enhancedPrompt', 'Enhance', 'PROMPT', 'Prompt đã enhance')],
  },
  t2i: {
    inputs: [
      p('prompt', 'Prompt', 'PROMPT', 'Mô tả ảnh', { required: true, configKey: 'customPrompt' }),
      p('references', 'Ref', 'IMAGE', 'Ảnh tham chiếu', { multiple: true, role: 'REF' }),
    ],
    outputs: [
      p('image', 'Image', 'IMAGE', 'Ảnh ra'),
      p('images', 'Images', 'IMAGE_LIST', 'Danh sách ảnh x2–x4', { required: false }),
    ],
  },
  imageSelect: {
    inputs: [p('images', 'Images', 'IMAGE_LIST', 'Danh sách ảnh', { required: true })],
    outputs: [p('image', 'Image', 'IMAGE', 'Ảnh được chọn')],
  },
  uploadImage: {
    inputs: [p('file', 'File', 'FILE', 'File máy', { required: true, connectable: false, configKey: 'mediaId' })],
    outputs: [p('image', 'Image', 'IMAGE', 'Ảnh tải lên')],
  },
  imageTransform: {
    inputs: [p('image', 'Image', 'IMAGE', 'Ảnh gốc', { required: true })],
    outputs: [p('image', 'Image', 'IMAGE', 'Ảnh biến đổi')],
  },
  imageWatermarkRemove: {
    inputs: [p('image', 'Ảnh gốc', 'IMAGE', 'Ảnh Gemini cần làm sạch', { required: true })],
    outputs: [p('image', 'Ảnh sạch', 'IMAGE', 'Ảnh sạch đã xóa watermark')],
  },
  imageUpscale: {
    inputs: [
      p('image', 'Image', 'IMAGE', 'Ảnh gốc', { required: true }),
    ],
    outputs: [p('image', 'Image', 'IMAGE', 'Ảnh 2K/4K')],
  },
  t2v: {
    inputs: [p('prompt', 'Prompt', 'PROMPT', 'Mô tả video', { required: true, configKey: 'customPrompt' })],
    outputs: [
      p('video', 'Video', 'VIDEO', 'Video ra'),
      p('lastFrame', 'Cuối', 'IMAGE', 'Chưa hỗ trợ: cần trích xuất và upload frame cuối thật', { required: false, connectable: false }),
    ],
  },
  i2v: {
    inputs: [
      p('image', 'Start', 'IMAGE', 'Khung đầu (1 ảnh)', { role: 'S' }),
      p('references', 'Ref', 'IMAGE', 'Ảnh tham chiếu / Thành phần (1–3 ảnh)', { multiple: true, role: 'REF' }),
      p('prompt', 'Prompt', 'PROMPT', 'Chuyển động', { required: true, configKey: 'prompt' }),
    ],
    outputs: [
      p('video', 'Video', 'VIDEO', 'Video ra'),
      p('lastFrame', 'Cuối', 'IMAGE', 'Chưa hỗ trợ: cần trích xuất và upload frame cuối thật', { required: false, connectable: false }),
    ],
  },
  extend: {
    inputs: [
      p('video', 'Video', 'VIDEO', 'Video gốc', { required: true }),
      p('prompt', 'Prompt', 'PROMPT', 'Cách kéo dài', { required: true, configKey: 'prompt' }),
    ],
    outputs: [p('video', 'Video', 'VIDEO', 'Video kéo dài')],
  },
  interpolation: {
    inputs: [
      p('startImage', 'Start', 'IMAGE', 'Khung đầu', { required: true, role: 'S' }),
      p('endImage', 'End', 'IMAGE', 'Khung cuối', { required: true, role: 'E' }),
      p('prompt', 'Prompt', 'PROMPT', 'Chuyển cảnh', { required: true, configKey: 'prompt', role: 'P' }),
    ],
    outputs: [p('video', 'Video', 'VIDEO', 'Video ra')],
  },
  reference: {
    inputs: [
      p('prompt', 'Prompt', 'PROMPT', 'Mô tả video', { required: true, configKey: 'prompt', role: 'P' }),
      p('references', 'Ref', 'IMAGE', 'Ảnh tham chiếu', { required: true, multiple: true, role: 'REF' }),
    ],
    outputs: [p('video', 'Video', 'VIDEO', 'Video ra')],
  },
  videoWatermarkRemove: {
    inputs: [p('video', 'Video', 'VIDEO', 'Video nguồn cần hậu xử lý', { required: true })],
    outputs: [p('video', 'MP4 sạch', 'VIDEO', 'Local MP4 mới, giữ nguồn gốc')],
  },
  videoUpscale: {
    inputs: [
      p('video', 'Video', 'VIDEO', 'Video gốc', { required: true }),
    ],
    outputs: [p('video', 'Video', 'VIDEO', 'Video 1080p/4K')],
  },
  videoLastFrame: {
    inputs: [p('video', 'Video', 'VIDEO', 'Video nguồn', { required: true })],
    outputs: [p('image', 'Cuối', 'IMAGE', 'Ảnh khung cuối đã tải lên')],
  },
  videoConcat: {
    inputs: [
      p('videos', 'Videos', 'VIDEO', 'Danh sách video', { required: true, multiple: true }),
      p('prompt', 'Prompt', 'PROMPT', 'Kịch bản / Ghi chú'),
    ],
    outputs: [p('video', 'Video', 'VIDEO', 'Video đã ghép')],
  },
  storyboardSplit: {
    inputs: [
      p('image', 'Lưới', 'IMAGE', 'Ảnh lưới cửu cung', { required: true }),
    ],
    outputs: [
      p('shot1', 'Shot 1', 'IMAGE', 'Cảnh 1 toàn cảnh'),
      p('shot2', 'Shot 2', 'IMAGE', 'Cảnh 2 trung cảnh'),
      p('shot3', 'Shot 3', 'IMAGE', 'Cảnh 3 cận cảnh'),
      p('shot4', 'Shot 4', 'IMAGE', 'Cảnh 4 góc nghiêng'),
      p('shot5', 'Shot 5', 'IMAGE', 'Cảnh 5 đặc tả', { required: false }),
      p('shot6', 'Shot 6', 'IMAGE', 'Cảnh 6 góc ngược', { required: false }),
      p('shot7', 'Shot 7', 'IMAGE', 'Cảnh 7 hành động', { required: false }),
      p('shot8', 'Shot 8', 'IMAGE', 'Cảnh 8 cao trào', { required: false }),
      p('shot9', 'Shot 9', 'IMAGE', 'Cảnh 9 kết thúc', { required: false }),
    ],
  },
  cancelGeneration: {
    inputs: [p('media', 'Task', 'MEDIA', 'Tác vụ đang chạy', { required: true })],
    outputs: [p('canceled', 'Canceled', 'BOOLEAN', 'Đã hủy')],
  },
  likenessCheck: {
    inputs: [],
    outputs: [p('eligible', 'Eligible', 'BOOLEAN', 'Đủ likeness')],
  },
  likenessList: {
    inputs: [],
    outputs: [p('characters', 'Chars', 'CHARACTER_LIST', 'Danh sách likeness')],
  },
  characterAssign: {
    inputs: [
      p('image', 'Image', 'IMAGE', 'Ảnh gán', { required: true }),
      p('character', 'Char', 'CHARACTER', 'Nhân vật'),
    ],
    outputs: [p('character', 'Char', 'CHARACTER', 'Nhân vật đã gán')],
  },
  creationAgent: {
    inputs: [p('prompt', 'Prompt', 'PROMPT', 'Yêu cầu', { required: true })],
    outputs: [p('text', 'Text', 'TEXT', 'Câu trả lời')],
  },
  download: {
    inputs: [p('media', 'Media', 'MEDIA', 'Ảnh hoặc video', { required: true })],
    outputs: [p('file', 'File', 'FILE', 'File tải')],
  },
  mediaInput: {
    inputs: [],
    outputs: [p('media', 'Media', 'MEDIA', 'Nguồn media')],
  },
  imageInput: {
    inputs: [],
    outputs: [p('image', 'Image', 'IMAGE', 'Nguồn ảnh')],
  },
  videoInput: {
    inputs: [],
    outputs: [p('video', 'Video', 'VIDEO', 'Nguồn video')],
  },
  audioInput: {
    inputs: [],
    outputs: [p('audio', 'Audio', 'AUDIO', 'Coming soon · audio runtime not verified', { connectable: false })],
  },
  condition: {
    inputs: [p('value', 'If', 'BOOLEAN', 'Điều kiện', { required: true })],
    outputs: [
      p('true', 'True', 'BOOLEAN', 'Nhánh đúng', { role: 'T' }),
      p('false', 'False', 'BOOLEAN', 'Nhánh sai', { role: 'F' }),
    ],
  },
  delay: {
    inputs: [p('input', 'Input', 'ANY', 'Tín hiệu vào')],
    outputs: [p('output', 'Output', 'ANY', 'Sau khi chờ')],
  },
  note: {
    inputs: [],
    outputs: [],
  },
};

const fallback: NodePortSpec = { inputs: [], outputs: [] };

export function portsForKind(kind: string): NodePortSpec {
  return nodePortCatalog[kind] ?? fallback;
}

export function inputPort(kind: string, id?: string | null): NodePortDefinition | undefined {
  const ports = portsForKind(kind).inputs.filter((port) => port.connectable !== false);
  if (id) return ports.find((port) => port.id === id);
  return ports.length === 1 ? ports[0] : undefined;
}

export function outputPort(kind: string, id?: string | null): NodePortDefinition | undefined {
  const ports = portsForKind(kind).outputs.filter((port) => port.connectable !== false);
  if (id) return ports.find((port) => port.id === id);
  return ports.length === 1 ? ports[0] : undefined;
}

export function portTypesCompatible(source: PortDataType, target: PortDataType): boolean {
  if (source === 'IMAGE_LIST' || target === 'IMAGE_LIST') return source === target;
  if (source === target) return true;
  if (source === 'ANY' || target === 'ANY') return true;
  if (target === 'MEDIA') return source === 'IMAGE' || source === 'VIDEO' || source === 'AUDIO' || source === 'MEDIA';
  if (source === 'PROMPT' && target === 'TEXT') return true;
  if (source === 'TEXT' && target === 'PROMPT') return true;
  if (source === 'CHARACTER_LIST' && target === 'CHARACTER') return false;
  return false;
}

export interface NodeConnectionSemanticResult {
  compatible: boolean;
  code?: string;
  reason?: string;
}

const LOCAL_VIDEO_MEDIA_RE = /^(?:stitch-idb:|local-|dropped-|local-vid-|stitched-|concat-)/i;
const LOCAL_IMAGE_MEDIA_RE = /^(?:image-idb:|local-|dropped-)/i;
const LOCAL_VIDEO_OUTPUT_KINDS = new Set(['videoConcat', 'videoWatermarkRemove', 'videoUpscale']);
const NON_FLOW_GENERATED_IMAGE_KINDS = new Set([
  'uploadImage',
  'imageWatermarkRemove',
  'imageUpscale',
  'videoLastFrame',
  'storyboardSplit',
]);

/**
 * Semantic & media-provenance compatibility between two nodes beyond raw PortDataType.
 * Single source of truth shared by GraphValidator, Studio canvas connection guards,
 * CompatibleNodesMenu, spawnAndConnect, and AI Director tools.
 */
export function checkNodeConnectionSemantics(
  source: { kind: string; config?: Record<string, string | undefined> },
  target: { kind: string; config?: Record<string, string | undefined> },
): NodeConnectionSemanticResult {
  if (target.kind === 'videoUpscale') {
    if (LOCAL_VIDEO_OUTPUT_KINDS.has(source.kind)) {
      const reason = source.kind === 'videoUpscale'
        ? 'Không thể nối Video Upscale → Video Upscale vì bản xuất là file cục bộ; hãy chọn thẳng 1080p hoặc 4K ở một node Video Upscale duy nhất.'
        : 'Google Flow Video Upscale chỉ nhận clip video gốc từ Google Flow (t2v/i2v/interpolation/reference/extend), không nhận file cục bộ từ Stitch hoặc Xóa Watermark. Hãy đặt Video Upscale TRƯỚC Stitch / Xóa Watermark.';
      return { compatible: false, code: 'VIDEO_UPSCALE_REQUIRES_FLOW_CLIP', reason };
    }
    if (source.kind === 'videoInput') {
      const mediaId = String(source.config?.mediaId ?? '').trim();
      if (mediaId && LOCAL_VIDEO_MEDIA_RE.test(mediaId)) {
        return {
          compatible: false,
          code: 'VIDEO_UPSCALE_REQUIRES_FLOW_CLIP',
          reason: 'Google Flow Video Upscale chỉ nhận video đã có trên dự án Google Flow, không nhận video cục bộ hoặc video đã ghép.',
        };
      }
    }
  }

  if (target.kind === 'extend') {
    if (LOCAL_VIDEO_OUTPUT_KINDS.has(source.kind)) {
      return {
        compatible: false,
        code: 'EXTEND_REQUIRES_FLOW_CLIP',
        reason: 'Google Flow Extend / Edit Video chỉ nhận clip video gốc từ Google Flow (t2v/i2v/interpolation/reference/extend), không nhận file cục bộ từ Stitch, Video Upscale hoặc Xóa Watermark. Hãy đặt Extend TRƯỚC các bước hậu xử lý cục bộ.',
      };
    }
    if (source.kind === 'videoInput') {
      const mediaId = String(source.config?.mediaId ?? '').trim();
      if (mediaId && LOCAL_VIDEO_MEDIA_RE.test(mediaId)) {
        return {
          compatible: false,
          code: 'EXTEND_REQUIRES_FLOW_CLIP',
          reason: 'Google Flow Extend / Edit Video chỉ nhận video đã có trên dự án Google Flow, không nhận video cục bộ hoặc video đã ghép.',
        };
      }
    }
  }

  if (target.kind === 'imageUpscale') {
    const targetRes = String(target.config?.targetResolution ?? target.config?.resolution ?? '2K');
    if (targetRes !== '1K') {
      if (NON_FLOW_GENERATED_IMAGE_KINDS.has(source.kind)) {
        const reason = source.kind === 'imageUpscale'
          ? 'Không thể nối Image Upscale → Image Upscale; hãy chọn thẳng 2K hoặc 4K ở một node Image Upscale duy nhất.'
          : source.kind === 'imageWatermarkRemove'
            ? 'Không thể nối Xóa Watermark Ảnh → Image Upscale; hãy Upscale 2K/4K TRƯỚC rồi mới Xóa Watermark.'
            : 'Google Flow Image Upscale 2K/4K chỉ hỗ trợ ảnh do Google Flow (T2I / Chọn ảnh) sinh ra, không hỗ trợ ảnh tải lên cục bộ, khung cuối cắt từ video hoặc ô cắt từ Storyboard. Hãy nối qua T2I (cổng Ref) để tái tạo bản nét trước.';
        return { compatible: false, code: 'IMAGE_UPSCALE_REQUIRES_FLOW_IMAGE', reason };
      }
      if (source.kind === 'imageInput') {
        const mediaId = String(source.config?.mediaId ?? '').trim();
        if (mediaId && LOCAL_IMAGE_MEDIA_RE.test(mediaId)) {
          return {
            compatible: false,
            code: 'IMAGE_UPSCALE_REQUIRES_FLOW_IMAGE',
            reason: 'Google Flow Image Upscale 2K/4K chỉ hỗ trợ ảnh đã sinh trên Google Flow, không hỗ trợ ảnh tải lên cục bộ. Hãy nối ảnh qua T2I (cổng Ref) để tái tạo bản nét trước.',
          };
        }
      }
    }
  }

  if (target.kind === 'storyboardSplit' && (source.kind === 't2i' || source.kind === 'imageSelect')) {
    return {
      compatible: false,
      code: 'STORYBOARD_REQUIRES_UPSCALE',
      reason: 'Ảnh lưới T2I 1K chia 3×3/2×2 sẽ bị mờ (~340px/ô). Bắt buộc đặt Image Upscale (4K) TRƯỚC Storyboard Split: T2I → Image Upscale (4K) → Storyboard Split → I2V → Stitch (chỉ tốn 1 lần upscale cho cả 9 cảnh).',
    };
  }

  return { compatible: true };
}

export function portTypeClass(type: PortDataType): string {
  return `port-type-${type.toLowerCase().replace('_', '-')}`;
}
