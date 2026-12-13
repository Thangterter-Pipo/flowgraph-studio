import type { Edge, Node } from '@xyflow/react';
import { getLanguage, type AppLanguage } from '../i18n/i18n';
import { capabilityFor, runtimeCapabilityMatrix, type CapabilityMaturity } from './capabilities';
import { deriveRegistryConfig } from './flowModelRegistry';

export type NodeStatus = 'idle' | 'queued' | 'running' | 'success' | 'failed' | 'skipped';
export type RunStatus = 'ready' | 'running' | 'success' | 'error';
export type NodeTone = 'purple' | 'blue' | 'green' | 'orange';
export type NodeGroup = 'Generative' | 'Image' | 'Video' | 'Character' | 'Utility';

export interface NodeMediaResult {
  type: 'image' | 'video';
  previewUrl: string;
  mediaId?: string;
  workflowId?: string;
  mimeType?: string;
  fileName?: string;
  projectId?: string;
  watermarkStatus?: 'cleaned' | 'unchanged';
  watermarkReason?: string;
  shotPreviews?: Array<{ shotIndex: number; previewUrl: string; mediaId?: string }>;
}

export interface FlowNodeData extends Record<string, unknown> {
  title: string;
  kind: string;
  subtitle: string;
  tone: NodeTone;
  status: NodeStatus;
  config: Record<string, string>;
  preview?: 'image' | 'video';
  result?: NodeMediaResult;
  experimental?: boolean;
  maturity: CapabilityMaturity;
  capabilityLabel: string;
  capabilitySummary: string;
  evidence?: string;
  isNew?: boolean;
  errorMessage?: string;
  errorCode?: string;
  errorRetryable?: boolean;
  diagnosticId?: string;
  cacheHit?: boolean;
}

export type FlowNode = Node<FlowNodeData, 'flowNode'>;
export type FlowEdge = Edge;

export interface PaletteSpec {
  kind: string;
  title: string;
  subtitle: string;
  tone: NodeTone;
  group: NodeGroup;
  preview?: 'image' | 'video';
  experimental?: boolean;
  isNew?: boolean;
  paletteDisabled?: boolean;
  config: Record<string, string>;
}

