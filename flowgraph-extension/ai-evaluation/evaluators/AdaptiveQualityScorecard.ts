export const QUALITY_DIMENSIONS_15 = [
  'userIntentFidelity',
  'narrativeCoherence',
  'domainAccuracy',
  'actionCompleteness',
  'physicalPlausibility',
  'stateConservation',
  'temporalContinuity',
  'characterConsistency',
  'visualStyle',
  'cinematography',
  'audioQuality',
  'promptQuality',
  'workflowConfiguration',
  'technicalDelivery',
  'creditEfficiency',
] as const;

export type QualityDimensionId = (typeof QUALITY_DIMENSIONS_15)[number];

export const PRE_RENDER_DIMENSIONS: readonly QualityDimensionId[] = [
  'userIntentFidelity',
  'narrativeCoherence',
  'domainAccuracy',
  'promptQuality',
  'workflowConfiguration',
  'creditEfficiency',
] as const;

export const VISUAL_GATE_DIMENSIONS: readonly QualityDimensionId[] = [
  'actionCompleteness',
  'physicalPlausibility',
  'stateConservation',
  'temporalContinuity',
  'characterConsistency',
  'visualStyle',
  'cinematography',
  'audioQuality',
  'technicalDelivery',
] as const;

export type ScorecardVerdict =
  | 'PASS'
  | 'BLOCKED'
  | 'NEEDS_REVIEW'
  | 'NEEDS_REGENERATION'
  | 'UNVERIFIED';

export type DimensionStatus = 'PASS' | 'WARN' | 'FAIL' | 'UNVERIFIED';

export type EvidenceScope =
  | 'verified'
  | 'verified_visual'
  | 'verified_structural'
  | 'sampled_visual'
  | 'pre_render_only'
  | 'unverified'
  | 'none';

export type GenreWeightCategory =
  | 'cooking_process_tutorial'
  | 'asmr_sensory'
  | 'comedy_drama_story'
  | 'dialogue_character'
  | 'commercial_product'
  | 'horror_atmospheric'
  | 'action_kinetic'
  | 'educational_documentary'
  | 'loop_seamless';

export type QualityWeightMap = Record<QualityDimensionId, number>;

export interface DimensionEvaluationInput {
  score: number;
  evidenceScope: EvidenceScope;
  rationale?: string;
  criticalDefect?: boolean;
  defectCode?: string;
}

export interface ScorecardCriticalDefect {
  code: string;
  dimension: QualityDimensionId;
  message: string;
  severity?: 'blocking' | 'regeneration';
  stage?: 'pre_render' | 'post_render';
}

export interface AdaptiveScorecardInput {
  genre: string;
  dimensions: Partial<Record<QualityDimensionId, DimensionEvaluationInput>>;
  criticalDefects?: ScorecardCriticalDefect[];
  passThreshold?: number;
  reviewThreshold?: number;
  customWeights?: Partial<QualityWeightMap>;
}

export interface EvaluatedDimensionEntry {
  dimension: QualityDimensionId;
  stageScope: 'pre_render' | 'visual_gate';
  weight: number;
  rawScore: number;
  effectiveScore: number;
  evidenceScope: EvidenceScope;
  status: DimensionStatus;
  antiInflationCapped: boolean;
  criticalDefect: boolean;
  defectCode?: string;
  rationale: string;
}

export interface AdaptiveScorecardReport {
  genre: string;
  weightCategory: GenreWeightCategory;
  weights: QualityWeightMap;
  weightsSum: number;
  preRenderScore: number;
  visualGateScore: number | null;
  visualGateStatus: 'VERIFIED' | 'PARTIAL' | 'UNVERIFIED' | 'FAILED';
  overallWeightedScore: number;
  finalVerdict: ScorecardVerdict;
  vetoed: boolean;
  vetoReasons: string[];
  criticalDefects: ScorecardCriticalDefect[];
  unverifiedDimensions: QualityDimensionId[];
  unverifiedVisualDimensions: QualityDimensionId[];
  dimensions: Record<QualityDimensionId, EvaluatedDimensionEntry>;
}

const UNVERIFIED_SCORE_CAP = 70;
const PRE_RENDER_PROXY_VISUAL_CAP = 75;

