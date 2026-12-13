import {
  deriveRegistryConfig,
  durationOptions,
  modeForNode,
  modelFamilyOptions,
  resolveVariant,
} from './flowModelRegistry';
import {
  checkDocumentedNodeCapability,
  DOCUMENTED_VIDEO_MODELS,
  isRetiredFlowModel,
} from '../../agent/knowledge/flowCapabilitySnapshot';
import {
  attachSampleCharacterOutputToNodes,
  ensureSampleCharacterOutput,
  parseClipDurationsArray,
  type WorkflowTemplate,
} from './customTemplateStorage';
import { getLanguage, t, type AppLanguage } from '../i18n/i18n';

export const STANDARD_FLOW_MAX_DURATION_SECONDS = 15;
export const STANDARD_FLOW_RECOMMENDED_SECONDS = 8;
export const STANDARD_FLOW_DURATION_PRESETS = ['5s', '8s', '10s', '15s'] as const;
export const WORKFLOW_DURATION_PRESETS = ['24s', '30s', '48s', '60s'] as const;

export type VideoTemplateVarKey =
  | 'chủ_đề'
  | 'thể_loại'
  | 'nhân_vật'
  | 'nhân_vật_phụ'
  | 'ngoại_hình'
  | 'tính_cách'
  | 'thế_giới'
  | 'bối_cảnh'
  | 'thời_gian'
  | 'câu_chuyện'
  | 'mục_tiêu'
  | 'xung_đột'
  | 'cao_trào'
  | 'kết_thúc'
  | 'phong_cách_hình_ảnh'
  | 'thời_lượng'
  | 'tỷ_lệ';

export type GoogleFlowExtendedSlotKey =
  | 'sản_phẩm_món_ăn'
  | 'đạo_cụ'
  | 'ánh_sáng_màu_sắc'
  | 'góc_máy_nhịp_dựng'
  | 'giọng_nói_thoại'
  | 'âm_thanh_hiện_trường'
  | 'chế_độ_chân_thực';

export type VideoTemplateValues = Partial<Record<VideoTemplateVarKey, string>>;
export type GoogleFlowExtendedValues = Partial<Record<GoogleFlowExtendedSlotKey, string>>;
export type TemplateSlotLocks = Partial<Record<string, boolean>>;

export type VideoTemplateVarGroup = 'format' | 'character' | 'world' | 'story';

export interface VideoTemplateVariableDef {
  key: VideoTemplateVarKey;
  token: string;
  label: string;
  meaning: string;
  placeholder: string;
  group: VideoTemplateVarGroup;
  multiline?: boolean;
  presets?: readonly string[];
}

export interface TemplateBlueprintSection {
  title: string;
  detail: string;
}

export const CHARACTER_SHEET_BLUEPRINT_SECTIONS: readonly TemplateBlueprintSection[] = [
  {
    title: '1. Hồ sơ & Thông số',
    detail: 'Tên, biệt danh, tiểu sử ngắn, tuổi, chiều cao, vóc dáng, tông màu',
  },
  {
    title: '2. Hero + Turnaround 4 góc + Palette',
    detail: 'Chân dung cận, toàn thân Trước / 3/4 / Nghiêng / Sau, bảng 5 màu chuẩn',
  },
  {
    title: '3. 8 Biểu cảm khuôn mặt',
    detail: 'Cười mỉm, cười lớn, ngạc nhiên, ngượng, suy nghĩ, tò mò, hoảng, tự tin',
  },
  {
    title: '4. 8 Dáng & Cử chỉ',
    detail: 'Giơ ngón cái, bối rối, cầm đồ, ăn/nấu, ý tưởng, dùng điện thoại, xin lỗi, thư giãn',
  },
  {
    title: '5. 5 Chi tiết cận cảnh',
    detail: 'Mắt, tóc, nét mặt/phụ kiện, chất liệu trang phục, giày dép',
  },
  {
    title: '6. 5 Cảnh ứng dụng thực tế',
    detail: 'Đặt cùng nhân vật vào 5 bối cảnh sinh hoạt và ánh sáng tự nhiên',
  },
];

const CHARACTER_SHEET_BLUEPRINT_SECTIONS_EN: readonly TemplateBlueprintSection[] = [
  {
    title: '1. Profile & Specs',
    detail: 'Name, nickname, short bio, age, height, build, and color tone',
  },
  {
    title: '2. Hero + 4-Angle Turnaround + Palette',
    detail: 'Close-up portrait, full-body Front / 3/4 / Side / Back views, standard 5-color palette',
  },
  {
    title: '3. 8 Facial Expressions',
    detail: 'Gentle smile, laugh, surprised, shy, thoughtful, curious, startled, confident',
  },
  {
    title: '4. 8 Poses & Gestures',
    detail: 'Thumbs up, confused, holding prop, eating/cooking, idea, using phone, apologizing, relaxed',
  },
  {
    title: '5. 5 Close-Up Details',
    detail: 'Eyes, hair, facial marks/accessories, fabric texture, footwear',
  },
  {
    title: '6. 5 Real-World Scenes',
    detail: 'Place the same character into 5 everyday settings with natural lighting',
  },
];

export function getCharacterSheetBlueprintSections(
  lang?: AppLanguage,
): readonly TemplateBlueprintSection[] {
  return (lang ?? getLanguage()) === 'en'
    ? CHARACTER_SHEET_BLUEPRINT_SECTIONS_EN
    : CHARACTER_SHEET_BLUEPRINT_SECTIONS;
}

export function localizeBlueprintSections(
  sections: readonly TemplateBlueprintSection[],
  lang?: AppLanguage,
): readonly TemplateBlueprintSection[] {
  if ((lang ?? getLanguage()) !== 'en') return sections;
  const enByViTitle = new Map(
    CHARACTER_SHEET_BLUEPRINT_SECTIONS.map((sec, idx) => [
      sec.title,
      CHARACTER_SHEET_BLUEPRINT_SECTIONS_EN[idx],
    ]),
  );
  return sections.map((sec) => enByViTitle.get(sec.title) ?? sec);
}

export const CHARACTER_STYLE_PRESETS = ['3D Pixar', 'Anime', 'Cinematic', 'Realistic'] as const;

export const VIDEO_TEMPLATE_VAR_GROUPS: ReadonlyArray<{ id: VideoTemplateVarGroup; label: string }> = [
  { id: 'format', label: 'Định dạng & Phong cách' },
  { id: 'character', label: 'Nhân vật' },
  { id: 'world', label: 'Thế giới & Bối cảnh' },
  { id: 'story', label: 'Cốt truyện' },
];

const VIDEO_TEMPLATE_VAR_GROUPS_EN: ReadonlyArray<{ id: VideoTemplateVarGroup; label: string }> = [
  { id: 'format', label: 'Format & Style' },
  { id: 'character', label: 'Character' },
  { id: 'world', label: 'World & Setting' },
  { id: 'story', label: 'Story' },
];

export function getVideoTemplateVarGroups(
  lang?: AppLanguage,
): ReadonlyArray<{ id: VideoTemplateVarGroup; label: string }> {
  return (lang ?? getLanguage()) === 'en' ? VIDEO_TEMPLATE_VAR_GROUPS_EN : VIDEO_TEMPLATE_VAR_GROUPS;
}

