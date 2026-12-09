/**
 * Documented Google Flow capability snapshot from the FlowGraph AI Video
 * Production Handbook v1.0.0 (Flow Help checked on 2026-12-09).
 *
 * Documentation-level evidence only (DOCUMENTED_NOT_OBSERVED). Precedence:
 * capability observed in the account UI/runtime > Flow Help snapshot > the
 * bundled FlowGraph registry snapshot (normalized_registry.json, 2026-08-27,
 * plus overlays). This snapshot may only restrict or flag; it never adds a
 * provider model, mode, duration, price or entitlement.
 */
import { flowModelVariants, modeForNode, type FlowModelVariant } from '../../ui/studio/flowModelRegistry';

export const FLOW_HANDBOOK_VERSION = '1.0.0';
export const FLOW_SNAPSHOT_VERIFIED_ON = '2026-12-09';

export type CapabilityRecordStatus = 'DOCUMENTED_NOT_OBSERVED' | 'OBSERVED' | 'UNKNOWN';
export type ModeSupport = 'supported' | 'unsupported' | 'unknown';

export interface DocumentedVideoMode {
  mode: 't2v' | 'i2v' | 'interpolation' | 'r2v' | 'edit' | 'extend' | 'upsample';
  support: ModeSupport;
  /** Durations documented for every user; empty when not duration-based. */
  documentedDurationsSeconds: number[];
  /** Extra durations that require an eligible paid plan (Plus/Pro/Ultra). */
  planGatedDurationsSeconds?: number[];
  note?: string;
}

export interface DocumentedVideoModel {
  label: string;
  status: CapabilityRecordStatus;
  resolutions: string[];
  aspectRatios: Array<'16:9' | '9:16'>;
  modes: DocumentedVideoMode[];
  sources: string[];
}

export interface DocumentedImageModel {
  label: string;
  status: CapabilityRecordStatus;
  role: string;
  note: string;
  sources: string[];
}

export interface RetiredModel {
  label: string;
  retiredOn: string;
  guidance: string;
  source: string;
}