export const GENRE_WEIGHT_PRESETS: Record<GenreWeightCategory, QualityWeightMap> = {
  cooking_process_tutorial: {
    stateConservation: 14,
    actionCompleteness: 13,
    physicalPlausibility: 12,
    domainAccuracy: 11,
    userIntentFidelity: 9,
    temporalContinuity: 8,
    promptQuality: 6,
    workflowConfiguration: 6,
    characterConsistency: 4,
    audioQuality: 4,
    narrativeCoherence: 3,
    visualStyle: 3,
    cinematography: 3,
    technicalDelivery: 2,
    creditEfficiency: 2,
  },
  asmr_sensory: {
    audioQuality: 14,
    physicalPlausibility: 12,
    stateConservation: 12,
    actionCompleteness: 11,
    userIntentFidelity: 9,
    domainAccuracy: 8,
    visualStyle: 7,
    temporalContinuity: 7,
    cinematography: 6,
    promptQuality: 5,
    workflowConfiguration: 3,
    technicalDelivery: 2,
    characterConsistency: 2,
    narrativeCoherence: 1,
    creditEfficiency: 1,
  },
  comedy_drama_story: {
    narrativeCoherence: 15,
    characterConsistency: 14,
    cinematography: 12,
    userIntentFidelity: 10,
    temporalContinuity: 8,
    audioQuality: 7,
    visualStyle: 7,
    actionCompleteness: 5,
    promptQuality: 5,
    physicalPlausibility: 4,
    stateConservation: 4,
    workflowConfiguration: 3,
    domainAccuracy: 2,
    technicalDelivery: 2,
    creditEfficiency: 2,
  },
  dialogue_character: {
    characterConsistency: 16,
    audioQuality: 13,
    narrativeCoherence: 12,
    userIntentFidelity: 10,
    temporalContinuity: 9,
    cinematography: 9,
    promptQuality: 6,
    actionCompleteness: 5,
    visualStyle: 5,
    workflowConfiguration: 4,
    physicalPlausibility: 3,
    stateConservation: 3,
    domainAccuracy: 2,
    technicalDelivery: 2,
    creditEfficiency: 1,
  },
  commercial_product: {
    userIntentFidelity: 16,
    visualStyle: 14,
    domainAccuracy: 13,
    cinematography: 10,
    stateConservation: 7,
    actionCompleteness: 7,
    physicalPlausibility: 6,
    temporalContinuity: 5,
    promptQuality: 5,
    characterConsistency: 4,
    audioQuality: 4,
    technicalDelivery: 3,
    workflowConfiguration: 3,
    narrativeCoherence: 2,
    creditEfficiency: 1,
  },
  horror_atmospheric: {
    cinematography: 16,
    audioQuality: 15,
    temporalContinuity: 13,
    visualStyle: 11,
    narrativeCoherence: 10,
    userIntentFidelity: 9,
    characterConsistency: 7,
    promptQuality: 5,
    physicalPlausibility: 3,
    actionCompleteness: 3,
    stateConservation: 2,
    workflowConfiguration: 2,
    technicalDelivery: 2,
    domainAccuracy: 1,
    creditEfficiency: 1,
  },
  action_kinetic: {
    physicalPlausibility: 14,
    temporalContinuity: 13,
    actionCompleteness: 13,
    cinematography: 12,
    characterConsistency: 10,
    userIntentFidelity: 9,
    stateConservation: 6,
    audioQuality: 6,
    visualStyle: 5,
    narrativeCoherence: 4,
    promptQuality: 3,
    workflowConfiguration: 2,
    technicalDelivery: 1,
    domainAccuracy: 1,
    creditEfficiency: 1,
  },
  educational_documentary: {
    domainAccuracy: 17,
    narrativeCoherence: 13,
    userIntentFidelity: 12,
    actionCompleteness: 9,
    stateConservation: 8,
    temporalContinuity: 7,
    visualStyle: 6,
    promptQuality: 6,
    audioQuality: 5,
    physicalPlausibility: 5,
    cinematography: 4,
    workflowConfiguration: 3,
    characterConsistency: 2,
    technicalDelivery: 2,
    creditEfficiency: 1,
  },
  loop_seamless: {
    temporalContinuity: 17,
    stateConservation: 14,
    visualStyle: 12,
    physicalPlausibility: 10,
    userIntentFidelity: 10,
    actionCompleteness: 8,
    cinematography: 7,
    promptQuality: 5,
    workflowConfiguration: 5,
    audioQuality: 4,
    characterConsistency: 3,
    technicalDelivery: 2,
    narrativeCoherence: 1,
    domainAccuracy: 1,
    creditEfficiency: 1,
  },
};

