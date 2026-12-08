import {
  chooseConfig,
  chooseConfigForFamily,
  inspectRegistryCapabilities,
  type Config,
  type QualityTarget,
  type ResolvedCapabilityMatrix,
} from './CapabilityResolver';
import {
  parseVideoIntent,
  type AnchorMode,
  type Entity,
  type Intent,
  type Shot,
} from './workflowIntentParser';

export interface WorkflowQualityScores {
  contentFidelity: number;
  configurationValidity: number;
  continuity: number;
  modelSuitability: number;
  executionReliability: number;
  costEfficiency: number;
}

export interface WorkflowOptimizerWeights {
  contentFidelity: number;
  configurationValidity: number;
  continuity: number;
  modelSuitability: number;
  executionReliability: number;
  costEfficiency: number;
}

export type GenreWeightInput = Partial<WorkflowOptimizerWeights> | Record<string, number>;

export type StartFramePortWiring =
  | 'none'
  | 'keyframe_to_i2v_image'
  | 'last_frame_to_i2v_image'
  | 'last_frame_to_references'
  | 'anchors_to_references'
  | 'start_end_interpolation'
  | 'extend_video';

export interface OptimizedShotDecision {
  shotId: string;
  strategy: 't2v' | 'reference' | 'keyframe_i2v' | 'interpolation' | 'extend';
  nodeKind: 't2v' | 'reference' | 'i2v' | 'interpolation' | 'extend';
  modelFamily: string;
  requestedDurationSeconds: number;
  generatedDurationSeconds: number;
  trimWasteSeconds: number;
  resolution: string;
  anchorStrategy: Exclude<AnchorMode, 'auto'> | 'none';
  startFrameWiring: StartFramePortWiring;
  config?: Config;
}

export interface WorkflowCandidateSpec {
  candidateId: string;
  label: string;
  preferredFamily: 'Omni 1.2 Flash' | 'Veo 3.1 - Lite' | 'hybrid_optimal';
  preferredAnchoredStrategy: 'reference' | 'keyframe_i2v' | 't2v';
  anchorStrategyOverride?: Exclude<AnchorMode, 'auto'> | 'none';
  forceLastFrameToReferences?: boolean;
}

export interface WorkflowCandidateEvaluation {
  candidateId: string;
  label: string;
  valid: boolean;
  hardConstraintsPreserved: boolean;
  totalScore: number;
  scores: WorkflowQualityScores;
  weightsUsed: WorkflowOptimizerWeights;
  shots: OptimizedShotDecision[];
  imageModelFamily: string;
  totalTrimWasteSeconds: number;
  knownCredits: number;
  hasUnverifiedOmniPricing: boolean;
  rejectionReasons: string[];
  rationale: string[];
}

export interface WorkflowOptimizationResult {
  recommended: WorkflowCandidateEvaluation;
  candidates: WorkflowCandidateEvaluation[];
  capabilities: ResolvedCapabilityMatrix;
  appliedIntent: Intent;
}

const PHYSICAL_PROCESS_GENRE_RE =
  /\b(?:cook(?:ing)?|recipe|culinary|tutorial|how[- ]?to|process|asmr|origami|fold(?:ing)?|craft|assembl\w*|manufactur\w*|product_demo|before_after|renovation)\b/i;

const CHARACTER_DIALOGUE_GENRE_RE =
  /\b(?:dialogue|comedy|sitcom|drama|romance|emotional|story|episodic|folktale)\b/i;

function clamp100(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 100) / 100));
}

