export const VERB_CLASSES = [
  'grasp_align',
  'cut_slice_cycle',
  'pour_stream',
  'transfer_object',
  'fold_crease',
  'stir_mix_cycle',
  'simmer_cook',
  'plate_place',
  'camera_move',
  'emotional_reaction',
  'dialogue_turn',
  'generic',
] as const;

export type VerbClass = (typeof VERB_CLASSES)[number];

export interface AtomicActionSpec {
  actionId: string;
  shotId?: string;
  verbClass: VerbClass;
  actor: string;
  targetObject: string;
  tool?: string;
  sourceContainer?: string;
  destinationContainer?: string;
  initialState: string;
  intermediateStates: string[];
  finalState: string;
  requiredRepetitions: number;
  requiredVisibleEvidence: string[];
  dependencies?: string[];
  prohibitedTransformations?: string[];
  setupSeconds?: number;
  secondsPerRepetition?: number;
  transitionSeconds?: number;
  resultHoldSeconds?: number;
  estimatedMinimumDuration?: number;
  realWorldDurationSeconds?: number;
}

export interface VerbTimingPrior {
  setupSeconds: number;
  secondsPerRepetition: number;
  transitionSeconds: number;
  resultHoldSeconds: number;
  mutatesPhysicalState: boolean;
  requiresIntermediateStateInStrictGenre: boolean;
}

export interface EmpiricalVerbPriorOverride {
  setupSeconds?: number;
  secondsPerRepetition?: number;
  transitionSeconds?: number;
  resultHoldSeconds?: number;
}

/**
 * Calibrated empirical physical timing priors per verb class.
 * Core formula: MinimumDuration = SetupTime + (Repetitions * SecondsPerRepetition) + TransitionTime + ResultHoldTime.
 *
 * Reference calibrations:
 * - single_cut (1 rep cut_slice_cycle): 0.7 + 1*0.85 + 0.4 + 0.7 = 2.65s -> fits 4s clip
 * - two_cuts   (2 rep cut_slice_cycle): 0.7 + 2*0.85 + 0.4 + 0.7 = 3.50s -> fits 4s clip (or 6s with stitch trim)
 * - four_cuts  (4 rep cut_slice_cycle): 0.7 + 4*0.85 + 0.4 + 0.7 = 5.20s -> exceeds 4s clip, requires 6s+ clip
 * - liquid_pour (1 rep pour_stream):    0.6 + 1*1.60 + 0.4 + 0.7 = 3.30s -> fits 4s clip
 * - object_transfer (1 rep):            0.5 + 1*1.10 + 0.4 + 0.6 = 2.60s -> fits 4s clip
 * - stir_cycle (2 rep stir_mix_cycle):  0.5 + 2*0.90 + 0.3 + 0.6 = 3.20s -> fits 4s clip
 * - fold_crease (1 rep):                0.6 + 1*1.20 + 0.3 + 0.7 = 2.80s -> fits 4s clip
 * - plate_place (1 rep):                0.5 + 1*1.10 + 0.3 + 0.8 = 2.70s -> fits 4s clip
 */
export const VERB_TIMING_PRIORS: Readonly<Record<VerbClass, VerbTimingPrior>> = {
  grasp_align: {
    setupSeconds: 0.3,
    secondsPerRepetition: 0.6,
    transitionSeconds: 0.2,
    resultHoldSeconds: 0.4,
    mutatesPhysicalState: false,
    requiresIntermediateStateInStrictGenre: false,
  },
  cut_slice_cycle: {
    setupSeconds: 0.7,
    secondsPerRepetition: 0.85,
    transitionSeconds: 0.4,
    resultHoldSeconds: 0.7,
    mutatesPhysicalState: true,
    requiresIntermediateStateInStrictGenre: true,
  },
  pour_stream: {
    setupSeconds: 0.6,
    secondsPerRepetition: 1.6,
    transitionSeconds: 0.4,
    resultHoldSeconds: 0.7,
    mutatesPhysicalState: true,
    requiresIntermediateStateInStrictGenre: true,
  },
  transfer_object: {
    setupSeconds: 0.5,
    secondsPerRepetition: 1.1,
    transitionSeconds: 0.4,
    resultHoldSeconds: 0.6,
    mutatesPhysicalState: true,
    requiresIntermediateStateInStrictGenre: true,
  },
  fold_crease: {
    setupSeconds: 0.6,
    secondsPerRepetition: 1.2,
    transitionSeconds: 0.3,
    resultHoldSeconds: 0.7,
    mutatesPhysicalState: true,
    requiresIntermediateStateInStrictGenre: true,
  },
  stir_mix_cycle: {
    setupSeconds: 0.5,
    secondsPerRepetition: 0.9,
    transitionSeconds: 0.3,
    resultHoldSeconds: 0.6,
    mutatesPhysicalState: true,
    requiresIntermediateStateInStrictGenre: true,
  },
  simmer_cook: {
    setupSeconds: 0.5,
    secondsPerRepetition: 1.8,
    transitionSeconds: 0.4,
    resultHoldSeconds: 0.8,
    mutatesPhysicalState: true,
    requiresIntermediateStateInStrictGenre: true,
  },
  plate_place: {
    setupSeconds: 0.5,
    secondsPerRepetition: 1.1,
    transitionSeconds: 0.3,
    resultHoldSeconds: 0.8,
    mutatesPhysicalState: true,
    requiresIntermediateStateInStrictGenre: false,
  },
  camera_move: {
    setupSeconds: 0.3,
    secondsPerRepetition: 1.5,
    transitionSeconds: 0.3,
    resultHoldSeconds: 0.5,
    mutatesPhysicalState: false,
    requiresIntermediateStateInStrictGenre: false,
  },
  emotional_reaction: {
    setupSeconds: 0.4,
    secondsPerRepetition: 1.4,
    transitionSeconds: 0.3,
    resultHoldSeconds: 0.7,
    mutatesPhysicalState: false,
    requiresIntermediateStateInStrictGenre: false,
  },
  dialogue_turn: {
    setupSeconds: 0.3,
    secondsPerRepetition: 1.8,
    transitionSeconds: 0.3,
    resultHoldSeconds: 0.4,
    mutatesPhysicalState: false,
    requiresIntermediateStateInStrictGenre: false,
  },
  generic: {
    setupSeconds: 0.4,
    secondsPerRepetition: 1.0,
    transitionSeconds: 0.3,
    resultHoldSeconds: 0.5,
    mutatesPhysicalState: true,
    requiresIntermediateStateInStrictGenre: false,
  },
};