export function classifyGenreWeightCategory(genreInput: string): GenreWeightCategory {
  const g = String(genreInput ?? '').trim().toLowerCase();
  if (/\b(?:horror|thriller|spooky|scary|ghost|music_video|abstract|experimental|kinh\s*dị)\b/.test(g)) {
    return 'horror_atmospheric';
  }
  if (/\b(?:commercial|product_commercial|product_demonstration|product_demo|ad|advert|brand|quảng\s*cáo)\b/.test(g)) {
    return 'commercial_product';
  }
  if (/\b(?:dialogue|interview|conversation|podcast|character_consistency|thoại|đối\s*thoại)\b/.test(g)) {
    return 'dialogue_character';
  }
  if (/\b(?:action|combat|chase|stunt|martial|fight|hành\s*động)\b/.test(g)) {
    return 'action_kinetic';
  }
  if (/\b(?:educational|documentary|explainer|science|history|giáo\s*dục|tài\s*liệu)\b/.test(g)) {
    return 'educational_documentary';
  }
  if (/\b(?:loop|loop_animation|seamless|short_form_social|gif)\b/.test(g)) {
    return 'loop_seamless';
  }
  if (/\b(?:asmr|sensory|foley)\b/.test(g) && !/\b(?:cook|culinary|recipe|food|kitchen)\b/.test(g)) {
    return 'asmr_sensory';
  }
  if (
    /\b(?:cook|cooking|cooking_tutorial|tutorial|tutorial_howto|howto|how[-_ ]?to|process|process_manufacturing|manufacturing|assembly|fold_and_place|single_cut|repeated_cutting|liquid_transfer|transformation|before_after|construction|renovation|craft|origami|diy|nấu\s*ăn|hướng\s*dẫn|quy\s*trình)\b/.test(
      g,
    )
  ) {
    return 'cooking_process_tutorial';
  }
  return 'comedy_drama_story';
}

export function resolveGenreQualityWeights(
  genre: string,
  customOverrides?: Partial<QualityWeightMap>,
): { category: GenreWeightCategory; weights: QualityWeightMap; sum: number } {
  const category = classifyGenreWeightCategory(genre);
  const base = { ...GENRE_WEIGHT_PRESETS[category] };
  if (!customOverrides || Object.keys(customOverrides).length === 0) {
    const sum = QUALITY_DIMENSIONS_15.reduce((acc, d) => acc + base[d], 0);
    return { category, weights: base, sum };
  }

  const rawMerged = { ...base };
  for (const d of QUALITY_DIMENSIONS_15) {
    const override = customOverrides[d];
    if (typeof override === 'number' && Number.isFinite(override) && override >= 0) {
      rawMerged[d] = override;
    }
  }
  const rawTotal = QUALITY_DIMENSIONS_15.reduce((acc, d) => acc + rawMerged[d], 0);
  if (rawTotal <= 0) {
    return { category, weights: base, sum: 100 };
  }

  // Normalize custom overrides to sum strictly to 100 integers.
  const normalized = {} as QualityWeightMap;
  let running = 0;
  const remainders: Array<{ d: QualityDimensionId; rem: number }> = [];
  for (const d of QUALITY_DIMENSIONS_15) {
    const exact = (rawMerged[d] / rawTotal) * 100;
    const floored = Math.floor(exact);
    normalized[d] = floored;
    running += floored;
    remainders.push({ d, rem: exact - floored });
  }
  remainders.sort((a, b) => b.rem - a.rem);
  let diff = 100 - running;
  let idx = 0;
  while (diff > 0 && idx < remainders.length) {
    normalized[remainders[idx].d] += 1;
    diff -= 1;
    idx += 1;
  }
  return { category, weights: normalized, sum: 100 };
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score * 100) / 100));
}

function isUnverifiedScope(scope: EvidenceScope): boolean {
  return scope === 'unverified' || scope === 'none';
}

function isVisualDimensionVerified(scope: EvidenceScope): boolean {
  return scope === 'verified' || scope === 'verified_visual' || scope === 'sampled_visual';
}

const CRITICAL_VETO_DIMENSIONS = new Set<QualityDimensionId>([
  'userIntentFidelity',
  'domainAccuracy',
  'actionCompleteness',
  'physicalPlausibility',
  'stateConservation',
  'workflowConfiguration',
]);