export function normalizeOptimizerWeights(
  genreWeights?: GenreWeightInput,
  genreHint = '',
): WorkflowOptimizerWeights {
  let raw: WorkflowOptimizerWeights;

  if (
    genreWeights &&
    ('contentFidelity' in genreWeights ||
      'configurationValidity' in genreWeights ||
      'continuity' in genreWeights ||
      'modelSuitability' in genreWeights)
  ) {
    const gw = genreWeights as Partial<WorkflowOptimizerWeights>;
    raw = {
      contentFidelity: gw.contentFidelity ?? 25,
      configurationValidity: gw.configurationValidity ?? 22,
      continuity: gw.continuity ?? 20,
      modelSuitability: gw.modelSuitability ?? 15,
      executionReliability: gw.executionReliability ?? 10,
      costEfficiency: gw.costEfficiency ?? 8,
    };
  } else if (genreWeights && Object.keys(genreWeights).length > 0) {
    // Map 15-dimension GenreProfile / AdaptiveQualityScorecard weights cleanly into the 6 optimizer axes!
    const rec = genreWeights as Record<string, number>;
    raw = {
      contentFidelity:
        (rec.userIntentFidelity ?? 10) +
        (rec.domainAccuracy ?? 8) +
        (rec.actionCompleteness ?? 8) +
        (rec.physicalPlausibility ?? 6),
      configurationValidity: (rec.workflowConfiguration ?? 12) + (rec.technicalDelivery ?? 8) + (rec.promptQuality ?? 6),
      continuity:
        (rec.stateConservation ?? 10) +
        (rec.temporalContinuity ?? 10) +
        (rec.characterConsistency ?? 10),
      modelSuitability: (rec.visualStyle ?? 6) + (rec.cinematography ?? 6) + (rec.audioQuality ?? 6),
      executionReliability: (rec.technicalDelivery ?? 8) + (rec.narrativeCoherence ?? 6),
      costEfficiency: Math.min(12, rec.creditEfficiency ?? 6),
    };
  } else if (PHYSICAL_PROCESS_GENRE_RE.test(genreHint)) {
    raw = {
      contentFidelity: 28,
      configurationValidity: 22,
      continuity: 24,
      modelSuitability: 13,
      executionReliability: 8,
      costEfficiency: 5,
    };
  } else if (CHARACTER_DIALOGUE_GENRE_RE.test(genreHint)) {
    raw = {
      contentFidelity: 25,
      configurationValidity: 20,
      continuity: 23,
      modelSuitability: 17,
      executionReliability: 9,
      costEfficiency: 6,
    };
  } else {
    raw = {
      contentFidelity: 25,
      configurationValidity: 22,
      continuity: 20,
      modelSuitability: 15,
      executionReliability: 10,
      costEfficiency: 8,
    };
  }

  const sum =
    raw.contentFidelity +
    raw.configurationValidity +
    raw.continuity +
    raw.modelSuitability +
    raw.executionReliability +
    raw.costEfficiency;
  const denom = sum > 0 ? sum : 100;
  return {
    contentFidelity: raw.contentFidelity / denom,
    configurationValidity: raw.configurationValidity / denom,
    continuity: raw.continuity / denom,
    modelSuitability: raw.modelSuitability / denom,
    executionReliability: raw.executionReliability / denom,
    costEfficiency: raw.costEfficiency / denom,
  };
}

function shotRequiresContainmentKeyframe(shot: Shot, intent: Intent): boolean {
  if (shot.strategy === 'keyframe_i2v') return true;
  if (shot.initialContainment?.trim()) return true;
  const probe = `${shot.spatial ?? ''} ${shot.action} ${(intent.hardConstraints ?? []).join(' ')} ${(shot.hardConstraints ?? []).join(' ')}`;
  return /\b(?:inside|within)\s+(?:the\s+|a\s+|an\s+)?(?:[\w-]+\s+){0,3}(?:bowl|cup|jar|pot|wok|pan|box|container|basket)\b|\b(?:cutting\s+board|chopping\s+board|bowl|cup|plate)\s+is\s+empty\b/i.test(
    probe,
  );
}

function isCharacterLikeEntity(entity: Entity): boolean {
  if (entity.voice?.trim() || entity.dna?.face || entity.dna?.hair) return true;
  return /\b(?:cat|dog|chef|woman|man|girl|boy|person|character|hero|detective|king|queen|grandpa|grandma)\b/i.test(
    `${entity.id} ${entity.description}`,
  );
}

