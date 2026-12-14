import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXPERIENCE_MEMORY_STORAGE_KEY,
  MAX_BYTES,
  MAX_ENTRIES,
  clearExperienceMemory,
  queryExperiencePriors,
  readBenchmarkExperiences,
  recordBenchmarkExperience,
  synthesizeExperienceKnowledge,
  type ExperienceBenchmarkInput,
} from '../../src/agent/memory/ExperienceMemoryStore';
import {
  inspectProductionState,
  saveProductionCheckpoint,
  type ProductionDescriptor,
} from '../../src/agent/memory/ProductionStateStore';
import {
  GENRE_WEIGHT_PRESETS,
  PRE_RENDER_DIMENSIONS,
  QUALITY_DIMENSIONS_15,
  VISUAL_GATE_DIMENSIONS,
  evaluateAdaptiveQualityScorecard,
  resolveGenreQualityWeights,
  type DimensionEvaluationInput,
  type QualityDimensionId,
} from '../../ai-evaluation/evaluators/AdaptiveQualityScorecard';
import {
  buildOfflinePreRenderScorecard,
  scorecardToEvaluationChecks,
} from '../../ai-evaluation/evaluators/adaptiveScorecard';
import { node } from '../../src/ui/studio/model';

function createMockStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: vi.fn((k: string) => data.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => {
      data.set(k, String(v));
    }),
    removeItem: vi.fn((k: string) => {
      data.delete(k);
    }),
  };
}

function makeExperience(overrides: Partial<ExperienceBenchmarkInput> = {}): ExperienceBenchmarkInput {
  return {
    genre: 'cooking',
    taskCategory: 'repeated_cutting',
    model: 'Omni 1.2 Flash',
    capabilityVersion: '2026.11',
    promptVersion: 'v2-16slot-affirmative',
    workflowVersion: 'wf-v2',
    shotDurationSec: 8,
    actionComplexity: 'moderate',
    referenceStrategy: 'keyframe_i2v',
    expectedResult: '4 distinct knife cuts yielding 5 carrot rounds with green apron intact',
    observedResult: 'All 4 cuts completed cleanly with 1.5s hold, no drift, no truncation',
    creditCost: 20,
    renderLatencyMs: 18400,
    evidenceRefs: [`receipt:proj-1:node-2:media_${Math.random().toString(36).slice(2, 10)}`],
    commitSha: '706d0034',
    verifiedLive: true,
    ...overrides,
  };
}

function allVerifiedDimensions(scoreValue = 96): Record<QualityDimensionId, DimensionEvaluationInput> {
  const preSet = new Set<QualityDimensionId>(PRE_RENDER_DIMENSIONS);
  return Object.fromEntries(
    QUALITY_DIMENSIONS_15.map((d) => [
      d,
      {
        score: scoreValue,
        evidenceScope: preSet.has(d) ? 'verified_structural' : 'verified_visual',
        rationale: `${d} verified cleanly.`,
      } satisfies DimensionEvaluationInput,
    ]),
  ) as Record<QualityDimensionId, DimensionEvaluationInput>;
}