const allPaletteSpecs: PaletteSpec[] = [
  {
    kind: 'prompt',
    title: 'Prompt',
    subtitle: 'Create text prompts',
    tone: 'purple',
    group: 'Generative',
    config: { prompt: 'A futuristic sports car driving on a wet neon-lit street at night, cinematic, ultra realistic.' },
  },
  {
    kind: 'gemini',
    title: 'Gemini Enhance',
    subtitle: 'Enhance with Gemini',
    tone: 'purple',
    group: 'Generative',
    config: { model: 'Gemini 2.5 Pro', style: 'Cinematic' },
  },
  {
    kind: 't2i',
    title: 'Text to Image',
    subtitle: 'Generate images with Google Flow',
    tone: 'blue',
    group: 'Generative',
    preview: 'image',
    config: {
      model: '🍌 Nano Banana 2',
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      aspectRatio: '16:9',
      batchCount: '1',
      costCredits: '0',
      promptSource: 'Input',
    },
  },
  {
    kind: 'imageSelect',
    title: 'Select Image',
    subtitle: 'Choose one image from a batch',
    tone: 'blue',
    group: 'Image',
    preview: 'image',
    config: { index: '0' },
  },
  {
    kind: 'uploadImage',
    title: 'Upload Image',
    subtitle: 'Upload PNG/JPEG to Flow',
    tone: 'blue',
    group: 'Image',
    preview: 'image',
    config: { source: 'Local File', inputFormat: 'PNG / JPEG', output: 'Image MediaRef' },
  },
  {
    kind: 'imageTransform',
    title: 'Image Transform',
    subtitle: 'Crop / transform image',
    tone: 'blue',
    group: 'Image',
    preview: 'image',
    experimental: true,
    config: { transform: 'Crop', aspectRatio: '16:9 (Landscape)', mediaSource: 'Input MediaRef' },
  },
  {
    kind: 'imageWatermarkRemove',
    title: 'Xóa watermark ảnh',
    subtitle: 'Tự động xóa sao Gemini/Flow (mọi cỡ) · cục bộ 0 cr',
    tone: 'blue',
    group: 'Image',
    preview: 'image',
    config: { processing: 'Local', preserveOriginal: 'true' },
  },
  {
    kind: 'imageUpscale',
    title: 'Image Upscale',
    subtitle: 'Upsample image to 2K / 4K',
    tone: 'blue',
    group: 'Image',
    preview: 'image',
    config: { model: '2K', serviceTier: 'SERVICE_TIER_INTERMEDIATE', targetResolution: '2K', mediaSource: 'Input MediaRef' },
  },
  {
    kind: 'storyboardSplit',
    title: 'Storyboard 9-Grid',
    subtitle: 'Tách lưới cửu cung thành 9 shots',
    tone: 'blue',
    group: 'Image',
    preview: 'image',
    config: { gridFormat: '3x3', cleanBorders: 'true' },
  },
  {
    kind: 't2v',
    title: 'Text to Video',
    subtitle: 'Veo 3.1 / Omni 1.2 Flash',
    tone: 'green',
    group: 'Video',
    preview: 'video',
    isNew: true,
    config: {
      model: 'Omni 1.2 Flash',
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      aspectRatio: '16:9 (Landscape)',
      duration: '3 seconds',
      resolution: '720p',
      frameRate: '24 fps',
      nativeAudio: 'Enabled',
      estimatedCredits: 'Unverified',
    },
  },
  {
    kind: 'i2v',
    title: 'Image to Video',
    subtitle: 'Khung đầu (Start) hoặc Ảnh tham chiếu (Ref)',
    tone: 'green',
    group: 'Video',
    preview: 'video',
    config: {
      model: 'Omni 1.2 Flash',
      mode: 'Thành phần',
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      duration: '3 seconds',
      aspectRatio: '16:9',
      resolution: '720p',
      batchCount: '1',
      promptSource: 'Input',
      startImage: 'Input MediaRef',
    },
  },
  {
    kind: 'extend',
    title: 'Extend / Edit Video',
    subtitle: 'Continue or edit video',
    tone: 'green',
    group: 'Video',
    preview: 'video',
    config: { model: 'Omni 1.2 Flash', usageKey: 'abra_edit', serviceTier: 'SERVICE_TIER_INTERMEDIATE', mode: 'Edit Video', aspectRatio: '16:9 (Landscape)', resolution: '720p', frameRate: '24 fps', videoSource: 'Input MediaRef' },
  },
  {
    kind: 'interpolation',
    title: 'Start - End Frame',
    subtitle: 'Interpolate between two images',
    tone: 'green',
    group: 'Video',
    preview: 'video',
    config: {
      model: 'Omni 1.2 Flash',
      mode: 'Khung hình',
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      duration: '3 seconds',
      aspectRatio: '16:9',
      resolution: '720p',
      batchCount: '1',
      startImage: 'Input A',
      endImage: 'Input B',
    },
  },
  {
    kind: 'reference',
    title: 'Reference Images Video',
    subtitle: 'Ảnh tham chiếu (Ref ≤3) + Prompt · không dùng Start',
    tone: 'green',
    group: 'Video',
    preview: 'video',
    config: { model: 'Omni 1.2 Flash', serviceTier: 'SERVICE_TIER_INTERMEDIATE', duration: '3 seconds', aspectRatio: '16:9 (Landscape)', usageType: 'ASSET', references: '1+ Image MediaRefs' },
  },
  {
    kind: 'videoWatermarkRemove',
    title: 'Xóa watermark video',
    subtitle: 'Tự động xóa Veo/Gemini · cục bộ 0 cr',
    tone: 'green',
    group: 'Video',
    preview: 'video',
    config: { processing: 'Local', denoiseMode: 'fast', preserveOriginal: 'true' },
  },
  {
    kind: 'videoUpscale',
    title: 'Video Upscale',
    subtitle: 'Upsample video to 1080p / 4K',
    tone: 'green',
    group: 'Video',
    preview: 'video',
    experimental: false,
    config: { targetResolution: '1080p', model: 'Veo 3.1 - Upsampler 1080P', serviceTier: 'SERVICE_TIER_INTERMEDIATE', duration: '60 seconds', aspectRatio: '16:9 (Landscape)', estimatedCredits: '0 credits', videoSource: 'Input MediaRef' },
  },
  {
    kind: 'videoLastFrame',
    title: 'Video Last Frame',
    subtitle: 'Trích frame cuối → Flow Image',
    tone: 'blue',
    group: 'Video',
    preview: 'image',
    config: {},
  },
  {
    kind: 'videoConcat',
    title: 'Stitch / Timeline',
    subtitle: 'Ghép nhiều clip thành 1 video',
    tone: 'green',
    group: 'Video',
    preview: 'video',
    config: { transition: 'crossfade', transitionDuration: '0.5s', fps: '30' },
  },
  {
    kind: 'cancelGeneration',
    title: 'Cancel Generation',
    subtitle: 'Attempt to cancel active media',
    tone: 'orange',
    group: 'Video',
    experimental: true,
    config: { mediaSource: 'Active MediaRef', behavior: 'Provider precondition applies' },
  },
  {
    kind: 'likenessCheck',
    title: 'Check Likeness Eligibility',
    subtitle: 'Verify account eligibility',
    tone: 'purple',
    group: 'Character',
    config: { populateImage: 'No', output: 'Eligibility Boolean' },
  },
  {
    kind: 'likenessList',
    title: 'List User Likenesses',
    subtitle: 'Load likeness records',
    tone: 'purple',
    group: 'Character',
    config: { populateImage: 'Yes', output: 'Likeness List' },
  },
  {
    kind: 'characterAssign',
    title: 'Assign Character Image',
    subtitle: 'Copy media into character slot',
    tone: 'blue',
    group: 'Character',
    preview: 'image',
    config: { characterId: 'Select Character', imageReferenceIndex: '1', mediaSource: 'Input MediaRef' },
  },
  {
    kind: 'creationAgent',
    title: 'Creation Agent',
    subtitle: 'Experimental SSE creative agent',
    tone: 'purple',
    group: 'Character',
    experimental: true,
    config: { mode: 'streamChat', session: 'Auto', input: 'Prompt / context' },
  },
  {
    kind: 'download',
    title: 'Download',
    subtitle: 'Export generated media',
    tone: 'orange',
    group: 'Utility',
    config: { format: 'Original media', fileName: 'flowgraph-output' },
  },
  {
    kind: 'mediaInput',
    title: 'Media Input',
    subtitle: 'Inject existing project media',
    tone: 'blue',
    group: 'Utility',
    config: { mediaId: '', mediaType: 'IMAGE', projectId: '' },
  },
  {
    kind: 'imageInput',
    title: 'Image Input',
    subtitle: 'Local PNG/JPEG or Flow image',
    tone: 'blue',
    group: 'Utility',
    preview: 'image',
    config: { mediaId: '', mediaType: 'IMAGE', projectId: '' },
  },
  {
    kind: 'videoInput',
    title: 'Video Input',
    subtitle: 'Existing Flow video',
    tone: 'blue',
    group: 'Utility',
    preview: 'video',
    config: { mediaId: '', mediaType: 'VIDEO', projectId: '' },
  },
  {
    kind: 'condition',
    title: 'Condition',
    subtitle: 'Add local branching logic',
    tone: 'orange',
    group: 'Utility',
    experimental: true,
    config: { conditionExpression: 'status == success' },
  },
  {
    kind: 'delay',
    title: 'Delay',
    subtitle: 'Wait before continuing',
    tone: 'orange',
    group: 'Utility',
    config: { delaySeconds: '5' },
  },
  {
    kind: 'note',
    title: 'Note',
    subtitle: 'Annotate the workflow',
    tone: 'purple',
    group: 'Utility',
    config: { note: 'Add workflow documentation here.' },
  },
  {
    kind: 'audioInput',
    title: 'Audio Input',
    subtitle: 'Coming soon · audio runtime not verified',
    tone: 'orange',
    group: 'Utility',
    experimental: true,
    paletteDisabled: true,
    config: { mediaId: '', mediaType: 'AUDIO' },
  },
];