export interface CalibratedPresetBenchmark {
  presetId: string;
  verbClass: VerbClass;
  repetitions: number;
  minimumDurationSec: number;
  recommendedVeoDurationSec: number;
  recommendedOmniDurationSec: number;
}

const VEO_SUPPORTED_DURATIONS = [4, 6, 8] as const;
const OMNI_SUPPORTED_DURATIONS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function snapToSupportedClipDuration(
  requiredClipDurationSec: number,
  modelFamily: 'veo' | 'omni' | 'auto' = 'veo',
): { supportedClipDurationSec: number; requiresShotSplit: boolean; recommendedSplitCount: number } {
  const palette = modelFamily === 'omni' ? OMNI_SUPPORTED_DURATIONS : VEO_SUPPORTED_DURATIONS;
  const maxSingle = palette[palette.length - 1];
  for (const candidate of palette) {
    if (candidate + 1e-6 >= requiredClipDurationSec) {
      return {
        supportedClipDurationSec: candidate,
        requiresShotSplit: false,
        recommendedSplitCount: 1,
      };
    }
  }
  return {
    supportedClipDurationSec: maxSingle,
    requiresShotSplit: true,
    recommendedSplitCount: Math.max(2, Math.ceil(requiredClipDurationSec / maxSingle)),
  };
}

function computePresetMinimum(verbClass: VerbClass, repetitions: number): CalibratedPresetBenchmark & { presetId: string } {
  const p = VERB_TIMING_PRIORS[verbClass];
  const min = round2(p.setupSeconds + repetitions * p.secondsPerRepetition + p.transitionSeconds + p.resultHoldSeconds);
  return {
    presetId: `${verbClass}_${repetitions}`,
    verbClass,
    repetitions,
    minimumDurationSec: min,
    recommendedVeoDurationSec: snapToSupportedClipDuration(min, 'veo').supportedClipDurationSec,
    recommendedOmniDurationSec: snapToSupportedClipDuration(min, 'omni').supportedClipDurationSec,
  };
}

export const CALIBRATED_ACTION_TIMING_PRESETS: Readonly<Record<string, CalibratedPresetBenchmark>> = {
  single_cut: { ...computePresetMinimum('cut_slice_cycle', 1), presetId: 'single_cut' },
  two_cuts: { ...computePresetMinimum('cut_slice_cycle', 2), presetId: 'two_cuts' },
  four_cuts: { ...computePresetMinimum('cut_slice_cycle', 4), presetId: 'four_cuts' },
  liquid_pour: { ...computePresetMinimum('pour_stream', 1), presetId: 'liquid_pour' },
  object_transfer: { ...computePresetMinimum('transfer_object', 1), presetId: 'object_transfer' },
  stir_cycle: { ...computePresetMinimum('stir_mix_cycle', 2), presetId: 'stir_cycle' },
  fold_place: {
    presetId: 'fold_place',
    verbClass: 'fold_crease',
    repetitions: 1,
    minimumDurationSec: round2(
      computePresetMinimum('fold_crease', 1).minimumDurationSec +
        computePresetMinimum('plate_place', 1).minimumDurationSec,
    ),
    recommendedVeoDurationSec: 6,
    recommendedOmniDurationSec: 6,
  },
  camera_move: { ...computePresetMinimum('camera_move', 1), presetId: 'camera_move' },
  emotional_reaction: { ...computePresetMinimum('emotional_reaction', 1), presetId: 'emotional_reaction' },
  dialogue_turn: { ...computePresetMinimum('dialogue_turn', 1), presetId: 'dialogue_turn' },
};

const ATOMIC_ACTION_ALLOWED_KEYS = [
  'actionId',
  'shotId',
  'verbClass',
  'actor',
  'targetObject',
  'tool',
  'sourceContainer',
  'destinationContainer',
  'initialState',
  'intermediateStates',
  'finalState',
  'requiredRepetitions',
  'requiredVisibleEvidence',
  'dependencies',
  'prohibitedTransformations',
  'setupSeconds',
  'secondsPerRepetition',
  'transitionSeconds',
  'resultHoldSeconds',
  'estimatedMinimumDuration',
  'realWorldDurationSeconds',
] as const;

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isNonEmptyText(v: unknown, max = 300): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
}

function isOptionalText(v: unknown, max = 300): boolean {
  return v === undefined || v === null || (typeof v === 'string' && v.trim().length === 0) || isNonEmptyText(v, max);
}

function isOptionalNonNegNumber(v: unknown, max = 86_400): boolean {
  return v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max);
}

function isStringArray(v: unknown, maxLen: number, allowEmpty = true): v is string[] {
  return (
    Array.isArray(v) &&
    v.length <= maxLen &&
    (allowEmpty || v.length > 0) &&
    v.every((item) => isNonEmptyText(item, 300))
  );
}