function inferBestAnchorStrategy(
  shotEntities: Entity[],
  nodeKind: 't2v' | 'reference' | 'i2v' | 'interpolation' | 'extend',
  override?: Exclude<AnchorMode, 'auto'> | 'none',
): Exclude<AnchorMode, 'auto'> | 'none' {
  if (override) return override;
  const strictEntities = shotEntities.filter((e) => e.consistency === 'strict');
  if (strictEntities.length === 0 || nodeKind === 't2v' || nodeKind === 'extend') return 'none';
  const hasRichCharDna = strictEntities.some(
    (e) => isCharacterLikeEntity(e) && e.dna && Object.keys(e.dna).length >= 2,
  );
  if (nodeKind === 'reference') {
    return hasRichCharDna ? 'dna_sheet_to_hero' : 'single_hero';
  }
  return hasRichCharDna || strictEntities.some((e) => e.dna && Object.keys(e.dna).length >= 2)
    ? 'dna_sheet'
    : 'single_hero';
}

function lookupOperationCapability(
  capabilities: ResolvedCapabilityMatrix,
  kind: 't2i' | 't2v' | 'i2v' | 'reference' | 'interpolation' | 'extend',
  familyName: string,
) {
  return capabilities.operations.find((op) => op.kind === kind && op.familyName === familyName);
}

