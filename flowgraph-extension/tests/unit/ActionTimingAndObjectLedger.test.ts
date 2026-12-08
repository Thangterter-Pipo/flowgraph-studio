import { describe, expect, it } from 'vitest';
import {
  CALIBRATED_ACTION_TIMING_PRESETS,
  VERB_TIMING_PRIORS,
  computeAtomicActionTiming,
  detectIntraShotSceneJump,
  evaluateAdaptiveActionTiming,
  isAtomicActionSpec,
  resolveDurationBudgetConflict,
  type AtomicActionSpec,
} from '../../src/agent/screenplay/ActionDecompositionAndTiming';
import {
  composeKeyframeInitialStateClause,
  isObjectStateLedger,
  validateObjectStateConservation,
  type ObjectLedgerEntry,
  type ObjectStateLedger,
} from '../../src/agent/screenplay/ObjectStateLedger';
import { evaluateScript, type Screenplay } from '../../src/agent/screenplay/ScriptQualityGate';
import { reviewCreativeDepartments } from '../../src/agent/screenplay/CreativeDepartments';
import type { Intent } from '../../src/agent/planner/workflowIntentParser';

describe('Sections 8, 9 & 10: Atomic Action Decomposition, Adaptive Timing & Object State Ledger', () => {
  describe('Calibrated verb priors & 7-metric adaptive timing formula', () => {
    it('calibrates 1-cut, 2-cut, 4-cut, pour, transfer, stir, fold/place, camera, emotion, and dialogue priors', () => {
      expect(CALIBRATED_ACTION_TIMING_PRESETS.single_cut.minimumDurationSec).toBeCloseTo(2.65, 2);
      expect(CALIBRATED_ACTION_TIMING_PRESETS.single_cut.recommendedVeoDurationSec).toBe(4);

      expect(CALIBRATED_ACTION_TIMING_PRESETS.two_cuts.minimumDurationSec).toBeCloseTo(3.5, 2);
      expect(CALIBRATED_ACTION_TIMING_PRESETS.two_cuts.recommendedVeoDurationSec).toBe(4);

      expect(CALIBRATED_ACTION_TIMING_PRESETS.four_cuts.minimumDurationSec).toBeCloseTo(5.2, 2);
      expect(CALIBRATED_ACTION_TIMING_PRESETS.four_cuts.recommendedVeoDurationSec).toBe(6);

      expect(CALIBRATED_ACTION_TIMING_PRESETS.liquid_pour.minimumDurationSec).toBeCloseTo(3.3, 2);
      expect(CALIBRATED_ACTION_TIMING_PRESETS.object_transfer.minimumDurationSec).toBeCloseTo(2.6, 2);
      expect(CALIBRATED_ACTION_TIMING_PRESETS.stir_cycle.minimumDurationSec).toBeCloseTo(3.2, 2);
      expect(CALIBRATED_ACTION_TIMING_PRESETS.fold_place.minimumDurationSec).toBeCloseTo(5.5, 2);
      expect(CALIBRATED_ACTION_TIMING_PRESETS.camera_move.minimumDurationSec).toBeGreaterThan(2);
      expect(CALIBRATED_ACTION_TIMING_PRESETS.emotional_reaction.minimumDurationSec).toBeGreaterThan(2);
      expect(CALIBRATED_ACTION_TIMING_PRESETS.dialogue_turn.minimumDurationSec).toBeGreaterThan(2);
      expect(Object.keys(VERB_TIMING_PRIORS)).toHaveLength(12);
    });

    it('distinguishes physical, screen, supported, usable, stitchTrimLoss, transitionReserve, and resultHold durations', () => {
      const fourCutSpec: AtomicActionSpec = {
        actionId: 'cut_chicken_4x',
        shotId: 'shot_cut',
        verbClass: 'cut_slice_cycle',
        actor: 'cat_chef',
        targetObject: 'chicken_breast',
        tool: 'chef_knife',
        sourceContainer: 'cutting board',
        destinationContainer: 'cutting board',
        initialState: 'raw whole fillet',
        intermediateStates: ['blade slices first piece', 'three pieces separated, blade aligned for fourth cut'],
        finalState: 'five raw cut pieces on cutting board',
        requiredRepetitions: 4,
        requiredVisibleEvidence: ['four distinct downward slicing strokes', 'five separated chicken pieces'],
        realWorldDurationSeconds: 7.5,
      };
      expect(isAtomicActionSpec(fourCutSpec)).toBe(true);

      // 4s clip with 0.5s crossfade stitch trim -> usable = 3.5s < 5.2s required -> BLOCKED, recommends 6s clip!
      const blockedReport = evaluateAdaptiveActionTiming({
        genre: 'cooking',
        modelFamily: 'veo',
        stitchTrimSeconds: 0.5,
        shots: [
          {
            shotId: 'shot_cut',
            durationSeconds: 4,
            atomicActions: [fourCutSpec],
          },
          {
            shotId: 'shot_next',
            durationSeconds: 4,
          },
        ],
      });

      const shotEval = blockedReport.shots[0];
      expect(shotEval.physicalDurationSec).toBeCloseTo(7.5, 2);
      expect(shotEval.screenDurationSec).toBeCloseTo(5.2, 2);
      expect(shotEval.stitchTrimLossSec).toBeCloseTo(0.5, 2);
      expect(shotEval.usableClipDurationSec).toBeCloseTo(3.5, 2);
      expect(shotEval.transitionReserveSec).toBeCloseTo(0.4, 2);
      expect(shotEval.resultHoldSec).toBeCloseTo(0.7, 2);
      expect(shotEval.supportedClipDurationSec).toBe(6);
      expect(shotEval.budgetExceeded).toBe(true);
      expect(shotEval.issues.map((i) => i.code)).toContain('SHOT_ACTION_BUDGET_EXCEEDED');

      // Empirical calibration override from Experience Memory (learned 1.25s/cut -> 0.7 + 5.0 + 0.4 + 0.7 = 6.8s -> requires 8s Veo clip!)
      const calibratedBreakdown = computeAtomicActionTiming(fourCutSpec, {
        cut_slice_cycle: { secondsPerRepetition: 1.25 },
      });
      expect(calibratedBreakdown.effectiveMinimumSeconds).toBeCloseTo(6.8, 2);

      const calibratedReport = evaluateAdaptiveActionTiming({
        genre: 'cooking',
        modelFamily: 'veo',
        empiricalPriors: { cut_slice_cycle: { secondsPerRepetition: 1.25 } },
        shots: [{ shotId: 'shot_cut', durationSeconds: 6, atomicActions: [fourCutSpec] }],
      });
      expect(calibratedReport.shots[0].budgetExceeded).toBe(true);
      expect(calibratedReport.shots[0].supportedClipDurationSec).toBe(8);
    });
  });

  describe('Benchmark Pattern 1: Fold-and-Place state conservation & atomic timing', () => {
    it('enforces fold + place timing budget and blocks uncreased regression or spontaneous duplication', () => {
      const foldAction: AtomicActionSpec = {
        actionId: 'fold_sheet',
        verbClass: 'fold_crease',
        actor: 'crafter_hands',
        targetObject: 'origami_paper',
        initialState: 'flat uncreased square sheet',
        intermediateStates: ['corner aligned diagonally', 'finger presses sharp diagonal crease'],
        finalState: 'folded triangle sheet',
        requiredRepetitions: 1,
        requiredVisibleEvidence: ['sharp diagonal crease pressed cleanly'],
      };
      const placeAction: AtomicActionSpec = {
        actionId: 'place_folded',
        verbClass: 'plate_place',
        actor: 'crafter_hands',
        targetObject: 'origami_paper',
        sourceContainer: 'folding mat',
        destinationContainer: 'wooden display stand',
        initialState: 'folded triangle sheet',
        intermediateStates: ['lifted gently above mat'],
        finalState: 'folded triangle resting on wooden display stand',
        requiredRepetitions: 1,
        requiredVisibleEvidence: ['paper rests centered on display stand', 'folding mat left empty'],
        dependencies: ['fold_sheet'],
      };

      // Cramped 4s shot cannot fit fold (2.8s) + place (2.7s) = 5.5s
      const cramped = evaluateAdaptiveActionTiming({
        genre: 'asmr',
        shots: [{ shotId: 's1', durationSeconds: 4, atomicActions: [foldAction, placeAction] }],
      });
      expect(cramped.shots[0].budgetExceeded).toBe(true);
      expect(cramped.shots[0].supportedClipDurationSec).toBe(6);

      // 6s shot fits fold + place on the SAME single targetObject without overload
      const feasible = evaluateAdaptiveActionTiming({
        genre: 'asmr',
        shots: [{ shotId: 's1', durationSeconds: 6, atomicActions: [foldAction, placeAction] }],
      });
      expect(feasible.shots[0].budgetExceeded).toBe(false);
      expect(feasible.shots[0].overloaded).toBe(false);
      expect(feasible.issues).toEqual([]);

      // Object Ledger: valid fold -> place vacates folding mat and preserves quantity = 1
      const validLedger: ObjectStateLedger = {
        initialObjects: [
          {
            id: 'paper',
            label: 'origami sheet',
            identity: 'ivory washi square paper',
            location: 'on folding mat',
            container: 'folding mat',
            quantity: 1,
            material: 'washi paper',
            color: 'ivory',
            processingState: 'flat uncreased',
            monotonic: true,
          },
        ],
        shots: [
          {
            shotId: 's1',
            transitions: [
              {
                objectId: 'paper',
                fromState: 'flat uncreased',
                toState: 'folded triangle',
                transformationReason: 'diagonal fold crease',
              },
            ],
          },
          {
            shotId: 's2',
            transitions: [
              {
                objectId: 'paper',
                fromState: 'folded triangle',
                toState: 'folded triangle',
                sourceContainer: 'folding mat',
                destinationContainer: 'wooden display stand',
                transformationReason: 'place on display stand',
              },
            ],
          },
        ],
      };
      expect(isObjectStateLedger(validLedger)).toBe(true);
      const validConservation = validateObjectStateConservation(validLedger, ['s1', 's2']);
      expect(validConservation.valid).toBe(true);
      expect(validConservation.vacatedContainers).toContain('folding mat');
      const postPlaceClause = composeKeyframeInitialStateClause(validConservation, {
        shotId: 's2',
        phase: 'afterShot',
      });
      expect(postPlaceClause).toContain('inside the wooden display stand');
      expect(postPlaceClause).toContain('folding mat is empty');

      // Invalid ledger: spontaneous duplication during fold/place + monotonic regression back to flat uncreased
      const brokenLedger: ObjectStateLedger = {
        initialObjects: validLedger.initialObjects,
        shots: [
          {
            shotId: 's1',
            transitions: [
              {
                objectId: 'paper',
                fromState: 'flat uncreased',
                toState: 'folded triangle',
                pieceCountDelta: 1, // illegal duplication without cutting!
                transformationReason: 'fold crease',
                coexistingWholeObserved: true, // both flat and folded visible with no reservedPortion!
              },
            ],
          },
          {
            shotId: 's2',
            transitions: [
              {
                objectId: 'paper',
                fromState: 'folded triangle',
                toState: 'flat uncreased', // illegal monotonic regression!
                transformationReason: 'place on stand',
              },
            ],
          },
        ],
      };
      const brokenReport = validateObjectStateConservation(brokenLedger, ['s1', 's2']);
      expect(brokenReport.valid).toBe(false);
      expect(brokenReport.issues.map((i) => i.code)).toEqual(
        expect.arrayContaining([
          'SPONTANEOUS_OBJECT_DUPLICATION',
          'UNJUSTIFIED_WHOLE_AND_PROCESSED_COEXISTENCE',
          'MONOTONIC_STATE_REGRESSION',
        ]),
      );
    });
  });

  describe('Benchmark Pattern 2: 4-aromatic overload, "then hard cut to wok" jump blocker & monotonic lemongrass', () => {
    it('blocks chopping 4 different aromatics in a single 6s shot and recommends atomic splits', () => {
      const aromatics = ['lemongrass', 'red_chili', 'garlic', 'shallot'].map(
        (item, idx): AtomicActionSpec => ({
          actionId: `chop_${item}`,
          shotId: 'shot_prep',
          verbClass: 'cut_slice_cycle',
          actor: 'orange_cat_chef',
          targetObject: item,
          tool: 'cleaver',
          initialState: `whole ${item}`,
          intermediateStates: [`partially sliced ${item}`],
          finalState: `minced ${item}`,
          requiredRepetitions: 3 + (idx % 2),
          requiredVisibleEvidence: [`minced ${item} pile`],
        }),
      );

      const timing = evaluateAdaptiveActionTiming({
        genre: 'cooking',
        shots: [{ shotId: 'shot_prep', durationSeconds: 6, atomicActions: aromatics }],
      });

      expect(timing.shots[0].overloaded).toBe(true);
      expect(timing.shots[0].budgetExceeded).toBe(true);
      expect(timing.shots[0].recommendedAtomicSplits).toHaveLength(4);
      expect(timing.issues.map((i) => i.code)).toEqual(
        expect.arrayContaining(['SHOT_ACTION_OVERLOAD', 'SHOT_ACTION_BUDGET_EXCEEDED']),
      );

      // Text-only overload detection even when atomicActions were omitted by author
      const textOverload = evaluateAdaptiveActionTiming({
        genre: 'cooking',
        shots: [
          {
            shotId: 'shot_prep_text',
            durationSeconds: 6,
            action: 'Chop lemongrass, red chili, garlic, and purple shallot finely on wooden board',
          },
        ],
      });
      expect(textOverload.shots[0].overloaded).toBe(true);
      expect(textOverload.issues.map((i) => i.code)).toContain('SHOT_ACTION_OVERLOAD');
    });

    it('blocks intra-shot post-cut and future-scene leaks ("then hard cut to wok", "after 20 minutes", "next scene in wok")', () => {
      expect(
        detectIntraShotSceneJump({
          action: 'Mince lemongrass on cutting board, then hard cut to cooking chicken in the hot wok.',
        }),
      ).not.toHaveLength(0);

      expect(
        detectIntraShotSceneJump({
          visualEnd: 'Golden braised chicken after 20 minutes in next scene in wok.',
        }),
      ).toHaveLength(2);

      const intent: Intent = {
        genre: 'cooking',
        durationSeconds: 6,
        aspectRatio: '16:9',
        entities: [],
        shots: [
          {
            id: 'node8',
            action: 'Slice lemongrass stalks, then hard cut to stir-frying in the smoking wok',
            durationSeconds: 6,
            entityIds: [],
            boundary: 'initial',
          },
        ],
      };
      const screenplay: Screenplay = {
        version: 1,
        brief: 'Ga xao sa ot',
        audience: 'Food lovers',
        message: 'Step by step cooking',
        initialState: [{ key: 'lemongrass', value: 'whole' }],
        finalState: [{ key: 'lemongrass', value: 'sliced' }],
        shots: [
          {
            shotId: 'node8',
            sceneId: 'prep_counter',
            beatIds: ['node8'],
            purpose: 'Slice lemongrass',
            preconditions: [{ key: 'lemongrass', value: 'whole' }],
            changes: [{ key: 'lemongrass', before: 'whole', after: 'sliced' }],
            acceptanceCriteria: ['Lemongrass sliced on board'],
            visualEnd: 'Next scene in wok after 20 minutes',
          },
        ],
      };

      const report = evaluateScript(intent, screenplay);
      expect(report.status).toBe('BLOCKED');
      expect(report.issues.map((i) => i.code)).toContain('INTRA_SHOT_SCENE_JUMP_RISK');
    });

    it('blocks cut lemongrass reappearing whole unless justified by reservedPortion, and enforces unverified-count honesty', () => {
      const noReserveLedger: ObjectStateLedger = {
        initialObjects: [
          {
            id: 'lemongrass',
            label: 'lemongrass stalks',
            identity: 'fresh lemongrass',
            location: 'on cutting board',
            container: 'cutting board',
            quantity: 2,
            processingState: 'whole stalks',
          },
        ],
        shots: [
          {
            shotId: 's1',
            transitions: [
              {
                objectId: 'lemongrass',
                fromState: 'whole stalks',
                toState: 'finely minced lemongrass',
                pieceCountDelta: 30,
                visuallyVerifiable: false,
                transformationReason: 'mince finely with cleaver',
              },
            ],
            observedAfterShot: [
              {
                objectId: 'lemongrass',
                quantity: 32, // fabricated exact numeric count on visually uncountable minced pile!
              },
            ],
          },
          {
            shotId: 's2',
            transitions: [
              {
                objectId: 'lemongrass',
                fromState: 'finely minced lemongrass',
                toState: 'whole stalks',
                transformationReason: 'garnish on plate',
              },
            ],
          },
        ],
      };

      const failed = validateObjectStateConservation(noReserveLedger, ['s1', 's2']);
      expect(failed.valid).toBe(false);
      expect(failed.issues.map((i) => i.code)).toEqual(
        expect.arrayContaining([
          'UNVERIFIED_COUNT_MARKED',
          'FABRICATED_EXACT_COUNT_BLOCKED',
          'MONOTONIC_STATE_REGRESSION',
        ]),
      );
      expect(failed.finalObjects[0].quantity).toBe('unverified');

      // With explicit reservedPortion + honest unverified count, garnish from reserved stalk is valid!
      const reservedLedger: ObjectStateLedger = {
        initialObjects: [
          {
            id: 'lemongrass',
            label: 'lemongrass stalks',
            identity: 'fresh lemongrass',
            location: 'on cutting board',
            container: 'cutting board',
            quantity: 2,
            processingState: 'whole stalks',
            reservedPortion: {
              quantity: 1,
              unit: 'stalk',
              location: 'aside in garnish dish',
              processingState: 'whole stalks',
              reason: 'reserved whole stalk for final plating garnish',
            },
          },
        ],
        shots: [
          {
            shotId: 's1',
            transitions: [
              {
                objectId: 'lemongrass',
                fromState: 'whole stalks',
                toState: 'finely minced lemongrass',
                visuallyVerifiable: false,
                transformationReason: 'mince 1 stalk finely',
              },
            ],
          },
          {
            shotId: 's2',
            transitions: [
              {
                objectId: 'lemongrass',
                fromState: 'whole stalks',
                toState: 'diagonal garnish slices',
                usesReservedPortion: true,
                transformationReason: 'slice reserved stalk for garnish',
              },
            ],
          },
        ],
      };

      const passed = validateObjectStateConservation(reservedLedger, ['s1', 's2']);
      expect(passed.valid).toBe(true);
    });
  });

  describe('Benchmark Pattern 3: Liquid transfer conservation & keyframe_10 affirmative initial containment clause', () => {
    it('blocks SEASONING_STILL_IN_SOURCE_CUP and UNOBSERVED_DESTINATION_GAIN, and passes conserved pours', () => {
      const baseInitial: ObjectLedgerEntry[] = [
        {
          id: 'chicken',
          label: 'chicken',
          identity: 'boneless chicken thigh',
          location: 'inside clear glass mixing bowl',
          container: 'clear glass mixing bowl',
          quantity: 5,
          unit: 'piece',
          processingState: 'raw cut',
        },
        {
          id: 'seasoning',
          label: 'liquid seasoning',
          identity: 'amber fish-sauce marinade',
          location: 'beside the bowl',
          container: 'clear cup',
          quantity: 1,
          unit: 'cup',
          processingState: 'unpoured',
        },
      ];

      // Violation A: Seasoning poured into bowl, yet still remains full in source cup!
      const retainedCup = validateObjectStateConservation({
        initialObjects: baseInitial,
        shots: [
          {
            shotId: 'shot_pour',
            transitions: [
              {
                objectId: 'seasoning',
                fromState: 'unpoured',
                toState: 'poured over chicken',
                sourceContainer: 'clear cup',
                destinationContainer: 'clear glass mixing bowl',
                sourceQuantityDelta: -1,
                destinationQuantityDelta: 1,
                observedSourceRemaining: 1,
                transformationReason: 'pour seasoning into bowl',
              },
            ],
          },
        ],
      });
      expect(retainedCup.valid).toBe(false);
      expect(retainedCup.issues.map((i) => i.code)).toContain('SEASONING_STILL_IN_SOURCE_CUP');

      // Violation B: Unobserved destination gain (bowl gains 2 units while source cup only lost 0.5)
      const unobservedGain = validateObjectStateConservation({
        initialObjects: baseInitial,
        shots: [
          {
            shotId: 'shot_pour',
            transitions: [
              {
                objectId: 'seasoning',
                fromState: 'unpoured',
                toState: 'poured over chicken',
                sourceContainer: 'clear cup',
                destinationContainer: 'clear glass mixing bowl',
                sourceQuantityDelta: -0.5,
                destinationQuantityDelta: 2,
                transformationReason: 'pour seasoning into bowl',
              },
            ],
          },
        ],
      });
      expect(unobservedGain.valid).toBe(false);
      expect(unobservedGain.issues.map((i) => i.code)).toContain('UNOBSERVED_DESTINATION_GAIN');

      // Valid conserved pour
      const conserved = validateObjectStateConservation({
        initialObjects: baseInitial,
        shots: [
          {
            shotId: 'shot_pour',
            transitions: [
              {
                objectId: 'seasoning',
                fromState: 'unpoured',
                toState: 'coating chicken inside bowl',
                sourceContainer: 'clear cup',
                destinationContainer: 'clear glass mixing bowl',
                sourceQuantityDelta: -1,
                destinationQuantityDelta: 1,
                observedSourceRemaining: 0,
                transformationReason: 'pour all liquid seasoning into bowl',
              },
            ],
          },
        ],
      });
      expect(conserved.valid).toBe(true);
      expect(conserved.vacatedContainers).toContain('clear cup');
    });

    it('composes unambiguous affirmative start-keyframe containment clauses solving keyframe_10', () => {
      const ledger: ObjectStateLedger = {
        initialObjects: [
          {
            id: 'chicken',
            label: 'chicken',
            identity: 'raw chicken breast',
            location: 'on cutting board',
            container: 'cutting board',
            quantity: 1,
            unit: 'piece',
            processingState: 'raw whole',
          },
          {
            id: 'seasoning',
            label: 'liquid seasoning',
            identity: 'marinade sauce',
            location: 'beside the bowl',
            container: 'clear cup',
            quantity: 1,
            processingState: 'ready',
          },
          {
            id: 'spoon',
            label: 'spoon',
            identity: 'stainless mixing spoon',
            location: 'inside the bowl',
            container: 'bowl',
            quantity: 1,
            orientation: 'resting',
            processingState: 'clean',
          },
        ],
        shots: [
          {
            shotId: 'shot_1_cut_and_transfer',
            transitions: [
              {
                objectId: 'chicken',
                fromState: 'raw whole',
                toState: 'raw cut',
                pieceCountDelta: 4,
                sourceContainer: 'cutting board',
                destinationContainer: 'clear glass mixing bowl',
                transformationReason: 'cut into 5 pieces and transfer into bowl',
              },
            ],
          },
          {
            shotId: 'shot_2_pour_and_mix',
            transitions: [
              {
                objectId: 'seasoning',
                fromState: 'ready',
                toState: 'mixed into chicken',
                sourceContainer: 'clear cup',
                destinationContainer: 'clear glass mixing bowl',
                sourceQuantityDelta: -1,
                destinationQuantityDelta: 1,
                transformationReason: 'pour into bowl',
              },
            ],
          },
        ],
      };

      const conservation = validateObjectStateConservation(ledger, [
        'shot_1_cut_and_transfer',
        'shot_2_pour_and_mix',
      ]);
      expect(conservation.valid).toBe(true);

      const shot2StartClause = composeKeyframeInitialStateClause(conservation, {
        shotId: 'shot_2_pour_and_mix',
        phase: 'beforeShot',
      });

      expect(shot2StartClause).toBe(
        'Every raw cut chicken piece is already inside the clear glass mixing bowl; cutting board is empty; one clear cup holds liquid seasoning beside the bowl; spoon rests inside the bowl.',
      );
      expect(shot2StartClause).not.toMatch(/\b(no|not|don't|never|without|will|pouring|stirring)\b/i);
    });
  });

  describe('Fixed-duration budget conflict resolution & surreal-genre ellipsis opt-out', () => {
    it('reports explicit structured compression options without silently dropping steps when fixed duration is shorter than physics', () => {
      const steps: Array<{ shotId: string; durationSeconds: number; atomicActions: AtomicActionSpec[] }> = [
        {
          shotId: 's1_cut',
          durationSeconds: 3,
          atomicActions: [
            {
              actionId: 'cut4',
              verbClass: 'cut_slice_cycle',
              actor: 'chef',
              targetObject: 'chicken',
              initialState: 'raw whole',
              intermediateStates: ['halfway sliced'],
              finalState: 'raw cut pieces',
              requiredRepetitions: 4,
              requiredVisibleEvidence: ['5 pieces'],
            },
          ],
        },
        {
          shotId: 's2_pour',
          durationSeconds: 2.5,
          atomicActions: [
            {
              actionId: 'pour1',
              verbClass: 'pour_stream',
              actor: 'chef',
              targetObject: 'marinade',
              initialState: 'in cup',
              intermediateStates: ['visible stream'],
              finalState: 'in bowl',
              requiredRepetitions: 1,
              requiredVisibleEvidence: ['empty cup'],
            },
          ],
        },
        {
          shotId: 's3_stir',
          durationSeconds: 2.5,
          atomicActions: [
            {
              actionId: 'stir3',
              verbClass: 'stir_mix_cycle',
              actor: 'chef',
              targetObject: 'marinated_chicken',
              initialState: 'unmixed',
              intermediateStates: ['partially coated'],
              finalState: 'evenly coated',
              requiredRepetitions: 3,
              requiredVisibleEvidence: ['glossy even coating'],
            },
          ],
        },
      ];

      const strictConflict = resolveDurationBudgetConflict({
        requestedTotalDurationSec: 8,
        genre: 'cooking',
        shots: steps,
      });

      expect(strictConflict.hasConflict).toBe(true);
      expect(strictConflict.silentlyDroppedSteps).toEqual([]);
      expect(strictConflict.resolutionStatus).toBe('CONFLICT_REQUIRES_USER_DECISION');
      expect(strictConflict.deficitSec).toBeGreaterThan(4);
      const montageOpt = strictConflict.options.find((o) => o.strategy === 'montage_ellipsis_compression');
      expect(montageOpt?.allowedForGenre).toBe(false);
      const expandOpt = strictConflict.options.find((o) => o.strategy === 'increase_total_duration');
      expect(expandOpt?.allowedForGenre).toBe(true);
      expect(expandOpt?.preservedSteps).toHaveLength(3);
    });

    it('allows intentional ellipsis and compressed intermediate states in surreal/comedy genres while still blocking hard-cut leaks', () => {
      const surrealAction: AtomicActionSpec = {
        actionId: 'magic_snap_transform',
        verbClass: 'fold_crease',
        actor: 'magician_cat',
        targetObject: 'giant_newspaper',
        initialState: 'flat newspaper',
        intermediateStates: [], // omitted intentionally in surreal comedy!
        finalState: 'origami rocket ship',
        requiredRepetitions: 1,
        requiredVisibleEvidence: ['instant comedic pop into origami rocket'],
        realWorldDurationSeconds: 120,
      };

      // Strict process genre blocks missing intermediateStates
      const strictEval = evaluateAdaptiveActionTiming({
        genre: 'process',
        shots: [{ shotId: 's1', durationSeconds: 4, atomicActions: [surrealAction] }],
      });
      expect(strictEval.issues.map((i) => i.code)).toContain('MISSING_INTERMEDIATE_STATES');

      // Surreal genre with ellipsis opt-out permits intentional omission of intermediateStates and elapsed-time caption
      const surrealEval = evaluateAdaptiveActionTiming({
        genre: 'abstract_experimental',
        genreAllowsEllipsis: true,
        shots: [
          {
            shotId: 's1',
            durationSeconds: 4,
            action: 'Cat snaps paws and 20 minutes later floats inside origami rocket',
            actionBeats: [{ action: 'Snap paws into instant rocket', minimumSeconds: 2 }],
            atomicActions: [surrealAction],
          },
        ],
      });
      expect(surrealEval.genreAllowsEllipsis).toBe(true);
      expect(surrealEval.issues).toEqual([]);
      expect(surrealEval.shots[0].physicalDurationSec).toBe(120);
      expect(surrealEval.shots[0].screenDurationSec).toBe(2);

      // Conflict resolver marks surreal/comedy budget conflict as COMPRESSIBLE_WITH_ELLIPSIS
      const surrealBudget = resolveDurationBudgetConflict({
        requestedTotalDurationSec: 4,
        genre: 'comedy',
        genreAllowsEllipsis: true,
        shots: [{ shotId: 's1', durationSeconds: 4, atomicActions: [{ ...surrealAction, requiredRepetitions: 4 }] }],
      });
      expect(surrealBudget.resolutionStatus).toBe('COMPRESSIBLE_WITH_ELLIPSIS');
      expect(
        surrealBudget.options.find((o) => o.strategy === 'montage_ellipsis_compression')?.allowedForGenre,
      ).toBe(true);
    });
  });

  describe('ScriptQualityGate & CreativeDepartments integration with honest deterministic audit receipts', () => {
    it('evaluates atomicActions, objectLedger, keyframeInitialClauses, and surfaces grounded department findings honestly', () => {
      const intent: Intent = {
        genre: 'cooking',
        durationSeconds: 10,
        aspectRatio: '16:9',
        entities: [],
        shots: [
          { id: 's1', action: 'Cut chicken into pieces and transfer to clear glass bowl', durationSeconds: 6, entityIds: [], boundary: 'initial' },
          { id: 's2', action: 'Pour liquid seasoning from clear cup into bowl', durationSeconds: 4, entityIds: [], boundary: 'hard_cut' },
        ],
      };

      const screenplay: Screenplay = {
        version: 1,
        brief: 'Marinated chicken prep',
        audience: 'Home cooks',
        message: 'Clean physical continuity',
        initialState: [
          { key: 'chicken', value: 'raw_whole', container: 'cutting board', quantity: 1 },
          { key: 'seasoning', value: 'in_cup', container: 'clear cup', quantity: 1 },
        ],
        finalState: [
          { key: 'chicken', value: 'cut_in_bowl', container: 'clear glass mixing bowl', quantity: 5 },
          { key: 'seasoning', value: 'poured_in_bowl', container: 'clear glass mixing bowl', quantity: 1 },
        ],
        genrePolicy: {
          strictPhysicalProcess: true,
          modelFamily: 'veo',
        },
        objectLedger: {
          initialObjects: [
            {
              id: 'chicken',
              label: 'chicken',
              identity: 'raw chicken fillet',
              location: 'on cutting board',
              container: 'cutting board',
              quantity: 1,
              unit: 'piece',
              processingState: 'raw whole',
            },
            {
              id: 'seasoning',
              label: 'liquid seasoning',
              identity: 'marinade',
              location: 'beside the bowl',
              container: 'clear cup',
              quantity: 1,
              processingState: 'ready',
            },
          ],
        },
        shots: [
          {
            shotId: 's1',
            sceneId: 'prep_station',
            beatIds: ['s1'],
            purpose: 'Cut chicken',
            preconditions: [{ key: 'chicken', value: 'raw_whole' }],
            changes: [{ key: 'chicken', before: 'raw_whole', after: 'cut_in_bowl' }],
            acceptanceCriteria: ['Five cut pieces transferred into clear glass mixing bowl'],
            cinematography: { scale: 'close-up', movement: 'static' },
            atomicActions: [
              {
                actionId: 'cut_chicken',
                verbClass: 'cut_slice_cycle',
                actor: 'chef',
                targetObject: 'chicken',
                tool: 'knife',
                initialState: 'raw whole',
                intermediateStates: ['blade slices sequentially'],
                finalState: 'raw cut',
                requiredRepetitions: 4,
                requiredVisibleEvidence: ['five pieces separated'],
              },
            ],
            objectTransitions: [
              {
                objectId: 'chicken',
                fromState: 'raw whole',
                toState: 'raw cut',
                pieceCountDelta: 4,
                sourceContainer: 'cutting board',
                destinationContainer: 'clear glass mixing bowl',
                transformationReason: 'cut into 5 pieces and place in bowl',
              },
            ],
          },
          {
            shotId: 's2',
            sceneId: 'prep_station',
            beatIds: ['s2'],
            purpose: 'Pour seasoning',
            preconditions: [
              { key: 'chicken', value: 'cut_in_bowl' },
              { key: 'seasoning', value: 'in_cup' },
            ],
            changes: [{ key: 'seasoning', before: 'in_cup', after: 'poured_in_bowl' }],
            acceptanceCriteria: ['Clear cup emptied into bowl'],
            cinematography: { scale: 'close-up', movement: 'static' },
            atomicActions: [
              {
                actionId: 'pour_seasoning',
                verbClass: 'pour_stream',
                actor: 'chef',
                targetObject: 'seasoning',
                sourceContainer: 'clear cup',
                destinationContainer: 'clear glass mixing bowl',
                initialState: 'in clear cup',
                intermediateStates: ['amber stream pouring over chicken'],
                finalState: 'coating chicken in bowl, clear cup empty',
                requiredRepetitions: 1,
                requiredVisibleEvidence: ['visible stream', 'empty cup'],
                dependencies: ['cut_chicken'],
              },
            ],
            objectTransitions: [
              {
                objectId: 'seasoning',
                fromState: 'ready',
                toState: 'coating chicken',
                sourceContainer: 'clear cup',
                destinationContainer: 'clear glass mixing bowl',
                sourceQuantityDelta: -1,
                destinationQuantityDelta: 1,
                observedSourceRemaining: 0,
                transformationReason: 'pour seasoning into bowl',
              },
            ],
          },
        ],
      };

      const report = evaluateScript(intent, screenplay);
      expect(report.status).toBe('PASS');
      expect(report.semanticQuality).toBe('UNVERIFIED');
      expect(report.keyframeInitialClauses?.s2).toBe(
        'Every raw cut chicken piece is already inside the clear glass mixing bowl; cutting board is empty; one clear cup holds liquid seasoning beside the bowl.',
      );

      const departments = reviewCreativeDepartments(intent, screenplay, report);
      expect(departments.departments).toHaveLength(8);
      expect(departments.auditMode).toBe('deterministic_rule_audit');
      expect(departments.multiAgentReviewClaimed).toBe(false);
      expect(departments.semanticReview).toBe('UNVERIFIED');

      const continuity = departments.departments.find((d) => d.department === 'continuity');
      expect(continuity?.status).toBe('PASS');
      expect(continuity?.output.objectConservationStatus).toBe('PASS');
      expect(continuity?.output.evaluationMethod).toBe('deterministic_rule_audit');
      expect(continuity?.output.multiAgentReviewClaimed).toBe(false);

      const screenwriting = departments.departments.find((d) => d.department === 'screenwriting');
      expect(screenwriting?.status).toBe('PASS');
      expect(screenwriting?.output.atomicActionCount).toBe(2);
    });
  });
});
