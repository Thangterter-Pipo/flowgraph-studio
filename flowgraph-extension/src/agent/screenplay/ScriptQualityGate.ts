import type { Intent } from '../planner/workflowIntentParser';
import { storyCharacterBindings, type UniversalStoryDna } from '../story/UniversalStoryEngine';
import {
  VERB_CLASSES,
  evaluateAdaptiveActionTiming,
  isAtomicActionSpec,
  type AdaptiveTimingReport,
  type AtomicActionSpec,
  type EmpiricalVerbPriorOverride,
  type VerbClass,
} from './ActionDecompositionAndTiming';
import {
  composeKeyframeInitialStateClause,
  isObjectStateLedger,
  isObjectTransition,
  validateObjectStateConservation,
  type ObjectConservationReport,
  type ObjectQuantity,
  type ObjectStateLedger,
  type ObjectTransition,
} from './ObjectStateLedger';

export type StateFact = {
  key: string;
  value: string;
  objectId?: string;
  container?: string;
  quantity?: ObjectQuantity;
};

export type StateChange = {
  key: string;
  before: string;
  after: string;
  objectId?: string;
  sourceContainer?: string;
  destinationContainer?: string;
  quantityDelta?: number;
};

export const SHOT_SCALES = [
  'extreme wide',
  'wide',
  'medium full',
  'medium',
  'medium close-up',
  'close-up',
  'extreme close-up',
  'insert',
] as const;

export const CAMERA_MOVES = [
  'static',
  'pan',
  'tilt',
  'dolly in',
  'dolly out',
  'tracking',
  'orbit',
  'crane',
  'handheld',
  'zoom',
] as const;

export type Cinematography = {
  scale: (typeof SHOT_SCALES)[number];
  movement: (typeof CAMERA_MOVES)[number];
  angle?: string;
  framing?: string;
  focus?: string;
  lighting?: string;
};

export type ActionBeat = {
  action: string;
  minimumSeconds: number;
  repetitions?: number;
  secondsPerRepetition?: number;
  verbClass?: VerbClass;
  setupSeconds?: number;
  transitionSeconds?: number;
  resultHoldSeconds?: number;
};

export interface GenreTimingPolicy {
  genreAllowsEllipsis?: boolean;
  strictPhysicalProcess?: boolean;
  modelFamily?: 'veo' | 'omni' | 'auto';
  empiricalPriors?: Record<string, EmpiricalVerbPriorOverride>;
}

export type ScriptShot = {
  actionBeats?: ActionBeat[];
  atomicActions?: AtomicActionSpec[];
  objectTransitions?: ObjectTransition[];
  initialContainment?: string;
  shotId: string;
  sceneId: string;
  beatIds: string[];
  purpose: string;
  preconditions: StateFact[];
  changes: StateChange[];
  acceptanceCriteria: string[];
  timeJump?: string;
  emotionalPurpose?: string;
  visualStart?: string;
  visualEnd?: string;
  cinematography?: Cinematography;
};

export type Screenplay = {
  version: 1;
  brief: string;
  audience: string;
  message: string;
  initialState: StateFact[];
  finalState: StateFact[];
  shots: ScriptShot[];
  atomicActions?: AtomicActionSpec[];
  objectLedger?: ObjectStateLedger;
  genrePolicy?: GenreTimingPolicy;
  stitchTrimSeconds?: number;
};

export type ScriptIssue = {
  code: string;
  detail: string;
  severity: 'error' | 'warning';
  shotId?: string;
};

export type ScriptReport = {
  status: 'PASS' | 'BLOCKED' | 'REVIEW_REQUIRED' | 'UNVERIFIED';
  issues: ScriptIssue[];
  coverage: { shots: number; beats: number; stateChanges: number };
  semanticQuality: 'UNVERIFIED';
  timingAnalysis?: AdaptiveTimingReport;
  ledgerReport?: ObjectConservationReport;
  keyframeInitialClauses?: Record<string, string>;
};

export interface EvaluateScriptOptions {
  atomicActions?: readonly AtomicActionSpec[];
  objectLedger?: ObjectStateLedger;
  genrePolicy?: GenreTimingPolicy;
  stitchTrimSeconds?: number;
}

