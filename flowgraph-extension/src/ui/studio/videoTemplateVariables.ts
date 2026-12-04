import { deriveRegistryConfig } from './flowModelRegistry';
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

export type VideoTemplateValues = Partial<Record<VideoTemplateVarKey, string>>;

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
    .replace(/[ \t]*,[ \t]*(?:,[ \t]*)+/g, ', ')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/([(:])[ \t]*,[ \t]*/g, '$1 ')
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
const ASPECT_KINDS = new Set(['t2i', 't2v', 'i2v', 'interpolation', 'reference']);
const VIDEO_GEN_KINDS = new Set(['t2v', 'i2v', 'interpolation', 'reference']);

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
    const extendTotal = extendCount * 8;
    const baseSec = Math.max(3, Math.min(STANDARD_FLOW_MAX_DURATION_SECONDS, totalSec - extendTotal));
    const actualTotal = baseSec + extendTotal;
    return `1 gốc ${baseSec}s + ${extendCount} extend × 8s = ${actualTotal}s`;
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

function buildInlineOverrideBrief(effective: VideoTemplateValues): string {
  const parts: string[] = [];
  for (const def of VIDEO_TEMPLATE_VARIABLES) {
    if (def.key === 'tỷ_lệ' || def.key === 'thời_lượng') continue;
    const val = effective[def.key]?.trim();
    if (val) parts.push(`${def.label}: ${val}`);
  }
  return parts.length ? `\n[Biến mẫu] ${parts.join(' | ')}` : '';
}

function buildWorkflowOverrideBlock(
  template: WorkflowTemplate,
  resolvedUserValues: VideoTemplateValues,
  defaults?: VideoTemplateValues,
): string {
  const promptTextPool = [
    template.promptTemplate ?? '',
    ...template.nodes
      .filter((n) => n.data.kind === 'prompt')
      .map((n) => String(n.data.config?.prompt ?? '')),
  ].join('\n');
  const tokenKeysInPrompts = new Set(extractVariablesFromText(promptTextPool));
  const parts: string[] = [];
  for (const def of VIDEO_TEMPLATE_VARIABLES) {
    if (def.key === 'tỷ_lệ' || def.key === 'thời_lượng') continue;
    if (tokenKeysInPrompts.has(def.key)) continue;
    if (!Object.prototype.hasOwnProperty.call(resolvedUserValues, def.key)) continue;
    const nextVal = (resolvedUserValues[def.key] ?? '').trim();
    const defVal = (defaults?.[def.key] ?? '').trim();
    if (nextVal && nextVal !== defVal) {
      parts.push(`${def.label}: ${nextVal}`);
    }
  }
  return parts.length ? `\n[Tùy chỉnh quy trình] ${parts.join(' | ')}` : '';
}