export interface ScheduledRetirement {
  label: string;
  retireOn: string;
  source: string;
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const FLOW_SOURCES = {
  S01: 'https://support.google.com/flow/answer/16352836?hl=en',
  S02: 'https://support.google.com/flow/answer/16352836?hl=vi',
  S03: 'https://support.google.com/flow/answer/16353334',
  S04: 'https://support.google.com/flow/answer/16935718',
  S05: 'https://support.google.com/flow/answer/16526234?hl=en',
  S06: 'https://support.google.com/flow/answer/16729550?hl=en',
  S07: 'https://support.google.com/flow/answer/16353544?hl=en',
  S08: 'https://support.google.com/flow/answer/16353333?hl=en',
  S09: 'https://blog.google/innovation-and-ai/technology/developers-tools/introducing-gemini-omni-1-2-flash/',
} as const;

const RETIRED_GUIDANCE = 'Propose a current model from the account UI; do not resubmit automatically.';

export const RETIRED_FLOW_MODELS: readonly RetiredModel[] = [
  { label: 'Veo 3.1 - Fast', retiredOn: '2026-12-05', guidance: RETIRED_GUIDANCE, source: FLOW_SOURCES.S02 },
  { label: 'Veo 3.1 - Quality', retiredOn: '2026-12-05', guidance: RETIRED_GUIDANCE, source: FLOW_SOURCES.S02 },
  { label: 'Omni Flash 1.1', retiredOn: '2026-12-05', guidance: RETIRED_GUIDANCE, source: FLOW_SOURCES.S02 },
];

export const SCHEDULED_FLOW_RETIREMENTS: readonly ScheduledRetirement[] = [
  { label: 'Nano Banana Pro', retireOn: '2026-12-22', source: FLOW_SOURCES.S01 },
];

const omniTiered = { documentedDurationsSeconds: range(3, 10), planGatedDurationsSeconds: range(11, 15) };

export const DOCUMENTED_VIDEO_MODELS: readonly DocumentedVideoModel[] = [
  {
    label: 'Omni 1.2 Flash',
    status: 'DOCUMENTED_NOT_OBSERVED',
    resolutions: ['360p', '720p'],
    aspectRatios: ['16:9', '9:16'],
    modes: [
      { mode: 't2v', support: 'supported', ...omniTiered },
      { mode: 'i2v', support: 'supported', ...omniTiered, note: 'Frames (first frame), web.' },
      { mode: 'interpolation', support: 'supported', ...omniTiered, note: 'Frames (first + last), web.' },
      { mode: 'r2v', support: 'supported', ...omniTiered, note: 'Ingredients/References.' },
      { mode: 'edit', support: 'supported', ...omniTiered, note: 'V2V edit depends on region and input; some edit modes do not apply to extended clips.' },
      { mode: 'extend', support: 'supported', documentedDurationsSeconds: [], planGatedDurationsSeconds: range(3, 10), note: 'Omni Extend adds +3..10s; Plus/Pro/Ultra on web only; up to 3 reference images. Repeated Extend increases drift.' },
      { mode: 'upsample', support: 'supported', documentedDurationsSeconds: [], note: 'Upscale Omni 360p videos up to 1080p (Plus/Pro/Ultra); 4K with Ultra. Check the asset type.' },
    ],
    sources: [FLOW_SOURCES.S01, FLOW_SOURCES.S03, FLOW_SOURCES.S04, FLOW_SOURCES.S05, FLOW_SOURCES.S09],
  },
  {
    label: 'Veo 3.1 - Lite',
    status: 'DOCUMENTED_NOT_OBSERVED',
    resolutions: ['720p'],
    aspectRatios: ['16:9', '9:16'],
    modes: [
      { mode: 't2v', support: 'supported', documentedDurationsSeconds: [4, 6, 8] },
      { mode: 'i2v', support: 'supported', documentedDurationsSeconds: [4, 6, 8], note: 'First frame.' },
      { mode: 'interpolation', support: 'supported', documentedDurationsSeconds: [4, 6, 8], note: 'First + last frame.' },
      { mode: 'r2v', support: 'supported', documentedDurationsSeconds: [8], note: 'Ingredients only at 8s.' },
      { mode: 'edit', support: 'unsupported', documentedDurationsSeconds: [], note: 'Flow Help lists Video to Video editing as unsupported.' },
      { mode: 'extend', support: 'unsupported', documentedDurationsSeconds: [], note: 'Flow Help lists Extend videos as unsupported.' },
      { mode: 'upsample', support: 'unknown', documentedDurationsSeconds: [], note: 'Not documented; do not infer Omni upscale support for Veo Lite.' },
    ],
    sources: [FLOW_SOURCES.S01, FLOW_SOURCES.S03, FLOW_SOURCES.S05],
  },
];

export const DOCUMENTED_IMAGE_MODELS: readonly DocumentedImageModel[] = [
  { label: 'Nano Banana 3', status: 'DOCUMENTED_NOT_OBSERVED', role: 'Hero image, character sheet, detail-critical frames', note: '1K/2K native; up to 14 image references; 2K native depends on plan; daily 1K quota 20/150/600 (free/Plus-Pro/Ultra), 2K native none/75/300. Image upscale 2K/4K/8K has separate conditions; 8K only from a native 2K Nano Banana 3 image on Ultra.', sources: [FLOW_SOURCES.S06] },
  { label: 'Nano Banana 2.1', status: 'DOCUMENTED_NOT_OBSERVED', role: 'Standard production images', note: 'Shares one daily image pool with Nano Banana 2 Lite.', sources: [FLOW_SOURCES.S01, FLOW_SOURCES.S06] },
  { label: 'Nano Banana 2 Lite', status: 'DOCUMENTED_NOT_OBSERVED', role: 'Drafts and fast variants', note: 'Shares one daily image pool with Nano Banana 2.1.', sources: [FLOW_SOURCES.S01, FLOW_SOURCES.S06] },
  { label: 'Nano Banana Pro', status: 'DOCUMENTED_NOT_OBSERVED', role: 'Legacy asset compatibility while still active', note: 'Ultra only; retires on 2026-12-22. Plan a migration with output image QC.', sources: [FLOW_SOURCES.S01, FLOW_SOURCES.S06] },
];

function normalizeLabel(label: string): string {
  return String(label ?? '')
    .replace(/[🍌]/gu, '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Returns the retired-model record when `label` names a model retired before the snapshot date. */
export function findRetiredFlowModel(label: string): RetiredModel | undefined {
  const n = normalizeLabel(label).replace(/^gemini\s+/, '');
  if (!n) return undefined;
  if (/^veo\s*3\.1\s*-?\s*fast\b/.test(n)) return RETIRED_FLOW_MODELS[0];
  if (/^veo\s*3\.1\s*-?\s*quality\b/.test(n)) return RETIRED_FLOW_MODELS[1];
  if (/^omni\s*(?:flash\s*)?1\.1\b/.test(n)) return RETIRED_FLOW_MODELS[2];
  return RETIRED_FLOW_MODELS.find((m) => normalizeLabel(m.label) === n);
}

/** True for a model label retired before the snapshot date (new jobs must not use it). */
export function isRetiredFlowModel(label: string): boolean {
  return Boolean(findRetiredFlowModel(label));
}

let cachedRetiredUsageKeys: Map<string, RetiredModel> | undefined;

function retiredUsageKeyMap(): Map<string, RetiredModel> {
  if (!cachedRetiredUsageKeys) {
    cachedRetiredUsageKeys = new Map();
    for (const v of flowModelVariants) {
      const retired = v.rawFamilyName ? findRetiredFlowModel(v.rawFamilyName) : undefined;
      if (retired) cachedRetiredUsageKeys.set(v.usageKey.toLowerCase(), retired);
    }
  }
  return cachedRetiredUsageKeys;
}

/** Returns the retired-model record for a retired bundled registry usageKey (e.g. Fast/Quality keys). */
export function findRetiredFlowModelByUsageKey(usageKey: string): RetiredModel | undefined {
  const key = String(usageKey ?? '').trim().toLowerCase();
  if (!key) return undefined;
  const fromRegistry = retiredUsageKeyMap().get(key);
  if (fromRegistry) return fromRegistry;
  if (/^veo_3_1_.*_fast(?:_|$)/.test(key)) return RETIRED_FLOW_MODELS[0];
  if (/^veo_3_1_.*_quality(?:_|$)/.test(key)) return RETIRED_FLOW_MODELS[1];
  if (/^omni_(?:flash_)?1_1(?:_|$)/.test(key)) return RETIRED_FLOW_MODELS[2];
  return undefined;
}

export function isRetiredFlowUsageKey(usageKey: string): boolean {
  return Boolean(findRetiredFlowModelByUsageKey(usageKey));
}

const LOWER_PRIORITY_RE = /low(?:er)?[-\s]?priority/;

// ---------------------------------------------------------------------------
// Documented credit estimates (Flow Help S05). Planning estimates only.
// ---------------------------------------------------------------------------

export type CreditOperation = 'generate' | 'edit' | 'extend' | 'upscale';
export type FlowPlan = 'free' | 'plus' | 'pro' | 'ultra' | 'ultra-20x';

export interface DocumentedCreditInput {
  model: string;
  operation: CreditOperation;
  /** Whole generated / edited / added / upscaled seconds. */
  seconds: number;
  /** '360p' | '720p' for generate/edit/extend; '720p' | '1080p' | '4K' for upscale. */
  resolution?: string;
  /** 1..8 outputs. */
  outputs?: number;
  /** Required for Veo Lite pricing and for plan-gated Omni options. */
  plan?: FlowPlan;
  /** Veo Lite lower priority is 0 credits only for Ultra 20x or an eligible family plan manager. */
  lowerPriorityEligible?: boolean;
}

export interface DocumentedCreditEstimate {
  status: 'DOCUMENTED_ESTIMATE' | 'PLAN_REQUIRED' | 'UNKNOWN';
  credits: number | null;
  perOutput: number | null;
  /** Plan tier the option needs according to Flow Help, when gated. */
  requiresPlan?: 'plus' | 'ultra';
  formula: string;
  caveat: string;
  source: string;
}

const CREDIT_CAVEAT = 'Documentation estimate, not a UI quote. Add repairs, Extend, upscale, extra outputs and a contingency reserve. 0 credits does not mean unlimited requests.';
const MAX_OUTPUTS = 8;

function tiered(seconds: number, firstRate: number, overRate: number, cap = 10): number {
  return Math.min(seconds, cap) * firstRate + Math.max(0, seconds - cap) * overRate;
}

function result(status: DocumentedCreditEstimate['status'], formula: string, extra: Partial<DocumentedCreditEstimate> = {}): DocumentedCreditEstimate {
  return { status, credits: null, perOutput: null, formula, caveat: CREDIT_CAVEAT, source: FLOW_SOURCES.S05, ...extra };
}

function planAllows(plan: FlowPlan | undefined, needed: 'plus' | 'ultra'): boolean | undefined {
  if (!plan) return undefined;
  if (needed === 'ultra') return plan === 'ultra' || plan === 'ultra-20x';
  return plan !== 'free';
}

export function estimateDocumentedFlowCredits(input: DocumentedCreditInput): DocumentedCreditEstimate {
  const seconds = Number(input.seconds);
  if (!Number.isInteger(seconds) || seconds <= 0) return result('UNKNOWN', 'INVALID_SECONDS');
  const outputs = input.outputs === undefined ? 1 : Number(input.outputs);
  if (!Number.isInteger(outputs) || outputs < 1 || outputs > MAX_OUTPUTS) return result('UNKNOWN', 'INVALID_OUTPUTS_1_8');
  if (isRetiredFlowModel(input.model)) return result('UNKNOWN', 'RETIRED_MODEL');

  const model = normalizeLabel(input.model);
  const resolution = String(input.resolution ?? '').trim().toLowerCase();
  const op = input.operation;

  const priced = (perOutput: number, formula: string, needs?: 'plus' | 'ultra'): DocumentedCreditEstimate => {
    if (needs) {
      const allowed = planAllows(input.plan, needs);
      if (allowed === false) return result('UNKNOWN', `PLAN_NOT_ELIGIBLE_${needs.toUpperCase()}`, { requiresPlan: needs });
      if (allowed === undefined) {
        return result('PLAN_REQUIRED', formula, { requiresPlan: needs, perOutput, credits: perOutput * outputs });
      }
    }
    return result('DOCUMENTED_ESTIMATE', formula, { perOutput, credits: perOutput * outputs, ...(needs ? { requiresPlan: needs } : {}) });
  };

  if (/^omni\s*(?:1\.2\s*flash|flash\s*1\.2)\b/.test(model)) {
    if (op === 'generate' || op === 'edit') {
      if (seconds < 3 || seconds > 15) return result('UNKNOWN', 'OMNI_DURATION_3_15S');
      const needs = seconds > 10 ? 'plus' : undefined;
      if (resolution === '360p') return priced(tiered(seconds, 1, 2), '360p generate/edit: 1/s up to 10s, 2/s for 11-15s', needs);
      if (resolution === '720p') return priced(tiered(seconds, 3, 6), '720p generate/edit: 3/s up to 10s, 6/s for 11-15s', needs);
      return result('UNKNOWN', 'OMNI_RESOLUTION_REQUIRED');
    }
    if (op === 'extend') {
      if (seconds < 3 || seconds > 10) return result('UNKNOWN', 'OMNI_EXTEND_RANGE_3_10S');
      if (resolution === '360p') return priced(seconds, 'Extend 360p: 1/s on the added seconds (web)', 'plus');
      if (resolution === '720p') return priced(seconds * 3, 'Extend 720p: 3/s on the added seconds (web)', 'plus');
      return result('UNKNOWN', 'OMNI_RESOLUTION_REQUIRED');
    }
    if (op === 'upscale') {
      if (resolution === '720p' || resolution === '1080p') return priced(tiered(seconds, 0, 1), 'Upscale to 720/1080p: 0 for 1-10s, 1/s beyond 10s', 'plus');
      if (resolution === '4k') return priced(50 + Math.max(0, seconds - 10) * 5, 'Upscale 4K: 50 flat for 1-10s, 5/s beyond 10s', 'ultra');
      return result('UNKNOWN', 'OMNI_UPSCALE_RESOLUTION_REQUIRED');
    }
    return result('UNKNOWN', 'UNKNOWN_OPERATION');
  }

  if (/^veo\s*3\.1\s*-?\s*lite\b/.test(model)) {
    if (op !== 'generate') return result('UNKNOWN', 'VEO_LITE_OPERATION_UNSUPPORTED_OR_UNDOCUMENTED');
    if (![4, 6, 8].includes(seconds)) return result('UNKNOWN', 'VEO_LITE_DURATION_4_6_8S');
    if (LOWER_PRIORITY_RE.test(model)) {
      return input.lowerPriorityEligible
        ? priced(0, 'Veo Lite lower priority: 0 for Ultra 20x / eligible family plan manager')
        : result('UNKNOWN', 'VEO_LITE_LOWER_PRIORITY_ELIGIBILITY_UNKNOWN');
    }
    if (!input.plan) return result('UNKNOWN', 'VEO_LITE_PLAN_REQUIRED');
    const ultra = input.plan === 'ultra' || input.plan === 'ultra-20x';
    return priced(ultra ? 5 : 10, `Veo Lite 720p: ${ultra ? 5 : 10} per generation (${ultra ? 'Ultra' : 'non-Ultra'}), not per second`);
  }

  return result('UNKNOWN', 'MODEL_NOT_IN_DOCUMENTED_SNAPSHOT');
}

// ---------------------------------------------------------------------------
// Flow Help snapshot vs bundled FlowGraph registry reconciliation.
// ---------------------------------------------------------------------------

export type SnapshotDiffCode =
  | 'RETIRED_ALIAS_IN_REGISTRY'
  | 'UNVERSIONED_ALIAS_CANONICALIZED'
  | 'DOCUMENTED_UNSUPPORTED_BUT_REGISTRY_LISTED'
  | 'REGISTRY_DURATION_NOT_DOCUMENTED'
  | 'REGISTRY_NOT_DOCUMENTED'
  | 'DOCUMENTED_NOT_IN_REGISTRY';

export interface SnapshotDiff {
  code: SnapshotDiffCode;
  model: string;
  mode?: string;
  detail: string;
  action: string;
  /** Registry usage keys behind this diff (grouped, at most 6 listed). */
  usageKeys?: string[];
}

function documentedModelFor(familyName: string): DocumentedVideoModel | undefined {
  const n = normalizeLabel(familyName)
    .replace(/\s*\[low(?:er)?[-\s]?priority\]$/i, '')
    .replace(/\s+low(?:er)?[-\s]?priority$/i, '')
    .trim();
  return DOCUMENTED_VIDEO_MODELS.find((m) => normalizeLabel(m.label) === n);
}

export interface DocumentedCapabilityBlock {
  code: 'CAPABILITY_UNAVAILABLE';
  reason: 'RETIRED_MODEL' | 'UNSUPPORTED_MODE';
  model: string;
  mode: DocumentedVideoMode['mode'];
  message: string;
  source: string;
}

const VEO_3_1_RE = /^veo\s*3\.1\b/i;
const VEO_3_1_EXTEND_OR_EDIT_KEY_RE = /^veo_3_1_(?:extension|edit)_/i;

/**
 * Fail-closed preflight guard backed by the Flow Help snapshot.
 * Blocks retired video generation models/usageKeys and modes explicitly
 * documented as `unsupported` (Veo 3.1 - Lite Extend and Video-to-Video Edit)
 * for new jobs without silently rerouting to another model.
 */
export function checkDocumentedNodeCapability(node: {
  kind: string;
  config?: Record<string, unknown>;
}): DocumentedCapabilityBlock | null {
  const rawConfig = node.config ?? {};
  const modeHint = typeof rawConfig.mode === 'string' ? rawConfig.mode : undefined;
  const mode = modeForNode(node.kind, modeHint ? { mode: modeHint } : undefined);
  if (!mode || mode === 'image-gen' || mode === 'upsample') return null;

  const model = typeof rawConfig.model === 'string' ? rawConfig.model.trim() : '';
  const usageKey = typeof rawConfig.usageKey === 'string' ? rawConfig.usageKey.trim() : '';

  const retired = findRetiredFlowModel(model) ?? findRetiredFlowModelByUsageKey(usageKey);
  if (retired) {
    const replacement = /omni/i.test(retired.label)
      ? 'Omni 1.2 Flash'
      : 'Veo 3.1 - Lite hoặc Omni 1.2 Flash';
    return {
      code: 'CAPABILITY_UNAVAILABLE',
      reason: 'RETIRED_MODEL',
      model: retired.label,
      mode,
      message: `Mô hình "${retired.label}" đã ngừng hoạt động từ ${retired.retiredOn} (Flow Help, đối chiếu ${FLOW_SNAPSHOT_VERIFIED_ON}). FlowGraph không tự âm thầm đổi sang mô hình khác cho job mới — hãy chọn mô hình hiện hành (${replacement}) có trên UI tài khoản rồi chạy lại.`,
      source: retired.source,
    };
  }

  let doc = model ? documentedModelFor(model) : undefined;
  if (!doc && (mode === 'extend' || mode === 'edit')) {
    if (VEO_3_1_RE.test(normalizeLabel(model)) || VEO_3_1_EXTEND_OR_EDIT_KEY_RE.test(usageKey)) {
      doc = documentedModelFor('Veo 3.1 - Lite');
    }
  }
  if (!doc) return null;

  const modeEntry = doc.modes.find((m) => m.mode === mode);
  if (modeEntry?.support !== 'unsupported') return null;

  const message = mode === 'extend'
    ? `Google Flow không hỗ trợ Mở rộng video (Extend) trên ${doc.label} (Flow Help, đối chiếu ${FLOW_SNAPSHOT_VERIFIED_ON}). Hãy tách cảnh bằng videoLastFrame → I2V hoặc chuyển sang Omni 1.2 Flash khi tài khoản hỗ trợ Omni Extend.`
    : `Google Flow không hỗ trợ Chỉnh sửa video (Video-to-Video Edit) trên ${doc.label} (Flow Help, đối chiếu ${FLOW_SNAPSHOT_VERIFIED_ON}). Hãy chuyển sang Omni 1.2 Flash (Edit Video) hoặc tạo lại shot.`;

  return {
    code: 'CAPABILITY_UNAVAILABLE',
    reason: 'UNSUPPORTED_MODE',
    model: doc.label,
    mode,
    message,
    source: FLOW_SOURCES.S01,
  };
}

const IMAGE_UPSAMPLE_FAMILIES = new Set(['2k', '4k']);

const DIFF_ACTIONS: Record<SnapshotDiffCode, string> = {
  RETIRED_ALIAS_IN_REGISTRY: 'Never select it for new jobs; keep the old label only in historical metadata; do not silently rerun an old job on a different model.',
  UNVERSIONED_ALIAS_CANONICALIZED: 'The bundled registry maps an unversioned label onto a current model; confirm the exact model in the account UI before trusting its keys or prices.',
  DOCUMENTED_UNSUPPORTED_BUT_REGISTRY_LISTED: 'Flow Help lists this as unsupported: treat it as CAPABILITY_UNAVAILABLE for new jobs unless the option is observed in the account UI.',
  REGISTRY_DURATION_NOT_DOCUMENTED: 'Use only the options the account UI actually offers.',
  REGISTRY_NOT_DOCUMENTED: 'Not described in the Flow Help snapshot; verify in the account UI before relying on it.',
  DOCUMENTED_NOT_IN_REGISTRY: 'Do not configure it until the registry/UI exposes a verified model; never fabricate a usage key.',
};

/**
 * Compares the Flow Help snapshot with the bundled registry in both
 * directions. A diff is a verification task, never permission to change
 * provider settings or to add a capability.
 */
export function compareSnapshotWithRegistry(variants: readonly FlowModelVariant[] = flowModelVariants): SnapshotDiff[] {
  const groups = new Map<string, { code: SnapshotDiffCode; model: string; mode?: string; keys: Set<string>; durations: Set<number> }>();
  const add = (code: SnapshotDiffCode, model: string, mode?: string, usageKey?: string, duration?: number | null) => {
    const key = [code, model, mode ?? ''].join('|');
    let g = groups.get(key);
    if (!g) {
      g = { code, model, ...(mode ? { mode } : {}), keys: new Set(), durations: new Set() };
      groups.set(key, g);
    }
    if (usageKey) g.keys.add(usageKey);
    if (typeof duration === 'number') g.durations.add(duration);
  };

  const documentedImages = new Set(DOCUMENTED_IMAGE_MODELS.map((m) => normalizeLabel(m.label)));
  const registryImages = new Set<string>();

  for (const v of variants) {
    const raw = v.rawFamilyName ?? v.familyName;
    if (isRetiredFlowModel(raw)) {
      add('RETIRED_ALIAS_IN_REGISTRY', raw, undefined, v.usageKey);
      continue;
    }
    if (v.kind === 'image') {
      const label = normalizeLabel(v.familyName);
      if (IMAGE_UPSAMPLE_FAMILIES.has(label)) continue;
      registryImages.add(label);
      if (!documentedImages.has(label)) add('REGISTRY_NOT_DOCUMENTED', v.familyName.replace(/[🍌]/gu, '').trim(), undefined, v.usageKey);
      continue;
    }
    const doc = documentedModelFor(v.familyName);
    if (!doc) {
      add('REGISTRY_NOT_DOCUMENTED', v.familyName, v.mode, v.usageKey);
      continue;
    }
    if (normalizeLabel(raw) !== normalizeLabel(v.familyName) && !/\d+\.\d+/.test(raw)) {
      add('UNVERSIONED_ALIAS_CANONICALIZED', raw, undefined, v.usageKey);
    }
    const mode = doc.modes.find((m) => m.mode === v.mode);
    if (!mode) continue;
    if (mode.support === 'unsupported') {
      add('DOCUMENTED_UNSUPPORTED_BUT_REGISTRY_LISTED', doc.label, v.mode, v.usageKey);
      continue;
    }
    if (mode.support === 'unknown') continue;
    const allowed = new Set([...mode.documentedDurationsSeconds, ...(mode.planGatedDurationsSeconds ?? [])]);
    if (typeof v.durationSeconds === 'number' && allowed.size > 0 && !allowed.has(v.durationSeconds)) {
      add('REGISTRY_DURATION_NOT_DOCUMENTED', doc.label, v.mode, v.usageKey, v.durationSeconds);
    }
  }

  for (const img of DOCUMENTED_IMAGE_MODELS) {
    if (!registryImages.has(normalizeLabel(img.label))) add('DOCUMENTED_NOT_IN_REGISTRY', img.label);
  }

  return [...groups.values()].map(({ keys, durations, ...g }) => {
    const keyList = [...keys];
    const listed = keyList.slice(0, 6).join(', ') + (keyList.length > 6 ? ` (+${keyList.length - 6} more)` : '');
    const detail = {
      RETIRED_ALIAS_IN_REGISTRY: `Bundled registry still contains "${g.model}" entries (canonicalized to Veo 3.1 - Lite): ${listed}.`,
      UNVERSIONED_ALIAS_CANONICALIZED: `Bundled registry label "${g.model}" has no version but is canonicalized to a current model: ${listed}.`,
      DOCUMENTED_UNSUPPORTED_BUT_REGISTRY_LISTED: `Flow Help lists ${g.mode} as unsupported for ${g.model}, but the bundled registry has ${keyList.length} variant(s): ${listed}.`,
      REGISTRY_DURATION_NOT_DOCUMENTED: `Bundled registry durations ${[...durations].sort((a, b) => a - b).join('/')}s are outside the documented options (${listed}).`,
      REGISTRY_NOT_DOCUMENTED: `Bundled registry has "${g.model}"${g.mode ? ` (${g.mode})` : ''}, which the Flow Help snapshot does not describe: ${listed}.`,
      DOCUMENTED_NOT_IN_REGISTRY: `${g.model} is documented by Flow Help but is not in the bundled FlowGraph registry.`,
    }[g.code];
    return { ...g, detail, action: DIFF_ACTIONS[g.code], ...(keyList.length ? { usageKeys: keyList.slice(0, 6) } : {}) };
  });
}

let cachedSummary: ReturnType<typeof buildSummary> | undefined;

function buildSummary(variants: readonly FlowModelVariant[]) {
  return {
    provider: 'google-flow-web',
    handbookVersion: FLOW_HANDBOOK_VERSION,
    verifiedOn: FLOW_SNAPSHOT_VERIFIED_ON,
    runtimeStatus: 'DOCUMENTED_NOT_OBSERVED' as const,
    precedence: 'Most restrictive source wins: capability observed in the account UI/runtime > Flow Help snapshot > bundled FlowGraph registry snapshot. The snapshot only restricts or flags; never bypass plan, region or policy limits.',
    retiredModels: RETIRED_FLOW_MODELS,
    scheduledRetirements: SCHEDULED_FLOW_RETIREMENTS,
    videoModels: DOCUMENTED_VIDEO_MODELS,
    imageModels: DOCUMENTED_IMAGE_MODELS,
    registryDiffs: compareSnapshotWithRegistry(variants),
  };
}

export function flowCapabilitySnapshotSummary(variants?: readonly FlowModelVariant[]) {
  if (variants) return buildSummary(variants);
  cachedSummary ??= buildSummary(flowModelVariants);
  return cachedSummary;
}