const rec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const txt = (v: unknown, max = 600): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const key = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(v);
const strings = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every((x) => txt(x));
const exact = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).every((k) => keys.includes(k));
const optional = (v: unknown, max = 600) => v === undefined || txt(v, max);
const optQuantity = (v: unknown) =>
  v === undefined || v === 'unverified' || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100_000);
const optNonNeg = (v: unknown, max = 15) =>
  v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max);

const facts = (v: unknown): v is StateFact[] =>
  Array.isArray(v) &&
  v.length <= 80 &&
  v.every(
    (x) =>
      rec(x) &&
      exact(x, ['key', 'value', 'objectId', 'container', 'quantity']) &&
      key(x.key) &&
      txt(x.value) &&
      optional(x.objectId, 100) &&
      optional(x.container, 200) &&
      optQuantity(x.quantity),
  );

const changes = (v: unknown): v is StateChange[] =>
  Array.isArray(v) &&
  v.length <= 40 &&
  v.every(
    (x) =>
      rec(x) &&
      exact(x, ['key', 'before', 'after', 'objectId', 'sourceContainer', 'destinationContainer', 'quantityDelta']) &&
      key(x.key) &&
      txt(x.before) &&
      txt(x.after) &&
      optional(x.objectId, 100) &&
      optional(x.sourceContainer, 200) &&
      optional(x.destinationContainer, 200) &&
      (x.quantityDelta === undefined || (typeof x.quantityDelta === 'number' && Number.isFinite(x.quantityDelta))),
  );

const norm = (s: string) => s.trim().normalize('NFC');

// Tool clients may serialize an omitted optional string as an empty string or a no-jump sentinel.
const validTimeJump = (v: unknown): v is string | undefined =>
  v === undefined || (typeof v === 'string' && v.length <= 600);
const hasTimeJump = (v: string | undefined) =>
  v !== undefined && !['', 'none', 'continuous', 'no jump', 'no time jump'].includes(v.trim().toLowerCase());

const actionBeats = (v: unknown): v is ActionBeat[] =>
  Array.isArray(v) &&
  v.length >= 1 &&
  v.length <= 12 &&
  v.every(
    (b) =>
      rec(b) &&
      exact(b, [
        'action',
        'minimumSeconds',
        'repetitions',
        'secondsPerRepetition',
        'verbClass',
        'setupSeconds',
        'transitionSeconds',
        'resultHoldSeconds',
      ]) &&
      txt(b.action, 240) &&
      typeof b.minimumSeconds === 'number' &&
      Number.isFinite(b.minimumSeconds) &&
      b.minimumSeconds >= 0.25 &&
      b.minimumSeconds <= 15 &&
      ((b.repetitions === undefined && b.secondsPerRepetition === undefined) ||
        (typeof b.repetitions === 'number' &&
          Number.isInteger(b.repetitions) &&
          b.repetitions >= 1 &&
          b.repetitions <= 100 &&
          typeof b.secondsPerRepetition === 'number' &&
          Number.isFinite(b.secondsPerRepetition) &&
          b.secondsPerRepetition >= 0.25 &&
          b.secondsPerRepetition <= 15)) &&
      (b.verbClass === undefined || (VERB_CLASSES as readonly unknown[]).includes(b.verbClass)) &&
      optNonNeg(b.setupSeconds, 15) &&
      optNonNeg(b.transitionSeconds, 15) &&
      optNonNeg(b.resultHoldSeconds, 15),
  );

const cinema = (v: unknown): v is Cinematography =>
  rec(v) &&
  exact(v, ['scale', 'movement', 'angle', 'framing', 'focus', 'lighting']) &&
  (SHOT_SCALES as readonly unknown[]).includes(v.scale) &&
  (CAMERA_MOVES as readonly unknown[]).includes(v.movement) &&
  ['angle', 'framing', 'focus', 'lighting'].every((k) => optional(v[k], 200));