/** Return bounded schema field diagnostics without exposing authored content. */
export function atomicActionSpecIssues(v: unknown): string[] {
  if (!isPlainRecord(v)) return ['object'];
  const issues: string[] = [];
  const rawBadKeys = Object.keys(v).filter((k) => !(ATOMIC_ACTION_ALLOWED_KEYS as readonly string[]).includes(k));
  if (rawBadKeys.length > 0) {
    const safeKeys = rawBadKeys
      .map((k) => k.replace(/[^A-Za-z0-9_$-]/g, '').slice(0, 32))
      .filter(Boolean)
      .slice(0, 4);
    issues.push(safeKeys.length > 0 ? `unknownFields(${safeKeys.join(',')})` : 'unknownFields');
  }
  const check = (field: string, valid: boolean) => { if (!valid) issues.push(field); };
  check('actionId', isNonEmptyText(v.actionId, 100));
  check('shotId', isOptionalText(v.shotId, 80));
  check('verbClass', (VERB_CLASSES as readonly unknown[]).includes(v.verbClass));
  check('actor', isNonEmptyText(v.actor, 160));
  check('targetObject', isNonEmptyText(v.targetObject, 200));
  check('tool', isOptionalText(v.tool, 160));
  check('sourceContainer', isOptionalText(v.sourceContainer, 200));
  check('destinationContainer', isOptionalText(v.destinationContainer, 200));
  check('initialState', isNonEmptyText(v.initialState, 300));
  check('finalState', isNonEmptyText(v.finalState, 300));
  check('intermediateStates', isStringArray(v.intermediateStates, 24, true));
  check('requiredRepetitions', typeof v.requiredRepetitions === 'number' && Number.isInteger(v.requiredRepetitions) && v.requiredRepetitions >= 1 && v.requiredRepetitions <= 200);
  check('requiredVisibleEvidence', isStringArray(v.requiredVisibleEvidence, 24, true));
  check('dependencies', v.dependencies === undefined || v.dependencies === null || isStringArray(v.dependencies, 24, true));
  check('prohibitedTransformations', v.prohibitedTransformations === undefined || v.prohibitedTransformations === null || isStringArray(v.prohibitedTransformations, 24, true));
  check('setupSeconds', isOptionalNonNegNumber(v.setupSeconds, 30));
  check('secondsPerRepetition', v.secondsPerRepetition === undefined || v.secondsPerRepetition === null || (typeof v.secondsPerRepetition === 'number' && Number.isFinite(v.secondsPerRepetition) && v.secondsPerRepetition > 0 && v.secondsPerRepetition <= 30));
  check('transitionSeconds', isOptionalNonNegNumber(v.transitionSeconds, 30));
  check('resultHoldSeconds', isOptionalNonNegNumber(v.resultHoldSeconds, 30));
  check('estimatedMinimumDuration', isOptionalNonNegNumber(v.estimatedMinimumDuration, 120));
  check('realWorldDurationSeconds', isOptionalNonNegNumber(v.realWorldDurationSeconds, 86_400));
  return issues;
}

export function isAtomicActionSpec(v: unknown): v is AtomicActionSpec {
  return atomicActionSpecIssues(v).length === 0;
}

const ELLIPSIS_FRIENDLY_GENRE_RE =
  /\b(surreal|abstract|experimental|comedy|everyday_chaos|chaos|montage|music_video|trailer|fantasy|adventure_fantasy)\b/i;

export function inferGenreAllowsEllipsis(genre?: string, explicitAllowsEllipsis?: boolean): boolean {
  if (explicitAllowsEllipsis !== undefined) return explicitAllowsEllipsis;
  if (!genre) return false;
  return ELLIPSIS_FRIENDLY_GENRE_RE.test(genre);
}

export interface TimingActionBeatInput {
  action: string;
  minimumSeconds: number;
  repetitions?: number;
  secondsPerRepetition?: number;
  verbClass?: VerbClass;
  setupSeconds?: number;
  transitionSeconds?: number;
  resultHoldSeconds?: number;
}

export interface AtomicActionTimingBreakdown {
  actionId: string;
  verbClass: VerbClass;
  targetObject: string;
  repetitions: number;
  setupSeconds: number;
  secondsPerRepetition: number;
  executionSeconds: number;
  transitionSeconds: number;
  resultHoldSeconds: number;
  formulaMinimumSeconds: number;
  declaredMinimumSeconds: number;
  effectiveMinimumSeconds: number;
  physicalDurationSeconds: number;
}

export interface TimingIssue {
  code:
    | 'SHOT_ACTION_BUDGET_EXCEEDED'
    | 'SHOT_ACTION_OVERLOAD'
    | 'INTRA_SHOT_SCENE_JUMP_RISK'
    | 'MISSING_INTERMEDIATE_STATES'
    | 'ATOMIC_ACTION_DEPENDENCY_VIOLATION'
    | 'PROHIBITED_ACTION_TRANSFORMATION'
    | 'SINGLE_CLIP_CEILING_EXCEEDED';
  severity: 'error' | 'warning';
  shotId: string;
  detail: string;
  recommendedFixes?: string[];
}

export interface ShotTimingEvaluation {
  shotId: string;
  authoredDurationSec: number;
  physicalDurationSec: number;
  screenDurationSec: number;
  supportedClipDurationSec: number;
  usableClipDurationSec: number;
  stitchTrimLossSec: number;
  transitionReserveSec: number;
  resultHoldSec: number;
  requiresShotSplit: boolean;
  recommendedSplitCount: number;
  budgetExceeded: boolean;
  overloaded: boolean;
  intraShotJumpDetected: boolean;
  recommendedAtomicSplits: string[];
  actionBreakdowns: AtomicActionTimingBreakdown[];
  issues: TimingIssue[];
}

export interface EvaluateAdaptiveTimingInput {
  genre?: string;
  genreAllowsEllipsis?: boolean;
  modelFamily?: 'veo' | 'omni' | 'auto';
  stitchTrimSeconds?: number;
  empiricalPriors?: Record<string, EmpiricalVerbPriorOverride>;
  shots: Array<{
    shotId: string;
    durationSeconds: number;
    boundary?: string;
    action?: string;
    purpose?: string;
    visualStart?: string;
    visualEnd?: string;
    stitchTrimLossSec?: number;
    actionBeats?: readonly TimingActionBeatInput[];
    atomicActions?: readonly AtomicActionSpec[];
    stateChangeKeys?: readonly string[];
  }>;
}

export interface AdaptiveTimingReport {
  genreAllowsEllipsis: boolean;
  modelFamily: 'veo' | 'omni' | 'auto';
  totalAuthoredDurationSec: number;
  totalPhysicalDurationSec: number;
  totalScreenDurationSec: number;
  totalUsableClipDurationSec: number;
  totalSupportedClipDurationSec: number;
  totalStitchTrimLossSec: number;
  shots: ShotTimingEvaluation[];
  issues: TimingIssue[];
}

