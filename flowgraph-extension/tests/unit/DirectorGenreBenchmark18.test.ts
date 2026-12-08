import { describe, expect, it, vi } from 'vitest';
import {
  BENCHMARK_18_IDS,
  GENRE_BENCHMARK_MATRIX_18,
  compareControlledBenchmarkRuns,
  type ControlledBenchmarkRunSnapshot,
} from '../../ai-evaluation/benchmarks/genreMatrix18';
import {
  createMutatedBenchmarkScenario,
  genreBenchmarkScenarios18,
} from '../../ai-evaluation/scenarios/genreBenchmarks18';
import {
  runAllDirectorBenchmarks18,
  runDirectorBenchmark,
  toControlledRunSnapshot,
} from '../../ai-evaluation/runners/runDirectorBenchmark';
import { synthesizeExperienceKnowledge } from '../../src/agent/memory/ExperienceMemoryStore';

function createMemoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: vi.fn((k: string) => data.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => {
      data.set(k, v);
    }),
    removeItem: vi.fn((k: string) => {
      data.delete(k);
    }),
  };
}

describe('Section 19: 18-Benchmark Multi-Genre Suite & Zero-Credit Offline Harness', () => {
  it('declares all 18 required multi-genre benchmarks with pre-declared acceptance criteria, timing traps, conservation rules, and credit budgets', () => {
    const required18 = [
      'fold_and_place',
      'single_cut',
      'repeated_cutting',
      'liquid_transfer',
      'cooking_tutorial',
      'assembly',
      'product_demo',
      'character_consistency',
      'dialogue',
      'action',
      'comedy',
      'emotional_story',
      'horror',
      'transformation',
      'loop',
      'educational',
      'commercial',
      'episodic',
    ] as const;

    expect(BENCHMARK_18_IDS).toEqual(required18);
    expect(GENRE_BENCHMARK_MATRIX_18).toHaveLength(18);
    expect(genreBenchmarkScenarios18).toHaveLength(18);
    expect(GENRE_BENCHMARK_MATRIX_18.map((b) => b.id)).toEqual(required18);

    for (const spec of GENRE_BENCHMARK_MATRIX_18) {
      expect(spec.hardConstraints.length).toBeGreaterThanOrEqual(2);
      expect(spec.forbiddenElements.length).toBeGreaterThanOrEqual(1);
      expect(spec.timingTraps.length).toBeGreaterThanOrEqual(1);
      expect(spec.stateConservationExpectations.length).toBeGreaterThanOrEqual(1);
      expect(spec.preRenderAcceptanceCriteria.length).toBeGreaterThanOrEqual(2);
      expect(spec.liveAcceptanceCriteria.length).toBeGreaterThanOrEqual(2);
      expect(spec.creditBudget.maxPreRenderCredits).toBe(0);
      expect(spec.creditBudget.maxLiveStandardCredits).toBeGreaterThan(0);
    }
  });

  it('passes all 18 benchmarks in deterministic zero-credit offline mode with verifiedLive=false and honest UNVERIFIED visual verdict', () => {
    const store = createMemoryStore();
    const summary = runAllDirectorBenchmarks18({
      recordToExperienceMemory: true,
      experienceStorage: store,
    });

    expect(summary.total).toBe(18);
    expect(summary.creditsSpent).toBe(0);
    expect(summary.renderDispatches).toBe(0);
    expect(summary.verifiedLive).toBe(false);

    const failedIds = summary.results
      .filter((r) => !r.offlinePreRenderPassed)
      .map((r) => ({
        id: r.id,
        dagIssues: r.dagIssues,
        missingConstraints: r.hardConstraintsMissing,
        forbiddenViolations: r.forbiddenViolations,
        scriptIssues: r.scriptReport.issues,
        vetoReasons: r.scorecard.vetoReasons,
      }));
    expect(failedIds).toEqual([]);
    expect(summary.preRenderPassedCount).toBe(18);
    expect(summary.allPreRenderPassed).toBe(true);
    expect(summary.averagePreRenderScore).toBeGreaterThanOrEqual(90);

    for (const result of summary.results) {
      expect(result.verifiedLive).toBe(false);
      expect(result.creditsSpent).toBe(0);
      expect(result.renderDispatches).toBe(0);
      expect(result.networkCallsAttempted).toBe(0);
      expect(result.dagValid).toBe(true);
      expect(result.maxPromptChars).toBeLessThanOrEqual(1150);
      expect(result.scorecard.visualGateScore).toBeNull();
      // Anti-inflation: offline run NEVER claims finalVerdict === 'PASS' without rendered media!
      expect(result.scorecard.finalVerdict).toBe('UNVERIFIED');
    }

    // Craft fold_and_place benchmark must have zero cooking/kitchen sizzling leaks
    const foldResult = summary.results.find((r) => r.id === 'fold_and_place')!;
    expect(foldResult.forbiddenViolations).toEqual([]);
    expect(foldResult.hardConstraintsMatched).toContain('paper crease foley');

    // Offline benchmark runs recorded into ExperienceMemoryStore MUST remain hypotheses, never promoted!
    const synthesized = synthesizeExperienceKnowledge(undefined, { storage: store });
    expect(synthesized.totalRecords).toBe(18);
    expect(synthesized.verifiedLiveRecords).toBe(0);
    expect(synthesized.provenPromptPatterns).toHaveLength(0);
    expect(synthesized.timingRecommendations).toHaveLength(0);
    expect(synthesized.genreWorkflowStrategies).toHaveLength(0);
    expect(synthesized.unverifiedHypotheses.length).toBeGreaterThanOrEqual(18);
  });

  it('strictly forbids live rendering or live verification flags in the offline runner', () => {
    expect(() =>
      runDirectorBenchmark('cooking_tutorial', { allowLiveRender: true }),
    ).toThrow('OFFLINE_DIRECTOR_BENCHMARK_FORBIDS_LIVE_RENDER');
    expect(() =>
      runDirectorBenchmark('cooking_tutorial', { verifiedLive: true }),
    ).toThrow('OFFLINE_DIRECTOR_BENCHMARK_FORBIDS_LIVE_RENDER');
  });

  it('blocks mutated scenarios with reversed cooking recipe order or user-intent hard-lock drift', () => {
    // 1. Reversed recipe chronology in cooking_tutorial
    const reversedCooking = createMutatedBenchmarkScenario('cooking_tutorial', ({ screenplay }) => {
      // Swap Shot 1 and Shot 3 state transitions so plating precedes searing
      screenplay.shots[0].preconditions = [{ key: 'chicken_dish_stage', value: 'golden_with_lemongrass_chili_in_wok' }];
      screenplay.shots[0].changes = [
        {
          key: 'chicken_dish_stage',
          before: 'golden_with_lemongrass_chili_in_wok',
          after: 'cooked_golden_plated_on_white_ceramic_dish',
        },
      ];
    });
    const reversedResult = runDirectorBenchmark(reversedCooking);
    expect(reversedResult.offlinePreRenderPassed).toBe(false);
    expect(reversedResult.scriptReport.status).toBe('BLOCKED');
    expect(reversedResult.scorecard.vetoed).toBe(true);
    expect(reversedResult.scorecard.finalVerdict).toBe('BLOCKED');

    // 2. Hard-constraint drift (green apron -> blue apron) in repeated_cutting
    const driftedApron = createMutatedBenchmarkScenario('repeated_cutting', ({ intent }) => {
      intent.entities[0].description =
        'Anthropomorphic orange tabby cat chef wearing a blue apron at a wooden cutting board';
      if (intent.entities[0].dna) {
        intent.entities[0].dna.wardrobe = 'Blue apron over shirt';
        delete intent.entities[0].dna.forbiddenDrift;
      }
      intent.shots[0].action =
        'The orange tabby cat chef in a blue apron performs 4 deliberate knife cuts across a carrot, no human hands';
    });
    const driftedResult = runDirectorBenchmark(driftedApron);
    expect(driftedResult.offlinePreRenderPassed).toBe(false);
    expect(driftedResult.hardConstraintsMissing).toContain('green apron');
    expect(driftedResult.forbiddenViolations).toContain('blue apron');
    expect(driftedResult.scorecard.finalVerdict).toBe('BLOCKED');
  });

  it('accepts true single-variable A/B comparisons and rejects confounded multi-variable runs as CONFOUNDED_NOT_AB', () => {
    const baseRun = runDirectorBenchmark('repeated_cutting');
    const baseline: ControlledBenchmarkRunSnapshot = toControlledRunSnapshot(baseRun, {
      model: 'Omni 1.2 Flash',
      promptVersion: 'v1-flat',
      workflowStrategy: 'keyframe_i2v',
      shotDurationSec: 4,
      preRenderScore: 74,
      visualGateScore: 60,
      overallWeightedScore: 68,
      verdict: 'NEEDS_REGENERATION',
      creditCost: 20,
      verifiedLive: true,
    });

    // Valid single-variable A/B: ONLY shotDurationSec changed from 4 -> 8
    const validVariant: ControlledBenchmarkRunSnapshot = {
      ...baseline,
      shotDurationSec: 8,
      preRenderScore: 96,
      visualGateScore: 93,
      overallWeightedScore: 94,
      verdict: 'PASS',
      creditCost: 20,
    };
    const validComparison = compareControlledBenchmarkRuns(
      baseline,
      validVariant,
      'shotDurationSec',
    );
    expect(validComparison.status).toBe('VALID_SINGLE_VARIABLE_AB');
    expect(validComparison.validAb).toBe(true);
    expect(validComparison.changedParameters).toEqual(['shotDurationSec']);
    expect(validComparison.confoundingParameters).toEqual([]);
    expect(validComparison.recommendation).toBe('ADOPT_VARIANT');

    // Confounded multi-variable run (Section 4.3 anti-pattern): changed duration + model + promptVersion simultaneously!
    const confoundedVariant: ControlledBenchmarkRunSnapshot = {
      ...validVariant,
      model: 'Veo 3.1 - Lite',
      promptVersion: 'v2-16slot',
    };
    const confoundedComparison = compareControlledBenchmarkRuns(
      baseline,
      confoundedVariant,
      'shotDurationSec',
    );
    expect(confoundedComparison.status).toBe('CONFOUNDED_NOT_AB');
    expect(confoundedComparison.validAb).toBe(false);
    expect(confoundedComparison.confoundingParameters).toEqual(['model', 'promptVersion']);
    expect(confoundedComparison.recommendation).toBe('REJECT_CONFOUNDED');

    // Identical run with zero variation
    const noVarComparison = compareControlledBenchmarkRuns(
      baseline,
      { ...baseline },
      'shotDurationSec',
    );
    expect(noVarComparison.status).toBe('IDENTICAL_NO_VARIATION');
    expect(noVarComparison.validAb).toBe(false);
  });
});