function evaluateSingleCandidate(
  spec: WorkflowCandidateSpec,
  intent: Intent,
  capabilities: ResolvedCapabilityMatrix,
  weights: WorkflowOptimizerWeights,
  qualityTarget: QualityTarget,
): WorkflowCandidateEvaluation {
  const tier = capabilities.serviceTier;
  const effectiveAspect = capabilities.effectiveAspectRatio;
  const genreProbe = `${intent.genreId ?? ''} ${intent.genre}`;
  const isPhysicalGenre = PHYSICAL_PROCESS_GENRE_RE.test(genreProbe);

  const imageCfg = chooseConfig('t2i', effectiveAspect, tier, undefined, qualityTarget);
  const imageModelFamily = imageCfg?.model ?? '🍌 Nano Banana 2';

  const strictEntities = intent.entities.filter((e) => e.consistency === 'strict');
  const hasGlobalHardConstraints = Boolean(intent.hardConstraints?.length) || Boolean(intent.mediumLock);

  const shotDecisions: OptimizedShotDecision[] = [];
  const rejectionReasons: string[] = [];
  const rationale: string[] = [];

  let hardConstraintsPreserved = true;
  let knownCredits = 0;
  let hasUnverifiedOmniPricing = false;
  let totalTrimWasteSeconds = 0;

  let fidelityPenalty = 0;
  let validityPenalty = 0;
  let continuityPenalty = 0;
  let suitabilityBonus = 0;
  let reliabilityPenalty = 0;

  for (let i = 0; i < intent.shots.length; i += 1) {
    const shot = intent.shots[i];
    const nextShot = intent.shots[i + 1];
    const nextRequiresExactEndFrame =
      nextShot?.boundary === 'continuous' || nextShot?.boundary === 'extend';
    const shotEntities = shot.entityIds
      .map((id) => intent.entities.find((e) => e.id === id))
      .filter((e): e is Entity => Boolean(e));
    const shotStrictEntities = shotEntities.filter((e) => e.consistency === 'strict');
    const needsContainmentLock = shotRequiresContainmentKeyframe(shot, intent);
    const shotHasHardLocks =
      hasGlobalHardConstraints ||
      Boolean(shot.hardConstraints?.length) ||
      shotStrictEntities.length > 0 ||
      needsContainmentLock;

    // 1. Determine node operation & strategy for this shot under candidate spec
    let strategy: OptimizedShotDecision['strategy'];
    let nodeKind: OptimizedShotDecision['nodeKind'];
    let startFrameWiring: StartFramePortWiring = 'none';

    if (shot.boundary === 'morph') {
      strategy = 'interpolation';
      nodeKind = 'interpolation';
      startFrameWiring = 'start_end_interpolation';
    } else if (shot.boundary === 'extend') {
      strategy = 'extend';
      nodeKind = 'extend';
      startFrameWiring = 'extend_video';
    } else if (shot.boundary === 'continuous') {
      if (spec.forceLastFrameToReferences) {
        strategy = 'reference';
        nodeKind = 'reference';
        startFrameWiring = 'last_frame_to_references';
        rejectionReasons.push(
          `INVALID_CONTINUATION_PORT_LAST_FRAME_TO_REFERENCES:${shot.id} — videoLastFrame must connect to i2v "image" start-frame port, never to "references".`,
        );
        validityPenalty += 100;
        continuityPenalty += 80;
      } else {
        strategy = 'keyframe_i2v';
        nodeKind = 'i2v';
        startFrameWiring = 'last_frame_to_i2v_image';
      }
    } else if (spec.preferredAnchoredStrategy === 't2v' || (shotStrictEntities.length === 0 && !needsContainmentLock && shot.strategy === 't2v')) {
      strategy = 't2v';
      nodeKind = 't2v';
      startFrameWiring = 'none';
    } else if (spec.preferredAnchoredStrategy === 'keyframe_i2v' || shot.strategy === 'keyframe_i2v' || (spec.preferredFamily === 'hybrid_optimal' && needsContainmentLock)) {
      strategy = 'keyframe_i2v';
      nodeKind = 'i2v';
      startFrameWiring = 'keyframe_to_i2v_image';
    } else if (shotStrictEntities.length > 0) {
      strategy = 'reference';
      nodeKind = 'reference';
      startFrameWiring = 'anchors_to_references';
    } else if (needsContainmentLock) {
      strategy = 'keyframe_i2v';
      nodeKind = 'i2v';
      startFrameWiring = 'keyframe_to_i2v_image';
    } else {
      strategy = 't2v';
      nodeKind = 't2v';
      startFrameWiring = 'none';
    }

    const anchorStrategy = inferBestAnchorStrategy(
      shotEntities,
      nodeKind,
      spec.anchorStrategyOverride,
    );

    // Hard Rule: NEVER trade away HARD_CONSTRAINTs / strict identity / containment locks to save credits!
    if (
      shotHasHardLocks &&
      ((shotStrictEntities.length > 0 && strategy === 't2v' && shot.boundary !== 'continuous' && shot.boundary !== 'extend') ||
        (shotStrictEntities.length > 0 && anchorStrategy === 'none' && shot.boundary !== 'continuous' && shot.boundary !== 'extend'))
    ) {
      hardConstraintsPreserved = false;
      rejectionReasons.push(
        `HARD_CONSTRAINT_COMPROMISED_FOR_COST:${shot.id} — unanchored t2v drops strict identity/hard constraints.`,
      );
      fidelityPenalty += 75;
      continuityPenalty += 60;
    }

    if (needsContainmentLock && strategy === 't2v') {
      if (Boolean(shot.hardConstraints?.length) || Boolean(intent.hardConstraints?.length) || Boolean(shot.initialContainment)) {
        hardConstraintsPreserved = false;
        rejectionReasons.push(
          `HARD_CONSTRAINT_COMPROMISED_FOR_COST:${shot.id} — dropping Start Keyframe compromises locked initial containment.`,
        );
      }
      fidelityPenalty += 35;
    }

    // 2. Select model family for this shot
    let chosenFamily: string;
    if (spec.preferredFamily === 'hybrid_optimal') {
      if (nodeKind === 'extend') {
        chosenFamily = 'Veo 3.1 - Lite';
      } else {
        const veoCap = lookupOperationCapability(capabilities, nodeKind, 'Veo 3.1 - Lite');
        const veoHasExactDuration = Boolean(
          veoCap?.supportedDurationsSeconds.includes(shot.durationSeconds),
        );
        if (shot.durationSeconds > 8 || (nextRequiresExactEndFrame && !veoHasExactDuration)) {
          chosenFamily = 'Omni 1.2 Flash';
        } else if (veoHasExactDuration && (qualityTarget === 'master' || shot.durationSeconds === 8)) {
          chosenFamily = 'Veo 3.1 - Lite';
        } else {
          chosenFamily = 'Omni 1.2 Flash';
        }
      }
    } else {
      chosenFamily = spec.preferredFamily;
    }

    // 3. Validate against real flowModelRegistry capabilities
    const opCap = lookupOperationCapability(capabilities, nodeKind, chosenFamily);
    const matchingDuration = opCap?.supportedDurationsSeconds.find((d) => d >= shot.durationSeconds);

    if (!opCap || matchingDuration === undefined) {
      rejectionReasons.push(
        `UNSUPPORTED_MODEL_CAPABILITY:${shot.id} — ${chosenFamily} does not support ${nodeKind} at >= ${shot.durationSeconds}s on ${tier}.`,
      );
      validityPenalty += 100;
      shotDecisions.push({
        shotId: shot.id,
        strategy,
        nodeKind,
        modelFamily: chosenFamily,
        requestedDurationSeconds: shot.durationSeconds,
        generatedDurationSeconds: shot.durationSeconds,
        trimWasteSeconds: 0,
        resolution: qualityTarget === 'draft' ? '360p' : '720p',
        anchorStrategy,
        startFrameWiring,
      });
      continue;
    }

    const cfg = chooseConfigForFamily(
      nodeKind,
      effectiveAspect,
      tier,
      chosenFamily,
      shot.durationSeconds,
      qualityTarget,
    );
    const generatedDuration = matchingDuration;
    const trimWaste = Math.max(0, generatedDuration - shot.durationSeconds);
    totalTrimWasteSeconds += trimWaste;

    // Single-clip workflows cannot use Stitch trim!
    if (intent.shots.length === 1 && trimWaste > 0) {
      rejectionReasons.push(
        `SINGLE_CLIP_TRIM_UNSUPPORTED:${shot.id} — standalone ${chosenFamily} clip generates ${generatedDuration}s (> requested ${shot.durationSeconds}s) without Stitch.`,
      );
      validityPenalty += 100;
    }

    // Continuation-after-trim trap! (e.g., Veo 8s r2v on a 6s shot followed by continuous/extend!)
    if (trimWaste > 0 && nextShot?.boundary === 'continuous') {
      rejectionReasons.push(
        `CONTINUATION_AFTER_TRIM_UNSUPPORTED:${shot.id}->${nextShot.id} — ${chosenFamily} ${nodeKind} generates ${generatedDuration}s for a ${shot.durationSeconds}s shot (${trimWaste}s trim waste), poisoning videoLastFrame continuation into ${nextShot.id}.`,
      );
      validityPenalty += 100;
      continuityPenalty += 75;
    }
    if (trimWaste > 0 && nextShot?.boundary === 'extend') {
      rejectionReasons.push(
        `EXTEND_AFTER_TRIM_UNSUPPORTED:${shot.id}->${nextShot.id} — ${chosenFamily} generates ${generatedDuration}s for a ${shot.durationSeconds}s shot, breaking Extend Forward continuity.`,
      );
      validityPenalty += 100;
      continuityPenalty += 75;
    }

    // Non-fatal trim waste still penalizes pacing/action completeness and wastes provider generation!
    if (trimWaste > 0 && !nextRequiresExactEndFrame && intent.shots.length > 1) {
      continuityPenalty += trimWaste * 7;
      fidelityPenalty += trimWaste * 5;
      reliabilityPenalty += trimWaste * 3;
    }

    // Strategy & model suitability scoring
    if (needsContainmentLock && startFrameWiring === 'keyframe_to_i2v_image') {
      suitabilityBonus += 10;
      rationale.push(
        `${shot.id}: keyframe_i2v locks pre-action spatial containment via Start Keyframe before i2v motion.`,
      );
    } else if (needsContainmentLock && nodeKind === 'reference') {
      fidelityPenalty += isPhysicalGenre ? 14 : 8;
      continuityPenalty += 8;
    }

    if (trimWaste === 0) {
      suitabilityBonus += 6;
      if (chosenFamily === 'Omni 1.2 Flash' && ![4, 6, 8].includes(shot.durationSeconds)) {
        rationale.push(
          `${shot.id}: Omni 1.2 Flash 3..15s integer slider matches ${shot.durationSeconds}s natively with 0s trim waste.`,
        );
      }
    }

    if (chosenFamily === 'Veo 3.1 - Lite' && shot.durationSeconds === 8 && (Boolean(shot.dialogue) || qualityTarget === 'master')) {
      suitabilityBonus += 8;
    }

    const durCredit = opCap.knownCreditsByDuration[generatedDuration];
    if (typeof durCredit === 'number') {
      knownCredits += durCredit;
    } else {
      hasUnverifiedOmniPricing = true;
    }

    shotDecisions.push({
      shotId: shot.id,
      strategy,
      nodeKind,
      modelFamily: chosenFamily,
      requestedDurationSeconds: shot.durationSeconds,
      generatedDurationSeconds: generatedDuration,
      trimWasteSeconds: trimWaste,
      resolution: cfg?.resolution ?? (qualityTarget === 'draft' && opCap.resolutions.includes('360p') ? '360p' : '720p'),
      anchorStrategy,
      startFrameWiring,
      ...(cfg ? { config: cfg } : {}),
    });
  }

  const valid = rejectionReasons.length === 0 && hardConstraintsPreserved;
  const anchorBonus =
    strictEntities.length > 0 && shotDecisions.some((d) => d.anchorStrategy === 'dna_sheet_to_hero' || d.anchorStrategy === 'dna_sheet')
      ? 8
      : 0;

  const scores: WorkflowQualityScores = {
    contentFidelity: clamp100(92 + anchorBonus - fidelityPenalty),
    configurationValidity: valid ? clamp100(100 - validityPenalty) : clamp100(Math.max(0, 35 - validityPenalty)),
    continuity: clamp100(92 + anchorBonus - continuityPenalty),
    modelSuitability: clamp100(82 + suitabilityBonus / Math.max(1, intent.shots.length)),
    executionReliability: valid ? clamp100(94 - reliabilityPenalty) : clamp100(Math.max(0, 40 - reliabilityPenalty)),
    costEfficiency: clamp100(
      hasUnverifiedOmniPricing
        ? Math.max(60, 88 - totalTrimWasteSeconds * 8)
        : Math.max(35, 96 - knownCredits * 0.6 - totalTrimWasteSeconds * 8),
    ),
  };

  const weightedRaw =
    scores.contentFidelity * weights.contentFidelity +
    scores.configurationValidity * weights.configurationValidity +
    scores.continuity * weights.continuity +
    scores.modelSuitability * weights.modelSuitability +
    scores.executionReliability * weights.executionReliability +
    scores.costEfficiency * weights.costEfficiency;

  const totalScore = clamp100(valid ? weightedRaw : Math.min(39, weightedRaw * 0.4));

  return {
    candidateId: spec.candidateId,
    label: spec.label,
    valid,
    hardConstraintsPreserved,
    totalScore,
    scores,
    weightsUsed: weights,
    shots: shotDecisions,
    imageModelFamily,
    totalTrimWasteSeconds,
    knownCredits,
    hasUnverifiedOmniPricing,
    rejectionReasons,
    rationale,
  };
}