const POST_CUT_SCENE_JUMP_PATTERNS: ReadonlyArray<{ re: RegExp; label: string }> = [
  {
    re: /\b(?:then\s+|and\s+then\s+)?(?:hard[\s-]cut|jump[\s-]cut|smash[\s-]cut|match[\s-]cut|whip[\s-]pan\s+cut|crossfade|dissolve|fade\s+to\s+black\s+and\s+cut|cut)\s+(?:to|into)\b/i,
    label: 'embedded post-cut directive inside single shot',
  },
  {
    re: /\b(?:in\s+the\s+)?next\s+(?:scene|shot|clip)\b/i,
    label: 'future scene/shot reference inside single clip',
  },
  {
    re: /\b(?:switch|transition)\s+scenes?\s+to\b/i,
    label: 'intra-shot scene switch directive',
  },
  {
    re: /\b(?:sau\s+đó\s+)?cắt\s+(?:cảnh\s+|nhanh\s+)?(?:sang|đến|tới)\b/i,
    label: 'Vietnamese intra-shot cut directive',
  },
  {
    re: /\bcảnh\s+(?:tiếp\s+theo|kế\s+tiếp)\b/i,
    label: 'Vietnamese next-scene reference inside single clip',
  },
];

const ELAPSED_TIME_JUMP_PATTERNS: ReadonlyArray<{ re: RegExp; label: string }> = [
  {
    re: /\b(?:after|later\s+after)\s+\d+\s*(?:minutes?|mins?|hours?|hrs?|days?)\b/i,
    label: 'elapsed time jump inside single shot',
  },
  {
    re: /\b\d+\s*(?:minutes?|mins?|hours?|hrs?|days?)\s+later\b/i,
    label: 'elapsed time jump ("later") inside single shot',
  },
  {
    re: /\b(?:time[\s-]lapse|fast[\s-]forward)\s+(?:to|through|until)\b/i,
    label: 'unbounded time-lapse compression inside single shot',
  },
  {
    re: /\bsau\s+\d+\s*(?:phút|giờ|tiếng|ngày)\b/i,
    label: 'Vietnamese elapsed time jump inside single shot',
  },
];

export interface IntraShotJumpFinding {
  matchedText: string;
  field: 'action' | 'purpose' | 'visualStart' | 'visualEnd' | 'actionBeat';
  reason: string;
}

export function detectIntraShotSceneJump(input: {
  action?: string;
  purpose?: string;
  visualStart?: string;
  visualEnd?: string;
  actionBeats?: readonly { action: string }[];
  genreAllowsEllipsis?: boolean;
}): IntraShotJumpFinding[] {
  const findings: IntraShotJumpFinding[] = [];
  const fields: Array<{ field: IntraShotJumpFinding['field']; text?: string }> = [
    { field: 'action', text: input.action },
    { field: 'purpose', text: input.purpose },
    { field: 'visualStart', text: input.visualStart },
    { field: 'visualEnd', text: input.visualEnd },
    ...(input.actionBeats ?? []).map((b) => ({ field: 'actionBeat' as const, text: b.action })),
  ];

  for (const { field, text } of fields) {
    if (!text) continue;
    for (const pat of POST_CUT_SCENE_JUMP_PATTERNS) {
      const m = text.match(pat.re);
      if (m) {
        findings.push({ matchedText: m[0], field, reason: pat.label });
      }
    }
    if (!input.genreAllowsEllipsis) {
      for (const pat of ELAPSED_TIME_JUMP_PATTERNS) {
        const m = text.match(pat.re);
        if (m) {
          findings.push({ matchedText: m[0], field, reason: pat.label });
        }
      }
    }
  }
  return findings;
}

const PHYSICAL_PREP_LIST_RE =
  /\b(?:chop|chopping|slice|slicing|dice|dicing|mince|mincing|cut|cutting|peel|peeling|crush|crushing|băm|thái|cắt|gọt)\s+([^.;!?]{10,220})/i;

const NON_TARGET_WORDS = new Set([
  'the',
  'a',
  'an',
  'all',
  'fresh',
  'raw',
  'clean',
  'into',
  'on',
  'onto',
  'with',
  'board',
  'knife',
  'pieces',
  'slices',
  'fine',
  'finely',
  'evenly',
  'carefully',
]);

function extractEnumeratedPrepTargets(actionText?: string): string[] {
  if (!actionText) return [];
  const m = actionText.match(PHYSICAL_PREP_LIST_RE);
  if (!m) return [];
  const clause = m[1]
    .split(/\b(?:into|onto|on\s+the|with\s+a|using|then|before|for)\b/i)[0]
    .trim();
  if (!clause.includes(',')) return [];
  const parts = clause
    .split(/\s*(?:,\s*(?:and\s+)?|\s+and\s+|\s+và\s+)\s*/i)
    .map((p) => p.trim())
    .filter((p) => {
      if (!p || p.length > 45) return false;
      const tokens = p.toLowerCase().split(/\s+/);
      return tokens.some((t) => t.length >= 2 && !NON_TARGET_WORDS.has(t));
    });
  return [...new Set(parts)];
}

const SETUP_OR_HOLD_BEAT_RE =
  /^(?:pick\s+up|set\s+|grip|align|hold|show\s+result|pause|rest|camera|lock)/i;

