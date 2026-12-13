import type { ElementType } from 'react';
import { getLanguage, type AppLanguage } from '../i18n/i18n';
import {
  MessageSquareText,
  Sparkles,
  Image as ImageIcon,
  Upload,
  Crop,
  Maximize2,
  Film,
  PlaySquare,
  GitCompare,
  FastForward,
  Layers,
  Download,
  Database,
  UserCheck,
  UserPlus,
  Users,
  Bot,
  Split,
  Clock,
  StickyNote,
  Ban,
  Sliders,
  CheckCircle2,
  Music,
} from 'lucide-react';

export type NodePresentationArchetype =
  | 'prompt'
  | 'gemini'
  | 'image-gen'
  | 'video-gen'
  | 'media-preview'
  | 'character-card'
  | 'transform'
  | 'download'
  | 'logic'
  | 'utility';

export interface NodePresentationSpec {
  kind: string;
  archetype: NodePresentationArchetype;
  icon: ElementType;
  category: 'INPUT' | 'AI' | 'IMAGE' | 'VIDEO' | 'CHARACTER' | 'TRANSFORM' | 'OUTPUT' | 'LOGIC';
  defaultTone: 'purple' | 'blue' | 'green' | 'orange';
  isMediaHolder: boolean;
  isVideoMedia: boolean;
  controls: Array<'model' | 'duration' | 'resolution' | 'aspectRatio' | 'batch' | 'style' | 'targetResolution' | 'delay' | 'transition' | 'fps'>;
  width?: number;
  height?: number;
}