export const VIDEO_TEMPLATE_VARIABLES: readonly VideoTemplateVariableDef[] = [
  {
    key: 'chủ_đề',
    token: '{chủ_đề}',
    label: 'Chủ đề',
    meaning: 'Chủ đề chính',
    placeholder: 'VD: Tình bạn vượt qua thử thách, Hành trình tìm lại ký ức',
    group: 'format',
  },
  {
    key: 'thể_loại',
    token: '{thể_loại}',
    label: 'Thể loại',
    meaning: 'Hài, hành động, kinh dị, tình cảm…',
    placeholder: 'VD: Hành động, Viễn tưởng, Hài, Kinh dị, Tình cảm',
    group: 'format',
    presets: ['Hành động', 'Hài', 'Kinh dị', 'Tình cảm', 'Khoa học viễn tưởng'],
  },
  {
    key: 'phong_cách_hình_ảnh',
    token: '{phong_cách_hình_ảnh}',
    label: 'Phong cách hình ảnh',
    meaning: 'Anime, 3D, cinematic, realistic…',
    placeholder: 'VD: Cinematic, Anime, 3D Pixar, Realistic 8K',
    group: 'format',
    presets: ['Cinematic', 'Anime', '3D', 'Realistic'],
  },
  {
    key: 'thời_lượng',
    token: '{thời_lượng}',
    label: 'Thời lượng',
    meaning: '15s, 30s, 60s…',
    placeholder: 'VD: 15s, 30s, 60s',
    group: 'format',
    presets: ['15s', '30s', '60s'],
  },
  {
    key: 'tỷ_lệ',
    token: '{tỷ_lệ}',
    label: 'Tỷ lệ khung hình',
    meaning: '9:16, 16:9, 1:1',
    placeholder: 'VD: 9:16, 16:9, 1:1',
    group: 'format',
    presets: ['9:16', '16:9', '1:1'],
  },
  {
    key: 'nhân_vật',
    token: '{nhân_vật}',
    label: 'Nhân vật chính',
    meaning: 'Nhân vật chính',
    placeholder: 'VD: Minh (thám tử công nghệ 27 tuổi)',
    group: 'character',
  },
  {
    key: 'nhân_vật_phụ',
    token: '{nhân_vật_phụ}',
    label: 'Nhân vật phụ',
    meaning: 'Nhân vật phụ',
    placeholder: 'VD: Robot đồng hành K9 hoặc đối thủ bí ẩn',
    group: 'character',
  },
  {
    key: 'ngoại_hình',
    token: '{ngoại_hình}',
    label: 'Ngoại hình & Trang phục',
    meaning: 'Ngoại hình và trang phục',
    placeholder: 'VD: Áo khoác da đen cổ cao, tóc ngắn, sẹo ánh sáng xanh trên má trái',
    group: 'character',
  },
  {
    key: 'tính_cách',
    token: '{tính_cách}',
    label: 'Tính cách',
    meaning: 'Tính cách nhân vật',
    placeholder: 'VD: Lạnh lùng, quyết đoán nhưng giàu lòng trắc ẩn',
    group: 'character',
  },
  {
    key: 'thế_giới',
    token: '{thế_giới}',
    label: 'Thế giới',
    meaning: 'Thế giới của câu chuyện',
    placeholder: 'VD: Thành phố cyberpunk tương lai ngập ánh đèn neon và mưa axit',
    group: 'world',
  },
  {
    key: 'bối_cảnh',
    token: '{bối_cảnh}',
    label: 'Bối cảnh',
    meaning: 'Địa điểm diễn ra',
    placeholder: 'VD: Sân thượng tòa tháp bỏ hoang và con hẻm chợ đêm',
    group: 'world',
  },
  {
    key: 'thời_gian',
    token: '{thời_gian}',
    label: 'Thời gian',
    meaning: 'Thời điểm câu chuyện',
    placeholder: 'VD: Nửa đêm năm 2099, trời mưa tầm tã đến rạng đông',
    group: 'world',
  },
  {
    key: 'câu_chuyện',
    token: '{câu_chuyện}',
    label: 'Câu chuyện',
    meaning: 'Nội dung cốt truyện',
    placeholder: 'Tóm tắt mạch chính từ mở đầu đến biến cố và giải quyết...',
    group: 'story',
    multiline: true,
  },
  {
    key: 'mục_tiêu',
    token: '{mục_tiêu}',
    label: 'Mục tiêu',
    meaning: 'Điều nhân vật muốn đạt được',
    placeholder: 'VD: Giải mã con chip chứa ký ức trước khi bị phá hủy',
    group: 'story',
  },
  {
    key: 'xung_đột',
    token: '{xung_đột}',
    label: 'Xung đột',
    meaning: 'Vấn đề cần giải quyết',
    placeholder: 'VD: Bị đội drone săn đuổi bao vây trong con hẻm cụt',
    group: 'story',
  },
  {
    key: 'cao_trào',
    token: '{cao_trào}',
    label: 'Cao trào',
    meaning: 'Điểm kịch tính nhất',
    placeholder: 'VD: Nhân vật kích hoạt lõi năng lượng cuối cùng phá vòng vây',
    group: 'story',
  },
  {
    key: 'kết_thúc',
    token: '{kết_thúc}',
    label: 'Kết thúc',
    meaning: 'Cách câu chuyện kết thúc',
    placeholder: 'VD: Trốn thoát thành công khi bình minh lên trên đỉnh tháp',
    group: 'story',
  },
];

export interface GoogleFlowExtendedSlotDef {
  key: GoogleFlowExtendedSlotKey;
  label: string;
  group: 'props' | 'cinematography_audio';
  meaning: string;
  googleFlowRule: string;
  presets: readonly string[];
}

export const GOOGLE_FLOW_EXTENDED_SLOTS: readonly GoogleFlowExtendedSlotDef[] = [
  {
    key: 'sản_phẩm_món_ăn',
    label: 'Sản phẩm / Món ăn chính',
    group: 'props',
    meaning: 'Đối tượng trung tâm trong video ẩm thực, thương mại hoặc review',
    googleFlowRule: 'Với món ăn biến đổi qua từng bước, tránh khóa 1 ảnh tĩnh thành phẩm cho mọi cảnh; dùng chuỗi continuous (videoLastFrame->i2v).',
    presets: ['Món ăn chế biến từng bước', 'Sản phẩm tĩnh khóa Reference', 'Đạo cụ biến hình (Start->End morph)'],
  },
  {
    key: 'đạo_cụ',
    label: 'Đạo cụ khóa liên tục (Prop Continuity)',
    group: 'props',
    meaning: 'Vật chứa, dụng cụ và trạng thái đầu/cuối (đầy -> trống, hướng cán chảo)',
    googleFlowRule: 'Nêu rõ vật chứa/vị trí cố định trong prompt từng cảnh để tránh Veo 3 tự biến tô thành nồi hoặc nhân bản vật thể.',
    presets: ['1 vật chứa cố định xuyên suốt', 'Khóa vị trí tay cầm/bếp cố định', 'Khóa trạng thái đầy -> trống'],
  },
  {
    key: 'ánh_sáng_màu_sắc',
    label: 'Ánh sáng & Tông màu',
    group: 'cinematography_audio',
    meaning: 'Nguồn sáng và bảng màu thống nhất, tránh xung đột vật lý thời tiết',
    googleFlowRule: 'Không ghép ánh sáng và thời tiết mâu thuẫn (VD: golden hour + heavy downpour) và không nhồi từ sáo rỗng 8K/epic/masterpiece.',
    presets: ['Tungsten ấm áp', 'Nắng chiều tự nhiên', 'Neon phố đêm phản chiếu ướt', 'Ánh sáng studio sạch'],
  },
  {
    key: 'góc_máy_nhịp_dựng',
    label: 'Góc máy & Chuyển động (1 Move / Clip)',
    group: 'cinematography_audio',
    meaning: 'Chọn cỡ cảnh và tối đa 1 chuyển động camera mượt mỗi clip 5-8s',
    googleFlowRule: 'Mỗi clip Veo 3 chỉ 1 chuyển động camera và 1 hành động chính; muốn nhiều nhịp hãy tách clip hoặc nối videoLastFrame/extend.',
    presets: ['Máy tĩnh + cận cảnh phản ứng', 'Slow dolly-in điện ảnh', 'Handheld đời thường nhẹ', 'Top-down ẩm thực/sản phẩm'],
  },
  {
    key: 'giọng_nói_thoại',
    label: 'Giọng nói & Lời thoại (Veo Native Audio)',
    group: 'cinematography_audio',
    meaning: 'Ngôn ngữ, chất giọng nhất quán xuyên cảnh hoặc chế độ không thoại',
    googleFlowRule: 'Mỗi clip 8s tối đa 1 người nói, câu thoại ngắn gọn dưới 20 từ, giữ nguyên mô tả chất giọng ở mọi cảnh.',
    presets: ['Không lời thoại (ASMR)', 'Tiếng Việt giọng ấm tự nhiên', 'Tiếng Việt năng động', 'English natural narration'],
  },
  {
    key: 'âm_thanh_hiện_trường',
    label: 'Âm thanh hiện trường (Diegetic SFX)',
    group: 'cinematography_audio',
    meaning: 'Tiếng thực trong cảnh (dầu sôi, bước chân, mưa rơi)',
    googleFlowRule: 'Ưu tiên tiếng hiện trường đồng bộ của Veo 3; KHÔNG yêu cầu nhạc nền BGM trong từng clip đơn để tránh đứt nhạc khi Stitch.',
    presets: ['Tiếng bếp ASMR tự nhiên, không nhạc nền', 'Tiếng phố đêm & mưa rơi, không nhạc nền', 'Âm thanh studio sạch'],
  },
  {
    key: 'chế_độ_chân_thực',
    label: 'Chế độ ghi hình (Điện ảnh / Thực tế TRACE)',
    group: 'cinematography_audio',
    meaning: 'Định nghĩa thiết bị/lý do quay để giảm cảm giác bóng bẩy AI khi cần chân thực',
    googleFlowRule: 'Mô tả như sự kiện ghi hình thật (thiết bị, ánh sáng phòng thực, chuyển động tự nhiên) thay vì tính từ quảng cáo.',
    presets: ['Điện ảnh tự nhiên (Google Flow)', 'Quay đời thường cầm tay (TRACE)', 'Tài liệu quan sát tự nhiên', 'Thương mại sạch (TVC)'],
  },
];

