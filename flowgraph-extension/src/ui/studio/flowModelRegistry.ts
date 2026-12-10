import registryJson from './normalized_registry.json';

export type ServiceTier = 'SERVICE_TIER_ENTRY' | 'SERVICE_TIER_INTERMEDIATE' | 'SERVICE_TIER_ADVANCED';
export type FlowModelMode = 'image-gen' | 't2v' | 'i2v' | 'r2v' | 'interpolation' | 'extend' | 'edit' | 'upsample';

type CostValue = number | 'UNAVAILABLE';

interface RawModel {
  usageKey: string;
  family: string;
  familyName: string;
  kind: 'image' | 'video';
  durationSeconds: number | null;
  aspectRatios: string[];
  requirements: string[][];
  creditMapping: Partial<Record<ServiceTier, { cost: CostValue }>>;
  outputsAudio: boolean | null;
  deprecated: boolean;
  status: string;
}

export interface FlowModelVariant {
  usageKey: string;
  familyId: string;
  familyName: string;
  rawFamilyName?: string;
  kind: 'image' | 'video';
  mode: FlowModelMode;
  durationSeconds: number | null;
  aspectRatios: string[];
  creditMapping: Partial<Record<ServiceTier, CostValue>>;
  outputsAudio: boolean;
  source: 'registry-2026-08-27' | 'runtime-overlay-2026-08-30';
}

const registry = registryJson as Record<string, RawModel>;

function canonicalFamilyName(value: string): string {
  const normalized = value
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^Omni(?: 1\.[12])? Flash$/i.test(normalized)) return 'Omni 1.2 Flash';
  const veo = normalized.match(/^Veo\s*3\.1\s*-?\s*(Lite|Fast|Quality)$/i);
  if (veo) return 'Veo 3.1 - Lite';
  return normalized;
}

function classifyModel(model: RawModel): FlowModelMode {
  const req = new Set(model.requirements.flat());
  if ([...req].some((item) => item.includes('UPSAMPLE'))) return 'upsample';
  if (model.kind === 'image') return 'image-gen';
  if (req.has('VIDEO_REQUIREMENT_VIDEO_EDIT')) return 'edit';
  if (req.has('VIDEO_REQUIREMENT_EXTENSION')) return 'extend';
  if (req.has('VIDEO_REQUIREMENT_REFERENCES')) return 'r2v';
  if (req.has('VIDEO_REQUIREMENT_START_IMAGE') && req.has('VIDEO_REQUIREMENT_END_IMAGE')) return 'interpolation';
  if (req.has('VIDEO_REQUIREMENT_START_IMAGE')) return 'i2v';
  return 't2v';
}

const registryVariants: FlowModelVariant[] = Object.values(registry)
  .filter((model) => !model.deprecated && model.status === 'MODEL_AVAILABLE')
  .map((model) => ({
    usageKey: model.usageKey,
    familyId: model.family,
    familyName: canonicalFamilyName(model.familyName),
    rawFamilyName: model.familyName.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim(),
    kind: model.kind,
    mode: classifyModel(model),
    durationSeconds: model.durationSeconds,
    aspectRatios: [...new Set(model.aspectRatios)],
    creditMapping: Object.fromEntries(
      Object.entries(model.creditMapping).map(([tier, value]) => [tier, value?.cost ?? 'UNAVAILABLE']),
    ) as Partial<Record<ServiceTier, CostValue>>,
    outputsAudio: Boolean(model.outputsAudio),
    source: 'registry-2026-08-27',
  }));

// Live Flow UI 2026-11-13: Omni 1.2 Flash Length slider current 3 sec at thumb 0,\n// input range min=0, max=12, step=1; maps to 3..15 seconds. The old\n// normalized registry contains only 4/6/8/10 second Abra keys.
const omniDurations = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