export const NODE_PRESENTATION_SPECS: Record<string, NodePresentationSpec> = {
  // 1. INPUTS
  prompt: {
    kind: 'prompt',
    archetype: 'prompt',
    icon: MessageSquareText,
    category: 'INPUT',
    defaultTone: 'purple',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: [],
  },
  uploadImage: {
    kind: 'uploadImage',
    archetype: 'transform',
    icon: Upload,
    category: 'INPUT',
    defaultTone: 'blue',
    isMediaHolder: true,
    isVideoMedia: false,
    controls: [],
  },
  imageInput: {
    kind: 'imageInput',
    archetype: 'transform',
    icon: Database,
    category: 'INPUT',
    defaultTone: 'blue',
    isMediaHolder: true,
    isVideoMedia: false,
    controls: [],
  },
  videoInput: {
    kind: 'videoInput',
    archetype: 'transform',
    icon: Film,
    category: 'INPUT',
    defaultTone: 'green',
    isMediaHolder: true,
    isVideoMedia: true,
    controls: [],
  },
  audioInput: {
    kind: 'audioInput',
    archetype: 'transform',
    icon: Music,
    category: 'INPUT',
    defaultTone: 'purple',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: [],
  },
  mediaInput: {
    kind: 'mediaInput',
    archetype: 'transform',
    icon: Layers,
    category: 'INPUT',
    defaultTone: 'orange',
    isMediaHolder: true,
    isVideoMedia: true,
    controls: [],
  },

  // 2. AI
  gemini: {
    kind: 'gemini',
    archetype: 'gemini',
    icon: Sparkles,
    category: 'AI',
    defaultTone: 'purple',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: ['model', 'style'],
  },
  creationAgent: {
    kind: 'creationAgent',
    archetype: 'logic',
    icon: Bot,
    category: 'AI',
    defaultTone: 'purple',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: [],
  },

  // 3. IMAGE
  t2i: {
    kind: 't2i',
    archetype: 'image-gen',
    icon: ImageIcon,
    category: 'IMAGE',
    defaultTone: 'blue',
    isMediaHolder: true,
    isVideoMedia: false,
    controls: ['model', 'aspectRatio', 'batch'],
  },
  imageSelect: {
    kind: 'imageSelect',
    archetype: 'utility',
    icon: Layers,
    category: 'IMAGE',
    defaultTone: 'blue',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: [],
  },
  imageWatermarkRemove: {
    kind: 'imageWatermarkRemove', archetype: 'transform', icon: Crop,
    category: 'IMAGE', defaultTone: 'blue', isMediaHolder: true,
    isVideoMedia: false, controls: [],
  },
  imageUpscale: {
    kind: 'imageUpscale',
    archetype: 'transform',
    icon: Maximize2,
    category: 'IMAGE',
    defaultTone: 'blue',
    isMediaHolder: true,
    isVideoMedia: false,
    controls: ['targetResolution'],
  },
  imageTransform: {
    kind: 'imageTransform',
    archetype: 'transform',
    icon: Crop,
    category: 'IMAGE',
    defaultTone: 'blue',
    isMediaHolder: true,
    isVideoMedia: false,
    controls: [],
  },

  // 4. VIDEO
  t2v: {
    kind: 't2v',
    archetype: 'video-gen',
    icon: PlaySquare,
    category: 'VIDEO',
    defaultTone: 'green',
    isMediaHolder: true,
    isVideoMedia: true,
    controls: ['model', 'duration', 'resolution', 'aspectRatio'],
  },
  i2v: {
    kind: 'i2v',
    archetype: 'video-gen',
    icon: Film,
    category: 'VIDEO',
    defaultTone: 'green',
    isMediaHolder: true,
    isVideoMedia: true,
    controls: ['model', 'duration', 'resolution', 'aspectRatio'],
  },
  interpolation: {
    kind: 'interpolation',
    archetype: 'video-gen',
    icon: GitCompare,
    category: 'VIDEO',
    defaultTone: 'green',
    isMediaHolder: true,
    isVideoMedia: true,
    controls: ['model', 'duration', 'resolution', 'aspectRatio'],
  },
  extend: {
    kind: 'extend',
    archetype: 'video-gen',
    icon: FastForward,
    category: 'VIDEO',
    defaultTone: 'green',
    isMediaHolder: true,
    isVideoMedia: true,
    controls: ['model', 'duration', 'resolution'],
  },
  reference: {
    kind: 'reference',
    archetype: 'video-gen',
    icon: Layers,
    category: 'VIDEO',
    defaultTone: 'green',
    isMediaHolder: true,
    isVideoMedia: true,
    controls: ['model', 'duration', 'resolution', 'aspectRatio'],
  },
  videoWatermarkRemove: {
    kind: 'videoWatermarkRemove', archetype: 'transform', icon: Film,
    category: 'VIDEO', defaultTone: 'green', isMediaHolder: true,
    isVideoMedia: true, controls: [],
  },
  videoUpscale: {
    kind: 'videoUpscale',
    archetype: 'transform',
    icon: Maximize2,
    category: 'VIDEO',
    defaultTone: 'orange',
    isMediaHolder: true,
    isVideoMedia: true,
    controls: ['targetResolution'],
  },
  videoLastFrame: {
    kind: 'videoLastFrame',
    archetype: 'transform',
    icon: Film,
    category: 'VIDEO',
    defaultTone: 'blue',
    isMediaHolder: true,
    isVideoMedia: false,
    controls: [],
  },
  videoConcat: {
    kind: 'videoConcat',
    archetype: 'video-gen',
    icon: Film,
    category: 'VIDEO',
    defaultTone: 'green',
    isMediaHolder: true,
    isVideoMedia: true,
    controls: ['transition', 'fps'],
  },

  // 5. CHARACTER
  characterAssign: {
    kind: 'characterAssign',
    archetype: 'character-card',
    icon: UserCheck,
    category: 'CHARACTER',
    defaultTone: 'blue',
    isMediaHolder: true,
    isVideoMedia: false,
    controls: [],
  },
  likenessCheck: {
    kind: 'likenessCheck',
    archetype: 'logic',
    icon: CheckCircle2,
    category: 'CHARACTER',
    defaultTone: 'purple',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: [],
  },
  likenessList: {
    kind: 'likenessList',
    archetype: 'logic',
    icon: Users,
    category: 'CHARACTER',
    defaultTone: 'purple',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: [],
  },

  // 6. OUTPUT
  download: {
    kind: 'download',
    archetype: 'download',
    icon: Download,
    category: 'OUTPUT',
    defaultTone: 'blue',
    isMediaHolder: true,
    isVideoMedia: false,
    controls: [],
  },

  // 7. LOGIC & UTILITY
  condition: {
    kind: 'condition',
    archetype: 'logic',
    icon: Split,
    category: 'LOGIC',
    defaultTone: 'orange',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: [],
    width: 210,
  },
  delay: {
    kind: 'delay',
    archetype: 'utility',
    icon: Clock,
    category: 'LOGIC',
    defaultTone: 'orange',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: ['delay'],
    width: 210,
  },
  note: {
    kind: 'note',
    archetype: 'utility',
    icon: StickyNote,
    category: 'LOGIC',
    defaultTone: 'purple',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: [],
    width: 220,
  },
  cancelGeneration: {
    kind: 'cancelGeneration',
    archetype: 'utility',
    icon: Ban,
    category: 'LOGIC',
    defaultTone: 'orange',
    isMediaHolder: false,
    isVideoMedia: false,
    controls: [],
    width: 210,
  },
  storyboardSplit: {
    kind: 'storyboardSplit',
    archetype: 'transform',
    icon: Crop,
    category: 'IMAGE',
    defaultTone: 'blue',
    isMediaHolder: true,
    isVideoMedia: false,
    controls: [],
    width: 280,
  },
};