const VIDEO_TEMPLATE_VARIABLES_EN: readonly VideoTemplateVariableDef[] = [
  {
    key: 'chủ_đề',
    token: '{chủ_đề}',
    label: 'Theme',
    meaning: 'Main topic or theme',
    placeholder: 'e.g., Friendship overcoming adversity, A journey to recover lost memories',
    group: 'format',
  },
  {
    key: 'thể_loại',
    token: '{thể_loại}',
    label: 'Genre',
    meaning: 'Comedy, action, horror, romance…',
    placeholder: 'e.g., Action, Sci-Fi, Comedy, Horror, Romance',
    group: 'format',
    presets: ['Action', 'Comedy', 'Horror', 'Romance', 'Sci-Fi'],
  },
  {
    key: 'phong_cách_hình_ảnh',
    token: '{phong_cách_hình_ảnh}',
    label: 'Visual style',
    meaning: 'Anime, 3D, cinematic, realistic…',
    placeholder: 'e.g., Cinematic, Anime, 3D Pixar, Realistic 8K',
    group: 'format',
    presets: ['Cinematic', 'Anime', '3D', 'Realistic'],
  },
  {
    key: 'thời_lượng',
    token: '{thời_lượng}',
    label: 'Duration',
    meaning: '15s, 30s, 60s…',
    placeholder: 'e.g., 15s, 30s, 60s',
    group: 'format',
    presets: ['15s', '30s', '60s'],
  },
  {
    key: 'tỷ_lệ',
    token: '{tỷ_lệ}',
    label: 'Aspect ratio',
    meaning: '9:16, 16:9, 1:1',
    placeholder: 'e.g., 9:16, 16:9, 1:1',
    group: 'format',
    presets: ['9:16', '16:9', '1:1'],
  },
  {
    key: 'nhân_vật',
    token: '{nhân_vật}',
    label: 'Main character',
    meaning: 'Lead character',
    placeholder: 'e.g., Minh (27-year-old tech detective)',
    group: 'character',
  },
  {
    key: 'nhân_vật_phụ',
    token: '{nhân_vật_phụ}',
    label: 'Supporting character',
    meaning: 'Supporting cast or companion',
    placeholder: 'e.g., Companion robot K9 or a mysterious rival',
    group: 'character',
  },
  {
    key: 'ngoại_hình',
    token: '{ngoại_hình}',
    label: 'Appearance & Wardrobe',
    meaning: 'Physical look and outfit',
    placeholder: 'e.g., High-collar black leather jacket, short hair, glowing blue scar on left cheek',
    group: 'character',
  },
  {
    key: 'tính_cách',
    token: '{tính_cách}',
    label: 'Personality',
    meaning: 'Character traits',
    placeholder: 'e.g., Cool-headed and decisive, yet deeply compassionate',
    group: 'character',
  },
  {
    key: 'thế_giới',
    token: '{thế_giới}',
    label: 'World',
    meaning: 'Story universe or setting',
    placeholder: 'e.g., Futuristic cyberpunk metropolis drenched in neon lights and acid rain',
    group: 'world',
  },
  {
    key: 'bối_cảnh',
    token: '{bối_cảnh}',
    label: 'Setting',
    meaning: 'Specific location',
    placeholder: 'e.g., Abandoned tower rooftop and a bustling night market alley',
    group: 'world',
  },
  {
    key: 'thời_gian',
    token: '{thời_gian}',
    label: 'Time period',
    meaning: 'Time of day or era',
    placeholder: 'e.g., Midnight in 2099, heavy rain turning into dawn',
    group: 'world',
  },
  {
    key: 'câu_chuyện',
    token: '{câu_chuyện}',
    label: 'Story',
    meaning: 'Core plot summary',
    placeholder: 'Summarize the main arc from opening to turning point and resolution...',
    group: 'story',
    multiline: true,
  },
  {
    key: 'mục_tiêu',
    token: '{mục_tiêu}',
    label: 'Goal',
    meaning: 'What the character wants to achieve',
    placeholder: 'e.g., Decode the memory chip before it is destroyed',
    group: 'story',
  },
  {
    key: 'xung_đột',
    token: '{xung_đột}',
    label: 'Conflict',
    meaning: 'Obstacle or problem to resolve',
    placeholder: 'e.g., Cornered by a hunter drone squad in a dead-end alley',
    group: 'story',
  },
  {
    key: 'cao_trào',
    token: '{cao_trào}',
    label: 'Climax',
    meaning: 'Most dramatic turning point',
    placeholder: 'e.g., The hero triggers the final energy core to break through the siege',
    group: 'story',
  },
  {
    key: 'kết_thúc',
    token: '{kết_thúc}',
    label: 'Ending',
    meaning: 'How the story concludes',
    placeholder: 'e.g., Escapes safely as sunrise breaks over the tower spire',
    group: 'story',
  },
];

const GOOGLE_FLOW_EXTENDED_SLOTS_EN: readonly GoogleFlowExtendedSlotDef[] = [
  {
    key: 'sản_phẩm_món_ăn',
    label: 'Hero Product / Dish',
    group: 'props',
    meaning: 'Central subject in food, commercial, or product review videos',
    googleFlowRule: 'For dishes that transform across steps, avoid locking a single finished-dish reference across every shot; use a continuous chain (videoLastFrame->i2v).',
    presets: ['Step-by-step cooking dish', 'Static product locked via Reference', 'Transforming prop (Start->End morph)'],
  },
  {
    key: 'đạo_cụ',
    label: 'Prop Continuity Lock',
    group: 'props',
    meaning: 'Containers, tools, and start/end states (full -> empty, pan handle direction)',
    googleFlowRule: 'State the fixed container and placement explicitly in each scene prompt so Veo 3 does not turn a bowl into a pot or duplicate objects.',
    presets: ['Single fixed container throughout', 'Locked handle/stove placement', 'Locked full -> empty state'],
  },
  {
    key: 'ánh_sáng_màu_sắc',
    label: 'Lighting & Color Tone',
    group: 'cinematography_audio',
    meaning: 'Consistent light source and palette without physical weather contradictions',
    googleFlowRule: 'Avoid contradictory lighting and weather (e.g., golden hour + heavy downpour) and skip empty buzzwords like 8K/epic/masterpiece.',
    presets: ['Warm tungsten glow', 'Natural late-afternoon sun', 'Wet neon night reflections', 'Clean studio lighting'],
  },
  {
    key: 'góc_máy_nhịp_dựng',
    label: 'Camera & Motion (1 Move / Clip)',
    group: 'cinematography_audio',
    meaning: 'Shot size and at most 1 smooth camera move per 5–8s clip',
    googleFlowRule: 'Keep each Veo 3 clip to 1 camera move and 1 main action; split into multiple clips or chain videoLastFrame/extend for more beats.',
    presets: ['Locked tripod + reaction close-up', 'Cinematic slow dolly-in', 'Gentle everyday handheld', 'Top-down food/product shot'],
  },
  {
    key: 'giọng_nói_thoại',
    label: 'Voice & Dialogue (Veo Native Audio)',
    group: 'cinematography_audio',
    meaning: 'Consistent language and voice timbre across shots, or silent mode',
    googleFlowRule: 'Max 1 speaker per 8s clip, concise line under 20 words, and reuse the exact same voice description in every scene.',
    presets: ['No dialogue (ASMR)', 'Warm natural Vietnamese voice', 'Energetic Vietnamese voice', 'English natural narration'],
  },
  {
    key: 'âm_thanh_hiện_trường',
    label: 'Ambient Audio (Diegetic SFX)',
    group: 'cinematography_audio',
    meaning: 'On-scene real sounds (sizzling oil, footsteps, rainfall)',
    googleFlowRule: 'Prefer Veo 3 synchronized diegetic sound; DO NOT ask for background music (BGM) in individual clips so audio never cuts abruptly during Stitch.',
    presets: ['Natural kitchen ASMR, no BGM', 'Night street & rain ambiance, no BGM', 'Clean studio acoustics'],
  },
  {
    key: 'chế_độ_chân_thực',
    label: 'Capture Style (Cinematic / TRACE Realism)',
    group: 'cinematography_audio',
    meaning: 'Define camera device and filming reason to reduce glossy AI look when realism matters',
    googleFlowRule: 'Describe the shot like real captured footage (real device, practical room light, natural motion) instead of ad-copy adjectives.',
    presets: ['Natural cinematic (Google Flow)', 'Everyday handheld capture (TRACE)', 'Observational documentary', 'Clean commercial (TVC)'],
  },
];

export function getVideoTemplateVariables(lang?: AppLanguage): readonly VideoTemplateVariableDef[] {
  return (lang ?? getLanguage()) === 'en' ? VIDEO_TEMPLATE_VARIABLES_EN : VIDEO_TEMPLATE_VARIABLES;
}

export function getGoogleFlowExtendedSlots(lang?: AppLanguage): readonly GoogleFlowExtendedSlotDef[] {
  return (lang ?? getLanguage()) === 'en' ? GOOGLE_FLOW_EXTENDED_SLOTS_EN : GOOGLE_FLOW_EXTENDED_SLOTS;
}

const VAR_ORDER = new Map<VideoTemplateVarKey, number>(
  VIDEO_TEMPLATE_VARIABLES.map((v, idx) => [v.key, idx]),
);