export function resolveTemplateWithVariables(
  template: WorkflowTemplate,
  userValues: VideoTemplateValues = {},
  quickBrief = '',
): WorkflowTemplate {
  const cloned: WorkflowTemplate = JSON.parse(JSON.stringify(template));
  const briefApplication = applyQuickBriefToValues(template, userValues, quickBrief);
  const resolvedUserValues = briefApplication.values;
  const fallbackBriefSuffix = briefApplication.fallbackBrief
    ? `\n[Mô tả ngắn] ${briefApplication.fallbackBrief}`
    : '';
  const templateVars = extractTemplateVariables(template);
  const hasExplicitUserValues = Object.values(resolvedUserValues).some(
    (v) => typeof v === 'string' && v.trim().length > 0,
  );

  const finalizeSampleCharacter = (target: WorkflowTemplate): WorkflowTemplate => {
    if (target.templateKind !== 'character') return target;
    const ensured = ensureSampleCharacterOutput(target, target.preview);
    if (!ensured) return target;
    const substitutedSample = {
      ...ensured,
      characterName: substituteTemplateString(ensured.characterName, resolvedUserValues, template.defaultValues),
      roleSummary: substituteTemplateString(ensured.roleSummary, resolvedUserValues, template.defaultValues),
      visualAppearance: substituteTemplateString(ensured.visualAppearance, resolvedUserValues, template.defaultValues),
    };
    return {
      ...target,
      sampleCharacterOutput: substitutedSample,
      nodes: attachSampleCharacterOutputToNodes(target.nodes, substitutedSample),
    };
  };

  if (templateVars.length === 0 && !hasExplicitUserValues && !fallbackBriefSuffix) {
    return finalizeSampleCharacter(cloned);
  }

  const effective = mergeTemplateValues(template.defaultValues, resolvedUserValues);
  const defaults = template.defaultValues;
  const workflowOverrideSuffix = buildWorkflowOverrideBlock(template, resolvedUserValues, defaults);

  if (typeof cloned.promptTemplate === 'string') {
    const substituted = substituteTemplateString(cloned.promptTemplate, resolvedUserValues, defaults);
    cloned.promptTemplate = `${substituted}${workflowOverrideSuffix}${fallbackBriefSuffix}`.trim();
  }
  if (typeof cloned.title === 'string' && cloned.title.includes('{')) {
    cloned.title = substituteTemplateString(cloned.title, resolvedUserValues, defaults) || template.title;
  }
  if (typeof cloned.description === 'string' && cloned.description.includes('{')) {
    cloned.description = substituteTemplateString(cloned.description, resolvedUserValues, defaults);
  }

  const targetAspect = parseAspectRatioOverride(effective['tỷ_lệ']);
  const totalSec = parseDurationSecondsOverride(effective['thời_lượng']);
  const videoNodeCount = cloned.nodes.filter((n) => VIDEO_GEN_KINDS.has(n.data.kind)).length;
  const extendNodeCount = cloned.nodes.filter((n) => n.data.kind === 'extend').length;
  const maxClipDuration = STANDARD_FLOW_MAX_DURATION_SECONDS;

  let perClipSec: number | undefined;
  if (totalSec && videoNodeCount > 0) {
    if (extendNodeCount > 0) {
      const remainingForBase = totalSec - extendNodeCount * 8;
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
  const hasSmartClipDurations = cloned.nodes.some(
    (n) => n.data.kind === 'videoConcat' && Boolean(n.data.config?.clipDurationsSeconds),
  );
  const templateBindsAspect = Boolean(targetAspect && (templateVars.includes('tỷ_lệ') || template.defaultValues?.['tỷ_lệ']));
  const templateBindsDuration = Boolean(
    perClipSec &&
      !hasSmartClipDurations &&
      (templateVars.includes('thời_lượng') || template.defaultValues?.['thời_lượng']),
  );

  const shouldApplyAspect = Boolean(targetAspect && (userProvidedAspect || templateBindsAspect));
  const shouldApplyDuration = Boolean(perClipSec && (userProvidedDuration || templateBindsDuration));
  const legacyPromptSuffix =
    templateVars.length === 0 && hasExplicitUserValues ? buildInlineOverrideBrief(effective) : '';

  cloned.nodes = cloned.nodes.map((node) => {
    const kind = node.data.kind;
    const rawConfig = { ...(node.data.config || {}) };
    const nextConfig: Record<string, string> = {};

    for (const [k, v] of Object.entries(rawConfig)) {
      nextConfig[k] = typeof v === 'string' ? substituteTemplateString(v, resolvedUserValues, defaults) : v;
    }

    if (kind === 'prompt' && typeof nextConfig.prompt === 'string') {
      const combinedSuffix = `${legacyPromptSuffix || workflowOverrideSuffix}${fallbackBriefSuffix}`;
      if (combinedSuffix) {
        nextConfig.prompt = `${nextConfig.prompt}${combinedSuffix}`.trim();
      }
    }

    let touchedMediaConfig = false;
    const preserveSheetAspect = node.id.endsWith('-sheet-img');
    if (shouldApplyAspect && targetAspect && ASPECT_KINDS.has(kind) && !preserveSheetAspect) {
      nextConfig.aspectRatio = targetAspect;
      touchedMediaConfig = true;
    }
    if (shouldApplyDuration && perClipSec && VIDEO_GEN_KINDS.has(kind)) {
      nextConfig.duration = `${perClipSec} seconds`;
      touchedMediaConfig = true;
    }

    const finalConfig =
      touchedMediaConfig && MEDIA_GEN_KINDS.has(kind)
        ? (() => {
            delete nextConfig.usageKey;
            return deriveRegistryConfig(kind, nextConfig);
          })()
        : nextConfig;

    if (kind === 'videoConcat' && shouldApplyDuration && perClipSec && videoNodeCount > 0) {
      const expectedTotal = perClipSec * videoNodeCount;
      finalConfig.expectedDurationSeconds = String(expectedTotal);
      if (finalConfig.clipDurationsSeconds) {
        try {
          const arr = JSON.parse(finalConfig.clipDurationsSeconds);
          if (Array.isArray(arr)) {
            const sum = arr.reduce((acc, item) => acc + Number(item || 0), 0);
            const exceedsSource = arr.some((item) => Number(item || 0) > perClipSec);
            if (Math.abs(sum - expectedTotal) > 0.01 || exceedsSource) {
              delete finalConfig.clipDurationsSeconds;
            }
          }
        } catch {
          delete finalConfig.clipDurationsSeconds;
        }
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

  if (cloned.durationFormula && shouldApplyDuration) {
    cloned.durationFormula = {
      ...cloned.durationFormula,
      ...(perClipSec ? { secondsPerShot: perClipSec } : {}),
      ...(totalSec ? { totalSeconds: totalSec } : {}),
      formulaLabel: formatDynamicWorkflowFormula(cloned, effective['thời_lượng']),
    };
  }

  return finalizeSampleCharacter(cloned);
}

export function buildDirectorPromptFromTemplate(
  template: WorkflowTemplate,
  userValues: VideoTemplateValues = {},
  userBrief = '',
): string {
  const effective = mergeTemplateValues(template.defaultValues, userValues);
  const trimmedBrief = userBrief.trim();
  const explicitLines = VIDEO_TEMPLATE_VARIABLES.map((def) => {
    const val = effective[def.key]?.trim();
    return val ? `- ${def.token} (${def.meaning}): ${val}` : null;
  }).filter((line): line is string => line !== null);

  if (template.templateKind === 'character') {
    const sections = (template.blueprintSections ?? CHARACTER_SHEET_BLUEPRINT_SECTIONS)
      .map((s) => `- ${s.title}: ${s.detail}`)
      .join('\n');
    const briefBlock = trimmedBrief
      ? `Mô tả nhân vật cần tạo:\n"${trimmedBrief}"\n`
      : 'Chưa nhập mô tả mới — dùng thông số mẫu hoặc đề xuất nhân vật mẫu nổi bật.\n';
    const sampleBlock = template.sampleCharacterOutput
      ? `Đầu ra nhân vật mẫu tham chiếu: ${template.sampleCharacterOutput.characterName} (${template.sampleCharacterOutput.outputFormat}) — ${template.sampleCharacterOutput.visualAppearance}.\n`
      : '';
    const overrideLines = [
      userValues['phong_cách_hình_ảnh']?.trim()
        ? `- Phong cách hình ảnh: ${userValues['phong_cách_hình_ảnh'].trim()}`
        : null,
      userValues['tỷ_lệ']?.trim() ? `- Tỷ lệ: ${userValues['tỷ_lệ'].trim()}` : null,
      userValues['thời_lượng']?.trim() ? `- Thời lượng video kèm theo: ${userValues['thời_lượng'].trim()}` : null,
    ].filter(Boolean);
    const extraOverrides = overrideLines.length
      ? `Tùy chọn nhanh đã chọn:\n${overrideLines.join('\n')}\n\n`
      : '';

    return [
      `Hãy áp dụng mẫu "${template.title}" và tự suy luận đầy đủ chi tiết (không hỏi lại form rườm rà) để dựng workflow trên Canvas:`,
      briefBlock + sampleBlock,
      extraOverrides + `Cấu trúc 6 khu vực bắt buộc của Character Sheet:\n${sections}`,
      'Hãy khóa ngoại hình, bảng màu, trang phục và khuôn mặt nhất quán xuyên suốt các ô.',
    ].join('\n');
  }

  if (template.templateKind === 'video') {
    const briefBlock = trimmedBrief
      ? `Ý tưởng ngắn của tôi:\n"${trimmedBrief}"\n\n`
      : '';
    const manualOverrides = VIDEO_TEMPLATE_VARIABLES.filter((def) =>
      Boolean(Object.prototype.hasOwnProperty.call(userValues, def.key) && userValues[def.key]?.trim()),
    ).map((def) => `- ${def.token}: ${userValues[def.key]!.trim()}`);
    const blueprintVars = VIDEO_TEMPLATE_VARIABLES.map((v) => v.token).join(', ');
    const overrideBlock = manualOverrides.length
      ? `Thông số tôi đã cố định:\n${manualOverrides.join('\n')}\n\n`
      : '';
    const durationLimitNote = `Ràng buộc Video mẫu chuẩn Google Flow: sinh 1 clip đơn trong thời lượng chuẩn (tối đa ${STANDARD_FLOW_MAX_DURATION_SECONDS}s, khuyên dùng 5s–10s), KHÔNG thêm node extend hay nối ghép nhiều hồi.`;

    return [
      `Hãy dùng mẫu "${template.title}", tự suy luận và điền hoàn chỉnh toàn bộ 17 biến (${blueprintVars}) từ ý tưởng ngắn dưới đây rồi dựng workflow lên Canvas (không bắt người dùng tự điền form):`,
      durationLimitNote,
      briefBlock + overrideBlock + `Giá trị tham chiếu hiện tại:\n${explicitLines.join('\n') || '- Dùng cấu hình mặc định của mẫu.'}`,
    ].join('\n\n');
  }

  const briefPart = trimmedBrief ? `Yêu cầu bổ sung: "${trimmedBrief}"\n\n` : '';
  const formulaSummary = formatDynamicWorkflowFormula(template, effective['thời_lượng']);
  const header = `Dựng quy trình phim ngắn hoàn chỉnh dựa trên mẫu “${template.title}” (Công thức thời lượng: ${formulaSummary}) với các tham số tùy chỉnh sau:`;
  const varsBlock = explicitLines.length ? explicitLines.join('\n') : '- Dùng cấu hình mặc định của mẫu.';
  const outline = template.promptTemplate
    ? `\n\nKhung kịch bản mẫu:\n${substituteTemplateString(template.promptTemplate, userValues, template.defaultValues)}`
    : '';

  return `${briefPart}${header}\n${varsBlock}${outline}`;
}
