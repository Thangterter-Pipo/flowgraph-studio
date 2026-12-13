import type { Intent } from '../planner/workflowIntentParser';
import { storyCharacterBindings, type UniversalStoryDna } from '../story/UniversalStoryEngine';
import {
  VERB_CLASSES,
  evaluateAdaptiveActionTiming,
  isAtomicActionSpec,
  atomicActionSpecIssues,
  type AdaptiveTimingReport,
  type AtomicActionSpec,
  type EmpiricalVerbPriorOverride,
  type VerbClass,
} from './ActionDecompositionAndTiming';
import {
  composeKeyframeInitialStateClause,
  describeObjectLedgerEntryIssues,
  describeObjectTransitionIssues,
  isObjectStateLedger,
  isObjectLedgerEntry,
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
const absent = (v: unknown): v is undefined | null | '' =>
  v === undefined || v === null || (typeof v === 'string' && v.trim().length === 0);
const optional = (v: unknown, max = 600) => absent(v) || txt(v, max);
const optQuantity = (v: unknown) =>
  absent(v) || v === 'unverified' || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100_000);
const optNonNeg = (v: unknown, max = 15) =>
  absent(v) || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max);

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
      (absent(x.quantityDelta) || (typeof x.quantityDelta === 'number' && Number.isFinite(x.quantityDelta))),
  );

const norm = (s: string) => s.trim().normalize('NFC');

// Tool clients may serialize an omitted optional string as null, an empty string, or a no-jump sentinel.
const validTimeJump = (v: unknown): v is string | null | undefined =>
  v === undefined || v === null || (typeof v === 'string' && v.length <= 600);
const hasTimeJump = (v: string | null | undefined) =>
  typeof v === 'string' && !['', 'none', 'continuous', 'no jump', 'no time jump'].includes(v.trim().toLowerCase());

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
      ((absent(b.repetitions) && absent(b.secondsPerRepetition)) ||
        (typeof b.repetitions === 'number' &&
          Number.isInteger(b.repetitions) &&
          b.repetitions >= 1 &&
          b.repetitions <= 100 &&
          typeof b.secondsPerRepetition === 'number' &&
          Number.isFinite(b.secondsPerRepetition) &&
          b.secondsPerRepetition >= 0.25 &&
          b.secondsPerRepetition <= 15)) &&
      (absent(b.verbClass) || (VERB_CLASSES as readonly unknown[]).includes(b.verbClass)) &&
      optNonNeg(b.setupSeconds, 15) &&
      optNonNeg(b.transitionSeconds, 15) &&
      optNonNeg(b.resultHoldSeconds, 15),
  );

const SHOT_SCALE_ALIASES: Readonly<Record<string, (typeof SHOT_SCALES)[number]>> = {
  'extreme wide': 'extreme wide', extreme_wide: 'extreme wide', 'extreme-wide': 'extreme wide', ews: 'extreme wide',
  wide: 'wide', wide_shot: 'wide', 'wide shot': 'wide', ws: 'wide', establishing: 'wide',
  'medium full': 'medium full', medium_full: 'medium full', 'medium-full': 'medium full',
  medium: 'medium', medium_shot: 'medium', 'medium shot': 'medium', 'medium-shot': 'medium', ms: 'medium',
  'medium close-up': 'medium close-up', medium_close_up: 'medium close-up', 'medium close up': 'medium close-up', 'medium-close-up': 'medium close-up', mcu: 'medium close-up',
  'close-up': 'close-up', close_up: 'close-up', 'close up': 'close-up', closeup: 'close-up', cu: 'close-up',
  'extreme close-up': 'extreme close-up', extreme_close_up: 'extreme close-up', 'extreme close up': 'extreme close-up', 'extreme-close-up': 'extreme close-up', ecu: 'extreme close-up', macro: 'extreme close-up',
  insert: 'insert', detail: 'insert', detail_shot: 'insert', 'detail shot': 'insert',
};
const CAMERA_MOVE_ALIASES: Readonly<Record<string, (typeof CAMERA_MOVES)[number]>> = {
  static: 'static', locked_off: 'static', 'locked-off': 'static', 'locked off': 'static', fixed: 'static', still: 'static',
  pan: 'pan', slow_pan: 'pan', 'slow pan': 'pan',
  tilt: 'tilt', slow_tilt: 'tilt', 'slow tilt': 'tilt',
  'dolly in': 'dolly in', dolly_in: 'dolly in', 'dolly-in': 'dolly in', push_in: 'dolly in', 'push-in': 'dolly in', 'push in': 'dolly in',
  'dolly out': 'dolly out', dolly_out: 'dolly out', 'dolly-out': 'dolly out', pull_out: 'dolly out', 'pull-out': 'dolly out', 'pull out': 'dolly out', pull_back: 'dolly out', 'pull-back': 'dolly out', 'pull back': 'dolly out',
  tracking: 'tracking', track: 'tracking', follow: 'tracking',
  orbit: 'orbit', arc: 'orbit',
  crane: 'crane', jib: 'crane',
  handheld: 'handheld', 'hand-held': 'handheld', hand_held: 'handheld',
  zoom: 'zoom', zoom_in: 'zoom', zoom_out: 'zoom',
};
const validScale = (v: unknown): boolean => typeof v === 'string' && Boolean(SHOT_SCALE_ALIASES[v.trim().toLowerCase()]);
const validMove = (v: unknown): boolean => typeof v === 'string' && Boolean(CAMERA_MOVE_ALIASES[v.trim().toLowerCase()]);