function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .replace(/^\{|\}$/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

const KEY_BY_SLUG = new Map<string, VideoTemplateVarKey>(
  VIDEO_TEMPLATE_VARIABLES.map((def) => [normalizeSlug(def.key), def.key]),
);
KEY_BY_SLUG.set('ti_le', 'tỷ_lệ');

export function normalizeVarKey(raw: string): VideoTemplateVarKey | null {
  return KEY_BY_SLUG.get(normalizeSlug(raw)) ?? null;
}

const VAR_TOKEN_RE = /(?:\{\{\s*([^{}]{1,64}?)\s*\}\}|\{\s*([^{}]{1,64}?)\s*\})/g;

export function extractVariablesFromText(text: string): VideoTemplateVarKey[] {
  if (!text) return [];
  const found = new Set<VideoTemplateVarKey>();
  VAR_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = VAR_TOKEN_RE.exec(text)) !== null) {
    const raw = (match[1] ?? match[2] ?? '').trim();
    const key = normalizeVarKey(raw);
    if (key) found.add(key);
  }
  return [...found].sort((a, b) => (VAR_ORDER.get(a) ?? 999) - (VAR_ORDER.get(b) ?? 999));
}

function scanTemplatePromptTokens(template: WorkflowTemplate): VideoTemplateVarKey[] {
  const found = new Set<VideoTemplateVarKey>();
  if (template.promptTemplate) {
    for (const k of extractVariablesFromText(template.promptTemplate)) found.add(k);
  }
  for (const k of extractVariablesFromText(template.title || '')) found.add(k);
  for (const k of extractVariablesFromText(template.description || '')) found.add(k);

  for (const n of template.nodes) {
    const cfg = n.data?.config;
    if (!cfg || typeof cfg !== 'object') continue;
    for (const val of Object.values(cfg)) {
      if (typeof val !== 'string') continue;
      for (const k of extractVariablesFromText(val)) found.add(k);
    }
  }

  return [...found].sort((a, b) => (VAR_ORDER.get(a) ?? 999) - (VAR_ORDER.get(b) ?? 999));
}

export function extractTemplateVariables(template: WorkflowTemplate): VideoTemplateVarKey[] {
  const found = new Set<VideoTemplateVarKey>(scanTemplatePromptTokens(template));
  for (const rawKey of template.variables ?? []) {
    const k = normalizeVarKey(rawKey);
    if (k) found.add(k);
  }
  return [...found].sort((a, b) => (VAR_ORDER.get(a) ?? 999) - (VAR_ORDER.get(b) ?? 999));
}

function cleanupSubstitutedText(text: string): string {
  return text
    .replace(/\(\s*\)/g, '')
    .replace(/\([ \t]+/g, '(')
    .replace(/[ \t]+\)/g, ')')
    .replace(/\b(?:Wardrobe and features|Ngoại hình)\s*:\s*(?=\.|$)/gi, '')
    .replace(/[ \t]*,[ \t]*(?:,[ \t]*)+/g, ', ')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/([(:])[ \t]*,[ \t]*/g, '$1 ')
    .replace(/:\s*\./g, '.')
    .replace(/\s+\.\s*/g, '. ')
    .replace(/\.{2,}/g, '.')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
}

export function substituteTemplateString(
  text: string,
  values: VideoTemplateValues,
  defaults?: VideoTemplateValues,
): string {
  if (!text || !text.includes('{')) return text;
  let changed = false;
  const valMap = values as Record<string, string | undefined>;
  const defMap = defaults as Record<string, string | undefined> | undefined;
  const replaced = text.replace(VAR_TOKEN_RE, (fullMatch, g1?: string, g2?: string) => {
    const rawInner = (g1 ?? g2 ?? '').trim();
    const key = normalizeVarKey(rawInner);
    if (key) {
      changed = true;
      const hasExplicit = Object.prototype.hasOwnProperty.call(valMap, key);
      const rawVal = hasExplicit ? valMap[key] : defMap?.[key];
      return typeof rawVal === 'string' ? rawVal.trim() : '';
    }
    if (
      rawInner &&
      rawInner !== '__proto__' &&
      rawInner !== 'constructor' &&
      rawInner !== 'prototype'
    ) {
      const hasCustomVal = Object.prototype.hasOwnProperty.call(valMap, rawInner);
      const hasCustomDef = Boolean(defMap && Object.prototype.hasOwnProperty.call(defMap, rawInner));
      if (hasCustomVal || hasCustomDef) {
        changed = true;
        const rawVal = hasCustomVal ? valMap[rawInner] : defMap?.[rawInner];
        return typeof rawVal === 'string' ? rawVal.trim() : '';
      }
    }
    return fullMatch;
  });
  return changed ? cleanupSubstitutedText(replaced) : text;
}

export function mergeTemplateValues(
  defaults: VideoTemplateValues | undefined,
  userValues: VideoTemplateValues,
): VideoTemplateValues {
  const merged: Record<string, string> = {};
  const defMap = (defaults ?? {}) as Record<string, string | undefined>;
  const userMap = userValues as Record<string, string | undefined>;
  for (const [k, val] of Object.entries(defMap)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof val === 'string') merged[k] = val.trim();
  }
  for (const [k, val] of Object.entries(userMap)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof val === 'string') merged[k] = val.trim();
  }
  return merged as VideoTemplateValues;
}

const MEDIA_GEN_KINDS = new Set(['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend']);
const ASPECT_KINDS = new Set(['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend', 'videoUpscale']);
const VIDEO_GEN_KINDS = new Set(['t2v', 'i2v', 'interpolation', 'reference']);
const VIDEO_COMPATIBLE_ASPECTS = new Set(['16:9', '9:16']);

const VALID_ASPECT_RATIO_RE = /^(?:16:9|9:16|1:1|3:4|4:3)(?:\s*\([^)]+\))?$/i;
const VALID_DURATION_RE = /^(\d+)\s*(?:s|giây|sec|seconds?)?$/i;

export function validateTemplateAspectRatio(raw?: string, lang?: AppLanguage): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (VALID_ASPECT_RATIO_RE.test(trimmed)) return null;
  return t(
    'Định dạng tỷ lệ chưa hợp lệ. Hãy nhập 16:9, 9:16, 1:1, 3:4 hoặc 4:3.',
    'Invalid aspect ratio format. Enter 16:9, 9:16, 1:1, 3:4, or 4:3.',
    undefined,
    lang,
  );
}

export function validateTemplateDuration(
  raw?: string,
  options?: { maxSeconds?: number },
  lang?: AppLanguage,
): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  const match = VALID_DURATION_RE.exec(trimmed);
  if (!match) {
    return t(
      'Định dạng thời lượng chưa hợp lệ. Hãy nhập số giây kèm “s” (VD: 8s, 10s, 30s).',
      'Invalid duration format. Enter seconds followed by "s" (e.g., 8s, 10s, 30s).',
      undefined,
      lang,
    );
  }
  const sec = Number.parseInt(match[1], 10);
  if (typeof options?.maxSeconds === 'number') {
    if (!Number.isFinite(sec) || sec < 3 || sec > options.maxSeconds) {
      return t(
        'Video mẫu chuẩn Google Flow (không extend) chỉ hỗ trợ 3s–{max}s (khuyên dùng 5s–10s). Muốn phim dài hơn, hãy chọn tab Quy trình.',
        'Standard Google Flow video clips (without extend) only support 3s–{max}s (recommended 5s–10s). For longer films, choose the Workflows tab.',
        { max: options.maxSeconds },
        lang,
      );
    }
    return null;
  }
  if (!Number.isFinite(sec) || sec < 3 || sec > 300) {
    return t(
      'Thời lượng cần nằm trong khoảng 3s đến 300s (VD: 15s, 30s, 60s).',
      'Duration must be between 3s and 300s (e.g., 15s, 30s, 60s).',
      undefined,
      lang,
    );
  }
  return null;
}