export function computeAtomicActionTiming(
  spec: AtomicActionSpec,
  empiricalPriors?: Record<string, EmpiricalVerbPriorOverride>,
): AtomicActionTimingBreakdown {
  const basePrior = VERB_TIMING_PRIORS[spec.verbClass];
  const empirical = {
    ...empiricalPriors?.[spec.verbClass],
    ...empiricalPriors?.[spec.actionId],
  };

  const setupSeconds = spec.setupSeconds ?? empirical.setupSeconds ?? basePrior.setupSeconds;
  const secondsPerRepetition =
    spec.secondsPerRepetition !== undefined
      ? empirical.secondsPerRepetition !== undefined
        ? Math.max(spec.secondsPerRepetition, empirical.secondsPerRepetition)
        : spec.secondsPerRepetition
      : (empirical.secondsPerRepetition ?? basePrior.secondsPerRepetition);

  const repetitions = Math.max(1, spec.requiredRepetitions);
  const executionSeconds = round2(repetitions * secondsPerRepetition);
  const transitionSeconds = spec.transitionSeconds ?? empirical.transitionSeconds ?? basePrior.transitionSeconds;
  const resultHoldSeconds = spec.resultHoldSeconds ?? empirical.resultHoldSeconds ?? basePrior.resultHoldSeconds;
  const formulaMinimumSeconds = round2(setupSeconds + executionSeconds + transitionSeconds + resultHoldSeconds);
  const declaredMinimumSeconds = round2(spec.estimatedMinimumDuration ?? 0);
  const effectiveMinimumSeconds = round2(Math.max(declaredMinimumSeconds, formulaMinimumSeconds));
  const physicalDurationSeconds = round2(
    Math.max(spec.realWorldDurationSeconds ?? 0, effectiveMinimumSeconds),
  );

  return {
    actionId: spec.actionId,
    verbClass: spec.verbClass,
    targetObject: spec.targetObject,
    repetitions,
    setupSeconds: round2(setupSeconds),
    secondsPerRepetition: round2(secondsPerRepetition),
    executionSeconds,
    transitionSeconds: round2(transitionSeconds),
    resultHoldSeconds: round2(resultHoldSeconds),
    formulaMinimumSeconds,
    declaredMinimumSeconds,
    effectiveMinimumSeconds,
    physicalDurationSeconds,
  };
}