const runnableKinds = new Set(
  runtimeCapabilityMatrix.filter((row) => row.executor).map((row) => row.kind),
);

const HIDDEN_NEW_WORKFLOW_KINDS = new Set(['uploadImage', 'mediaInput', 'audioInput']);

export const palette: PaletteSpec[] = allPaletteSpecs.filter((spec) => {
  if (HIDDEN_NEW_WORKFLOW_KINDS.has(spec.kind)) return false;
  if (spec.paletteDisabled) return true;
  return runnableKinds.has(spec.kind);
});

export function hydrateNodeData(spec: PaletteSpec, extra?: Partial<FlowNodeData>): FlowNodeData {
  const capability = capabilityFor(spec.kind);
  const config = deriveRegistryConfig(spec.kind, { ...spec.config, ...(extra?.config ?? {}) });
  return {
    title: spec.title,
    kind: spec.kind,
    subtitle: spec.subtitle,
    tone: spec.tone,
    status: 'idle',
    preview: spec.preview,
    experimental: spec.experimental ?? capability.experimental,
    maturity: capability.maturity,
    capabilityLabel: capability.label,
    capabilitySummary: capability.summary,
    evidence: capability.evidence,
    isNew: spec.isNew,
    ...extra,
    // Template/user overrides are merged with defaults and normalized through the
    // provider registry instead of replacing the canonical config wholesale.
    config,
  };
}