describe('Section 18: ExperienceMemoryStore & Epistemic Promotion', () => {
  beforeEach(() => {
    clearExperienceMemory();
  });

  afterEach(() => {
    clearExperienceMemory();
    vi.unstubAllGlobals();
  });

  it('keeps a single live render in unverifiedHypotheses and NEVER claims model weight fine-tuning', () => {
    const store = createMockStorage();
    recordBenchmarkExperience(
      makeExperience({
        id: 'single-live-1',
        evidenceRefs: ['receipt:proj-a:media-001'],
      }),
      store,
    );

    const synthesized = synthesizeExperienceKnowledge(undefined, { storage: store });
    expect(synthesized.learningMechanism).toBe('prompt_skill_engine_calibration');
    expect(synthesized.claimsModelWeightFineTuning).toBe(false);
    expect(synthesized.totalRecords).toBe(1);
    expect(synthesized.verifiedLiveRecords).toBe(1);

    // Zero promoted rules from a single render!
    expect(synthesized.provenPromptPatterns).toHaveLength(0);
    expect(synthesized.timingRecommendations).toHaveLength(0);
    expect(synthesized.genreWorkflowStrategies).toHaveLength(0);
    expect(synthesized.failurePatterns).toHaveLength(0);
    expect(synthesized.modelSpecificLimitations).toHaveLength(0);
    expect(synthesized.successfulRepairPatterns).toHaveLength(0);

    expect(synthesized.unverifiedHypotheses.length).toBeGreaterThanOrEqual(3);
    for (const hyp of synthesized.unverifiedHypotheses) {
      expect(hyp.status).toBe('hypothesis');
      expect(hyp.holdReason).toBe('SINGLE_RENDER_ONLY');
    }
  });

  it('prevents duplicate evidenceRef logging of the same render from faking >= 2 independent runs', () => {
    const store = createMockStorage();
    recordBenchmarkExperience(
      makeExperience({ id: 'dup-a', evidenceRefs: ['receipt:proj-a:identical-media-99'] }),
      store,
    );
    recordBenchmarkExperience(
      makeExperience({ id: 'dup-b', evidenceRefs: ['receipt:proj-a:identical-media-99'] }),
      store,
    );

    const synthesized = synthesizeExperienceKnowledge(undefined, { storage: store });
    expect(synthesized.provenPromptPatterns).toHaveLength(0);
    expect(
      synthesized.unverifiedHypotheses.some(
        (h) => h.targetBucket === 'provenPromptPatterns' && h.holdReason === 'SINGLE_RENDER_ONLY',
      ),
    ).toBe(true);
  });

  it('keeps multiple offline (verifiedLive: false) runs in unverifiedHypotheses without promotion', () => {
    const store = createMockStorage();
    for (let i = 1; i <= 4; i += 1) {
      recordBenchmarkExperience(
        makeExperience({
          id: `offline-${i}`,
          verifiedLive: false,
          creditCost: 0,
          evidenceRefs: [`offline-audit:${i}`],
        }),
        store,
      );
    }

    const synthesized = synthesizeExperienceKnowledge(undefined, { storage: store });
    expect(synthesized.verifiedLiveRecords).toBe(0);
    expect(synthesized.provenPromptPatterns).toHaveLength(0);
    expect(synthesized.timingRecommendations).toHaveLength(0);
    expect(synthesized.genreWorkflowStrategies).toHaveLength(0);
    expect(
      synthesized.unverifiedHypotheses.every((h) => h.holdReason === 'UNVERIFIED_OFFLINE_ONLY'),
    ).toBe(true);
  });

  it('promotes across all 6 verified knowledge buckets only when >= 2 independent live records achieve >= 0.7 consistency', () => {
    const store = createMockStorage();

    // 2 independent verified passing runs for 8s atomic/moderate repeated_cutting
    recordBenchmarkExperience(
      makeExperience({
        id: 'pass-1',
        shotDurationSec: 8,
        actionComplexity: 'moderate',
        evidenceRefs: ['receipt:proj-1:media-101'],
      }),
      store,
    );
    recordBenchmarkExperience(
      makeExperience({
        id: 'pass-2',
        shotDurationSec: 8,
        actionComplexity: 'moderate',
        evidenceRefs: ['receipt:proj-1:media-102'],
      }),
      store,
    );

    // 2 independent verified compound-overload failure runs + successful shot-split repairs
    recordBenchmarkExperience(
      makeExperience({
        id: 'fail-repair-1',
        shotDurationSec: 4,
        actionComplexity: 'compound',
        promptVersion: 'v1-crammed',
        workflowVersion: 'wf-v1-crammed',
        observedResult: 'FAIL: 4 aromatics crammed into 4s truncated after first chop',
        failureClassification: 'ACTION_OVERLOAD_TRUNCATION',
        repairStrategy: 'reduce_actions_or_split_shot',
        repairOutcome: 'improved',
        evidenceRefs: ['receipt:proj-2:media-201'],
      }),
      store,
    );
    recordBenchmarkExperience(
      makeExperience({
        id: 'fail-repair-2',
        shotDurationSec: 4,
        actionComplexity: 'compound',
        promptVersion: 'v1-crammed',
        workflowVersion: 'wf-v1-crammed',
        observedResult: 'FAIL: compound aromatic prep truncated at cut 2',
        failureClassification: 'ACTION_OVERLOAD_TRUNCATION',
        repairStrategy: 'reduce_actions_or_split_shot',
        repairOutcome: 'improved',
        evidenceRefs: ['receipt:proj-2:media-202'],
      }),
      store,
    );

    const synthesized = synthesizeExperienceKnowledge(undefined, { storage: store });

    expect(synthesized.learningMechanism).toBe('prompt_skill_engine_calibration');
    expect(synthesized.provenPromptPatterns).toHaveLength(1);
    expect(synthesized.provenPromptPatterns[0]).toMatchObject({
      status: 'verified',
      genre: 'cooking',
      taskCategory: 'repeated_cutting',
      promptVersion: 'v2-16slot-affirmative',
      evidenceCount: 2,
      consistencyRate: 1,
    });

    expect(synthesized.timingRecommendations).toHaveLength(1);
    expect(synthesized.timingRecommendations[0]).toMatchObject({
      status: 'verified',
      minVerifiedDurationSec: 8,
      recommendedDurationSec: 8,
      evidenceCount: 2,
    });

    expect(synthesized.genreWorkflowStrategies).toHaveLength(1);
    expect(synthesized.failurePatterns).toHaveLength(1);
    expect(synthesized.failurePatterns[0]).toMatchObject({
      status: 'verified',
      failureClassification: 'ACTION_OVERLOAD_TRUNCATION',
      actionComplexity: 'compound',
      evidenceCount: 2,
      consistencyRate: 1,
    });

    expect(synthesized.modelSpecificLimitations).toHaveLength(1);
    expect(synthesized.modelSpecificLimitations[0]).toMatchObject({
      status: 'verified',
      model: 'Omni 1.2 Flash',
      failureClassification: 'ACTION_OVERLOAD_TRUNCATION',
      evidenceCount: 2,
    });

    expect(synthesized.successfulRepairPatterns).toHaveLength(1);
    expect(synthesized.successfulRepairPatterns[0]).toMatchObject({
      status: 'verified',
      failureClassification: 'ACTION_OVERLOAD_TRUNCATION',
      repairStrategy: 'reduce_actions_or_split_shot',
      evidenceCount: 2,
      consistencyRate: 1,
    });
  });

  it('holds noisy < 0.7 consistency candidates in unverifiedHypotheses with INCONSISTENT_OUTCOME_RATE', () => {
    const store = createMockStorage();
    // 2 passes and 1 failure under identical prompt/complexity -> 2/3 = 0.667 < 0.7
    recordBenchmarkExperience(
      makeExperience({ id: 'noisy-1', evidenceRefs: ['receipt:noisy-1'] }),
      store,
    );
    recordBenchmarkExperience(
      makeExperience({ id: 'noisy-2', evidenceRefs: ['receipt:noisy-2'] }),
      store,
    );
    recordBenchmarkExperience(
      makeExperience({
        id: 'noisy-3',
        observedResult: 'FAIL: missed fourth cut',
        failureClassification: 'INCOMPLETE_ACTION',
        evidenceRefs: ['receipt:noisy-3'],
      }),
      store,
    );

    const synthesized = synthesizeExperienceKnowledge(undefined, { storage: store });
    expect(synthesized.provenPromptPatterns).toHaveLength(0);
    const heldPrompt = synthesized.unverifiedHypotheses.find(
      (h) => h.targetBucket === 'provenPromptPatterns',
    );
    expect(heldPrompt).toBeDefined();
    expect(heldPrompt?.holdReason).toBe('INCONSISTENT_OUTCOME_RATE');
    expect(heldPrompt?.consistencyRate).toBeCloseTo(0.667, 2);
  });

  it('sanitizes secrets, tokens, cookies, and raw signed URLs, falls back without localStorage, and enforces bounds', () => {
    // 1. Test graceful in-memory fallback when localStorage is absent
    const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Reflect.deleteProperty(globalThis, 'localStorage');
    try {
      clearExperienceMemory();
      recordBenchmarkExperience(
        makeExperience({
          id: 'fallback-sanitized',
          observedResult:
            'Auth Bearer ya29.a0AfH6SMB_secretToken123456789 cookie: __Secure-1PSID=secretCookieValue; SID=rawSid999',
          evidenceRefs: [
            'https://storage.googleapis.com/flow-bucket/clip.mp4?X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Signature=deadbeef987654321',
          ],
        }),
      );
      const records = readBenchmarkExperiences();
      expect(records).toHaveLength(1);
      const serialized = JSON.stringify(records[0]);
      expect(serialized).not.toContain('ya29.a0AfH6SMB_secretToken123456789');
      expect(serialized).not.toContain('secretCookieValue');
      expect(serialized).not.toContain('rawSid999');
      expect(serialized).not.toContain('deadbeef987654321');
      expect(records[0].evidenceRefs[0]).toBe(
        'https://storage.googleapis.com/flow-bucket/clip.mp4?[REDACTED_SIGNED_QUERY]',
      );
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
      }
    }

    // 2. Test MAX_ENTRIES (200) and MAX_BYTES (300_000) bounds
    const store = createMockStorage();
    for (let i = 1; i <= MAX_ENTRIES + 15; i += 1) {
      recordBenchmarkExperience(
        makeExperience({
          id: `bounded-${i}`,
          evidenceRefs: [`receipt:bounded:${i}`],
        }),
        store,
      );
    }
    const storedRaw = store.data.get(EXPERIENCE_MEMORY_STORAGE_KEY)!;
    expect(new TextEncoder().encode(storedRaw).byteLength).toBeLessThanOrEqual(MAX_BYTES);
    const bounded = readBenchmarkExperiences(store);
    expect(bounded.length).toBe(MAX_ENTRIES);
    expect(bounded[0].id).toBe('bounded-16');
    expect(bounded.at(-1)?.id).toBe(`bounded-${MAX_ENTRIES + 15}`);
  });

  it('wires additive read-only experiencePriors into ProductionStateStore.inspectProductionState without extra writes', () => {
    const store = createMockStorage();
    recordBenchmarkExperience(
      makeExperience({ id: 'prior-1', genre: 'comedy', evidenceRefs: ['receipt:c1'] }),
      store,
    );
    recordBenchmarkExperience(
      makeExperience({ id: 'prior-2', genre: 'comedy', evidenceRefs: ['receipt:c2'] }),
      store,
    );

    const nodes = [
      node('1', 'prompt', 0, 0, { config: { prompt: 'Comedy setup' } }),
      node('2', 't2v', 300, 0),
    ];
    const edges = [
      { id: 'e1', source: '1', sourceHandle: 'prompt', target: '2', targetHandle: 'prompt' },
    ];
    const desc: ProductionDescriptor = {
      genre: 'comedy',
      targetDurationSeconds: 6,
      aspectRatio: '9:16',
      fps: 24,
      shots: [{ id: 'S1', alias: 'shot0', method: 't2v', durationSeconds: 6, boundary: 'initial' }],
    };

    saveProductionCheckpoint('proj-comedy', desc, { p0: '1', shot0: '2' }, nodes, edges, store);
    const writesBeforeInspect = store.setItem.mock.calls.length;

    const state = inspectProductionState('proj-comedy', nodes, edges, store);
    expect(store.setItem.mock.calls.length).toBe(writesBeforeInspect);
    expect(state.experiencePriors.learningMechanism).toBe('prompt_skill_engine_calibration');
    expect(state.experiencePriors.activeGenre).toBe('comedy');
    expect(state.experiencePriors.totalMatchingRecords).toBe(2);
    expect(state.experiencePriors.verifiedPatternCount).toBeGreaterThanOrEqual(3);

    const queried = queryExperiencePriors({ genre: 'comedy', limit: 1 }, store);
    expect(queried.totalMatchingRecords).toBe(2);
    expect(queried.matchingRecords).toHaveLength(1);
  });
});

