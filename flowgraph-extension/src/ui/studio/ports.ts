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
    inputs: [p('prompt', 'Prompt', 'PROMPT', 'Prompt thô', { required: true, configKey: 'prompt' })],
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
      p('references', 'Ref', 'IMAGE', 'Ảnh tham chiếu (1–3 ảnh)', { multiple: true, role: 'REF' }),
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
      p('prompt', 'Prompt', 'PROMPT', 'Chưa dùng khi ghép clip', { connectable: false }),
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
    outputs: [p('file', 'File', 'FILE', 'File tải', { connectable: false })],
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

/** Parse T2I batchCount strings ("1".."4" or "x1".."x4") into a normalized integer (1..4). */
export function parseBatchCount(value: unknown): number {
  const raw = String(value ?? '1').trim().replace(/^x/i, '');
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 4 ? n : 1;
}

/** Whether a dynamic source port is currently active for the given node config. */
export function isSourcePortActiveForNode(
  source: { kind: string; config?: Record<string, string | undefined> },
  portId: string,
): boolean {
  if (source.kind === 't2i') {
    const count = parseBatchCount(source.config?.batchCount);
    const validHandle = count > 1 ? 'images' : 'image';
    if ((portId === 'image' || portId === 'images') && portId !== validHandle) return false;
  }
  if (source.kind === 'storyboardSplit' && source.config?.gridFormat === '2x2' && /^shot[5-9]$/.test(portId)) {
    return false;
  }
  return true;
}

/**
 * Resolve the concrete output PortDataType for a configured node instance.
 * Pure `portTypesCompatible('MEDIA', 'IMAGE'|'VIDEO')` stays false so generic
 * untyped MEDIA never down-casts blindly; an explicit `mediaInput` with
 * `config.mediaType = 'IMAGE' | 'VIDEO'` emits its declared concrete media type.
 */