export function evaluateAdaptiveActionTiming(input: EvaluateAdaptiveTimingInput): AdaptiveTimingReport {
  const genreAllowsEllipsis = inferGenreAllowsEllipsis(input.genre, input.genreAllowsEllipsis);
  const modelFamily = input.modelFamily ?? 'veo';
  const defaultBoundaryTrim = Math.max(0, input.stitchTrimSeconds ?? 0);
  const completedActionIds = new Set<string>();
  const allIssues: TimingIssue[] = [];
  const shotEvaluations: ShotTimingEvaluation[] = [];

  const totalShots = input.shots.length;

  for (const [idx, shot] of input.shots.entries()) {
    const issues: TimingIssue[] = [];
    const boundaryCount =
      defaultBoundaryTrim > 0 && totalShots > 1 ? (idx === 0 || idx === totalShots - 1 ? 1 : 2) : 0;
    const stitchTrimLossSec = round2(
      shot.stitchTrimLossSec !== undefined ? Math.max(0, shot.stitchTrimLossSec) : boundaryCount * defaultBoundaryTrim,
    );
    const usableClipDurationSec = round2(Math.max(0, shot.durationSeconds - stitchTrimLossSec));

    const atomicSpecs = shot.atomicActions ?? [];
    const breakdowns = atomicSpecs.map((spec) => computeAtomicActionTiming(spec, input.empiricalPriors));

    for (const spec of atomicSpecs) {
      const prior = VERB_TIMING_PRIORS[spec.verbClass];
      if (spec.dependencies?.length) {
        for (const dep of spec.dependencies) {
          if (!completedActionIds.has(dep)) {
            issues.push({
              code: 'ATOMIC_ACTION_DEPENDENCY_VIOLATION',
              severity: 'error',
              shotId: shot.shotId,
              detail: `Atomic action "${spec.actionId}" depends on "${dep}", which has not completed before this action.`,
              recommendedFixes: [`Schedule "${dep}" in an earlier shot or earlier atomic slot before "${spec.actionId}".`],
            });
          }
        }
      }
      if (
        !genreAllowsEllipsis &&
        prior.requiresIntermediateStateInStrictGenre &&
        spec.initialState.trim().toLowerCase() !== spec.finalState.trim().toLowerCase() &&
        spec.intermediateStates.length === 0
      ) {
        issues.push({
          code: 'MISSING_INTERMEDIATE_STATES',
          severity: 'error',
          shotId: shot.shotId,
          detail: `Strict physical action "${spec.actionId}" (${spec.verbClass} on ${spec.targetObject}) transitions "${spec.initialState}" -> "${spec.finalState}" without declaring intermediate visible states.`,
          recommendedFixes: [
            `Declare concrete intermediateStates for "${spec.actionId}" (e.g. blade contact, partial separation, continuous stream) so intermediate frames are visibly grounded.`,
          ],
        });
      }
      if (spec.prohibitedTransformations?.length) {
        const combined = [spec.finalState, ...spec.intermediateStates, shot.action ?? '', shot.visualEnd ?? '']
          .join(' ')
          .toLowerCase();
        for (const forbidden of spec.prohibitedTransformations) {
          if (forbidden.trim() && combined.includes(forbidden.trim().toLowerCase())) {
            issues.push({
              code: 'PROHIBITED_ACTION_TRANSFORMATION',
              severity: 'error',
              shotId: shot.shotId,
              detail: `Action "${spec.actionId}" exhibits prohibited transformation "${forbidden}".`,
              recommendedFixes: [`Remove "${forbidden}" from "${spec.actionId}" and keep transformation strictly within "${spec.finalState}".`],
            });
          }
        }
      }
      completedActionIds.add(spec.actionId);
    }

    const atomicScreenMin = breakdowns.reduce((sum, b) => sum + b.effectiveMinimumSeconds, 0);
    const atomicPhysicalMin = breakdowns.reduce((sum, b) => sum + b.physicalDurationSeconds, 0);
    const atomicTransitionSec = breakdowns.reduce((sum, b) => sum + b.transitionSeconds, 0);
    const atomicHoldSec = breakdowns.reduce((sum, b) => sum + b.resultHoldSeconds, 0);

    let beatsMin = 0;
    let beatsTransitionSec = 0;
    let beatsHoldSec = 0;
    if (shot.actionBeats?.length) {
      for (const b of shot.actionBeats) {
        const setup = b.setupSeconds ?? 0;
        const exec = (b.repetitions ?? 0) * (b.secondsPerRepetition ?? 0);
        const trans = b.transitionSeconds ?? 0;
        const hold = b.resultHoldSeconds ?? 0;
        beatsMin += Math.max(b.minimumSeconds, setup + exec + trans + hold);
        beatsTransitionSec += trans;
        beatsHoldSec += hold;
      }
    }

    const hasExplicitTimingSpecs = breakdowns.length > 0 || (shot.actionBeats?.length ?? 0) > 0;
    const rawRequiredScreenSec = round2(Math.max(atomicScreenMin, beatsMin));
    const screenDurationSec = hasExplicitTimingSpecs
      ? genreAllowsEllipsis && breakdowns.length > 0 && beatsMin > 0
        ? round2(beatsMin)
        : rawRequiredScreenSec
      : round2(usableClipDurationSec);
    const physicalDurationSec = hasExplicitTimingSpecs
      ? round2(Math.max(atomicPhysicalMin, beatsMin, screenDurationSec))
      : round2(shot.durationSeconds);
    const transitionReserveSec = round2(Math.max(atomicTransitionSec, beatsTransitionSec));
    const resultHoldSec = round2(Math.max(atomicHoldSec, beatsHoldSec));

    const requiredRawClipSec = round2(screenDurationSec + stitchTrimLossSec);
    const snapped = snapToSupportedClipDuration(
      Math.max(requiredRawClipSec, hasExplicitTimingSpecs ? 0 : shot.durationSeconds),
      modelFamily,
    );

    const budgetExceeded = hasExplicitTimingSpecs && screenDurationSec > usableClipDurationSec + 0.001;
    if (budgetExceeded) {
      const trimNote =
        stitchTrimLossSec > 0
          ? ` (authored ${shot.durationSeconds}s minus ${stitchTrimLossSec.toFixed(2)}s stitch trim = ${usableClipDurationSec.toFixed(2)}s usable)`
          : '';
      issues.push({
        code: 'SHOT_ACTION_BUDGET_EXCEEDED',
        severity: 'error',
        shotId: shot.shotId,
        detail: `Required action screen minimum ${screenDurationSec.toFixed(2)}s exceeds usable shot budget ${usableClipDurationSec.toFixed(2)}s${trimNote}. Recommended clip duration: ${snapped.supportedClipDurationSec}s${snapped.requiresShotSplit ? ` across ${snapped.recommendedSplitCount} split clips` : ''}; do not speed up physical actions.`,
        recommendedFixes: snapped.requiresShotSplit
          ? [`Split shot "${shot.shotId}" into ${snapped.recommendedSplitCount} sequential atomic clips.`]
          : [`Increase shot "${shot.shotId}" duration to ${snapped.supportedClipDurationSec}s or split actions across shots.`],
      });
    }

    if (snapped.requiresShotSplit && hasExplicitTimingSpecs) {
      issues.push({
        code: 'SINGLE_CLIP_CEILING_EXCEEDED',
        severity: 'error',
        shotId: shot.shotId,
        detail: `Shot "${shot.shotId}" requires ${requiredRawClipSec.toFixed(2)}s including stitch reserve, exceeding single-clip ceiling (${snapped.supportedClipDurationSec}s).`,
        recommendedFixes: [`Split "${shot.shotId}" into ${snapped.recommendedSplitCount} atomic shots.`],
      });
    }

    // Compound Action Overload Detection (strict physical process genres)
    const recommendedAtomicSplits: string[] = [];
    let overloaded = false;
    if (!genreAllowsEllipsis) {
      const mutatingAtomic = atomicSpecs.filter((a) => VERB_TIMING_PRIORS[a.verbClass].mutatesPhysicalState);
      const distinctAtomicTargets = [...new Set(mutatingAtomic.map((a) => a.targetObject.trim().toLowerCase()))];
      const enumeratedTextTargets = extractEnumeratedPrepTargets(shot.action);
      const mutatingBeats = (shot.actionBeats ?? []).filter((b) => !SETUP_OR_HOLD_BEAT_RE.test(b.action.trim()));
      const stateChangeCount = shot.stateChangeKeys?.length ?? 0;

      if (distinctAtomicTargets.length >= 2 || mutatingAtomic.length >= 3) {
        overloaded = true;
        for (const a of mutatingAtomic) {
          recommendedAtomicSplits.push(
            `${shot.shotId}_${a.actionId}: ${a.actor} performs ${a.verbClass} on ${a.targetObject} (${a.initialState} -> ${a.finalState})`,
          );
        }
        issues.push({
          code: 'SHOT_ACTION_OVERLOAD',
          severity: 'error',
          shotId: shot.shotId,
          detail: `Shot "${shot.shotId}" stacks ${mutatingAtomic.length} state-changing physical actions across ${distinctAtomicTargets.length} distinct target object(s) (${distinctAtomicTargets.join(', ')}). Split into atomic single-mutation shots.`,
          recommendedFixes: recommendedAtomicSplits,
        });
      } else if (enumeratedTextTargets.length >= 3) {
        overloaded = true;
        for (const [tIdx, target] of enumeratedTextTargets.entries()) {
          recommendedAtomicSplits.push(`${shot.shotId}_part${tIdx + 1}: process ${target} independently with dedicated result hold`);
        }
        issues.push({
          code: 'SHOT_ACTION_OVERLOAD',
          severity: 'error',
          shotId: shot.shotId,
          detail: `Shot "${shot.shotId}" stacks ${enumeratedTextTargets.length} independent target objects in one physical-process clip (${enumeratedTextTargets.join(', ')}). Split into dedicated atomic shots or explicitly isolate one hero ingredient per clip.`,
          recommendedFixes: recommendedAtomicSplits,
        });
      } else if (stateChangeCount >= 3 && shot.durationSeconds <= 8 && mutatingBeats.length >= 3) {
        overloaded = true;
        for (const [bIdx, beat] of mutatingBeats.entries()) {
          recommendedAtomicSplits.push(`${shot.shotId}_part${bIdx + 1}: ${beat.action}`);
        }
        issues.push({
          code: 'SHOT_ACTION_OVERLOAD',
          severity: 'error',
          shotId: shot.shotId,
          detail: `Shot "${shot.shotId}" stacks ${mutatingBeats.length} mutating beats and ${stateChangeCount} state mutations into ${shot.durationSeconds}s. Split into atomic shots.`,
          recommendedFixes: recommendedAtomicSplits,
        });
      }
    }

    // Intra-shot scene jump / future cut leak detector
    const jumpFindings = detectIntraShotSceneJump({
      action: shot.action,
      purpose: shot.purpose,
      visualStart: shot.visualStart,
      visualEnd: shot.visualEnd,
      actionBeats: shot.actionBeats,
      genreAllowsEllipsis,
    });
    const intraShotJumpDetected = jumpFindings.length > 0;
    if (intraShotJumpDetected) {
      const summary = jumpFindings.map((f) => `${f.field}="${f.matchedText}" (${f.reason})`).join('; ');
      issues.push({
        code: 'INTRA_SHOT_SCENE_JUMP_RISK',
        severity: 'error',
        shotId: shot.shotId,
        detail: `Shot "${shot.shotId}" embeds a post-cut or future-scene jump inside a single clip: ${summary}. Move post-cut action into a separate downstream shot with an explicit cut boundary.`,
        recommendedFixes: [
          `Remove "${jumpFindings[0].matchedText}" from "${shot.shotId}" and create a dedicated next shot with boundary="hard_cut".`,
        ],
      });
    }

    allIssues.push(...issues);
    shotEvaluations.push({
      shotId: shot.shotId,
      authoredDurationSec: round2(shot.durationSeconds),
      physicalDurationSec,
      screenDurationSec,
      supportedClipDurationSec: snapped.supportedClipDurationSec,
      usableClipDurationSec,
      stitchTrimLossSec,
      transitionReserveSec,
      resultHoldSec,
      requiresShotSplit: snapped.requiresShotSplit,
      recommendedSplitCount: snapped.recommendedSplitCount,
      budgetExceeded,
      overloaded,
      intraShotJumpDetected,
      recommendedAtomicSplits,
      actionBreakdowns: breakdowns,
      issues,
    });
  }

  return {
    genreAllowsEllipsis,
    modelFamily,
    totalAuthoredDurationSec: round2(shotEvaluations.reduce((s, x) => s + x.authoredDurationSec, 0)),
    totalPhysicalDurationSec: round2(shotEvaluations.reduce((s, x) => s + x.physicalDurationSec, 0)),
    totalScreenDurationSec: round2(shotEvaluations.reduce((s, x) => s + x.screenDurationSec, 0)),
    totalUsableClipDurationSec: round2(shotEvaluations.reduce((s, x) => s + x.usableClipDurationSec, 0)),
    totalSupportedClipDurationSec: round2(shotEvaluations.reduce((s, x) => s + x.supportedClipDurationSec, 0)),
    totalStitchTrimLossSec: round2(shotEvaluations.reduce((s, x) => s + x.stitchTrimLossSec, 0)),
    shots: shotEvaluations,
    issues: allIssues,
  };
}

