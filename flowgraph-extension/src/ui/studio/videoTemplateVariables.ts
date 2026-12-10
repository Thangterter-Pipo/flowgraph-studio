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
  type WorkflowTemplate,
} from './customTemplateStorage';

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

export const CHARACTER_STYLE_PRESETS = ['3D Pixar', 'Anime', 'Cinematic', 'Realistic'] as const;

export const VIDEO_TEMPLATE_VAR_GROUPS: ReadonlyArray<{ id: VideoTemplateVarGroup; label: string }> = [
  { id: 'format', label: 'Định dạng & Phong cách' },
  { id: 'character', label: 'Nhân vật' },
  { id: 'world', label: 'Thế giới & Bối cảnh' },
  { id: 'story', label: 'Cốt truyện' },
];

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

const VAR_TOKEN_RE = /\{([^{}]{1,64})\}/g;

export function extractVariablesFromText(text: string): VideoTemplateVarKey[] {
  if (!text) return [];
  const found = new Set<VideoTemplateVarKey>();
  VAR_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = VAR_TOKEN_RE.exec(text)) !== null) {
    const key = normalizeVarKey(match[1]);
    if (key) found.add(key);
  }
  return [...found].sort((a, b) => (VAR_ORDER.get(a) ?? 999) - (VAR_ORDER.get(b) ?? 999));
}

export function extractTemplateVariables(template: WorkflowTemplate): VideoTemplateVarKey[] {
  const found = new Set<VideoTemplateVarKey>();
  for (const rawKey of template.variables ?? []) {
    const k = normalizeVarKey(rawKey);
    if (k) found.add(k);
  }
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

function cleanupSubstitutedText(text: string): string {
  return text
    .replace(/\(\s*\)/g, '')
    .replace(/\([ \t]+/g, '(')
    .replace(/[ \t]+\)/g, ')')
    .replace(/[ \t]*,[ \t]*(?:,[ \t]*)+/g, ', ')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/([(:])[ \t]*,[ \t]*/g, '$1 ')
    .replace(/:\s*\./g, '.')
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
  const replaced = text.replace(VAR_TOKEN_RE, (fullMatch, inner: string) => {
    const key = normalizeVarKey(inner);
    if (!key) return fullMatch;
    changed = true;
    const hasExplicit = Object.prototype.hasOwnProperty.call(values, key);
    const rawVal = hasExplicit ? values[key] : defaults?.[key];
    return typeof rawVal === 'string' ? rawVal.trim() : '';
  });
  return changed ? cleanupSubstitutedText(replaced) : text;
}

export function mergeTemplateValues(
  defaults: VideoTemplateValues | undefined,
  userValues: VideoTemplateValues,
): VideoTemplateValues {
  const merged: VideoTemplateValues = {};
  if (defaults) {
    for (const def of VIDEO_TEMPLATE_VARIABLES) {
      const val = defaults[def.key];
      if (typeof val === 'string') merged[def.key] = val.trim();
    }
  }
  for (const def of VIDEO_TEMPLATE_VARIABLES) {
    if (Object.prototype.hasOwnProperty.call(userValues, def.key)) {
      merged[def.key] = String(userValues[def.key] ?? '').trim();
    }
  }
  return merged;
}

const MEDIA_GEN_KINDS = new Set(['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend']);
const ASPECT_KINDS = new Set(['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend', 'videoUpscale']);
const VIDEO_GEN_KINDS = new Set(['t2v', 'i2v', 'interpolation', 'reference']);
const VIDEO_COMPATIBLE_ASPECTS = new Set(['16:9', '9:16']);

const VALID_ASPECT_RATIO_RE = /^(?:16:9|9:16|1:1|3:4|4:3)(?:\s*\([^)]+\))?$/i;
const VALID_DURATION_RE = /^(\d+)\s*(?:s|giây|sec|seconds?)?$/i;

export function validateTemplateAspectRatio(raw?: string): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (VALID_ASPECT_RATIO_RE.test(trimmed)) return null;
  return 'Định dạng tỷ lệ chưa hợp lệ. Hãy nhập 16:9, 9:16, 1:1, 3:4 hoặc 4:3.';
}