export function paletteSpecForKind(kind: string): PaletteSpec | undefined {
  return allPaletteSpecs.find((item) => item.kind === kind);
}

const PALETTE_EN_COPY: Record<string, { title?: string; subtitle?: string }> = {
  imageWatermarkRemove: {
    title: 'Remove Image Watermark',
    subtitle: 'Auto-remove Gemini/Flow star (all sizes) · local 0 cr',
  },
  storyboardSplit: {
    subtitle: 'Split 3x3 storyboard grid into 9 shots',
  },
  i2v: {
    subtitle: 'Start frame (Start) or Reference images (Ref)',
  },
  reference: {
    subtitle: 'Reference images (Ref ≤3) + Prompt · no Start frame',
  },
  videoWatermarkRemove: {
    title: 'Remove Video Watermark',
    subtitle: 'Auto-remove Veo/Gemini watermark · local 0 cr',
  },
  videoLastFrame: {
    subtitle: 'Extract last frame → Flow Image',
  },
  videoConcat: {
    subtitle: 'Stitch multiple clips into 1 video',
  },
};

const NODE_GROUP_VI_LABELS: Record<NodeGroup, string> = {
  Generative: 'Tạo sinh',
  Image: 'Ảnh',
  Video: 'Video',
  Character: 'Nhân vật',
  Utility: 'Tiện ích',
};

export function getPaletteDisplayTitle(
  spec: Pick<PaletteSpec, 'kind' | 'title'>,
  lang: AppLanguage = getLanguage(),
): string {
  if (lang === 'en') {
    return PALETTE_EN_COPY[spec.kind]?.title ?? spec.title;
  }
  return spec.title;
}

export function getPaletteDisplaySubtitle(
  spec: Pick<PaletteSpec, 'kind' | 'subtitle'>,
  lang: AppLanguage = getLanguage(),
): string {
  if (lang === 'en') {
    return PALETTE_EN_COPY[spec.kind]?.subtitle ?? spec.subtitle;
  }
  return spec.subtitle;
}