const cinema = (v: unknown): v is Cinematography =>
  rec(v) &&
  exact(v, ['scale', 'movement', 'angle', 'framing', 'focus', 'lighting']) &&
  validScale(v.scale) &&
  validMove(v.movement) &&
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

  const describeAtomicIssues = (value: unknown, path: string, max: number): string => {
    if (!Array.isArray(value)) return path + ' must be an array of AtomicActionSpec objects.';
    if (value.length > max) return path + ' exceeds maxItems=' + max + '.';
    const invalid = value.flatMap((action, index) => atomicActionSpecIssues(action).map(field => path + '[' + index + '].' + field));
    return 'Correct invalid/missing fields: ' + invalid.slice(0, 32).join(', ') + '. Follow AtomicActionSpec schema, not ActionBeat; preserve physical timing and state evidence.';
  };

  const finish = (status?: ScriptReport['status']): ScriptReport => ({
    status: status ?? (issues.some((x) => x.severity === 'error') ? 'BLOCKED' : issues.length ? 'REVIEW_REQUIRED' : 'PASS'),
    issues,
    coverage,
    semanticQuality: 'UNVERIFIED',
    ...(timingAnalysis ? { timingAnalysis } : {}),
    ...(ledgerReport ? { ledgerReport } : {}),
    ...(keyframeInitialClauses ? { keyframeInitialClauses } : {}),
  });

  if ((input === undefined || input === null) && !story) return finish('UNVERIFIED');

  if (!rec(input)) {
    add('INVALID_SCREENPLAY', 'screenplay: expected a JSON object.');
    return finish();
  }
  const screenplayKeys = [
    'version', 'brief', 'audience', 'message', 'initialState', 'finalState', 'shots',
    'atomicActions', 'objectLedger', 'genrePolicy', 'stitchTrimSeconds',
  ];
  const invalid = (path: string, rule: string) => add('INVALID_SCREENPLAY', path + ': ' + rule);
  if (!exact(input, screenplayKeys)) invalid('screenplay', 'unknown key(s): ' + Object.keys(input).filter(k => !screenplayKeys.includes(k)).slice(0, 12).join(', ') + '; allowed: ' + screenplayKeys.join(', '));
  if (JSON.stringify(input).length > 120000) invalid('screenplay', 'serialized JSON exceeds 120000 characters.');
  if (input.version !== 1) invalid('screenplay.version', 'must be numeric 1.');
  for (const [field, max] of [['brief', 2000], ['audience', 600], ['message', 600]] as const) {
    if (!txt(input[field], max)) invalid('screenplay.' + field, 'non-empty string, max ' + max + ' characters.');
  }
  for (const field of ['initialState', 'finalState'] as const) {
    const value = input[field];
    const path = 'screenplay.' + field;
    if (facts(value)) continue;
    if (!Array.isArray(value) || value.length > 80) {
      invalid(path, 'array of 0..80 fact objects.');
      continue;
    }
    value.forEach((fact, index) => {
      if (facts([fact])) return;
      const at = path + '[' + index + ']';
      if (!rec(fact)) { invalid(at, 'expected a fact object.'); return; }
      if (!exact(fact, ['key', 'value', 'objectId', 'container', 'quantity'])) invalid(at, 'allowed keys: key, value, objectId, container, quantity.');
      if (!key(fact.key)) invalid(at + '.key', 'ASCII identifier starting with a letter, max 80 characters.');
      if (!txt(fact.value)) invalid(at + '.value', 'non-empty string, max 600 characters.');
      if (!optional(fact.objectId, 100)) invalid(at + '.objectId', 'omit or use non-empty string, max 100 characters.');
      if (!optional(fact.container, 200)) invalid(at + '.container', 'omit or use non-empty string, max 200 characters.');
      if (!optQuantity(fact.quantity)) invalid(at + '.quantity', 'omit, use "unverified", or finite number 0..100000.');
    });
  }
  if (!Array.isArray(input.shots)) invalid('screenplay.shots', 'expected an array.');
  else if (input.shots.length !== intent.shots.length) invalid('screenplay.shots', 'expected ' + intent.shots.length + ' specifications, got ' + input.shots.length + '; match intent shot IDs and count.');
  if (issues.length || !facts(input.initialState) || !facts(input.finalState) || !Array.isArray(input.shots)) return finish();

  if (
    input.atomicActions !== undefined &&
    input.atomicActions !== null &&
    (!Array.isArray(input.atomicActions) ||
      input.atomicActions.length > 120 ||
      !input.atomicActions.every((a) => isAtomicActionSpec(a)))
  ) {
    add('INVALID_ATOMIC_ACTIONS', describeAtomicIssues(input.atomicActions, 'screenplay.atomicActions', 120));
    return finish();
  }

  if (input.objectLedger !== undefined && input.objectLedger !== null && !isObjectStateLedger(input.objectLedger)) {
    const ledger = input.objectLedger;
    const problems: string[] = [];
    if (!rec(ledger)) {
      problems.push('screenplay.objectLedger: expected object {initialObjects, transitions?, shots?}, not an array');
    } else {
      if (!exact(ledger, ['initialObjects', 'transitions', 'shots'])) problems.push('screenplay.objectLedger: only initialObjects, transitions, shots are allowed');
      if (!Array.isArray(ledger.initialObjects) || ledger.initialObjects.length > 80) problems.push('screenplay.objectLedger.initialObjects: required array (0..80)');
      else ledger.initialObjects.forEach((entry, i) => {
        if (!isObjectLedgerEntry(entry)) problems.push('screenplay.objectLedger.initialObjects[' + i + ']: ' + describeObjectLedgerEntryIssues(entry));
      });
      if (ledger.transitions !== undefined && ledger.transitions !== null) {
        if (!Array.isArray(ledger.transitions) || ledger.transitions.length > 200) problems.push('screenplay.objectLedger.transitions: optional array (0..200)');
        else ledger.transitions.forEach((entry, i) => {
          if (!isObjectTransition(entry)) problems.push('screenplay.objectLedger.transitions[' + i + ']: ' + describeObjectTransitionIssues(entry));
        });
      }
      if (ledger.shots !== undefined) {
        if (!Array.isArray(ledger.shots) || ledger.shots.length > 48) problems.push('screenplay.objectLedger.shots: optional array (0..48)');
        else ledger.shots.forEach((entry, i) => {
          if (!isObjectStateLedger({initialObjects: [], shots: [entry]})) problems.push('screenplay.objectLedger.shots[' + i + ']: requires shotId, transitions array, optional observedAfterShot; check nested fields');
        });
      }
    }
    add('INVALID_OBJECT_LEDGER', problems.slice(0, 8).join('; ') || 'screenplay.objectLedger: invalid object ledger schema.');
    return finish();
  }

  if (input.genrePolicy !== undefined && input.genrePolicy !== null && !validGenrePolicy(input.genrePolicy)) {
    add('INVALID_GENRE_POLICY', 'genrePolicy contains unsupported fields or invalid prior values.');
    return finish();
  }

  if (!optNonNeg(input.stitchTrimSeconds, 5)) {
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
    ...((Array.isArray(input.atomicActions) ? (input.atomicActions as AtomicActionSpec[]) : undefined) ?? []),
    ...(options?.atomicActions ?? []),
  ];

  let hasAdvancedTimingInputs =
    topAtomicActions.length > 0 ||
    options?.genrePolicy !== undefined ||
    (input.genrePolicy !== undefined && input.genrePolicy !== null) ||
    options?.stitchTrimSeconds !== undefined ||
    (typeof input.stitchTrimSeconds === 'number');

  for (const [i, raw] of input.shots.entries()) {
    const shot = intent.shots[i];
    const problems: string[] = [];
    if (!rec(raw)) {
      add('INVALID_SHOT_SPEC', 'Expected a shot JSON object.', shot.id);
      continue;
    }
    const allowedKeys = [
      'shotId', 'sceneId', 'beatIds', 'purpose', 'preconditions', 'changes',
      'acceptanceCriteria', 'timeJump', 'emotionalPurpose', 'visualStart',
      'visualEnd', 'cinematography', 'actionBeats', 'atomicActions',
      'objectTransitions', 'initialContainment',
    ];
    const lengthOrType = (value: unknown) => typeof value === 'string' ? value.length + ' chars' : typeof value;
    if (raw.shotId !== shot.id) problems.push('shotId must equal ' + JSON.stringify(shot.id) + ' (got ' + (key(raw.shotId) ? raw.shotId : lengthOrType(raw.shotId)) + ')');
    if (!exact(raw, allowedKeys)) problems.push('unknown keys: [' + Object.keys(raw).filter(k => !allowedKeys.includes(k)).slice(0, 12).join(', ') + ']; allowed: [' + allowedKeys.join(', ') + ']');
    if (!key(raw.sceneId)) problems.push('sceneId must match /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/ (got ' + lengthOrType(raw.sceneId) + '); example: scene1');
    if (!strings(raw.beatIds, 24)) problems.push('beatIds: array of 0..24 non-empty strings, each up to 600 chars');
    if (!txt(raw.purpose)) problems.push('purpose: non-empty string up to 600 chars');
    if (!facts(raw.preconditions)) problems.push('preconditions: array of 0..80 facts {key,value,objectId?,container?,quantity?}; key must match /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/, value 1..600 chars, objectId 1..100, container 1..200, quantity 0..100000 or "unverified"');
    if (!changes(raw.changes)) problems.push('changes: array of 0..40 {key,before,after,objectId?,sourceContainer?,destinationContainer?,quantityDelta?}; key must be an ASCII identifier, before/after 1..600 chars, objectId 1..100, containers 1..200, quantityDelta finite');
    if (!strings(raw.acceptanceCriteria, 12) || !raw.acceptanceCriteria.length) problems.push('acceptanceCriteria: array of 1..12 non-empty strings, each up to 600 chars');
    if (!optional(raw.visualStart, 240)) problems.push('visualStart: omit or use non-empty string up to 240 chars (got ' + lengthOrType(raw.visualStart) + ')');
    if (!optional(raw.visualEnd, 240)) problems.push('visualEnd: omit or use non-empty string up to 240 chars (got ' + lengthOrType(raw.visualEnd) + ')');
    if (!optional(raw.initialContainment, 600)) problems.push('initialContainment: omit or use non-empty string up to 600 chars');
    if (raw.cinematography !== undefined && raw.cinematography !== null && !cinema(raw.cinematography)) problems.push('cinematography: scale must be one of [' + SHOT_SCALES.join(', ') + ']; movement one of [' + CAMERA_MOVES.join(', ') + ']; check optional angle, framing, focus, lighting and unknown keys');
    if (!validTimeJump(raw.timeJump)) problems.push('timeJump: omit or use string up to 600 chars');
    if (!optional(raw.emotionalPurpose, 600)) problems.push('emotionalPurpose: omit or use non-empty string up to 600 chars');
    if (problems.length > 0) {
      add('INVALID_SHOT_SPEC', problems.slice(0, 6).join('; '), shot.id);
      continue;
    }
    // Preserve TypeScript narrowing for the validated fields below.
    const cleanVisualStart = typeof raw.visualStart === 'string' && raw.visualStart.trim() ? raw.visualStart : undefined;
    const cleanVisualEnd = typeof raw.visualEnd === 'string' && raw.visualEnd.trim() ? raw.visualEnd : undefined;
    if (!facts(raw.preconditions) || !changes(raw.changes) || !strings(raw.beatIds, 24) ||
        !strings(raw.acceptanceCriteria, 12) || !key(raw.sceneId) || !txt(raw.purpose) ||
        !validTimeJump(raw.timeJump)) continue;

    coverage.shots++;

    let validActionBeats: ActionBeat[] | undefined;
    if (raw.actionBeats !== undefined && raw.actionBeats !== null) {
      if (!actionBeats(raw.actionBeats)) {
        add('INVALID_ACTION_BEATS', 'Declare sequential visible actions and positive minimum seconds.', shot.id);
      } else {
        validActionBeats = raw.actionBeats;
      }
    }

    let validShotAtomic: AtomicActionSpec[] = [];
    if (raw.atomicActions !== undefined && raw.atomicActions !== null) {
      hasAdvancedTimingInputs = true;
      if (
        !Array.isArray(raw.atomicActions) ||
        raw.atomicActions.length > 24 ||
        !raw.atomicActions.every((a) => isAtomicActionSpec(a))
      ) {
        add('INVALID_ATOMIC_ACTIONS', describeAtomicIssues(raw.atomicActions, 'screenplay.shots[' + i + '].atomicActions', 24), shot.id);
      } else {
        validShotAtomic = raw.atomicActions;
      }
    }

    const matchedTopAtomic = topAtomicActions.filter(
      (a) => a.shotId === shot.id || (!a.shotId && intent.shots.length === 1),
    );
    const combinedAtomic = [...validShotAtomic, ...matchedTopAtomic];

    if (raw.objectTransitions !== undefined && raw.objectTransitions !== null) {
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
      visualStart: cleanVisualStart,
      visualEnd: cleanVisualEnd,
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
        const actual = state.get(f.key);
        add(
          'STATE_PRECONDITION_FAILED',
          f.key + ': expected ' + f.value + ', actual ' + (actual ?? '(undeclared — declare key in screenplay.initialState first)') + ' (exact string match required; copy actual value verbatim or use short canonical tokens)',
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
        const actual = state.get(c.key);
        add(
          'STATE_TRANSITION_FAILED',
          c.key + ': expected ' + c.before + ', actual ' + (actual ?? '(undeclared — declare key in screenplay.initialState first)') + ' (exact string match required; copy actual value verbatim or use short canonical tokens)',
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
  const effectiveLedger = options?.objectLedger ?? ((input.objectLedger ?? undefined) as ObjectStateLedger | undefined);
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
    for (const id of order.keys()) if (!seen.has(id)) add('UNCOVERED_STORY_BEAT', 'Saved beat ' + id + ' is not covered. Add an appropriate shot or link it in screenplay.shots[].beatIds, preserving beat order and visible action.');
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
    if (state.get(f.key) !== norm(f.value)) {
      const actual = state.get(f.key);
      add('FINAL_STATE_MISMATCH', f.key + ': expected ' + f.value + ', actual ' + (actual ?? '(undeclared)') + ' (must match final state after all shot changes verbatim)');
    }
  }
  for (const k of changedKeys) if (!finalKeys.has(k)) add('MISSING_FINAL_STATE', k + ' (expected value: ' + (state.get(k) ?? '') + ')');
  if (intent.shots.length > 1 && !input.initialState.length) {
    add('NO_DECLARED_CONTINUITY_STATE', 'Declare invariant or changing facts.', undefined, 'warning');
  }
  for (const warning of warnings) add('PLANNER_REVIEW_WARNING', warning, undefined, 'warning');

  return finish();
}