export function getPresentationSpec(kind: string): NodePresentationSpec {
  return (
    NODE_PRESENTATION_SPECS[kind] || {
      kind,
      archetype: 'utility',
      icon: Sliders,
      category: 'LOGIC',
      defaultTone: 'purple',
      isMediaHolder: false,
      isVideoMedia: false,
      controls: [],
    }
  );
}

export function isVideoPresentationNode(kind: string, config?: Record<string, string>): boolean {
  if (kind === 'mediaInput' && config?.mediaType) {
    return config.mediaType.trim().toUpperCase() === 'VIDEO';
  }
  return getPresentationSpec(kind).isVideoMedia;
}

const CATEGORY_DISPLAY_LABELS: Record<NodePresentationSpec['category'], { vi: string; en: string }> = {
  INPUT: { vi: 'ĐẦU VÀO', en: 'INPUT' },
  AI: { vi: 'AI & TĂNG CƯỜNG', en: 'AI & ENHANCE' },
  IMAGE: { vi: 'ẢNH', en: 'IMAGE' },
  VIDEO: { vi: 'VIDEO', en: 'VIDEO' },
  CHARACTER: { vi: 'NHÂN VẬT', en: 'CHARACTER' },
  TRANSFORM: { vi: 'BIẾN ĐỔI', en: 'TRANSFORM' },
  OUTPUT: { vi: 'ĐẦU RA', en: 'OUTPUT' },
  LOGIC: { vi: 'LOGIC & ĐIỀU KHIỂN', en: 'LOGIC & CONTROL' },
};

export function getPresentationCategoryLabel(
  category: NodePresentationSpec['category'],
  lang: AppLanguage = getLanguage(),
): string {
  const entry = CATEGORY_DISPLAY_LABELS[category];
  return lang === 'en' ? entry.en : entry.vi;
}

const PORT_LABEL_EN: Record<string, string> = {
  'Ảnh gốc': 'Source Image',
  'Ảnh sạch': 'Clean Image',
  'Cuối': 'Last',
  'MP4 sạch': 'Clean MP4',
  'Lưới': 'Grid',
};