const runtimeOverlays: FlowModelVariant[] = [
  ...omniDurations.map((s): FlowModelVariant => ({
    usageKey: `veo_omni_flash_${s}s`,
    familyId: 'omni_1_2_flash',
    familyName: 'Omni 1.2 Flash',
    kind: 'video',
    mode: 't2v',
    durationSeconds: s,
    aspectRatios: ['LANDSCAPE', 'PORTRAIT'],
    creditMapping: {
      SERVICE_TIER_ENTRY: 'UNAVAILABLE',
      SERVICE_TIER_INTERMEDIATE: 'UNAVAILABLE',
      SERVICE_TIER_ADVANCED: 'UNAVAILABLE',
    }, // No verified pricing for every duration/resolution/tier.
    outputsAudio: true,
    source: 'runtime-overlay-2026-08-30',
  })),
  // The same Abra image-backed profile drives both the direct I2V node and
  // the Start/End Frame interpolation node. Previously only interpolation was
  // registered, making every Omni 1.2 Flash I2V canvas run fail preflight.
  ...omniDurations.flatMap((s): FlowModelVariant[] => (['i2v', 'interpolation'] as const).map((mode): FlowModelVariant => ({
    usageKey: `abra_i2v_${s}s`,
    familyId: 'omni_1_2_flash',
    familyName: 'Omni 1.2 Flash',
    kind: 'video',
    mode,
    durationSeconds: s,
    aspectRatios: ['LANDSCAPE', 'PORTRAIT'],
    creditMapping: {
      SERVICE_TIER_ENTRY: 'UNAVAILABLE',
      SERVICE_TIER_INTERMEDIATE: 'UNAVAILABLE',
      SERVICE_TIER_ADVANCED: 'UNAVAILABLE',
    }, // No verified pricing for every duration/resolution/tier.
    outputsAudio: true,
    source: 'runtime-overlay-2026-08-30',
  }))),
  // 2026-11-13 live Ingredients UI: Omni 1.2 Length slider shows 3..15s.
  ...omniDurations.map((secs): FlowModelVariant => ({
    usageKey: 'abra_r2v_' + secs + 's',
    familyId: 'omni_1_2_flash',
    familyName: 'Omni 1.2 Flash',
    kind: 'video',
    mode: 'r2v',
    durationSeconds: secs,
    aspectRatios: ['LANDSCAPE', 'PORTRAIT'],
    creditMapping: {
      SERVICE_TIER_ENTRY: 'UNAVAILABLE',
      SERVICE_TIER_INTERMEDIATE: 'UNAVAILABLE',
      SERVICE_TIER_ADVANCED: 'UNAVAILABLE',
    }, // Price is not known for all provider settings.
    outputsAudio: true,
    source: 'runtime-overlay-2026-08-30',
  })),
  {
    usageKey: 'veo_3_1_edit_lite',
    familyId: 'veo_3_1_edit_lite',
    familyName: 'Veo 3.1 - Lite',
    kind: 'video',
    mode: 'edit',
    durationSeconds: null,
    aspectRatios: ['LANDSCAPE'],
    creditMapping: {
      SERVICE_TIER_INTERMEDIATE: 20,
    },
    outputsAudio: true,
    source: 'runtime-overlay-2026-08-30',
  },
];

// The old Omni snapshot only lists 4/6/8/10s and cannot describe the
// current 3..15s slider or its credit price. Prefer the live UI overlay.
export const flowModelVariants: FlowModelVariant[] = [
  ...registryVariants.filter(v => !(v.familyName === 'Omni 1.2 Flash' && ['t2v','i2v','r2v'].includes(v.mode))),
  ...runtimeOverlays,
];

export const serviceTierOptions: ServiceTier[] = [
  'SERVICE_TIER_ENTRY',
  'SERVICE_TIER_INTERMEDIATE',
  'SERVICE_TIER_ADVANCED',
];

export function tierLabel(tier: ServiceTier): string {
  return tier.replace('SERVICE_TIER_', '');
}