export function validateTemplateDuration(
  raw?: string,
  options?: { maxSeconds?: number },
): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  const match = VALID_DURATION_RE.exec(trimmed);
  if (!match) {
    return 'Định dạng thời lượng chưa hợp lệ. Hãy nhập số giây kèm “s” (VD: 8s, 10s, 30s).';
  }
  const sec = Number.parseInt(match[1], 10);
  if (typeof options?.maxSeconds === 'number') {
    if (!Number.isFinite(sec) || sec < 3 || sec > options.maxSeconds) {
      return `Video mẫu chuẩn Google Flow (không extend) chỉ hỗ trợ 3s–${options.maxSeconds}s (khuyên dùng 5s–10s). Muốn phim dài hơn, hãy chọn tab Quy trình.`;
    }
    return null;
  }
  if (!Number.isFinite(sec) || sec < 3 || sec > 300) {
    return 'Thời lượng cần nằm trong khoảng 3s đến 300s (VD: 15s, 30s, 60s).';
  }
  return null;
}

export function formatDynamicWorkflowFormula(
  template: WorkflowTemplate,
  durationRaw?: string,
): string {
  const baseFormula = template.durationFormula;
  const totalSec = parseDurationSecondsOverride(durationRaw ?? template.defaultValues?.['thời_lượng']);
  const videoGenCount = template.nodes.filter((n) => VIDEO_GEN_KINDS.has(n.data.kind)).length;
  const extendCount = template.nodes.filter((n) => n.data.kind === 'extend').length;

  if (!totalSec) {
    return baseFormula?.formulaLabel || 'Công thức linh hoạt theo số cảnh';
  }

  if (extendCount > 0 && videoGenCount > 0) {
    const extendTotal = extendCount * 4;
    const baseSec = Math.max(
      3,
      Math.min(STANDARD_FLOW_MAX_DURATION_SECONDS, Math.round((totalSec - extendTotal) / videoGenCount)),
    );
    const actualTotal = baseSec * videoGenCount + extendTotal;
    return `${videoGenCount} gốc × ${baseSec}s + ${extendCount} extend × 4s = ${actualTotal}s`;
  }

  if (videoGenCount > 1) {
    const perClip = Math.max(3, Math.min(STANDARD_FLOW_MAX_DURATION_SECONDS, Math.round(totalSec / videoGenCount)));
    const actualTotal = perClip * videoGenCount;
    return `${videoGenCount} cảnh × ${perClip}s = ${actualTotal}s (ghép liền mạch)`;
  }

  if (videoGenCount === 1) {
    const clamped = Math.max(3, Math.min(STANDARD_FLOW_MAX_DURATION_SECONDS, totalSec));
    return `1 clip chuẩn Flow × ${clamped}s = ${clamped}s`;
  }

  return baseFormula?.formulaLabel || `Mục tiêu ${totalSec}s`;
}

