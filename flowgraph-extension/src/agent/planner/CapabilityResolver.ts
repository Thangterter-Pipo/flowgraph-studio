import {
  variantsForNode,
  deriveRegistryConfig,
  videoResolutionOptions,
  type ServiceTier,
} from '../../ui/studio/flowModelRegistry';

export type Config = Record<string, string>;
export type QualityTarget = 'draft' | 'standard' | 'master';

const ratioCodes: Record<string, string> = {
  '9:16': 'PORTRAIT',
  '16:9': 'LANDSCAPE',
  '1:1': 'SQUARE',
};

const imageRank: Record<QualityTarget, string[]> = {
  draft: ['🍌 Nano Banana 2 Lite', '🍌 Nano Banana 2', '🍌 Nano Banana Pro'],
  standard: ['🍌 Nano Banana 2', '🍌 Nano Banana 2 Lite', '🍌 Nano Banana Pro'],
  master: ['🍌 Nano Banana 2', '🍌 Nano Banana Pro', '🍌 Nano Banana 2 Lite'],
};

function videoPreferenceScore(familyName: string, qualityTarget: QualityTarget): number {
  if (qualityTarget === 'master') {
    if (familyName === 'Veo 3.1 - Lite') return 0;
    if (familyName === 'Omni 1.2 Flash') return 1;
    return 2;
  }
  return familyName === 'Omni 1.2 Flash' ? 0 : familyName === 'Veo 3.1 - Lite' ? 1 : 2;
}

/**
 * Default model & resolution selector.
 * Preserves backward-compatible defaults across draft / standard / master quality targets.
 */
export function chooseConfig(
  kind: string,
  ratio: string,
  tier: string,
  seconds?: number,
  qualityTarget: QualityTarget = 'standard',
): Config | undefined {
  const seed: Config = { aspectRatio: ratio, serviceTier: tier, batchCount: '1' };
  const candidates = variantsForNode(kind, seed).filter(
    (v) =>
      v.aspectRatios.includes(ratioCodes[ratio]) &&
      (seconds === undefined || (typeof v.durationSeconds === 'number' && v.durationSeconds >= seconds)),
  );
  if (kind === 't2i' && imageRank[qualityTarget].length) {
    const order = imageRank[qualityTarget];
    candidates.sort((a, b) => {
      const ai = order.indexOf(a.familyName);
      const bi = order.indexOf(b.familyName);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    });
  } else {
    candidates.sort(
      (a, b) =>
        (a.durationSeconds ?? 0) - (b.durationSeconds ?? 0) ||
        videoPreferenceScore(a.familyName, qualityTarget) - videoPreferenceScore(b.familyName, qualityTarget),
    );
  }
  const v = candidates[0];
  if (!v) return;
  let resolution: string | undefined;
  if (seconds !== undefined) {
    const allowedRes = videoResolutionOptions(kind, { ...seed, model: v.familyName });
    resolution = qualityTarget === 'draft' && allowedRes.includes('360p') ? '360p' : '720p';
  }
  return deriveRegistryConfig(kind, {
    ...seed,
    model: v.familyName,
    ...(v.durationSeconds !== null ? { duration: v.durationSeconds + ' seconds' } : {}),
    ...(resolution ? { resolution } : {}),
  });
}

export type GenerationNodeKind = 't2i' | 't2v' | 'i2v' | 'reference' | 'interpolation' | 'extend';

export interface ModelOperationCapability {
  kind: GenerationNodeKind;
  familyName: string;
  supportedDurationsSeconds: number[];
  aspectRatios: string[];
  resolutions: string[];
  knownCreditsByDuration: Record<number, number | 'UNAVAILABLE'>;
  imageCreditCost?: number | 'UNAVAILABLE';
  outputsAudio: boolean;
}

export interface ResolvedCapabilityMatrix {
  serviceTier: ServiceTier;
  requestedAspectRatio: string;
  effectiveAspectRatio: string;
  operations: ModelOperationCapability[];
}

const INSPECTED_KINDS: readonly GenerationNodeKind[] = [
  't2i',
  't2v',
  'i2v',
  'reference',
  'interpolation',
  'extend',
];

/**
 * Dynamically inspects `flowModelRegistry.ts` for all valid `(kind × modelFamily × duration)` capabilities
 * at the given aspect ratio and service tier.
 */