export interface DurationCompressionOption {
  optionId: string;
  strategy:
    | 'increase_total_duration'
    | 'split_into_focused_chapter'
    | 'reduce_scope_explicitly'
    | 'montage_ellipsis_compression';
  allowedForGenre: boolean;
  projectedDurationSec: number;
  preservedSteps: string[];
  deferredOrCompressedSteps: string[];
  tradeoffSummary: string;
}

export interface DurationBudgetConflictReport {
  hasConflict: boolean;
  requestedTotalDurationSec: number;
  requiredPhysicalScreenDurationSec: number;
  requiredWithStitchTrimSec: number;
  recommendedSupportedTotalSec: number;
  deficitSec: number;
  genre: string;
  genreAllowsEllipsis: boolean;
  /** Invariant: required steps are NEVER silently dropped. */
  silentlyDroppedSteps: readonly [];
  resolutionStatus: 'FEASIBLE' | 'COMPRESSIBLE_WITH_ELLIPSIS' | 'CONFLICT_REQUIRES_USER_DECISION';
  summary: string;
  shotBreakdowns: Array<{
    shotId: string;
    label: string;
    authoredDurationSec: number;
    minimumRequiredSec: number;
    supportedClipDurationSec: number;
    deficitSec: number;
  }>;
  options: DurationCompressionOption[];
}