const validGenrePolicy = (v: unknown): v is GenreTimingPolicy => {
  if (!rec(v) || !exact(v, ['genreAllowsEllipsis', 'strictPhysicalProcess', 'modelFamily', 'empiricalPriors'])) {
    return false;
  }
  if (v.genreAllowsEllipsis !== undefined && typeof v.genreAllowsEllipsis !== 'boolean') return false;
  if (v.strictPhysicalProcess !== undefined && typeof v.strictPhysicalProcess !== 'boolean') return false;
  if (v.modelFamily !== undefined && !['veo', 'omni', 'auto'].includes(String(v.modelFamily))) return false;
  if (v.empiricalPriors !== undefined) {
    if (!rec(v.empiricalPriors)) return false;
    for (const entry of Object.values(v.empiricalPriors)) {
      if (
        !rec(entry) ||
        !exact(entry, ['setupSeconds', 'secondsPerRepetition', 'transitionSeconds', 'resultHoldSeconds']) ||
        !optNonNeg(entry.setupSeconds, 30) ||
        (entry.secondsPerRepetition !== undefined &&
          (typeof entry.secondsPerRepetition !== 'number' ||
            !Number.isFinite(entry.secondsPerRepetition) ||
            entry.secondsPerRepetition <= 0 ||
            entry.secondsPerRepetition > 30)) ||
        !optNonNeg(entry.transitionSeconds, 30) ||
        !optNonNeg(entry.resultHoldSeconds, 30)
      ) {
        return false;
      }
    }
  }
  return true;
};

export function cinematicDirection(c: Cinematography) {
  return {
    camera: [
      c.scale + ' shot',
      c.movement === 'static' ? 'locked-off camera' : c.movement,
      c.angle,
      c.framing,
      c.focus,
    ]
      .filter(Boolean)
      .join(', '),
    lighting: c.lighting,
  };
}