export function getNodeDisplayTitle(
  kind: string,
  rawTitle?: string,
  lang: AppLanguage = getLanguage(),
): string {
  const spec = paletteSpecForKind(kind);
  const trimmed = rawTitle?.trim();
  if (!trimmed) {
    return spec ? getPaletteDisplayTitle(spec, lang) : kind;
  }
  if (spec && trimmed === spec.title) {
    return getPaletteDisplayTitle(spec, lang);
  }
  return rawTitle!;
}

export function getNodeGroupLabel(
  group: NodeGroup,
  lang: AppLanguage = getLanguage(),
): string {
  return lang === 'en' ? group : NODE_GROUP_VI_LABELS[group];
}

export const node = (id: string, kind: string, x: number, y: number, extra?: Partial<FlowNodeData>): FlowNode => {
  const spec = paletteSpecForKind(kind)!;
  return {
    id,
    type: 'flowNode',
    position: { x, y },
    data: hydrateNodeData(spec, extra),
  };
};

// V1 real pipeline: Prompt → Text-to-Image → Image-to-Video → Download.
export const initialNodes: FlowNode[] = [
  node('1', 'prompt', 80, 140),
  node('2', 't2i', 380, 140, {
    config: {
      model: '🍌 Nano Banana 2',
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      aspectRatio: '16:9',
      batchCount: '1',
      costCredits: '0',
      promptSource: 'Input',
    },
  }),
  node('3', 'i2v', 740, 140, {
    config: {
      model: 'Omni 1.2 Flash',
      mode: 'Khung hình',
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      duration: '8 seconds',
      aspectRatio: '16:9',
      resolution: '720p',
      batchCount: '1',
      promptSource: 'Input',
      startImage: 'Input MediaRef',
    },
  }),
  node('4', 'download', 1100, 140),
];

export const initialEdges: FlowEdge[] = [
  { id: 'e1-2', source: '1', sourceHandle: 'prompt', target: '2', targetHandle: 'prompt', type: 'default', animated: false, style: { stroke: '#9a52f8' } },
  { id: 'e2-3', source: '2', sourceHandle: 'image', target: '3', targetHandle: 'image', type: 'default', animated: false, style: { stroke: '#4e9fff' } },
  { id: 'e3-4', source: '3', sourceHandle: 'video', target: '4', targetHandle: 'media', type: 'default', animated: false, style: { stroke: '#3ad39c' } },
  // The I2V node exposes a Prompt input, so the graph has to feed it. Without
  // this edge node 3 submitted an empty prompt and the old service-worker
  // fallback silently invented one (see run a82e1b01).
  { id: 'e1-3', source: '1', sourceHandle: 'prompt', target: '3', targetHandle: 'prompt', type: 'default', animated: false, style: { stroke: '#9a52f8' } },
];

export function cloneInitialNodes(): FlowNode[] {
  return initialNodes.map((item) => ({
    ...item,
    data: { ...item.data, config: { ...item.data.config } },
    position: { ...item.position },
  }));
}

// React Flow giữ con trỏ nội bộ tới node/edge object. Nạp lại MẢNG/ĐỐI TƯỢNG
// dùng chung (module constant) khi undo/redo/apply template làm internal store
// resolve nhầm node cũ -> dây biến mất khỏi DOM dù state đúng. Luôn clone.
export function cloneFlowNodes(nodes: FlowNode[]): FlowNode[] {
  return nodes.map((item) => ({
    ...item,
    data: { ...item.data, config: { ...item.data.config }, result: item.data.result ? { ...item.data.result } : undefined },
    position: { ...item.position },
  }));
}

export function cloneFlowEdges(edges: FlowEdge[]): FlowEdge[] {
  return edges.map((edge) => ({ ...edge, style: edge.style ? { ...edge.style } : edge.style }));
}