export function inspectRegistryCapabilities(
  aspectRatio = '16:9',
  serviceTier = 'SERVICE_TIER_INTERMEDIATE',
): ResolvedCapabilityMatrix {
  const tier = (
    ['SERVICE_TIER_ENTRY', 'SERVICE_TIER_INTERMEDIATE', 'SERVICE_TIER_ADVANCED'].includes(serviceTier)
      ? serviceTier
      : 'SERVICE_TIER_INTERMEDIATE'
  ) as ServiceTier;
  const effectiveAspectRatio = aspectRatio === '1:1' ? '16:9' : aspectRatio;
  const operations: ModelOperationCapability[] = [];

  for (const kind of INSPECTED_KINDS) {
    const ratioForKind = kind === 't2i' ? effectiveAspectRatio : effectiveAspectRatio;
    const ratioCode = ratioCodes[ratioForKind] ?? 'LANDSCAPE';
    const seed: Config = { aspectRatio: ratioForKind, serviceTier: tier, batchCount: '1' };
    const variants = variantsForNode(kind, seed).filter((v) => v.aspectRatios.includes(ratioCode));
    const byFamily = new Map<string, typeof variants>();
    for (const v of variants) {
      const list = byFamily.get(v.familyName) ?? [];
      list.push(v);
      byFamily.set(v.familyName, list);
    }

    for (const [familyName, famVariants] of byFamily.entries()) {
      const durations = [
        ...new Set(
          famVariants
            .map((v) => v.durationSeconds)
            .filter((d): d is number => typeof d === 'number'),
        ),
      ].sort((a, b) => a - b);

      const knownCreditsByDuration: Record<number, number | 'UNAVAILABLE'> = {};
      for (const dur of durations) {
        const matching = famVariants.filter((v) => v.durationSeconds === dur);
        const numericCosts = matching
          .map((v) => v.creditMapping[tier])
          .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));
        knownCreditsByDuration[dur] = numericCosts.length > 0 ? Math.min(...numericCosts) : 'UNAVAILABLE';
      }

      let imageCreditCost: number | 'UNAVAILABLE' | undefined;
      if (kind === 't2i') {
        const numericCosts = famVariants
          .map((v) => v.creditMapping[tier])
          .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));
        imageCreditCost = numericCosts.length > 0 ? Math.min(...numericCosts) : 'UNAVAILABLE';
      }

      const resolutions =
        kind === 't2i' ? [] : videoResolutionOptions(kind, { ...seed, model: familyName });
      const aspectRatios = [...new Set(famVariants.flatMap((v) => v.aspectRatios))];
      const outputsAudio = famVariants.some((v) => v.outputsAudio);

      operations.push({
        kind,
        familyName,
        supportedDurationsSeconds: durations,
        aspectRatios,
        resolutions,
        knownCreditsByDuration,
        ...(imageCreditCost !== undefined ? { imageCreditCost } : {}),
        outputsAudio,
      });
    }
  }

  return {
    serviceTier: tier,
    requestedAspectRatio: aspectRatio,
    effectiveAspectRatio,
    operations,
  };
}

/**
 * Selects a registry-validated Config for a specific target `familyName` and minimum `seconds`.
 * Returns `undefined` when that family cannot satisfy `(kind, ratio, tier, seconds)`.
 */
export function chooseConfigForFamily(
  kind: string,
  ratio: string,
  tier: string,
  familyName: string,
  seconds?: number,
  qualityTarget: QualityTarget = 'standard',
): Config | undefined {
  const effectiveRatio = kind !== 't2i' && ratio === '1:1' ? '16:9' : ratio;
  const ratioCode = ratioCodes[effectiveRatio];
  if (!ratioCode) return undefined;
  const seed: Config = { aspectRatio: effectiveRatio, serviceTier: tier, batchCount: '1' };
  const candidates = variantsForNode(kind, seed).filter(
    (v) =>
      v.familyName === familyName &&
      v.aspectRatios.includes(ratioCode) &&
      (seconds === undefined || (typeof v.durationSeconds === 'number' && v.durationSeconds >= seconds)),
  );
  if (candidates.length === 0) return undefined;
  candidates.sort((a, b) => (a.durationSeconds ?? 0) - (b.durationSeconds ?? 0));
  const chosen = candidates[0];
  let resolution: string | undefined;
  if (seconds !== undefined) {
    const allowedRes = videoResolutionOptions(kind, { ...seed, model: chosen.familyName });
    resolution = qualityTarget === 'draft' && allowedRes.includes('360p') ? '360p' : '720p';
  }
  const derived = deriveRegistryConfig(kind, {
    ...seed,
    model: chosen.familyName,
    ...(chosen.durationSeconds !== null ? { duration: `${chosen.durationSeconds} seconds` } : {}),
    ...(resolution ? { resolution } : {}),
    ...(kind === 'extend' ? { mode: 'Extend Forward' } : {}),
  });
  return derived.model === familyName ? derived : undefined;
}