export function modeForNode(kind: string, config?: Record<string, string>): FlowModelMode | undefined {
  if (kind === 't2i') return 'image-gen';
  if (kind === 'imageUpscale' || kind === 'videoUpscale') return 'upsample';
  if (kind === 't2v') return 't2v';
  if (kind === 'i2v') return 'i2v';
  if (kind === 'reference') return 'r2v';
  if (kind === 'interpolation') return 'interpolation';
  if (kind === 'extend') return config?.mode === 'Edit Video' ? 'edit' : 'extend';
  return undefined;
}

function kindForNode(kind: string): 'image' | 'video' | undefined {
  if (kind === 't2i' || kind === 'imageUpscale') return 'image';
  if (['t2v', 'i2v', 'reference', 'interpolation', 'extend', 'videoUpscale'].includes(kind)) return 'video';
  return undefined;
}

function tierAvailable(variant: FlowModelVariant, tier: ServiceTier): boolean {
  return variant.creditMapping[tier] !== undefined && (variant.source === 'runtime-overlay-2026-08-30' || variant.creditMapping[tier] !== 'UNAVAILABLE');
}

export function variantsForNode(kind: string, config: Record<string, string>): FlowModelVariant[] {
  const mode = modeForNode(kind, config);
  const modelKind = kindForNode(kind);
  if (!mode || !modelKind) return [];
  const tier = (config.serviceTier as ServiceTier | undefined) ?? 'SERVICE_TIER_INTERMEDIATE';
  return flowModelVariants.filter((variant) => variant.mode === mode && variant.kind === modelKind && tierAvailable(variant, tier));
}

export function modelFamilyOptions(kind: string, config: Record<string, string>): string[] {
  const modelKind = kindForNode(kind);
  if (modelKind === 'video') {
    // Only advertise variants supporting this node's operation.
    const available = new Set(variantsForNode(kind, config).map(variant => variant.familyName));
    const preferred = ['Omni 1.2 Flash', 'Veo 3.1 - Lite', 'Veo 3.1 - Lite [Lower Priority]'];
    return [...preferred.filter(name => available.has(name)),
      ...[...available].filter(name => !preferred.includes(name))];
  }
  return [...new Set(
    variantsForNode(kind, config).map((variant) => variant.familyName),
  )];
}

function secondsFromLabel(value?: string): number | undefined {
  const match = value?.match(/\d+/);
  return match ? Number(match[0]) : undefined;
}

export function durationOptions(kind: string, config: Record<string, string>): string[] {
  const family = config.model;
  const variants = variantsForNode(kind, config).filter(variant => !family || variant.familyName === family);
  const values = variants
    .map(variant => variant.durationSeconds)
    .filter((value): value is number => typeof value === 'number');
  // Never offer durations absent from the operation's registry variants.
  return [...new Set(values)].sort((a, b) => a - b).map(value => String(value) + ' seconds');
}

/**
 * Resolution policy for generation nodes.
 *
 * The provider registry explicitly declares 720p/360p for the Abra/Omni family.
 * Veo 3.1 leaves supportedResolutions empty in modelConfig; FlowGraph therefore
 * keeps the existing fail-closed UI policy of 720p for Veo generation and uses
 * dedicated upsampler nodes for 1080p/4K.
 */
export function videoResolutionOptions(kind: string, config: Record<string, string>): string[] {
  const mode = modeForNode(kind, config);
  if (!mode || kindForNode(kind) !== 'video' || mode === 'upsample') return [];
  const family = (config.model ?? '').toLowerCase();
  if (/veo\s*3\.1/.test(family)) return ['720p'];
  return ['720p', '360p'];
}

const aspectLabels: Record<string, string> = {
  LANDSCAPE: '16:9 (Landscape)',
  PORTRAIT: '9:16 (Portrait)',
  SQUARE: '1:1 (Square)',
  PORTRAIT_3_4: '3:4 (Portrait)',
  LANDSCAPE_4_3: '4:3 (Landscape)',
};