export function resolveDurationBudgetConflict(input: {
  requestedTotalDurationSec: number;
  genre: string;
  genreAllowsEllipsis?: boolean;
  modelFamily?: 'veo' | 'omni' | 'auto';
  stitchTrimSeconds?: number;
  empiricalPriors?: Record<string, EmpiricalVerbPriorOverride>;
  shots: EvaluateAdaptiveTimingInput['shots'];
}): DurationBudgetConflictReport {
  const timing = evaluateAdaptiveActionTiming({
    genre: input.genre,
    genreAllowsEllipsis: input.genreAllowsEllipsis,
    modelFamily: input.modelFamily,
    stitchTrimSeconds: input.stitchTrimSeconds,
    empiricalPriors: input.empiricalPriors,
    shots: input.shots,
  });

  const requiredScreen = timing.totalScreenDurationSec;
  const boundaryOverlaps =
    (input.stitchTrimSeconds ?? 0) > 0 && input.shots.length > 1
      ? (input.shots.length - 1) * (input.stitchTrimSeconds ?? 0)
      : 0;
  // Net delivered timeline = sum(rawClipDurations) - boundaryOverlaps >= requiredScreen + boundaryOverlaps
  // Raw sum of clip durations needed so each clip has usable >= screenDurationSec:
  const requiredRawClipSum = round2(requiredScreen + timing.totalStitchTrimLossSec);
  const requiredDeliveredTimeline = round2(requiredRawClipSum - boundaryOverlaps);
  const recommendedSupportedDelivered = round2(timing.totalSupportedClipDurationSec - boundaryOverlaps);

  const shotBreakdowns = timing.shots.map((s, idx) => {
    const rawShot = input.shots[idx];
    const label =
      rawShot.atomicActions?.map((a) => `${a.verbClass}:${a.targetObject}`).join(', ') ||
      rawShot.action ||
      rawShot.purpose ||
      s.shotId;
    return {
      shotId: s.shotId,
      label,
      authoredDurationSec: s.authoredDurationSec,
      minimumRequiredSec: round2(s.screenDurationSec + s.stitchTrimLossSec),
      supportedClipDurationSec: s.supportedClipDurationSec,
      deficitSec: round2(Math.max(0, s.screenDurationSec - s.usableClipDurationSec)),
    };
  });

  const allStepLabels = shotBreakdowns.map((s) => `${s.shotId} (${s.label})`);
  const deficitSec = round2(Math.max(0, requiredDeliveredTimeline - input.requestedTotalDurationSec));
  const hasConflict = deficitSec > 0.001 || timing.shots.some((s) => s.budgetExceeded);

  if (!hasConflict) {
    return {
      hasConflict: false,
      requestedTotalDurationSec: input.requestedTotalDurationSec,
      requiredPhysicalScreenDurationSec: requiredScreen,
      requiredWithStitchTrimSec: requiredDeliveredTimeline,
      recommendedSupportedTotalSec: recommendedSupportedDelivered,
      deficitSec: 0,
      genre: input.genre,
      genreAllowsEllipsis: timing.genreAllowsEllipsis,
      silentlyDroppedSteps: [],
      resolutionStatus: 'FEASIBLE',
      summary: `Requested ${input.requestedTotalDurationSec}s budget feasibly accommodates ${requiredDeliveredTimeline.toFixed(2)}s required physical screen action.`,
      shotBreakdowns,
      options: [],
    };
  }

  // Compute which prefix of steps fits honestly inside requestedTotalDurationSec without rushing physics
  const fittingSteps: string[] = [];
  const deferredSteps: string[] = [];
  let runningSec = 0;
  for (const sb of shotBreakdowns) {
    if (runningSec + sb.supportedClipDurationSec <= input.requestedTotalDurationSec + 0.001) {
      fittingSteps.push(`${sb.shotId} (${sb.label})`);
      runningSec += sb.supportedClipDurationSec;
    } else {
      deferredSteps.push(`${sb.shotId} (${sb.label})`);
    }
  }

  const options: DurationCompressionOption[] = [
    {
      optionId: 'expand_duration_to_physical_minimum',
      strategy: 'increase_total_duration',
      allowedForGenre: true,
      projectedDurationSec: Math.max(recommendedSupportedDelivered, requiredDeliveredTimeline),
      preservedSteps: allStepLabels,
      deferredOrCompressedSteps: [],
      tradeoffSummary: `Expand total duration from ${input.requestedTotalDurationSec}s to ${Math.max(recommendedSupportedDelivered, requiredDeliveredTimeline).toFixed(2)}s so every physical action executes at natural tempo with full setup and result holds.`,
    },
    {
      optionId: 'chapter_focus_preserve_tempo',
      strategy: 'split_into_focused_chapter',
      allowedForGenre: true,
      projectedDurationSec: runningSec > 0 ? runningSec : input.requestedTotalDurationSec,
      preservedSteps: fittingSteps,
      deferredOrCompressedSteps: deferredSteps,
      tradeoffSummary: `Film ${fittingSteps.length}/${allStepLabels.length} step(s) at full physical fidelity inside ${input.requestedTotalDurationSec}s and defer remaining ${deferredSteps.length} step(s) to Part 2 (requires explicit user confirmation; zero steps dropped silently).`,
    },
    {
      optionId: 'explicit_scope_reduction',
      strategy: 'reduce_scope_explicitly',
      allowedForGenre: true,
      projectedDurationSec: input.requestedTotalDurationSec,
      preservedSteps: fittingSteps,
      deferredOrCompressedSteps: deferredSteps,
      tradeoffSummary: `Ask user which ${deferredSteps.length} step(s) to pre-complete in initial state (e.g. start with pre-cut aromatics) rather than rushing or silently omitting steps.`,
    },
    {
      optionId: 'stylized_montage_ellipsis',
      strategy: 'montage_ellipsis_compression',
      allowedForGenre: timing.genreAllowsEllipsis,
      projectedDurationSec: input.requestedTotalDurationSec,
      preservedSteps: allStepLabels,
      deferredOrCompressedSteps: allStepLabels,
      tradeoffSummary: timing.genreAllowsEllipsis
        ? `Genre "${input.genre}" permits intentional ellipsis/montage compression across cuts while keeping key state anchors.`
        : `Disallowed for strict physical-process genre "${input.genre}": compressing ${requiredDeliveredTimeline.toFixed(2)}s of causal transformations into ${input.requestedTotalDurationSec}s causes state teleportation and missing intermediate states.`,
    },
  ];

  const resolutionStatus = timing.genreAllowsEllipsis
    ? 'COMPRESSIBLE_WITH_ELLIPSIS'
    : 'CONFLICT_REQUIRES_USER_DECISION';

  return {
    hasConflict: true,
    requestedTotalDurationSec: input.requestedTotalDurationSec,
    requiredPhysicalScreenDurationSec: requiredScreen,
    requiredWithStitchTrimSec: requiredDeliveredTimeline,
    recommendedSupportedTotalSec: recommendedSupportedDelivered,
    deficitSec,
    genre: input.genre,
    genreAllowsEllipsis: timing.genreAllowsEllipsis,
    silentlyDroppedSteps: [],
    resolutionStatus,
    summary: timing.genreAllowsEllipsis
      ? `Requested ${input.requestedTotalDurationSec}s is ${deficitSec.toFixed(2)}s shorter than full real-time execution (${requiredDeliveredTimeline.toFixed(2)}s); genre "${input.genre}" may use explicit montage/ellipsis compression.`
      : `DURATION CONFLICT: Requested ${input.requestedTotalDurationSec}s cannot physically fit ${requiredDeliveredTimeline.toFixed(2)}s of required actions (deficit ${deficitSec.toFixed(2)}s) in strict genre "${input.genre}". Present structured options without silently dropping any step.`,
    shotBreakdowns,
    options,
  };
}