export function effectiveOutputPortType(
  source: { kind: string; config?: Record<string, string | undefined> },
  port: { id: string; type: PortDataType },
): PortDataType {
  if (source.kind === 'mediaInput' && port.id === 'media') {
    const declared = String(source.config?.mediaType ?? source.config?.type ?? '').trim().toUpperCase();
    if (declared === 'IMAGE') return 'IMAGE';
    if (declared === 'VIDEO') return 'VIDEO';
  }
  return port.type;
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
    if (source.kind === 'videoInput' || source.kind === 'mediaInput') {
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
    if (source.kind === 'videoInput' || source.kind === 'mediaInput') {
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
      if (source.kind === 'imageInput' || source.kind === 'mediaInput') {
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

  if (target.kind === 'storyboardSplit') {
    if (source.kind === 't2i' || source.kind === 'imageSelect') {
      return {
        compatible: false,
        code: 'STORYBOARD_REQUIRES_UPSCALE',
        reason: 'Ảnh lưới T2I 1K chia 3×3/2×2 sẽ bị mờ (~340px/ô). Bắt buộc đặt Image Upscale (4K) TRƯỚC Storyboard Split: T2I → Image Upscale (4K) → Storyboard Split → I2V → Stitch (chỉ tốn 1 lần upscale cho cả 9 cảnh).',
      };
    }
    if (source.kind === 'imageUpscale' && String(source.config?.targetResolution ?? source.config?.resolution ?? '2K') === '1K') {
      return {
        compatible: false,
        code: 'STORYBOARD_REQUIRES_UPSCALE',
        reason: 'Image Upscale đang đặt 1K (giữ nguyên độ phân giải gốc), không đủ nét để chia lưới Storyboard. Hãy đặt Image Upscale lên 2K hoặc 4K trước Storyboard Split.',
      };
    }
  }

  return { compatible: true };
}

export interface EdgeLike {
  id?: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

export interface NodeLike {
  id: string;
  kind: string;
  config?: Record<string, string | undefined>;
}

/**
 * Prevent transitive bypass of `STORYBOARD_REQUIRES_UPSCALE` such as
 * `t2i -> imageWatermarkRemove -> storyboardSplit` or `t2i -> imageUpscale(1K) -> storyboardSplit`.
 * Chains that pass through `imageUpscale (2K/4K)` are valid.
 */
export function checkTransitiveStoryboardUpscale(
  sourceId: string,
  targetKind: string,
  nodesById: ReadonlyMap<string, NodeLike>,
  edges: readonly EdgeLike[],
): NodeConnectionSemanticResult {
  if (targetKind !== 'storyboardSplit') return { compatible: true };
  const visited = new Set<string>();
  const stack = [sourceId];
  while (stack.length > 0) {
    const curId = stack.pop()!;
    if (visited.has(curId)) continue;
    visited.add(curId);
    const node = nodesById.get(curId);
    if (!node) continue;
    if (node.kind === 't2i' || node.kind === 'imageSelect') {
      return {
        compatible: false,
        code: 'STORYBOARD_REQUIRES_UPSCALE',
        reason: 'Ảnh lưới từ T2I 1K chưa qua Image Upscale 2K/4K sẽ bị mờ khi cắt Storyboard. Bắt buộc đặt Image Upscale (4K) TRƯỚC Xóa Watermark / Storyboard Split.',
      };
    }
    const isPassthrough1k =
      node.kind === 'imageWatermarkRemove'
      || (node.kind === 'imageUpscale' && String(node.config?.targetResolution ?? node.config?.resolution ?? '2K') === '1K');
    if (!isPassthrough1k) continue;
    for (const edge of edges) {
      if (edge.target === curId && !visited.has(edge.source)) {
        stack.push(edge.source);
      }
    }
  }
  return { compatible: true };
}

export type EdgeConnectionCheckResult =
  | {
      ok: true;
      sourceHandle: string;
      targetHandle: string;
      sourcePort: NodePortDefinition;
      targetPort: NodePortDefinition;
    }
  | {
      ok: false;
      code: string;
      reason: string;
    };

function resolveEdgeTargetHandle(targetNode: NodeLike | undefined, edge: EdgeLike): string | undefined {
  const trimmed = edge.targetHandle?.trim();
  if (trimmed) return trimmed;
  if (!targetNode) return undefined;
  return inputPort(targetNode.kind, null)?.id;
}

function resolveEdgeSourceHandle(sourceNode: NodeLike | undefined, edge: EdgeLike): string | undefined {
  const trimmed = edge.sourceHandle?.trim();
  if (trimmed) return trimmed;
  if (!sourceNode) return undefined;
  return outputPort(sourceNode.kind, null)?.id;
}

function wouldCreateCycle(sourceId: string, targetId: string, edges: readonly EdgeLike[]): boolean {
  if (sourceId === targetId) return true;
  const seen = new Set<string>([targetId]);
  const queue = [targetId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === sourceId) return true;
    for (const edge of edges) {
      if (edge.source === cur && !seen.has(edge.target)) {
        seen.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return false;
}

/**
 * Single Source of Truth edge-connection guard shared by Canvas drag-connect,
 * CompatibleNodesMenu, AI Director / MCP `connect_nodes`, and DAG compiler checks.
 */
export function evaluateEdgeConnection(args: {
  sourceNode: NodeLike;
  targetNode: NodeLike;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  edges: readonly EdgeLike[];
  ignoreEdgeId?: string;
  supportedKinds?: ReadonlySet<string>;
  nodesById?: ReadonlyMap<string, NodeLike>;
}): EdgeConnectionCheckResult {
  const { sourceNode, targetNode, ignoreEdgeId, supportedKinds, nodesById } = args;
  if (sourceNode.id === targetNode.id) {
    return { ok: false, code: 'SELF_CONNECTION_FORBIDDEN', reason: 'Không thể nối một node vào chính nó.' };
  }
  if (supportedKinds && (!supportedKinds.has(sourceNode.kind) || !supportedKinds.has(targetNode.kind))) {
    const unsupported = !supportedKinds.has(sourceNode.kind) ? sourceNode.kind : targetNode.kind;
    return {
      ok: false,
      code: 'UNSUPPORTED_NODE',
      reason: `Node "${unsupported}" chưa có executor hoạt động trong runtime hiện tại.`,
    };
  }

  const rawSourceHandle = typeof args.sourceHandle === 'string' ? args.sourceHandle.trim() : args.sourceHandle;
  const rawTargetHandle = typeof args.targetHandle === 'string' ? args.targetHandle.trim() : args.targetHandle;
  const sourcePort = outputPort(sourceNode.kind, rawSourceHandle || null);
  const targetPort = inputPort(targetNode.kind, rawTargetHandle || null);
  if (!sourcePort) {
    const valid = portsForKind(sourceNode.kind).outputs.filter((port) => port.connectable !== false).map((port) => port.id).join(', ');
    return {
      ok: false,
      code: 'INVALID_PORT_HANDLE',
      reason: `Cổng ra "${rawSourceHandle ?? ''}" không hợp lệ trên node (${sourceNode.kind}). Cổng ra hợp lệ: ${valid || '(không có)'}.`,
    };
  }
  if (!targetPort) {
    const valid = portsForKind(targetNode.kind).inputs.filter((port) => port.connectable !== false).map((port) => port.id).join(', ');
    return {
      ok: false,
      code: 'INVALID_PORT_HANDLE',
      reason: `Cổng vào "${rawTargetHandle ?? ''}" không hợp lệ trên node (${targetNode.kind}). Cổng vào hợp lệ: ${valid || '(không có)'}.`,
    };
  }

  if (!isSourcePortActiveForNode(sourceNode, sourcePort.id)) {
    if (sourceNode.kind === 't2i') {
      const count = parseBatchCount(sourceNode.config?.batchCount);
      const validHandle = count > 1 ? 'images' : 'image';
      return {
        ok: false,
        code: 'BATCH_OUTPUT_PORT_MISMATCH',
        reason: `T2I batchCount=${count} chỉ xuất cổng "${validHandle}", không thể nối "${sourcePort.id}".`,
      };
    }
    return {
      ok: false,
      code: 'STORYBOARD_2X2_HANDLE_UNSUPPORTED',
      reason: `Storyboard 2x2 chỉ có shot1..shot4, không có cổng "${sourcePort.id}".`,
    };
  }

  const effectiveSourceType = effectiveOutputPortType(sourceNode, sourcePort);
  if (!portTypesCompatible(effectiveSourceType, targetPort.type)) {
    return {
      ok: false,
      code: 'PORT_TYPE_MISMATCH',
      reason: `Không tương thích kiểu dữ liệu: Cổng ra "${sourcePort.id}" (${effectiveSourceType}) không thể nối vào cổng vào "${targetPort.id}" (${targetPort.type}).`,
    };
  }

  const semantic = checkNodeConnectionSemantics(sourceNode, targetNode);
  if (!semantic.compatible) {
    return {
      ok: false,
      code: semantic.code ?? 'INCOMPATIBLE_NODE_CONNECTION',
      reason: semantic.reason ?? `Không thể nối "${sourceNode.kind}" → "${targetNode.kind}".`,
    };
  }

  const activeEdges = ignoreEdgeId ? args.edges.filter((edge) => edge.id !== ignoreEdgeId) : args.edges;
  if (nodesById) {
    const transitive = checkTransitiveStoryboardUpscale(sourceNode.id, targetNode.kind, nodesById, activeEdges);
    if (!transitive.compatible) {
      return {
        ok: false,
        code: transitive.code ?? 'STORYBOARD_REQUIRES_UPSCALE',
        reason: transitive.reason ?? 'Cần Image Upscale 2K/4K trước Storyboard Split.',
      };
    }
  }

  if (
    activeEdges.some(
      (edge) =>
        edge.source === sourceNode.id
        && resolveEdgeSourceHandle(sourceNode, edge) === sourcePort.id
        && edge.target === targetNode.id
        && resolveEdgeTargetHandle(targetNode, edge) === targetPort.id,
    )
  ) {
    return { ok: false, code: 'DUPLICATE_EDGE', reason: 'Đường nối này đã tồn tại giữa hai cổng đã chọn.' };
  }

  const targetIncoming = activeEdges.filter((edge) => edge.target === targetNode.id);
  if (targetNode.kind === 'i2v') {
    const hasStart = targetIncoming.some((edge) => resolveEdgeTargetHandle(targetNode, edge) === 'image');
    const hasRefs = targetIncoming.some((edge) => resolveEdgeTargetHandle(targetNode, edge) === 'references');
    if (targetPort.id === 'image' && hasRefs) {
      return {
        ok: false,
        code: 'CONFLICTING_IMAGE_INPUTS',
        reason: 'Image to Video chỉ nhận Khung đầu (image) HOẶC Ảnh tham chiếu (references), không dùng đồng thời cả hai.',
      };
    }
    if (targetPort.id === 'references' && hasStart) {
      return {
        ok: false,
        code: 'CONFLICTING_IMAGE_INPUTS',
        reason: 'Image to Video chỉ nhận Khung đầu (image) HOẶC Ảnh tham chiếu (references), không dùng đồng thời cả hai.',
      };
    }
  }

  if (!targetPort.multiple) {
    if (targetIncoming.some((edge) => resolveEdgeTargetHandle(targetNode, edge) === targetPort.id)) {
      return {
        ok: false,
        code: 'SINGLE_PORT_OCCUPIED',
        reason: `Cổng vào "${targetPort.id}" chỉ nhận 1 dây nối và đã được kết nối.`,
      };
    }
  } else if ((targetNode.kind === 'reference' || targetNode.kind === 'i2v') && targetPort.id === 'references') {
    const refCount = targetIncoming.filter((edge) => resolveEdgeTargetHandle(targetNode, edge) === 'references').length;
    if (refCount >= 3) {
      return {
        ok: false,
        code: 'REFERENCE_LIMIT_EXCEEDED',
        reason: `${targetNode.kind === 'i2v' ? 'Image to Video' : 'Reference Video'} chỉ nhận tối đa 3 ảnh tham chiếu.`,
      };
    }
  }

  if (wouldCreateCycle(sourceNode.id, targetNode.id, activeEdges)) {
    return { ok: false, code: 'CYCLE_DETECTED', reason: 'Kết nối này tạo vòng lặp (cycle) trong workflow.' };
  }

  return {
    ok: true,
    sourceHandle: sourcePort.id,
    targetHandle: targetPort.id,
    sourcePort,
    targetPort,
  };
}

/**
 * Find all edges touching `nodeIds` that became invalid after a config or media
 * mutation (e.g., T2I batchCount, Storyboard 2x2, Image Upscale 1K->2K/4K,
 * ImageInput/VideoInput local/IDB drop or bind, MediaInput IMAGE<->VIDEO).
 */
export function findInvalidEdgesAfterMutation(
  mutatedNodeIds: ReadonlySet<string>,
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
): Set<string> {
  const byId = new Map<string, NodeLike>(nodes.map((n) => [n.id, n]));
  const invalid = new Set<string>();
  for (const edge of edges) {
    if (!edge.id) continue;
    const touchesDirect = mutatedNodeIds.has(edge.source) || mutatedNodeIds.has(edge.target);
    const targetNode = byId.get(edge.target);
    const sourceNode = byId.get(edge.source);
    if (!sourceNode || !targetNode) continue;
    if (!touchesDirect && targetNode.kind !== 'storyboardSplit') continue;
    const srcPort = outputPort(sourceNode.kind, edge.sourceHandle ?? null);
    const dstPort = inputPort(targetNode.kind, edge.targetHandle ?? null);
    if (!srcPort || !dstPort) {
      invalid.add(edge.id);
      continue;
    }
    if (!isSourcePortActiveForNode(sourceNode, srcPort.id)) {
      invalid.add(edge.id);
      continue;
    }
    if (!portTypesCompatible(effectiveOutputPortType(sourceNode, srcPort), dstPort.type)) {
      invalid.add(edge.id);
      continue;
    }
    if (!checkNodeConnectionSemantics(sourceNode, targetNode).compatible) {
      invalid.add(edge.id);
      continue;
    }
    if (targetNode.kind === 'storyboardSplit' && !checkTransitiveStoryboardUpscale(sourceNode.id, targetNode.kind, byId, edges).compatible) {
      invalid.add(edge.id);
    }
  }
  return invalid;
}

export function portTypeClass(type: PortDataType): string {
  return `port-type-${type.toLowerCase().replace('_', '-')}`;
}