export function applyQuickBriefToValues(
  template: WorkflowTemplate,
  userValues: VideoTemplateValues = {},
  quickBrief = '',
  lockedSlots?: TemplateSlotLocks,
): {
  values: VideoTemplateValues;
  appliedToKey: VideoTemplateVarKey | null;
  fallbackBrief: string;
} {
  const trimmedBrief = quickBrief.trim();
  if (!trimmedBrief) {
    return { values: userValues, appliedToKey: null, fallbackBrief: '' };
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
      return { values: next, appliedToKey: 'nhân_vật', fallbackBrief: '' };
    }
    if (templateVars.includes('bối_cảnh') && isDefaultOrEmpty('bối_cảnh')) {
      return {
        values: { ...userValues, 'bối_cảnh': trimmedBrief },
        appliedToKey: 'bối_cảnh',
        fallbackBrief: '',
      };
    }
    return { values: userValues, appliedToKey: null, fallbackBrief: trimmedBrief };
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
        fallbackBrief: '',
      };
    }
  }

  return { values: userValues, appliedToKey: null, fallbackBrief: trimmedBrief };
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
  const cloned: WorkflowTemplate = JSON.parse(JSON.stringify(template));
  const unlockedUserValues: VideoTemplateValues = {};
  for (const [k, v] of Object.entries(userValues) as Array<[VideoTemplateVarKey, string | undefined]>) {
    if (lockedSlots?.[k]) {
      const defVal = template.defaultValues?.[k];
      if (defVal !== undefined) unlockedUserValues[k] = defVal;
    } else if (v !== undefined) {
      unlockedUserValues[k] = v;
    }
  }
  const briefApplication = applyQuickBriefToValues(template, unlockedUserValues, quickBrief, lockedSlots);
  const resolvedUserValues: VideoTemplateValues = { ...briefApplication.values };
  if (briefApplication.appliedToKey && lockedSlots?.[briefApplication.appliedToKey]) {
    const defVal = template.defaultValues?.[briefApplication.appliedToKey];
    if (defVal !== undefined) resolvedUserValues[briefApplication.appliedToKey] = defVal;
    else delete resolvedUserValues[briefApplication.appliedToKey];
  }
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
    try {
      const arr = JSON.parse(n.data.config.clipDurationsSeconds);
      const expectedClips = Number.parseInt(n.data.config.expectedClipCount ?? '', 10);
      return (
        Array.isArray(arr) &&
        arr.length > 0 &&
        (!Number.isFinite(expectedClips) || expectedClips <= 0 || arr.length === expectedClips) &&
        arr.every((item) => {
          const sec =
            typeof item === 'number'
              ? item
              : typeof item === 'string' && item.trim() !== ''
                ? Number(item)
                : Number.NaN;
          return Number.isFinite(sec) && sec >= 0.5 && sec <= maxClipDuration;
        })
      );
    } catch {
      return false;
    }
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
        try {
          const arr = JSON.parse(finalConfig.clipDurationsSeconds);
          const expectedClips = Number.parseInt(finalConfig.expectedClipCount ?? '', 10);
          const validArray =
            Array.isArray(arr) &&
            arr.length > 0 &&
            (!Number.isFinite(expectedClips) || expectedClips <= 0 || arr.length === expectedClips) &&
            arr.every((item) => {
              const sec =
                typeof item === 'number'
                  ? item
                  : typeof item === 'string' && item.trim() !== ''
                    ? Number(item)
                    : Number.NaN;
              return Number.isFinite(sec) && sec >= 0.5 && sec <= maxResolvedPerClip;
            });
          const sum = validArray ? arr.reduce((acc: number, item: unknown) => acc + Number(item), 0) : Number.NaN;
          if (!validArray || Math.abs(sum - expectedTotal) > 0.01) {
            delete finalConfig.clipDurationsSeconds;
          }
        } catch {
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
): string {
  const sanitizedUserValues: VideoTemplateValues = {};
  for (const [k, v] of Object.entries(userValues) as Array<[VideoTemplateVarKey, string | undefined]>) {
    if (lockedSlots?.[k]) {
      const defVal = template.defaultValues?.[k];
      if (defVal !== undefined) sanitizedUserValues[k] = defVal;
    } else if (v !== undefined) {
      sanitizedUserValues[k] = v;
    }
  }
  const effective = mergeTemplateValues(template.defaultValues, sanitizedUserValues);
  const trimmedBrief = userBrief.trim();
  const lockedKeys = Object.entries(lockedSlots ?? {})
    .filter(([, isLocked]) => Boolean(isLocked))
    .map(([k]) => k);
  const lockedNote = lockedKeys.length
    ? `\nThành phần người dùng ĐÃ KHÓA (giữ nguyên theo mẫu gốc): ${lockedKeys.join(', ')}.`
    : '';
  const extendedLines = GOOGLE_FLOW_EXTENDED_SLOTS
    .filter((def) => !lockedSlots?.[def.key] && Boolean(extendedValues?.[def.key]?.trim()))
    .map((def) => `- ${def.label}: ${extendedValues![def.key]!.trim()}`);
  const extendedBlock = extendedLines.length
    ? `\nThành phần Google Flow tùy chỉnh thêm:\n${extendedLines.join('\n')}`
    : '';
  const explicitLines = VIDEO_TEMPLATE_VARIABLES.map((def) => {
    const val = effective[def.key]?.trim();
    return val ? `- ${def.token} (${def.meaning}): ${val}` : null;
  }).filter((line): line is string => line !== null);

  if (template.templateKind === 'character') {
    const briefBlock = trimmedBrief
      ? `Mô tả nhân vật cần tạo:\n"${trimmedBrief}"\n`
      : 'Chưa nhập mô tả mới — dùng thông số mẫu hoặc đề xuất nhân vật mẫu nổi bật.\n';
    const sampleBlock = template.sampleCharacterOutput
      ? `Đầu ra nhân vật mẫu tham chiếu: ${template.sampleCharacterOutput.characterName} (${template.sampleCharacterOutput.outputFormat}) — ${template.sampleCharacterOutput.visualAppearance}.\n`
      : '';
    const blueprintPart = template.blueprintSections?.length
      ? `Cấu trúc Character Sheet:\n${template.blueprintSections.map((s) => `- ${s.title}: ${s.detail}`).join('\n')}`
      : '';
    const varsSection = explicitLines.length
      ? `Thông số nhân vật & biến đã chọn:\n${explicitLines.join('\n')}`
      : '';

    return [
      `Hãy gọi inspect_workflow_template("${template.id}") và apply_workflow_template("${template.id}") để giữ đúng cấu trúc mẫu "${template.title}" [templateId: ${template.id}], tự suy luận đầy đủ chi tiết (không hỏi lại form rườm rà) rồi cập nhật prompt/config lên Canvas:`,
      briefBlock + sampleBlock,
      [varsSection, blueprintPart].filter(Boolean).join('\n\n') + extendedBlock + lockedNote,
      'Hãy khóa ngoại hình, bảng màu, trang phục và khuôn mặt nhất quán xuyên suốt các node.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (template.templateKind === 'video') {
    const briefBlock = trimmedBrief
      ? `Ý tưởng ngắn của tôi:\n"${trimmedBrief}"\n\n`
      : '';
    const manualOverrides = VIDEO_TEMPLATE_VARIABLES.filter((def) =>
      Boolean(
        !lockedSlots?.[def.key] &&
          Object.prototype.hasOwnProperty.call(sanitizedUserValues, def.key) &&
          sanitizedUserValues[def.key]?.trim(),
      ),
    ).map((def) => `- ${def.token}: ${sanitizedUserValues[def.key]!.trim()}`);
    const blueprintVars = VIDEO_TEMPLATE_VARIABLES.map((v) => v.token).join(', ');
    const overrideBlock = manualOverrides.length
      ? `Thông số tôi đã cố định:\n${manualOverrides.join('\n')}\n\n`
      : '';
    const durationLimitNote = `Ràng buộc Video mẫu chuẩn Google Flow: sinh 1 clip đơn trong thời lượng chuẩn (tối đa ${STANDARD_FLOW_MAX_DURATION_SECONDS}s, khuyên dùng 5s–10s), KHÔNG thêm node extend hay nối ghép nhiều hồi.`;

    return [
      `Hãy gọi inspect_workflow_template("${template.id}") và apply_workflow_template("${template.id}") để giữ đúng khung mẫu "${template.title}" [templateId: ${template.id}], tự suy luận và điền hoàn chỉnh các biến phù hợp (${blueprintVars}) từ ý tưởng dưới đây rồi áp dụng lên Canvas:`,
      durationLimitNote,
      briefBlock +
        overrideBlock +
        `Giá trị tham chiếu hiện tại:\n${explicitLines.join('\n') || '- Dùng cấu hình mặc định của mẫu.'}` +
        extendedBlock +
        lockedNote,
    ].join('\n\n');
  }

  const hasVideoNodes = template.nodes.some((n) => VIDEO_GEN_KINDS.has(n.data.kind) || n.data.kind === 'extend');
  const briefPart = trimmedBrief ? `Yêu cầu bổ sung: "${trimmedBrief}"\n\n` : '';
  const formulaSummary = hasVideoNodes
    ? ` (Công thức thời lượng: ${formatDynamicWorkflowFormula(template, effective['thời_lượng'])})`
    : '';
  const leadVerb = hasVideoNodes ? 'Dựng quy trình phim ngắn hoàn chỉnh' : 'Dựng quy trình xử lý/tạo media';
  const header = `${leadVerb} dựa trên mẫu “${template.title}” [templateId: ${template.id}]${formulaSummary} với các tham số tùy chỉnh sau (hãy gọi inspect_workflow_template("${template.id}") và apply_workflow_template("${template.id}") để giữ đúng khung Google Flow của mẫu và chỉ thay các thành phần được yêu cầu):`;
  const varsBlock = explicitLines.length ? explicitLines.join('\n') : '- Dùng cấu hình mặc định của mẫu.';
  const outline = template.promptTemplate
    ? `\n\nKhung kịch bản mẫu:\n${substituteTemplateString(template.promptTemplate, sanitizedUserValues, template.defaultValues)}`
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

export function extractEditableTemplateSlots(template: WorkflowTemplate): EditableTemplateAnalysis {
  const tokenVars = extractTemplateVariables(template);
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
      label: 'Tỷ lệ khung hình (Aspect Ratio)',
      group: 'format',
      changeMode: 'direct_config',
      currentValue: defaults['tỷ_lệ'] || aspectRatios[0] || '16:9',
      googleFlowHint: 'Google Flow video hỗ trợ chuẩn 16:9 và 9:16.',
    },
    ...(videoNodes.length > 0
      ? [{
          key: 'thời_lượng',
          label: 'Thời lượng clip / tổng phim',
          group: 'format',
          changeMode: 'direct_config' as const,
          currentValue: defaults['thời_lượng'] || durations[0] || '8s',
          googleFlowHint: 'Mỗi clip Veo 3 chuẩn 5s–8s (khuyên dùng 8s); phim dài dùng Stitch hoặc Extend.',
        }]
      : []),
    ...(models.length > 0
      ? [{
          key: 'model',
          label: 'Model tạo ảnh / video Google Flow',
          group: 'format',
          changeMode: 'direct_config' as const,
          currentValue: models.join(', '),
          googleFlowHint: 'Tự đồng bộ theo gói tài khoản Google Flow hiện tại.',
        }]
      : []),
    ...(stitchNode
      ? [{
          key: 'chuyển_cảnh',
          label: 'Kiểu chuyển cảnh (Stitch Transition)',
          group: 'format',
          changeMode: 'direct_config' as const,
          currentValue: stitchNode.data.config?.transition || 'cut',
          googleFlowHint: 'cut hoặc crossfade mượt tại node videoConcat.',
        }]
      : []),
  ];

  const contentSlots: EditableTemplateSlot[] = [];
  for (const def of VIDEO_TEMPLATE_VARIABLES) {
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

  for (const ext of GOOGLE_FLOW_EXTENDED_SLOTS) {
    contentSlots.push({
      key: ext.key,
      label: ext.label,
      group: ext.group,
      changeMode: 'ai_remix',
      googleFlowHint: ext.googleFlowRule,
    });
  }

  const googleFlowCompatibilityNotes = [
    'Mỗi clip Google Flow (Veo 3) chỉ nên có 1 hành động chính và tối đa 1 chuyển động camera mượt.',
    'Ảnh tham chiếu (Reference / Keyframe) phải sạch, không chữ, không nhãn, không watermark.',
    'Ưu tiên âm thanh hiện trường (Diegetic SFX) và giọng thoại nhất quán của Veo Native Audio; không yêu cầu nhạc nền BGM trong từng clip đơn để tránh đứt nhạc khi Stitch.',
    ...(tokenVars.length === 0
      ? ['Mẫu này chưa gắn biến {token} cứng — nên dùng AI Director remix để thay đổi đồng bộ các thành phần mà không bị xung đột với prompt gốc.']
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
      formula: formatDynamicWorkflowFormula(template, defaults['thời_lượng']),
    },
    directConfigSlots,
    contentSlots,
    googleFlowCompatibilityNotes,
  };
}