export function formatDynamicWorkflowFormula(
  template: WorkflowTemplate,
  durationRaw?: string,
  lang?: AppLanguage,
): string {
  const baseFormula = template.durationFormula;
  const totalSec = parseDurationSecondsOverride(durationRaw ?? template.defaultValues?.['thời_lượng']);
  const videoGenCount = template.nodes.filter((n) => VIDEO_GEN_KINDS.has(n.data.kind)).length;
  const extendCount = template.nodes.filter((n) => n.data.kind === 'extend').length;

  if (!totalSec) {
    return (
      baseFormula?.formulaLabel ||
      t('Công thức linh hoạt theo số cảnh', 'Flexible formula by scene count', undefined, lang)
    );
  }

  if (extendCount > 0 && videoGenCount > 0) {
    const extendTotal = extendCount * 4;
    const baseSec = Math.max(
      3,
      Math.min(STANDARD_FLOW_MAX_DURATION_SECONDS, Math.round((totalSec - extendTotal) / videoGenCount)),
    );
    const actualTotal = baseSec * videoGenCount + extendTotal;
    return t(
      '{videoGenCount} gốc × {baseSec}s + {extendCount} extend × 4s = {actualTotal}s',
      '{videoGenCount} base × {baseSec}s + {extendCount} extend × 4s = {actualTotal}s',
      { videoGenCount, baseSec, extendCount, actualTotal },
      lang,
    );
  }

  if (videoGenCount > 1) {
    const perClip = Math.max(3, Math.min(STANDARD_FLOW_MAX_DURATION_SECONDS, Math.round(totalSec / videoGenCount)));
    const actualTotal = perClip * videoGenCount;
    return t(
      '{videoGenCount} cảnh × {perClip}s = {actualTotal}s (ghép liền mạch)',
      '{videoGenCount} scenes × {perClip}s = {actualTotal}s (seamless stitch)',
      { videoGenCount, perClip, actualTotal },
      lang,
    );
  }

  if (videoGenCount === 1) {
    const clamped = Math.max(3, Math.min(STANDARD_FLOW_MAX_DURATION_SECONDS, totalSec));
    return t(
      '1 clip chuẩn Flow × {clamped}s = {clamped}s',
      '1 standard Flow clip × {clamped}s = {clamped}s',
      { clamped },
      lang,
    );
  }

  return (
    baseFormula?.formulaLabel ||
    t('Mục tiêu {totalSec}s', 'Target {totalSec}s', { totalSec }, lang)
  );
}

function filterUnlockedValues(
  template: WorkflowTemplate,
  userValues: VideoTemplateValues,
  lockedSlots?: TemplateSlotLocks,
): VideoTemplateValues {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(userValues as Record<string, string | undefined>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (lockedSlots?.[k]) {
      const defVal = (template.defaultValues as Record<string, string | undefined> | undefined)?.[k];
      if (typeof defVal === 'string') out[k] = defVal;
    } else if (typeof v === 'string') {
      out[k] = v;
    }
  }
  return out as VideoTemplateValues;
}

export function applyQuickBriefToValues(
  template: WorkflowTemplate,
  userValues: VideoTemplateValues = {},
  quickBrief = '',
  lockedSlots?: TemplateSlotLocks,
): {
  values: VideoTemplateValues;
  appliedToKey: VideoTemplateVarKey | null;
} {
  const trimmedBrief = quickBrief.trim();
  if (!trimmedBrief) {
    return { values: userValues, appliedToKey: null };
  }

  const templateVars = extractTemplateVariables(template);
  const defaults = template.defaultValues ?? {};
  const isDefaultOrEmpty = (key: VideoTemplateVarKey): boolean => {
    if (lockedSlots?.[key]) return false;
    const val = (userValues[key] ?? '').trim();
    const defVal = (defaults[key] ?? '').trim();
    return !val || val === defVal;
  };

  if (template.templateKind === 'character') {
    if (templateVars.includes('nhân_vật') && isDefaultOrEmpty('nhân_vật')) {
      const next: VideoTemplateValues = {
        ...userValues,
        'nhân_vật': trimmedBrief,
      };
      if (isDefaultOrEmpty('ngoại_hình')) {
        next['ngoại_hình'] = '';
      }
      return { values: next, appliedToKey: 'nhân_vật' };
    }
    if (templateVars.includes('bối_cảnh') && isDefaultOrEmpty('bối_cảnh')) {
      return {
        values: { ...userValues, 'bối_cảnh': trimmedBrief },
        appliedToKey: 'bối_cảnh',
      };
    }
    return { values: userValues, appliedToKey: null };
  }

  const primaryCandidates: readonly VideoTemplateVarKey[] = [
    'chủ_đề',
    'câu_chuyện',
    'bối_cảnh',
    'nhân_vật',
  ];
  for (const key of primaryCandidates) {
    if (templateVars.includes(key) && isDefaultOrEmpty(key)) {
      return {
        values: { ...userValues, [key]: trimmedBrief },
        appliedToKey: key,
      };
    }
  }

  return { values: userValues, appliedToKey: null };
}

export function extractLivePromptPreview(resolved: WorkflowTemplate): string {
  if (resolved.promptTemplate?.trim()) {
    return resolved.promptTemplate.trim();
  }
  const promptTexts = resolved.nodes
    .filter((n) => n.data.kind === 'prompt' && typeof n.data.config?.prompt === 'string' && n.data.config.prompt.trim())
    .map((n) => n.data.config.prompt.trim());
  if (promptTexts.length === 0) return '';
  if (promptTexts.length === 1) return promptTexts[0];
  return promptTexts.slice(0, 2).join('\n---\n');
}

function parseAspectRatioOverride(raw?: string): string | undefined {
  if (!raw) return undefined;
  const match = raw.match(/\b(16:9|9:16|1:1|3:4|4:3)\b/);
  return match?.[1];
}

function parseDurationSecondsOverride(raw?: string): number | undefined {
  if (!raw) return undefined;
  const match = raw.match(/(\d+)/);
  if (!match) return undefined;
  const sec = Number.parseInt(match[1], 10);
  return Number.isFinite(sec) && sec > 0 ? sec : undefined;
}