const PORT_NOTE_EN: Record<string, string> = {
  'Prompt thô': 'Raw prompt',
  'Prompt đã enhance': 'Enhanced prompt',
  'Mô tả ảnh': 'Image description',
  'Ảnh tham chiếu': 'Reference image',
  'Ảnh ra': 'Output image',
  'Danh sách ảnh x2–x4': 'Batch images x2–x4',
  'Danh sách ảnh': 'Image batch',
  'Ảnh được chọn': 'Selected image',
  'File máy': 'Local file',
  'Ảnh tải lên': 'Uploaded image',
  'Ảnh gốc': 'Original image',
  'Ảnh biến đổi': 'Transformed image',
  'Ảnh Gemini cần làm sạch': 'Gemini image to clean',
  'Ảnh sạch đã xóa watermark': 'Clean image without watermark',
  'Ảnh 2K/4K': '2K/4K image',
  'Mô tả video': 'Video description',
  'Video ra': 'Output video',
  'Chưa hỗ trợ: cần trích xuất và upload frame cuối thật': 'Unsupported: requires extracting and uploading a real last frame',
  'Khung đầu (1 ảnh)': 'Start frame (1 image)',
  'Ảnh tham chiếu (1–3 ảnh)': 'Reference images (1–3 images)',
  'Chuyển động': 'Motion prompt',
  'Video gốc': 'Source video',
  'Cách kéo dài': 'Extension prompt',
  'Video kéo dài': 'Extended video',
  'Khung đầu': 'Start frame',
  'Khung cuối': 'End frame',
  'Chuyển cảnh': 'Transition prompt',
  'Video nguồn cần hậu xử lý': 'Source video to post-process',
  'Local MP4 mới, giữ nguồn gốc': 'New local MP4, original preserved',
  'Video 1080p/4K': '1080p/4K video',
  'Video nguồn': 'Source video',
  'Ảnh khung cuối đã tải lên': 'Uploaded last-frame image',
  'Danh sách video': 'Video list',
  'Chưa dùng khi ghép clip': 'Unused when stitching clips',
  'Video đã ghép': 'Stitched video',
  'Ảnh lưới cửu cung': '3x3 storyboard grid image',
  'Cảnh 1 toàn cảnh': 'Shot 1 establishing wide',
  'Cảnh 2 trung cảnh': 'Shot 2 medium shot',
  'Cảnh 3 cận cảnh': 'Shot 3 close-up',
  'Cảnh 4 góc nghiêng': 'Shot 4 angled shot',
  'Cảnh 5 đặc tả': 'Shot 5 extreme close-up',
  'Cảnh 6 góc ngược': 'Shot 6 reverse angle',
  'Cảnh 7 hành động': 'Shot 7 action beat',
  'Cảnh 8 cao trào': 'Shot 8 climax',
  'Cảnh 9 kết thúc': 'Shot 9 closing shot',
  'Tác vụ đang chạy': 'Active task',
  'Đã hủy': 'Canceled',
  'Đủ likeness': 'Likeness eligible',
  'Danh sách likeness': 'Likeness list',
  'Ảnh gán': 'Image to assign',
  'Nhân vật': 'Character',
  'Nhân vật đã gán': 'Assigned character',
  'Yêu cầu': 'Request',
  'Câu trả lời': 'Response',
  'Ảnh hoặc video': 'Image or video',
  'File tải': 'Download file',
  'Nguồn media': 'Media source',
  'Nguồn ảnh': 'Image source',
  'Nguồn video': 'Video source',
  'Điều kiện': 'Condition',
  'Nhánh đúng': 'True branch',
  'Nhánh sai': 'False branch',
  'Tín hiệu vào': 'Input signal',
  'Sau khi chờ': 'After delay',
};

export function localizePortLabel(label: string, lang: AppLanguage = getLanguage()): string {
  return lang === 'en' ? (PORT_LABEL_EN[label] ?? label) : label;
}

export function localizePortNote(note: string, lang: AppLanguage = getLanguage()): string {
  return lang === 'en' ? (PORT_NOTE_EN[note] ?? note) : note;
}