/**
 * Evaluates candidate `(strategy × modelFamily × duration × anchorStrategy)` combinations
 * against real `flowModelRegistry.ts` capabilities and selects the highest-quality valid workflow configuration.
 */
export function optimizeWorkflowCandidates(
  intentInput: unknown,
  capabilitiesInput?: ResolvedCapabilityMatrix,
  genreWeights?: GenreWeightInput,
  options?: { extraCandidates?: readonly WorkflowCandidateSpec[] },
): WorkflowOptimizationResult {
  const intent = parseVideoIntent(intentInput);
  const tier = intent.serviceTier ?? 'SERVICE_TIER_INTERMEDIATE';
  const qualityTarget: QualityTarget = intent.qualityTarget ?? 'standard';
  const capabilities =
    capabilitiesInput ?? inspectRegistryCapabilities(intent.aspectRatio, tier);
  const weights = normalizeOptimizerWeights(
    genreWeights,
    `${intent.genreId ?? ''} ${intent.genre}`,
  );

  const defaultSpecs: WorkflowCandidateSpec[] = [
    {
      candidateId: 'hybrid_optimal',
      label: 'Hybrid Optimal (Exact-Duration Omni 3..15s + Veo 8s Master/Extend + Containment Keyframe Lock)',
      preferredFamily: 'hybrid_optimal',
      preferredAnchoredStrategy: 'reference',
    },
    {
      candidateId: 'omni_exact_keyframe_i2v',
      label: 'Omni 1.2 Flash Exact Integer Slider (3..15s) + Start Keyframe I2V Lock',
      preferredFamily: 'Omni 1.2 Flash',
      preferredAnchoredStrategy: 'keyframe_i2v',
    },
    {
      candidateId: 'omni_exact_reference',
      label: 'Omni 1.2 Flash Exact Integer Slider (3..15s) + Hero Reference R2V',
      preferredFamily: 'Omni 1.2 Flash',
      preferredAnchoredStrategy: 'reference',
    },
    {
      candidateId: 'veo_keyframe_i2v',
      label: 'Veo 3.1 - Lite + Start Keyframe I2V Lock',
      preferredFamily: 'Veo 3.1 - Lite',
      preferredAnchoredStrategy: 'keyframe_i2v',
    },
    {
      candidateId: 'veo_reference_r2v',
      label: 'Veo 3.1 - Lite + 8s Hero Reference R2V',
      preferredFamily: 'Veo 3.1 - Lite',
      preferredAnchoredStrategy: 'reference',
    },
    {
      candidateId: 'unanchored_t2v_budget',
      label: 'Unanchored T2V Only (Minimal Node Count)',
      preferredFamily: 'Omni 1.2 Flash',
      preferredAnchoredStrategy: 't2v',
      anchorStrategyOverride: 'none',
    },
  ];

  if (intent.shots.some((s) => s.boundary === 'continuous')) {
    defaultSpecs.push({
      candidateId: 'miswired_last_frame_to_references',
      label: 'Miswired Continuation (videoLastFrame -> references instead of i2v.image)',
      preferredFamily: 'Omni 1.2 Flash',
      preferredAnchoredStrategy: 'reference',
      forceLastFrameToReferences: true,
    });
  }

  const allSpecs = [...defaultSpecs, ...(options?.extraCandidates ?? [])];
  const candidates = allSpecs.map((spec) =>
    evaluateSingleCandidate(spec, intent, capabilities, weights, qualityTarget),
  );

  candidates.sort((a, b) => {
    if (a.valid !== b.valid) return a.valid ? -1 : 1;
    if (a.hardConstraintsPreserved !== b.hardConstraintsPreserved) {
      return a.hardConstraintsPreserved ? -1 : 1;
    }
    if (Math.abs(b.totalScore - a.totalScore) > 0.05) return b.totalScore - a.totalScore;
    if (a.totalTrimWasteSeconds !== b.totalTrimWasteSeconds) {
      return a.totalTrimWasteSeconds - b.totalTrimWasteSeconds;
    }
    return b.scores.contentFidelity - a.scores.contentFidelity;
  });

  const recommended = candidates.find((c) => c.valid && c.hardConstraintsPreserved);
  if (!recommended) {
    throw new Error(
      `NO_VALID_WORKFLOW_CANDIDATE — All ${candidates.length} candidates failed capability or constraint checks: ${candidates[0]?.rejectionReasons.join('; ') ?? 'unknown'}`,
    );
  }

  const appliedIntent: Intent = {
    ...intent,
    shots: intent.shots.map((s, idx) => {
      const dec = recommended.shots[idx];
      if (!dec || s.boundary === 'morph' || s.boundary === 'continuous' || s.boundary === 'extend') {
        return s;
      }
      const nextStrategy: Shot['strategy'] =
        dec.strategy === 'keyframe_i2v'
          ? 'keyframe_i2v'
          : dec.strategy === 'reference'
            ? 'reference'
            : 't2v';
      return { ...s, strategy: s.strategy && s.strategy !== 'auto' ? s.strategy : nextStrategy };
    }),
  };

  return {
    recommended,
    candidates,
    capabilities,
    appliedIntent,
  };
}