describe('Section 20: AdaptiveQualityScorecard (15 Dimensions, Genre Weights & Veto Rules)', () => {
  it('defines all 15 required quality dimensions and ensures every genre weight preset sums to 100', () => {
    expect(QUALITY_DIMENSIONS_15).toEqual([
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
    ]);
    expect(PRE_RENDER_DIMENSIONS.length + VISUAL_GATE_DIMENSIONS.length).toBe(15);

    for (const [, preset] of Object.entries(GENRE_WEIGHT_PRESETS)) {
      const sum = QUALITY_DIMENSIONS_15.reduce((acc, d) => acc + preset[d], 0);
      expect(sum).toBe(100);
    }

    const cooking = resolveGenreQualityWeights('cooking').weights;
    const comedy = resolveGenreQualityWeights('comedy').weights;
    const commercial = resolveGenreQualityWeights('product_commercial').weights;
    const horror = resolveGenreQualityWeights('horror').weights;

    // Cooking prioritizes physical process & state conservation over drama/dialogue
    expect(cooking.stateConservation).toBeGreaterThan(comedy.stateConservation);
    expect(cooking.actionCompleteness).toBeGreaterThan(comedy.actionCompleteness);
    expect(cooking.physicalPlausibility).toBeGreaterThan(comedy.physicalPlausibility);
    expect(cooking.domainAccuracy).toBeGreaterThan(horror.domainAccuracy);

    // Comedy prioritizes narrative coherence, character consistency & cinematography
    expect(comedy.narrativeCoherence).toBeGreaterThan(cooking.narrativeCoherence);
    expect(comedy.characterConsistency).toBeGreaterThan(cooking.characterConsistency);

    // Commercial prioritizes user intent fidelity, visual style & product/domain accuracy
    expect(commercial.userIntentFidelity).toBeGreaterThan(cooking.userIntentFidelity);
    expect(commercial.visualStyle).toBeGreaterThan(cooking.visualStyle);

    // Horror prioritizes cinematography, audio quality & temporal continuity
    expect(horror.cinematography).toBeGreaterThan(cooking.cinematography);
    expect(horror.audioQuality).toBeGreaterThan(cooking.audioQuality);
    expect(horror.temporalContinuity).toBeGreaterThan(commercial.temporalContinuity);
  });

  it('enforces Critical-Defect Veto: 95+ average cooking video with reversed recipe order is BLOCKED, never PASS', () => {
    const dims = allVerifiedDimensions(97);
    const report = evaluateAdaptiveQualityScorecard({
      genre: 'cooking',
      dimensions: dims,
      criticalDefects: [
        {
          code: 'REVERSED_RECIPE_CHRONOLOGY',
          dimension: 'domainAccuracy',
          message: 'Plating finished golden chicken occurs in Shot 1 before raw wok searing in Shot 2.',
          severity: 'blocking',
          stage: 'pre_render',
        },
      ],
    });

    expect(report.overallWeightedScore).toBeGreaterThanOrEqual(95);
    expect(report.vetoed).toBe(true);
    expect(report.finalVerdict).toBe('BLOCKED');
    expect(report.finalVerdict).not.toBe('PASS');
    expect(report.vetoReasons[0]).toContain('REVERSED_RECIPE_CHRONOLOGY');
  });

  it('enforces Critical-Defect Veto on post-render media truncation -> NEEDS_REGENERATION', () => {
    const dims = allVerifiedDimensions(94);
    const report = evaluateAdaptiveQualityScorecard({
      genre: 'cooking',
      dimensions: dims,
      criticalDefects: [
        {
          code: 'ACTION_TRUNCATED_AT_CUT_2',
          dimension: 'actionCompleteness',
          message: 'Only 2 of 4 required knife cuts completed before clip ended.',
          severity: 'regeneration',
          stage: 'post_render',
        },
      ],
    });

    expect(report.overallWeightedScore).toBeGreaterThanOrEqual(90);
    expect(report.vetoed).toBe(true);
    expect(report.finalVerdict).toBe('NEEDS_REGENERATION');
  });

  it('enforces Hard Anti-Inflation on unverified visual dimensions and separates preRenderScore, visualGateScore, and finalVerdict', () => {
    const offlineCard = buildOfflinePreRenderScorecard({
      genre: 'cooking',
      hardConstraintsMatched: 4,
      hardConstraintsTotal: 4,
      forbiddenViolations: [],
      scriptStatus: 'PASS',
      scriptErrorCodes: [],
      dagValid: true,
      dagIssues: [],
      allPromptsWithinCharLimit: true,
      maxPromptChars: 640,
      promptContradictions: [],
      estimatedLiveCredits: 60,
      maxAllowedLiveCredits: 140,
      offlineCreditsSpent: 0,
    });

    expect(offlineCard.preRenderScore).toBeGreaterThanOrEqual(95);
    expect(offlineCard.visualGateScore).toBeNull();
    expect(offlineCard.visualGateStatus).toBe('UNVERIFIED');
    expect(offlineCard.finalVerdict).toBe('UNVERIFIED');

    // Every unverified visual dimension passed rawScore=100 MUST be capped < 100 and marked UNVERIFIED, never PASS
    for (const vDim of VISUAL_GATE_DIMENSIONS) {
      const entry = offlineCard.dimensions[vDim];
      expect(entry.rawScore).toBe(100);
      expect(entry.effectiveScore).toBeLessThan(100);
      expect(entry.antiInflationCapped).toBe(true);
      expect(entry.status).toBe('UNVERIFIED');
    }

    const checks = scorecardToEvaluationChecks(offlineCard);
    expect(checks.every((c) => c.ok)).toBe(true);

    // Partial visual verification (some verified_visual, one unverified) caps overall verdict at NEEDS_REVIEW
    const partialDims = allVerifiedDimensions(95);
    partialDims.audioQuality = { score: 100, evidenceScope: 'unverified' };
    const partialCard = evaluateAdaptiveQualityScorecard({
      genre: 'dialogue',
      dimensions: partialDims,
    });
    expect(partialCard.visualGateStatus).toBe('PARTIAL');
    expect(partialCard.visualGateScore).not.toBeNull();
    expect(partialCard.dimensions.audioQuality.effectiveScore).toBeLessThan(100);
    expect(partialCard.finalVerdict).toBe('NEEDS_REVIEW');

    // Full verified evidence across all 15 dimensions with zero defects achieves PASS
    const fullPassCard = evaluateAdaptiveQualityScorecard({
      genre: 'dialogue',
      dimensions: allVerifiedDimensions(92),
    });
    expect(fullPassCard.preRenderScore).toBe(92);
    expect(fullPassCard.visualGateScore).toBe(92);
    expect(fullPassCard.finalVerdict).toBe('PASS');
  });
});