const REGENERATION_DEFECT_CODE_RE =
  /\b(?:TRUNCATED|TELEPORT|START_FRAME|END_STATE|RESURRECTION|DUPLICATION|DISAPPEARANCE|INCOMPLETE_ACTION|MEDIA_DEFECT|REGENERAT)\b/i;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function evaluateAdaptiveQualityScorecard(
  input: AdaptiveScorecardInput,
): AdaptiveScorecardReport {
  const passThreshold = input.passThreshold ?? 80;
  const reviewThreshold = input.reviewThreshold ?? 65;
  const { category, weights, sum } = resolveGenreQualityWeights(input.genre, input.customWeights);
  const preRenderSet = new Set<QualityDimensionId>(PRE_RENDER_DIMENSIONS);

  const criticalDefects: ScorecardCriticalDefect[] = [...(input.criticalDefects ?? [])];
  const dimensions = {} as Record<QualityDimensionId, EvaluatedDimensionEntry>;
  const unverifiedDimensions: QualityDimensionId[] = [];
  const unverifiedVisualDimensions: QualityDimensionId[] = [];

  for (const dim of QUALITY_DIMENSIONS_15) {
    const isPreRender = preRenderSet.has(dim);
    const supplied = input.dimensions[dim];
    const evidenceScope: EvidenceScope = supplied?.evidenceScope ?? 'none';
    const rawScore = supplied ? clampScore(supplied.score) : 0;

    let effectiveScore = rawScore;
    let antiInflationCapped = false;

    if (evidenceScope === 'none') {
      effectiveScore = 0;
      antiInflationCapped = rawScore > 0;
    } else if (evidenceScope === 'unverified') {
      effectiveScore = Math.min(rawScore, UNVERIFIED_SCORE_CAP);
      antiInflationCapped = rawScore > UNVERIFIED_SCORE_CAP || rawScore === 100;
    } else if (!isPreRender && evidenceScope === 'pre_render_only') {
      effectiveScore = Math.min(rawScore, PRE_RENDER_PROXY_VISUAL_CAP);
      antiInflationCapped = rawScore > PRE_RENDER_PROXY_VISUAL_CAP || rawScore === 100;
    }

    const unverified = isUnverifiedScope(evidenceScope) || (!isPreRender && !isVisualDimensionVerified(evidenceScope));
    if (isUnverifiedScope(evidenceScope)) {
      unverifiedDimensions.push(dim);
    }
    if (!isPreRender && !isVisualDimensionVerified(evidenceScope)) {
      unverifiedVisualDimensions.push(dim);
    }

    const hasExplicitCritical = supplied?.criticalDefect === true;
    const hasImplicitCritical =
      !unverified && CRITICAL_VETO_DIMENSIONS.has(dim) && effectiveScore < 35;
    const isCritical = hasExplicitCritical || hasImplicitCritical;

    if (isCritical && !criticalDefects.some((c) => c.dimension === dim && c.code === (supplied?.defectCode ?? `CRITICAL_${dim.toUpperCase()}_FAILURE`))) {
      criticalDefects.push({
        code: supplied?.defectCode ?? `CRITICAL_${dim.toUpperCase()}_FAILURE`,
        dimension: dim,
        message: supplied?.rationale ?? `Critical failure on dimension ${dim} (score ${effectiveScore}).`,
        severity: isPreRender ? 'blocking' : 'regeneration',
        stage: isPreRender ? 'pre_render' : 'post_render',
      });
    }

    // Rule 2: NEVER mark 'PASS' (or assign 100) on any dimension with unverified/none evidenceScope.
    let status: DimensionStatus;
    if (isUnverifiedScope(evidenceScope) || (!isPreRender && evidenceScope === 'pre_render_only')) {
      status = 'UNVERIFIED';
    } else if (isCritical || effectiveScore < reviewThreshold) {
      status = 'FAIL';
    } else if (effectiveScore < passThreshold || evidenceScope === 'sampled_visual') {
      status = evidenceScope === 'sampled_visual' && effectiveScore >= passThreshold ? 'PASS' : 'WARN';
    } else {
      status = 'PASS';
    }

    dimensions[dim] = {
      dimension: dim,
      stageScope: isPreRender ? 'pre_render' : 'visual_gate',
      weight: weights[dim],
      rawScore,
      effectiveScore,
      evidenceScope,
      status,
      antiInflationCapped,
      criticalDefect: isCritical,
      ...(supplied?.defectCode ? { defectCode: supplied.defectCode } : {}),
      rationale:
        supplied?.rationale ??
        (isUnverifiedScope(evidenceScope)
          ? `No verified evidence provided for ${dim}.`
          : `Evaluated ${dim} (${evidenceScope}).`),
    };
  }

  // Separate preRenderScore vs visualGateScore vs overallWeightedScore
  let preWeightTotal = 0;
  let preWeightedAcc = 0;
  for (const dim of PRE_RENDER_DIMENSIONS) {
    const entry = dimensions[dim];
    preWeightTotal += entry.weight;
    preWeightedAcc += entry.effectiveScore * entry.weight;
  }
  const preRenderScore = preWeightTotal > 0 ? round2(preWeightedAcc / preWeightTotal) : 0;

  const verifiedVisualEntries = VISUAL_GATE_DIMENSIONS.map((d) => dimensions[d]).filter((e) =>
    isVisualDimensionVerified(e.evidenceScope),
  );
  let visualGateScore: number | null = null;
  let visualGateStatus: AdaptiveScorecardReport['visualGateStatus'] = 'UNVERIFIED';

  if (verifiedVisualEntries.length > 0) {
    const visWeight = verifiedVisualEntries.reduce((acc, e) => acc + e.weight, 0);
    const visAcc = verifiedVisualEntries.reduce((acc, e) => acc + e.effectiveScore * e.weight, 0);
    visualGateScore = visWeight > 0 ? round2(visAcc / visWeight) : 0;

    if (
      verifiedVisualEntries.some((e) => e.criticalDefect || e.effectiveScore < reviewThreshold)
    ) {
      visualGateStatus = 'FAILED';
    } else if (verifiedVisualEntries.length < VISUAL_GATE_DIMENSIONS.length) {
      visualGateStatus = 'PARTIAL';
    } else {
      visualGateStatus = 'VERIFIED';
    }
  }

  const overallWeightedScore = round2(
    QUALITY_DIMENSIONS_15.reduce((acc, d) => acc + dimensions[d].effectiveScore * weights[d], 0) /
      sum,
  );

  // Critical-Defect Veto & Anti-Inflation Final Verdict Resolution
  const vetoReasons: string[] = [];
  let vetoVerdict: 'BLOCKED' | 'NEEDS_REGENERATION' | null = null;

  for (const defect of criticalDefects) {
    vetoReasons.push(`[${defect.code}] (${defect.dimension}): ${defect.message}`);
    const wantsRegen =
      defect.severity === 'regeneration' ||
      (defect.severity !== 'blocking' &&
        defect.stage === 'post_render' &&
        REGENERATION_DEFECT_CODE_RE.test(defect.code));
    if (!wantsRegen) {
      vetoVerdict = 'BLOCKED';
    } else if (vetoVerdict !== 'BLOCKED') {
      vetoVerdict = 'NEEDS_REGENERATION';
    }
  }

  let finalVerdict: ScorecardVerdict;
  if (vetoVerdict !== null) {
    finalVerdict = vetoVerdict;
  } else if (
    PRE_RENDER_DIMENSIONS.some(
      (d) => !isUnverifiedScope(dimensions[d].evidenceScope) && dimensions[d].effectiveScore < 55,
    )
  ) {
    finalVerdict = 'BLOCKED';
  } else if (visualGateStatus === 'FAILED') {
    finalVerdict = 'NEEDS_REGENERATION';
  } else if (verifiedVisualEntries.length === 0) {
    // Zero visual media evidence inspected -> cap at UNVERIFIED (or NEEDS_REVIEW if preRender has warnings)
    finalVerdict = preRenderScore >= passThreshold && unverifiedDimensions.every((d) => !preRenderSet.has(d))
      ? 'UNVERIFIED'
      : unverifiedDimensions.some((d) => preRenderSet.has(d))
        ? 'UNVERIFIED'
        : 'NEEDS_REVIEW';
  } else if (
    unverifiedVisualDimensions.length > 0 ||
    unverifiedDimensions.length > 0
  ) {
    // Partial visual evidence -> anti-inflation cap prevents PASS
    finalVerdict = 'NEEDS_REVIEW';
  } else if (
    preRenderScore < passThreshold ||
    (visualGateScore !== null && visualGateScore < passThreshold) ||
    overallWeightedScore < passThreshold
  ) {
    finalVerdict =
      visualGateScore !== null && visualGateScore < reviewThreshold
        ? 'NEEDS_REGENERATION'
        : 'NEEDS_REVIEW';
  } else {
    finalVerdict = 'PASS';
  }

  return {
    genre: input.genre,
    weightCategory: category,
    weights,
    weightsSum: sum,
    preRenderScore,
    visualGateScore,
    visualGateStatus,
    overallWeightedScore,
    finalVerdict,
    vetoed: vetoReasons.length > 0,
    vetoReasons,
    criticalDefects,
    unverifiedDimensions,
    unverifiedVisualDimensions,
    dimensions,
  };
}