function aspectCode(label?: string): string | undefined {
  if (!label) return undefined;
  const match = label.match(/\d+:\d+/)?.[0];
  if (match) {
    if (match === '16:9') return 'LANDSCAPE';
    if (match === '9:16') return 'PORTRAIT';
    if (match === '1:1') return 'SQUARE';
    if (match === '3:4') return 'PORTRAIT_3_4';
    if (match === '4:3') return 'LANDSCAPE_4_3';
  }
  return Object.entries(aspectLabels).find(([, display]) => display === label)?.[0];
}

export function aspectRatioOptions(kind: string, config: Record<string, string>): string[] {
  const family = config.model;
  const seconds = secondsFromLabel(config.duration);
  const variants = variantsForNode(kind, config).filter((variant) => {
    if (family && variant.familyName !== family) return false;
    if (seconds !== undefined && variant.durationSeconds !== null && variant.durationSeconds !== seconds) return false;
    return true;
  });
  const ratios = [...new Set(variants.flatMap((variant) => variant.aspectRatios))];
  return ratios.map((ratio) => aspectLabels[ratio] ?? ratio);
}

export function resolveVariant(kind: string, config: Record<string, string>): FlowModelVariant | undefined {
  const candidates = variantsForNode(kind, config);
  const family = config.model;
  const seconds = secondsFromLabel(config.duration);
  const aspect = aspectCode(config.aspectRatio);
  return candidates.find((variant) => {
    if (family && variant.familyName !== family) return false;
    if (seconds !== undefined && variant.durationSeconds !== null && variant.durationSeconds !== seconds) return false;
    if (aspect && variant.aspectRatios.length && !variant.aspectRatios.includes(aspect)) return false;
    return true;
  });
}

function normalizeModelFamilyName(value?: string): string {
  return String(value ?? '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .trim()
    .toLowerCase();
}

export function deriveRegistryConfig(kind: string, config: Record<string, string>): Record<string, string> {
  const next = { ...config };
  const families = modelFamilyOptions(kind, next);
  if (families.length && !families.includes(next.model)) {
    const requested = normalizeModelFamilyName(next.model);
    const normalizedMatch = requested
      ? families.find((family) => normalizeModelFamilyName(family) === requested)
      : undefined;
    const upscaleTargetMatch =
      !normalizedMatch && kind === 'imageUpscale' && next.targetResolution
        ? families.find(
            (family) =>
              normalizeModelFamilyName(family) === normalizeModelFamilyName(next.targetResolution),
          )
        : undefined;
    next.model = normalizedMatch ?? upscaleTargetMatch ?? families[0];
  }

  const durations = durationOptions(kind, next);
  if (durations.length) {
    // Preserve a template's numeric duration even when its spelling differs.
    const equivalent = durations.find(option => secondsFromLabel(option) === secondsFromLabel(next.duration));
    next.duration = equivalent ?? durations[0];
  }

  const ratios = aspectRatioOptions(kind, next);
  const currentRatioShort = next.aspectRatio?.match(/\d+:\d+/)?.[0] ?? next.aspectRatio;
  const isMatch = ratios.some((r) => (r.match(/\d+:\d+/)?.[0] ?? r) === currentRatioShort);
  if (ratios.length && !isMatch) {
    next.aspectRatio = ratios[0];
  }

  const resolutions = videoResolutionOptions(kind, next);
  if (resolutions.length && !resolutions.includes(next.resolution)) {
    next.resolution = resolutions[0];
  }

  const variant = resolveVariant(kind, next);
  if (variant) {
    const tier = (next.serviceTier as ServiceTier | undefined) ?? 'SERVICE_TIER_INTERMEDIATE';
    const cost = variant.creditMapping[tier];
    next.usageKey = variant.usageKey;
    next.estimatedCredits = typeof cost === 'number' ? `${cost} credits` : 'Unavailable';
    next.nativeAudio = variant.outputsAudio ? 'Enabled' : 'Not declared';
    next.registrySource = variant.source === 'runtime-overlay-2026-08-30' ? 'Runtime verified 2026-08-30' : 'Registry snapshot 2026-08-27';
  }
  return next;
}