export function evaluateScript(
  intent: Intent,
  input: unknown,
  story?: UniversalStoryDna,
  warnings: readonly string[] = [],
  options?: EvaluateScriptOptions,
): ScriptReport {
  const issues: ScriptIssue[] = [];
  const coverage = { shots: 0, beats: 0, stateChanges: 0 };
  let timingAnalysis: AdaptiveTimingReport | undefined;
  let ledgerReport: ObjectConservationReport | undefined;
  let keyframeInitialClauses: Record<string, string> | undefined;

  const add = (code: string, detail: string, shotId?: string, severity: 'error' | 'warning' = 'error') =>
    issues.push({ code, detail, severity, ...(shotId ? { shotId } : {}) });

  const finish = (status?: ScriptReport['status']): ScriptReport => ({
    status: status ?? (issues.some((x) => x.severity === 'error') ? 'BLOCKED' : issues.length ? 'REVIEW_REQUIRED' : 'PASS'),
    issues,
    coverage,
    semanticQuality: 'UNVERIFIED',
    ...(timingAnalysis ? { timingAnalysis } : {}),
    ...(ledgerReport ? { ledgerReport } : {}),
    ...(keyframeInitialClauses ? { keyframeInitialClauses } : {}),
  });

  if (input === undefined && !story) return finish('UNVERIFIED');

  if (
    !rec(input) ||
    !exact(input, [
      'version',
      'brief',
      'audience',
      'message',
      'initialState',
      'finalState',
      'shots',
      'atomicActions',
      'objectLedger',
      'genrePolicy',
      'stitchTrimSeconds',
    ]) ||
    JSON.stringify(input).length > 120000 ||
    input.version !== 1 ||
    !txt(input.brief, 2000) ||
    !txt(input.audience) ||
    !txt(input.message) ||
    !facts(input.initialState) ||
    !facts(input.finalState) ||
    !Array.isArray(input.shots) ||
    input.shots.length !== intent.shots.length
  ) {
    add('INVALID_SCREENPLAY', 'Provide version 1, brief, audience, message, initial/final facts and one specification per shot.');
    return finish();
  }

  if (
    input.atomicActions !== undefined &&
    (!Array.isArray(input.atomicActions) ||
      input.atomicActions.length > 120 ||
      !input.atomicActions.every((a) => isAtomicActionSpec(a)))
  ) {
    add('INVALID_ATOMIC_ACTIONS', 'Top-level atomicActions must be valid AtomicActionSpec entries.');
    return finish();
  }

  if (input.objectLedger !== undefined && !isObjectStateLedger(input.objectLedger)) {
    add('INVALID_OBJECT_LEDGER', 'objectLedger must provide valid initialObjects and optional transitions/shots.');
    return finish();
  }

  if (input.genrePolicy !== undefined && !validGenrePolicy(input.genrePolicy)) {
    add('INVALID_GENRE_POLICY', 'genrePolicy contains unsupported fields or invalid prior values.');
    return finish();
  }

  if (input.stitchTrimSeconds !== undefined && !optNonNeg(input.stitchTrimSeconds, 5)) {
    add('INVALID_STITCH_TRIM', 'stitchTrimSeconds must be a finite number between 0 and 5.');
    return finish();
  }

  const state = new Map<string, string>();
  for (const f of input.initialState) {
    if (state.has(f.key)) add('DUPLICATE_INITIAL_FACT', f.key);
    state.set(f.key, norm(f.value));
  }

  const order = new Map((story?.structure.beats ?? []).map((b, i) => [b.id, i]));
  const seen = new Set<string>();
  const completed = new Set<string>();
  const changedKeys = new Set<string>();
  let last = -1;
  let scene = '';
  let bindings: ReturnType<typeof storyCharacterBindings> | undefined;

  if (story) {
    try {
      bindings = storyCharacterBindings(story);
    } catch (e) {
      add('INVALID_STORY_CHARACTER_BINDINGS', String(e));
    }
  }

  const beatEntities = new Map<string, Set<string>>();
  const validShotsForTiming: Array<{
    shotId: string;
    durationSeconds: number;
    boundary?: string;
    action?: string;
    purpose?: string;
    visualStart?: string;
    visualEnd?: string;
    actionBeats?: ActionBeat[];
    atomicActions?: AtomicActionSpec[];
    stateChangeKeys?: string[];
  }> = [];
  const perShotObjectTransitions: Array<{ shotId: string; transitions: ObjectTransition[] }> = [];

  const topAtomicActions: readonly AtomicActionSpec[] = [
    ...((input.atomicActions as AtomicActionSpec[] | undefined) ?? []),
    ...(options?.atomicActions ?? []),
  ];

  let hasAdvancedTimingInputs =
    topAtomicActions.length > 0 ||
    options?.genrePolicy !== undefined ||
    input.genrePolicy !== undefined ||
    options?.stitchTrimSeconds !== undefined ||
    input.stitchTrimSeconds !== undefined;

  for (const [i, raw] of input.shots.entries()) {
    const shot = intent.shots[i];
    if (
      !rec(raw) ||
      !exact(raw, [
        'shotId',
        'sceneId',
        'beatIds',
        'purpose',
        'preconditions',
        'changes',
        'acceptanceCriteria',
        'timeJump',
        'emotionalPurpose',
        'visualStart',
        'visualEnd',
        'cinematography',
        'actionBeats',
        'atomicActions',
        'objectTransitions',
        'initialContainment',
      ]) ||
      !optional(raw.visualStart, 240) ||
      !optional(raw.visualEnd, 240) ||
      !optional(raw.initialContainment, 600) ||
      (raw.cinematography !== undefined && !cinema(raw.cinematography)) ||
      raw.shotId !== shot.id ||
      !key(raw.sceneId) ||
      !strings(raw.beatIds, 24) ||
      !txt(raw.purpose) ||
      !facts(raw.preconditions) ||
      !changes(raw.changes) ||
      !strings(raw.acceptanceCriteria, 12) ||
      !raw.acceptanceCriteria.length ||
      !validTimeJump(raw.timeJump) ||
      (raw.emotionalPurpose !== undefined && !txt(raw.emotionalPurpose))
    ) {
      add('INVALID_SHOT_SPEC', 'Match ordered shot IDs and supply scene, purpose, facts and acceptance criteria.', shot.id);
      continue;
    }

    coverage.shots++;

    let validActionBeats: ActionBeat[] | undefined;
    if (raw.actionBeats !== undefined) {
      if (!actionBeats(raw.actionBeats)) {
        add('INVALID_ACTION_BEATS', 'Declare sequential visible actions and positive minimum seconds.', shot.id);
      } else {
        validActionBeats = raw.actionBeats;
      }
    }

    let validShotAtomic: AtomicActionSpec[] = [];
    if (raw.atomicActions !== undefined) {
      hasAdvancedTimingInputs = true;
      if (
        !Array.isArray(raw.atomicActions) ||
        raw.atomicActions.length > 24 ||
        !raw.atomicActions.every((a) => isAtomicActionSpec(a))
      ) {
        add('INVALID_ATOMIC_ACTIONS', 'Declare valid AtomicActionSpec entries on shot.', shot.id);
      } else {
        validShotAtomic = raw.atomicActions;
      }
    }

    const matchedTopAtomic = topAtomicActions.filter(
      (a) => a.shotId === shot.id || (!a.shotId && intent.shots.length === 1),
    );
    const combinedAtomic = [...validShotAtomic, ...matchedTopAtomic];

    if (raw.objectTransitions !== undefined) {
      if (
        !Array.isArray(raw.objectTransitions) ||
        raw.objectTransitions.length > 40 ||
        !raw.objectTransitions.every((t) => isObjectTransition(t))
      ) {
        add('INVALID_OBJECT_TRANSITIONS', 'Declare valid ObjectTransition entries on shot.', shot.id);
      } else if (raw.objectTransitions.length > 0) {
        perShotObjectTransitions.push({ shotId: shot.id, transitions: raw.objectTransitions });
      }
    }

    validShotsForTiming.push({
      shotId: shot.id,
      durationSeconds: shot.durationSeconds,
      boundary: shot.boundary,
      action: shot.action,
      purpose: raw.purpose,
      visualStart: raw.visualStart,
      visualEnd: raw.visualEnd,
      actionBeats: validActionBeats,
      atomicActions: combinedAtomic.length > 0 ? combinedAtomic : undefined,
      stateChangeKeys: raw.changes.map((c) => c.key),
    });

    if (scene !== raw.sceneId) {
      if (scene) completed.add(scene);
      if (completed.has(raw.sceneId)) add('NONCONTIGUOUS_SCENE', raw.sceneId, shot.id);
      if (scene && ['continuous', 'extend'].includes(shot.boundary)) add('CONTINUOUS_SCENE_CHANGE', raw.sceneId, shot.id);
      scene = raw.sceneId;
    }

    if (hasTimeJump(raw.timeJump) && ['continuous', 'extend'].includes(shot.boundary)) {
      add('CONTINUOUS_TIME_JUMP', 'Use an explicit cut.', shot.id);
    }

    if (story && !raw.beatIds.length) add('MISSING_BEAT_LINK', 'Link every shot to saved beats.', shot.id);

    for (const id of raw.beatIds) {
      if (story) {
        const pos = order.get(id);
        if (pos === undefined) {
          add('UNKNOWN_BEAT', id, shot.id);
          continue;
        }
        if (pos < last) add('BEAT_ORDER_REGRESSION', id, shot.id);
        last = Math.max(last, pos);
      }
      seen.add(id);
      const visible = beatEntities.get(id) ?? new Set<string>();
      for (const entityId of shot.entityIds) visible.add(entityId);
      beatEntities.set(id, visible);
    }

    const required = new Set<string>();
    for (const f of raw.preconditions) {
      if (required.has(f.key)) add('DUPLICATE_PRECONDITION', f.key, shot.id);
      required.add(f.key);
      if (state.get(f.key) !== norm(f.value)) {
        add(
          'STATE_PRECONDITION_FAILED',
          f.key + ': expected ' + f.value + ', actual ' + (state.get(f.key) ?? '(undeclared)'),
          shot.id,
        );
      }
    }

    const touched = new Set<string>();
    for (const c of raw.changes) {
      if (touched.has(c.key)) {
        add('DUPLICATE_STATE_CHANGE', c.key, shot.id);
        continue;
      }
      touched.add(c.key);
      if (state.get(c.key) !== norm(c.before)) {
        add(
          'STATE_TRANSITION_FAILED',
          c.key + ': expected ' + c.before + ', actual ' + (state.get(c.key) ?? '(undeclared)'),
          shot.id,
        );
        continue;
      }
      state.set(c.key, norm(c.after));
      changedKeys.add(c.key);
      coverage.stateChanges++;
    }

    if (shot.dialogue?.trim() && shot.speakerIds?.length === 0) {
      add('SILENT_DIALOGUE_CONFLICT', 'Dialogue on explicitly silent shot.', shot.id);
    }
  }

  // Adaptive Action Timing, Compound Overload & Intra-Shot Scene Jump Evaluation (Sections 8 & 9)
  if (validShotsForTiming.length > 0) {
    const policy = options?.genrePolicy ?? (input.genrePolicy as GenreTimingPolicy | undefined);
    const crossfadeTrim =
      intent.shots.length > 1 && intent.shots.slice(1).some((s) => s.boundary === 'crossfade')
        ? (intent.crossfadeSeconds ?? 0.5)
        : 0;
    const stitchTrimSeconds =
      options?.stitchTrimSeconds ??
      (input.stitchTrimSeconds as number | undefined) ??
      crossfadeTrim;

    const timing = evaluateAdaptiveActionTiming({
      genre: intent.genre,
      genreAllowsEllipsis:
        policy?.genreAllowsEllipsis ?? (policy?.strictPhysicalProcess === true ? false : undefined),
      modelFamily: policy?.modelFamily,
      stitchTrimSeconds,
      empiricalPriors: policy?.empiricalPriors,
      shots: validShotsForTiming,
    });

    for (const ti of timing.issues) {
      add(ti.code, ti.detail, ti.shotId, ti.severity);
    }
    if (hasAdvancedTimingInputs || timing.issues.length > 0) {
      timingAnalysis = timing;
    }
  }

  // Object State Ledger & Physical Conservation Validation (Section 10)
  const effectiveLedger = options?.objectLedger ?? (input.objectLedger as ObjectStateLedger | undefined);
  if (effectiveLedger) {
    const mergedLedger: ObjectStateLedger =
      perShotObjectTransitions.length > 0
        ? {
            ...effectiveLedger,
            shots: [...(effectiveLedger.shots ?? []), ...perShotObjectTransitions],
          }
        : effectiveLedger;
    const orderedIds = intent.shots.map((s) => s.id);
    ledgerReport = validateObjectStateConservation(mergedLedger, orderedIds);
    for (const li of ledgerReport.issues) {
      add(li.code, `${li.objectId}: ${li.detail}`, li.shotId, li.severity);
    }
    const clauses: Record<string, string> = {};
    for (const sid of orderedIds) {
      const clause = composeKeyframeInitialStateClause(ledgerReport, { shotId: sid, phase: 'beforeShot' });
      if (clause) clauses[sid] = clause;
    }
    if (Object.keys(clauses).length > 0) {
      keyframeInitialClauses = clauses;
    }
  }

  coverage.beats = seen.size;

  if (story) {
    for (const id of order.keys()) if (!seen.has(id)) add('UNCOVERED_STORY_BEAT', id);
    if (bindings) {
      for (const beat of story.structure.beats) {
        for (const ref of beat.characterIds ?? []) {
          const id = bindings.aliases.get(ref) ?? (bindings.ids.includes(ref) ? ref : undefined);
          if (!id) add('UNKNOWN_STORY_CHARACTER', ref + ' in ' + beat.id);
          else if (!beatEntities.get(beat.id)?.has(id)) add('STORY_CHARACTER_NOT_IN_SHOT', id + ' in ' + beat.id);
        }
      }
    }
    if (story.presentation.duration !== undefined && Math.abs(story.presentation.duration - intent.durationSeconds) > 0.01) {
      add('STORY_DURATION_MISMATCH', 'Saved story duration differs.');
    }
    if (story.presentation.aspect_ratio && story.presentation.aspect_ratio !== intent.aspectRatio) {
      add('STORY_ASPECT_MISMATCH', 'Saved story aspect differs.');
    }
  }

  const finalKeys = new Set<string>();
  for (const f of input.finalState) {
    if (finalKeys.has(f.key)) add('DUPLICATE_FINAL_FACT', f.key);
    finalKeys.add(f.key);
    if (state.get(f.key) !== norm(f.value)) add('FINAL_STATE_MISMATCH', f.key + ': expected ' + f.value);
  }
  for (const k of changedKeys) if (!finalKeys.has(k)) add('MISSING_FINAL_STATE', k);
  if (intent.shots.length > 1 && !input.initialState.length) {
    add('NO_DECLARED_CONTINUITY_STATE', 'Declare invariant or changing facts.', undefined, 'warning');
  }
  for (const warning of warnings) add('PLANNER_REVIEW_WARNING', warning, undefined, 'warning');

  return finish();
}