function isDocumentedDefaultDurationSupported(
  kind: string,
  family: string,
  seconds: number,
): boolean {
  const mode = modeForNode(kind);
  if (!mode) return true;
  const norm = family
    .replace(/[🍌]/gu, '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\s*\[low(?:er)?[-\s]?priority\]$/i, '')
    .trim()
    .toLowerCase();
  const doc = DOCUMENTED_VIDEO_MODELS.find(
    (m) => m.label.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase() === norm,
  );
  if (!doc) return true;
  const modeEntry = doc.modes.find((m) => m.mode === mode);
  if (!modeEntry) return true;
  if (modeEntry.support === 'unsupported') return false;
  // Never silently auto-upgrade into plan-gated durations (e.g. Omni 11-15s requiring Plus/Pro/Ultra).
  if (modeEntry.documentedDurationsSeconds.length > 0) {
    return modeEntry.documentedDurationsSeconds.includes(seconds);
  }
  return true;
}

export function resolveTemplateWithVariables(
  template: WorkflowTemplate,
  userValues: VideoTemplateValues = {},
  quickBrief = '',
  _extendedValues?: GoogleFlowExtendedValues,
  lockedSlots?: TemplateSlotLocks,
): WorkflowTemplate {
  const cloned: WorkflowTemplate = {
    ...template,
    tags: Array.isArray(template.tags) ? [...template.tags] : [],
    nodes: template.nodes.map((n) => ({
      ...n,
      position: { ...n.position },
      data: {
        ...n.data,
        config: { ...(n.data?.config || {}) },
      },
    })),
    edges: template.edges.map((e) => ({ ...e })),
    ...(template.durationFormula ? { durationFormula: { ...template.durationFormula } } : {}),
  };
  const unlockedUserValues = filterUnlockedValues(template, userValues, lockedSlots);
  const briefApplication = applyQuickBriefToValues(template, unlockedUserValues, quickBrief, lockedSlots);
  const resolvedUserValues: VideoTemplateValues = { ...briefApplication.values };
  if (briefApplication.appliedToKey && lockedSlots?.[briefApplication.appliedToKey]) {
    const defVal = template.defaultValues?.[briefApplication.appliedToKey];
    if (defVal !== undefined) resolvedUserValues[briefApplication.appliedToKey] = defVal;
    else delete resolvedUserValues[briefApplication.appliedToKey];
  }
  const extraUserValues = resolvedUserValues as Record<string, string | undefined>;
  const requestedModel = typeof extraUserValues.model === 'string' ? extraUserValues.model.trim() : '';
  const requestedTransition = typeof extraUserValues['chuyển_cảnh'] === 'string' ? extraUserValues['chuyển_cảnh'].trim() : '';
  const templateVars = extractTemplateVariables(template);
  const hasExplicitUserValues = Object.values(resolvedUserValues).some(
    (v) => typeof v === 'string' && v.trim().length > 0,
  );

  const finalizeSampleCharacter = (target: WorkflowTemplate): WorkflowTemplate => {
    if (target.templateKind !== 'character') return target;
    const ensured = ensureSampleCharacterOutput(target, target.preview);
    if (!ensured) return target;
    const swappedCharacter =
      resolvedUserValues['nhân_vật'] &&
      resolvedUserValues['nhân_vật'].trim() &&
      resolvedUserValues['nhân_vật'].trim() !== (template.defaultValues?.['nhân_vật'] ?? '').trim()
        ? resolvedUserValues['nhân_vật'].trim()
        : undefined;
    const substitutedSample = {
      ...ensured,
      characterName: ensured.characterName.includes('{')
        ? substituteTemplateString(ensured.characterName, resolvedUserValues, template.defaultValues)
        : (swappedCharacter ? swappedCharacter.slice(0, 64) : ensured.characterName),
      roleSummary: substituteTemplateString(ensured.roleSummary, resolvedUserValues, template.defaultValues),
      visualAppearance: substituteTemplateString(ensured.visualAppearance, resolvedUserValues, template.defaultValues),
    };
    return {
      ...target,
      sampleCharacterOutput: substitutedSample,
      nodes: attachSampleCharacterOutputToNodes(target.nodes, substitutedSample),
    };
  };

  if (templateVars.length === 0 && !hasExplicitUserValues) {
    return finalizeSampleCharacter(cloned);
  }

  const effective = mergeTemplateValues(template.defaultValues, resolvedUserValues);
  const defaults = template.defaultValues;

  if (typeof cloned.promptTemplate === 'string') {
    cloned.promptTemplate = substituteTemplateString(cloned.promptTemplate, resolvedUserValues, defaults).trim();
  }
  if (typeof cloned.title === 'string' && cloned.title.includes('{')) {
    cloned.title = substituteTemplateString(cloned.title, resolvedUserValues, defaults) || template.title;
  }
  if (typeof cloned.description === 'string' && cloned.description.includes('{')) {
    cloned.description = substituteTemplateString(cloned.description, resolvedUserValues, defaults);
  }

  const rawTargetAspect = parseAspectRatioOverride(effective['tỷ_lệ']);
  const totalSec = parseDurationSecondsOverride(effective['thời_lượng']);
  const videoNodeCount = cloned.nodes.filter((n) => VIDEO_GEN_KINDS.has(n.data.kind)).length;
  const extendNodeCount = cloned.nodes.filter((n) => n.data.kind === 'extend').length;
  const maxClipDuration = STANDARD_FLOW_MAX_DURATION_SECONDS;

  // On video-producing graphs, never split square/4:3 T2I images against 16:9/9:16 video nodes.
  const targetAspect =
    rawTargetAspect && videoNodeCount > 0 && !VIDEO_COMPATIBLE_ASPECTS.has(rawTargetAspect)
      ? undefined
      : rawTargetAspect;

  let perClipSec: number | undefined;
  if (totalSec && videoNodeCount > 0) {
    if (extendNodeCount > 0) {
      const remainingForBase = totalSec - extendNodeCount * 4;
      perClipSec = Math.max(3, Math.min(maxClipDuration, Math.round(remainingForBase / videoNodeCount)));
    } else {
      perClipSec = Math.max(3, Math.min(maxClipDuration, Math.round(totalSec / videoNodeCount)));
    }
  }

  const userProvidedAspect = Boolean(
    Object.prototype.hasOwnProperty.call(resolvedUserValues, 'tỷ_lệ') && parseAspectRatioOverride(resolvedUserValues['tỷ_lệ']),
  );
  const userProvidedDuration = Boolean(
    Object.prototype.hasOwnProperty.call(resolvedUserValues, 'thời_lượng') &&
      parseDurationSecondsOverride(resolvedUserValues['thời_lượng']),
  );
  const hasValidSmartClipDurations = cloned.nodes.some((n) => {
    if (n.data.kind !== 'videoConcat' || !n.data.config?.clipDurationsSeconds) return false;
    const expectedClips = Number.parseInt(n.data.config.expectedClipCount ?? '', 10);
    return Boolean(
      parseClipDurationsArray(
        n.data.config.clipDurationsSeconds,
        maxClipDuration,
        Number.isFinite(expectedClips) && expectedClips > 0 ? expectedClips : undefined,
      ),
    );
  });
  const matchesSmartTrimBaseline = Boolean(
    hasValidSmartClipDurations &&
      totalSec !== undefined &&
      template.durationFormula?.totalSeconds !== undefined &&
      totalSec === template.durationFormula.totalSeconds,
  );
  const templateBindsAspect = Boolean(targetAspect && (templateVars.includes('tỷ_lệ') || template.defaultValues?.['tỷ_lệ']));
  const templateBindsDuration = Boolean(
    perClipSec &&
      !hasValidSmartClipDurations &&
      (templateVars.includes('thời_lượng') || template.defaultValues?.['thời_lượng']),
  );

  const shouldApplyAspect = Boolean(targetAspect && (userProvidedAspect || templateBindsAspect));
  const shouldApplyDuration = Boolean(
    perClipSec && !matchesSmartTrimBaseline && (userProvidedDuration || templateBindsDuration),
  );

  cloned.nodes = cloned.nodes.map((node) => {
    const kind = node.data.kind;
    const rawConfig = { ...(node.data.config || {}) };
    const nextConfig: Record<string, string> = {};

    for (const [k, v] of Object.entries(rawConfig)) {
      nextConfig[k] = typeof v === 'string' ? substituteTemplateString(v, resolvedUserValues, defaults) : v;
    }

    let touchedMediaConfig = false;
    const preserveSheetAspect = node.id.endsWith('-sheet-img');
    if (requestedModel && !lockedSlots?.['model'] && MEDIA_GEN_KINDS.has(kind) && !isRetiredFlowModel(requestedModel)) {
      const normReq = requestedModel.replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();
      const matchedFamily = modelFamilyOptions(kind, nextConfig).find(
        (family) =>
          !isRetiredFlowModel(family) &&
          family.replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase() === normReq,
      );
      if (matchedFamily && checkDocumentedNodeCapability({ kind, config: { ...nextConfig, model: matchedFamily } }) === null) {
        nextConfig.model = matchedFamily;
        touchedMediaConfig = true;
      }
    }
    if (requestedTransition && !lockedSlots?.['chuyển_cảnh'] && kind === 'videoConcat') {
      nextConfig.transition = requestedTransition;
    }
    if (shouldApplyAspect && targetAspect && ASPECT_KINDS.has(kind) && !preserveSheetAspect) {
      nextConfig.aspectRatio = targetAspect;
      touchedMediaConfig = true;
    }
    if (shouldApplyDuration && perClipSec && VIDEO_GEN_KINDS.has(kind)) {
      const targetDurationLabel = `${perClipSec} seconds`;
      nextConfig.duration = targetDurationLabel;
      const currentModel = nextConfig.model ?? '';
      const currentSupported =
        !isRetiredFlowModel(currentModel) &&
        durationOptions(kind, nextConfig).includes(targetDurationLabel) &&
        isDocumentedDefaultDurationSupported(kind, currentModel, perClipSec) &&
        checkDocumentedNodeCapability({ kind, config: nextConfig }) === null;
      if (!currentSupported) {
        const compatibleModel = modelFamilyOptions(kind, nextConfig).find((family) => {
          if (isRetiredFlowModel(family)) return false;
          const candidateConfig = { ...nextConfig, model: family };
          if (!durationOptions(kind, candidateConfig).includes(targetDurationLabel)) return false;
          if (!isDocumentedDefaultDurationSupported(kind, family, perClipSec)) return false;
          if (checkDocumentedNodeCapability({ kind, config: candidateConfig }) !== null) return false;
          return Boolean(resolveVariant(kind, candidateConfig));
        });
        if (compatibleModel) {
          nextConfig.model = compatibleModel;
        }
      }
      touchedMediaConfig = true;
    }

    const finalConfig =
      touchedMediaConfig && MEDIA_GEN_KINDS.has(kind)
        ? (() => {
            delete nextConfig.usageKey;
            return deriveRegistryConfig(kind, nextConfig);
          })()
        : nextConfig;

    return {
      ...node,
      data: {
        ...node.data,
        config: finalConfig,
      },
    };
  });

  if (shouldApplyDuration && perClipSec && videoNodeCount > 0) {
    const resolvedVideoDurations = cloned.nodes
      .filter((n) => VIDEO_GEN_KINDS.has(n.data.kind))
      .map((n) => parseDurationSecondsOverride(n.data.config?.duration))
      .filter((sec): sec is number => typeof sec === 'number' && sec > 0);
    const actualVideoSum =
      resolvedVideoDurations.length === videoNodeCount
        ? resolvedVideoDurations.reduce((acc, sec) => acc + sec, 0)
        : perClipSec * videoNodeCount;
    // Extend Forward emits a tail with source lineage (+4s per extend on Flow). A terminal Stitch
    // expands that lineage into the deduplicated merged clip. Never let expectedDurationSeconds
    // disagree with the actual resolved clip durations.
    const expectedTotal = actualVideoSum + extendNodeCount * 4;
    const maxResolvedPerClip = resolvedVideoDurations.length ? Math.max(...resolvedVideoDurations) : perClipSec;

    cloned.nodes = cloned.nodes.map((node) => {
      if (node.data.kind !== 'videoConcat') return node;
      const finalConfig: Record<string, string> = {
        ...node.data.config,
        expectedDurationSeconds: String(expectedTotal),
      };
      if (finalConfig.clipDurationsSeconds) {
        const expectedClips = Number.parseInt(finalConfig.expectedClipCount ?? '', 10);
        const parsedTrims = parseClipDurationsArray(
          finalConfig.clipDurationsSeconds,
          maxResolvedPerClip,
          Number.isFinite(expectedClips) && expectedClips > 0 ? expectedClips : undefined,
        );
        const sum = parsedTrims ? parsedTrims.reduce((acc, item) => acc + item, 0) : Number.NaN;
        if (!parsedTrims || Math.abs(sum - expectedTotal) > 0.01) {
          delete finalConfig.clipDurationsSeconds;
        }
      }
      return {
        ...node,
        data: {
          ...node.data,
          config: finalConfig,
        },
      };
    });

    if (cloned.durationFormula) {
      const uniformPerShot =
        resolvedVideoDurations.length === videoNodeCount &&
        resolvedVideoDurations.every((sec) => sec === resolvedVideoDurations[0])
          ? resolvedVideoDurations[0]
          : perClipSec;
      cloned.durationFormula = {
        ...cloned.durationFormula,
        secondsPerShot: uniformPerShot,
        totalSeconds: expectedTotal,
        formulaLabel: formatDynamicWorkflowFormula(cloned, `${expectedTotal}s`),
      };
    }
  } else if (cloned.durationFormula && shouldApplyDuration) {
    cloned.durationFormula = {
      ...cloned.durationFormula,
      formulaLabel: formatDynamicWorkflowFormula(cloned, effective['thời_lượng']),
    };
  }

  return finalizeSampleCharacter(cloned);
}

export function buildDirectorPromptFromTemplate(
  template: WorkflowTemplate,
  userValues: VideoTemplateValues = {},
  userBrief = '',
  extendedValues?: GoogleFlowExtendedValues,
  lockedSlots?: TemplateSlotLocks,
  lang?: AppLanguage,
): string {
  const activeLang = lang ?? getLanguage();
  const localizedVars = getVideoTemplateVariables(activeLang);
  const localizedSlots = getGoogleFlowExtendedSlots(activeLang);
  const sanitizedUserValues = filterUnlockedValues(template, userValues, lockedSlots);
  const effective = mergeTemplateValues(template.defaultValues, sanitizedUserValues);
  const trimmedBrief = userBrief.trim();
  const lockedKeys = Object.entries(lockedSlots ?? {})
    .filter(([, isLocked]) => Boolean(isLocked))
    .map(([k]) => k);
  const lockedNote = lockedKeys.length
    ? `\n${t(
        'Thành phần người dùng ĐÃ KHÓA (giữ nguyên theo mẫu gốc): {keys}.',
        'User-LOCKED elements (keep unchanged from original template): {keys}.',
        { keys: lockedKeys.join(', ') },
        activeLang,
      )}`
    : '';
  const extendedLines = localizedSlots
    .filter((def) => !lockedSlots?.[def.key] && Boolean(extendedValues?.[def.key]?.trim()))
    .map((def) => `- ${def.label}: ${extendedValues![def.key]!.trim()}`);
  const extendedBlock = extendedLines.length
    ? `\n${t(
        'Thành phần Google Flow tùy chỉnh thêm:',
        'Additional Google Flow custom slots:',
        undefined,
        activeLang,
      )}\n${extendedLines.join('\n')}`
    : '';
  const explicitLines = localizedVars.map((def) => {
    const val = effective[def.key]?.trim();
    return val ? `- ${def.token} (${def.meaning}): ${val}` : null;
  }).filter((line): line is string => line !== null);

  if (template.templateKind === 'character') {
    const briefBlock = trimmedBrief
      ? `${t('Mô tả nhân vật cần tạo:', 'Character description to create:', undefined, activeLang)}\n"${trimmedBrief}"\n`
      : `${t(
          'Chưa nhập mô tả mới — dùng thông số mẫu hoặc đề xuất nhân vật mẫu nổi bật.',
          'No custom description provided — use the template defaults or propose a standout sample character.',
          undefined,
          activeLang,
        )}\n`;
    const sampleBlock = template.sampleCharacterOutput
      ? `${t(
          'Đầu ra nhân vật mẫu tham chiếu: {name} ({format}) — {appearance}.',
          'Reference sample character output: {name} ({format}) — {appearance}.',
          {
            name: template.sampleCharacterOutput.characterName,
            format: template.sampleCharacterOutput.outputFormat,
            appearance: template.sampleCharacterOutput.visualAppearance,
          },
          activeLang,
        )}\n`
      : '';
    const localizedBlueprint = template.blueprintSections?.length
      ? localizeBlueprintSections(template.blueprintSections, activeLang)
      : [];
    const blueprintPart = localizedBlueprint.length
      ? `${t('Cấu trúc Character Sheet:', 'Character Sheet structure:', undefined, activeLang)}\n${localizedBlueprint.map((s) => `- ${s.title}: ${s.detail}`).join('\n')}`
      : '';
    const varsSection = explicitLines.length
      ? `${t('Thông số nhân vật & biến đã chọn:', 'Selected character specs & variables:', undefined, activeLang)}\n${explicitLines.join('\n')}`
      : '';

    return [
      t(
        'Hãy gọi inspect_workflow_template("{id}") và apply_workflow_template("{id}") để giữ đúng cấu trúc mẫu "{title}" [templateId: {id}], tự suy luận đầy đủ chi tiết (không hỏi lại form rườm rà) rồi cập nhật prompt/config lên Canvas:',
        'Call inspect_workflow_template("{id}") and apply_workflow_template("{id}") to preserve the structure of template "{title}" [templateId: {id}], infer complete details directly (without asking repetitive form questions), and update prompts/config on the Canvas:',
        { id: template.id, title: template.title },
        activeLang,
      ),
      briefBlock + sampleBlock,
      [varsSection, blueprintPart].filter(Boolean).join('\n\n') + extendedBlock + lockedNote,
      t(
        'Hãy khóa ngoại hình, bảng màu, trang phục và khuôn mặt nhất quán xuyên suốt các node.',
        'Lock appearance, color palette, wardrobe, and facial identity consistently across all nodes.',
        undefined,
        activeLang,
      ),
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (template.templateKind === 'video') {
    const briefBlock = trimmedBrief
      ? `${t('Ý tưởng ngắn của tôi:', 'My short idea:', undefined, activeLang)}\n"${trimmedBrief}"\n\n`
      : '';
    const manualOverrides = localizedVars.filter((def) =>
      Boolean(
        !lockedSlots?.[def.key] &&
          Object.prototype.hasOwnProperty.call(sanitizedUserValues, def.key) &&
          sanitizedUserValues[def.key]?.trim(),
      ),
    ).map((def) => `- ${def.token}: ${sanitizedUserValues[def.key]!.trim()}`);
    const blueprintVars = localizedVars.map((v) => v.token).join(', ');
    const overrideBlock = manualOverrides.length
      ? `${t('Thông số tôi đã cố định:', 'Parameters I explicitly set:', undefined, activeLang)}\n${manualOverrides.join('\n')}\n\n`
      : '';
    const durationLimitNote = t(
      'Ràng buộc Video mẫu chuẩn Google Flow: sinh 1 clip đơn trong thời lượng chuẩn (tối đa {max}s, khuyên dùng 5s–10s), KHÔNG thêm node extend hay nối ghép nhiều hồi.',
      'Standard Google Flow Video Clip constraint: generate 1 single clip within standard duration (max {max}s, recommended 5s–10s); DO NOT add extend nodes or multi-scene stitching.',
      { max: STANDARD_FLOW_MAX_DURATION_SECONDS },
      activeLang,
    );

    return [
      t(
        'Hãy gọi inspect_workflow_template("{id}") và apply_workflow_template("{id}") để giữ đúng khung mẫu "{title}" [templateId: {id}], tự suy luận và điền hoàn chỉnh các biến phù hợp ({vars}) từ ý tưởng dưới đây rồi áp dụng lên Canvas:',
        'Call inspect_workflow_template("{id}") and apply_workflow_template("{id}") to preserve the structure of template "{title}" [templateId: {id}], infer and fill in all relevant variables ({vars}) from the idea below, and apply to the Canvas:',
        { id: template.id, title: template.title, vars: blueprintVars },
        activeLang,
      ),
      durationLimitNote,
      briefBlock +
        overrideBlock +
        `${t('Giá trị tham chiếu hiện tại:', 'Current reference values:', undefined, activeLang)}\n${explicitLines.join('\n') || t('- Dùng cấu hình mặc định của mẫu.', '- Use template default configuration.', undefined, activeLang)}` +
        extendedBlock +
        lockedNote,
    ].join('\n\n');
  }

  const hasVideoNodes = template.nodes.some((n) => VIDEO_GEN_KINDS.has(n.data.kind) || n.data.kind === 'extend');
  const briefPart = trimmedBrief
    ? `${t('Yêu cầu bổ sung:', 'Additional request:', undefined, activeLang)} "${trimmedBrief}"\n\n`
    : '';
  const formulaSummary = hasVideoNodes
    ? ` (${t('Công thức thời lượng:', 'Duration formula:', undefined, activeLang)} ${formatDynamicWorkflowFormula(template, effective['thời_lượng'], activeLang)})`
    : '';
  const leadVerb = hasVideoNodes
    ? t('Dựng quy trình phim ngắn hoàn chỉnh', 'Build a complete short-film workflow', undefined, activeLang)
    : t('Dựng quy trình xử lý/tạo media', 'Build a media creation/processing workflow', undefined, activeLang);
  const header = t(
    '{leadVerb} dựa trên mẫu “{title}” [templateId: {id}]{formulaSummary} với các tham số tùy chỉnh sau (hãy gọi inspect_workflow_template("{id}") và apply_workflow_template("{id}") để giữ đúng khung Google Flow của mẫu và chỉ thay các thành phần được yêu cầu):',
    '{leadVerb} based on template "{title}" [templateId: {id}]{formulaSummary} with the following custom parameters (call inspect_workflow_template("{id}") and apply_workflow_template("{id}") to keep the template Google Flow structure and only modify requested parts):',
    { leadVerb, title: template.title, id: template.id, formulaSummary },
    activeLang,
  );
  const varsBlock = explicitLines.length
    ? explicitLines.join('\n')
    : t('- Dùng cấu hình mặc định của mẫu.', '- Use template default configuration.', undefined, activeLang);
  const outline = template.promptTemplate
    ? `\n\n${t('Khung kịch bản mẫu:', 'Template script outline:', undefined, activeLang)}\n${substituteTemplateString(template.promptTemplate, sanitizedUserValues, template.defaultValues)}`
    : '';

  return `${briefPart}${header}\n${varsBlock}${extendedBlock}${lockedNote}${outline}`;
}

export interface EditableTemplateSlot {
  key: string;
  label: string;
  group: string;
  changeMode: 'direct_config' | 'direct_token' | 'ai_remix';
  currentValue?: string;
  googleFlowHint?: string;
}

export interface EditableTemplateAnalysis {
  templateId: string;
  title: string;
  category: WorkflowTemplate['category'];
  templateKind: NonNullable<WorkflowTemplate['templateKind']>;
  flowProfile: {
    nodeCount: number;
    edgeCount: number;
    videoClipCount: number;
    imageAnchorCount: number;
    hasStitch: boolean;
    hasContinuousChain: boolean;
    hasExtend: boolean;
    hasInterpolation: boolean;
    aspectRatios: string[];
    durations: string[];
    models: string[];
    formula: string;
  };
  directConfigSlots: EditableTemplateSlot[];
  contentSlots: EditableTemplateSlot[];
  googleFlowCompatibilityNotes: string[];
}

export function extractEditableTemplateSlots(
  template: WorkflowTemplate,
  lang?: AppLanguage,
): EditableTemplateAnalysis {
  const activeLang = lang ?? getLanguage();
  const localizedVars = getVideoTemplateVariables(activeLang);
  const localizedSlots = getGoogleFlowExtendedSlots(activeLang);
  const tokenVars = scanTemplatePromptTokens(template);
  const tokenSet = new Set<string>(tokenVars);
  const defaults = template.defaultValues ?? {};

  const videoNodes = template.nodes.filter((n) => VIDEO_GEN_KINDS.has(n.data.kind));
  const imageAnchors = template.nodes.filter((n) => n.data.kind === 't2i' || n.data.kind === 'uploadImage' || n.data.kind === 'imageInput');
  const hasStitch = template.nodes.some((n) => n.data.kind === 'videoConcat');
  const hasContinuousChain = template.nodes.some((n) => n.data.kind === 'videoLastFrame');
  const hasExtend = template.nodes.some((n) => n.data.kind === 'extend');
  const hasInterpolation = template.nodes.some((n) => n.data.kind === 'interpolation');

  const aspectRatios = Array.from(new Set(
    template.nodes
      .map((n) => n.data.config?.aspectRatio)
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0),
  ));
  const durations = Array.from(new Set(
    videoNodes
      .map((n) => n.data.config?.duration)
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0),
  ));
  const models = Array.from(new Set(
    template.nodes
      .filter((n) => MEDIA_GEN_KINDS.has(n.data.kind))
      .map((n) => n.data.config?.model)
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0),
  ));
  const stitchNode = template.nodes.find((n) => n.data.kind === 'videoConcat');

  const directConfigSlots: EditableTemplateSlot[] = [
    {
      key: 'tỷ_lệ',
      label: t('Tỷ lệ khung hình (Aspect Ratio)', 'Aspect Ratio', undefined, activeLang),
      group: 'format',
      changeMode: 'direct_config',
      currentValue: defaults['tỷ_lệ'] || aspectRatios[0] || '16:9',
      googleFlowHint: t(
        'Google Flow video hỗ trợ chuẩn 16:9 và 9:16.',
        'Google Flow video natively supports 16:9 and 9:16.',
        undefined,
        activeLang,
      ),
    },
    ...(videoNodes.length > 0
      ? [{
          key: 'thời_lượng',
          label: t('Thời lượng clip / tổng phim', 'Clip / Total Film Duration', undefined, activeLang),
          group: 'format',
          changeMode: 'direct_config' as const,
          currentValue: defaults['thời_lượng'] || durations[0] || '8s',
          googleFlowHint: t(
            'Mỗi clip Veo 3 chuẩn 5s–8s (khuyên dùng 8s); phim dài dùng Stitch hoặc Extend.',
            'Each standard Veo 3 clip is 5s–8s (recommended 8s); longer films use Stitch or Extend.',
            undefined,
            activeLang,
          ),
        }]
      : []),
    ...(models.length > 0
      ? [{
          key: 'model',
          label: t('Model tạo ảnh / video Google Flow', 'Google Flow Image / Video Model', undefined, activeLang),
          group: 'format',
          changeMode: 'direct_config' as const,
          currentValue: models.join(', '),
          googleFlowHint: t(
            'Tự đồng bộ theo gói tài khoản Google Flow hiện tại.',
            'Automatically synced to your current Google Flow account tier.',
            undefined,
            activeLang,
          ),
        }]
      : []),
    ...(stitchNode
      ? [{
          key: 'chuyển_cảnh',
          label: t('Kiểu chuyển cảnh (Stitch Transition)', 'Stitch Transition Style', undefined, activeLang),
          group: 'format',
          changeMode: 'direct_config' as const,
          currentValue: stitchNode.data.config?.transition || 'cut',
          googleFlowHint: t(
            'cut hoặc crossfade mượt tại node videoConcat.',
            'Hard cut or smooth crossfade on the videoConcat node.',
            undefined,
            activeLang,
          ),
        }]
      : []),
  ];

  const contentSlots: EditableTemplateSlot[] = [];
  for (const def of localizedVars) {
    if (def.key === 'tỷ_lệ' || def.key === 'thời_lượng') continue;
    const isToken = tokenSet.has(def.key);
    const currentValue = defaults[def.key]?.trim();
    if (isToken || currentValue || template.variables === undefined) {
      contentSlots.push({
        key: def.key,
        label: def.label,
        group: def.group,
        changeMode: isToken ? 'direct_token' : 'ai_remix',
        ...(currentValue ? { currentValue } : {}),
      });
    }
  }

  for (const ext of localizedSlots) {
    contentSlots.push({
      key: ext.key,
      label: ext.label,
      group: ext.group,
      changeMode: 'ai_remix',
      googleFlowHint: ext.googleFlowRule,
    });
  }

  const googleFlowCompatibilityNotes = [
    t(
      'Mỗi clip Google Flow (Veo 3) chỉ nên có 1 hành động chính và tối đa 1 chuyển động camera mượt.',
      'Each Google Flow (Veo 3) clip should contain 1 main action and at most 1 smooth camera move.',
      undefined,
      activeLang,
    ),
    t(
      'Ảnh tham chiếu (Reference / Keyframe) phải sạch, không chữ, không nhãn, không watermark.',
      'Reference / Keyframe images must be clean with no text, labels, or watermarks.',
      undefined,
      activeLang,
    ),
    t(
      'Ưu tiên âm thanh hiện trường (Diegetic SFX) và giọng thoại nhất quán của Veo Native Audio; không yêu cầu nhạc nền BGM trong từng clip đơn để tránh đứt nhạc khi Stitch.',
      'Prefer diegetic SFX and consistent dialogue via Veo Native Audio; avoid requesting background music in individual clips to prevent audio cuts during Stitch.',
      undefined,
      activeLang,
    ),
    ...(tokenVars.length === 0
      ? [
          t(
            'Mẫu này chưa gắn biến {token} cứng — nên dùng AI Director remix để thay đổi đồng bộ các thành phần mà không bị xung đột với prompt gốc.',
            'This template has no hardcoded {token} placeholders — use AI Director remix to update elements consistently without conflicting with the original prompt.',
            undefined,
            activeLang,
          ),
        ]
      : []),
  ];

  return {
    templateId: template.id,
    title: template.title,
    category: template.category,
    templateKind: template.templateKind ?? 'workflow',
    flowProfile: {
      nodeCount: template.nodes.length,
      edgeCount: template.edges.length,
      videoClipCount: videoNodes.length,
      imageAnchorCount: imageAnchors.length,
      hasStitch,
      hasContinuousChain,
      hasExtend,
      hasInterpolation,
      aspectRatios,
      durations,
      models,
      formula: formatDynamicWorkflowFormula(template, defaults['thời_lượng'], activeLang),
    },
    directConfigSlots,
    contentSlots,
    googleFlowCompatibilityNotes,
  };
}
