import type { FlowEdge, FlowNode } from '../../ui/studio/model';
import { durationOptions } from '../../ui/studio/flowModelRegistry';
import type { FilmBible } from '../filmBible';
import type { VisionFinding, VisionReview } from '../visionQcReview';

export const FAILURE_CAUSE_CODES = [
  'USER_INTENT_MISMATCH',
  'STORY_DNA_DRIFT',
  'CHARACTER_IDENTITY_DRIFT',
  'WARDROBE_PROP_COLOR_DRIFT',
  'START_KEYFRAME_PLACEMENT_ERROR',
  'PROMPT_AMBIGUITY_OR_CONFLICT',
  'ACTION_OVERLOAD_TRUNCATION',
  'DURATION_INSUFFICIENT',
  'MODEL_OR_CONFIG_MISMATCH',
  'PORT_OR_CONNECTION_ERROR',
  'MODEL_CAPABILITY_LIMITATION',
  'PROVIDER_OR_EXECUTOR_ERROR',
  'CONTINUITY_CHAIN_POISONED',
  'POSTPROCESS_OR_OVERLAY_ARTIFACT',
] as const;

export type FailureCauseCode = (typeof FAILURE_CAUSE_CODES)[number];

export const REPAIR_STRATEGY_KINDS = [
  'affirmative_state_rewrite',
  'upstream_keyframe_redirect',
  'reduce_actions_or_split_shot',
  'increase_duration_within_capability',
  'switch_model_or_strategy',
  'add_or_lock_end_frame',
  'change_transition_boundary',
  'fix_graph_wiring',
  'zero_credit_postprocess',
  'record_model_limitation_and_stop',
  'escalate_human_review',
] as const;

export type RepairStrategyKind = (typeof REPAIR_STRATEGY_KINDS)[number];

export type Section15TemporalDefectType =
  | 'state_teleportation'
  | 'object_duplication'
  | 'object_disappearance'
  | 'premature_completion'
  | 'incomplete_action'
  | 'unexpected_internal_cut'
  | 'actor_duplication'
  | 'identity_drift'
  | 'wrong_tool_usage'
  | 'wrong_ingredient_location'
  | 'unobserved_required_transfer'
  | 'temporal_reversal'
  | 'missing_intermediate_states'
  | 'audio_mismatch'
  | 'unexpected_text'
  | 'camera_discontinuity';

export type RepairScope =
  | 'shot_prompt'
  | 'upstream_keyframe'
  | 'upstream_continuity_source'
  | 'node_config'
  | 'graph_structure'
  | 'local_postprocess'
  | 'none';

export interface DiagnosableFinding extends VisionFinding {
  failureCause?: FailureCauseCode;
  defectType?: Section15TemporalDefectType | string;
  timestampRangeSec?: [number, number];
  expectedState?: string;
  observedState?: string;
  suggestedRepair?: string;
}

export interface UpstreamKeyframeTarget {
  keyframeNode: FlowNode;
  promptTargetNode: FlowNode;
  promptSource: 'node-config' | 'prompt-node';
  intermediateNodeIds: string[];
}

export interface ContinuityChainInfo {
  upstreamShotNode: FlowNode;
  viaLastFrameNode?: FlowNode;
  upstreamPromptTarget?: { node: FlowNode; source: 'node-config' | 'prompt-node' };
}

export interface ShotSplitRecommendation {
  shouldSplitShot: boolean;
  currentDurationSeconds?: number;
  maxModelDurationSeconds?: number;
  suggestedSubShots: number;
  reason: string;
}

export interface ContinuityQuarantineRecommendation {
  poisonedShotId: string;
  upstreamSourceShotId: string;
  viaLastFrameNodeId?: string;
  quarantineAction: 'redirect_to_upstream_shot' | 'switch_to_anchored_keyframe_i2v';
  recommendedTransitionBoundary: 'anchored_keyframe_i2v';
  reason: string;
}

export interface ModelLimitationRecord {
  nodeId: string;
  model: string;
  kind: string;
  cause: 'MODEL_CAPABILITY_LIMITATION';
  summary: string;
}

export interface FindingDiagnosis {
  finding: DiagnosableFinding;
  causes: FailureCauseCode[];
  primaryCause: FailureCauseCode;
  affirmativeClause: string;
}

export interface RepairStrategySelection {
  nodeId: string;
  targetNodeId: string;
  targetPromptSource?: 'node-config' | 'prompt-node';
  repairScope: RepairScope;
  failureCauses: FailureCauseCode[];
  primaryCause: FailureCauseCode;
  primaryStrategy: RepairStrategyKind;
  secondaryStrategies: RepairStrategyKind[];
  findingDiagnoses: FindingDiagnosis[];
  affirmativeClauses: string[];
  upstreamKeyframeNodeId?: string;
  upstreamSourceShotId?: string;
  recommendedDuration?: string;
  recommendedConfigPatch?: Record<string, string>;
  recommendedSplit?: ShotSplitRecommendation;
  continuityQuarantine?: ContinuityQuarantineRecommendation;
  modelLimitation?: ModelLimitationRecord;
  requiresPaidRender: boolean;
  haltsRetries: boolean;
  rationale: string;
}

const NEGATIVE_ONLY_PREFIX_RE = /^(?:do\s+not|don't|never|avoid|no\s+|without\s+|must\s+not|cannot\s+|stop\s+)/i;
const NEGATIVE_TOKEN_RE = /\b(?:do\s+not|don't|never|avoid|must\s+not|cannot)\b/i;

export function isFailureCauseCode(value: unknown): value is FailureCauseCode {
  return typeof value === 'string' && (FAILURE_CAUSE_CODES as readonly string[]).includes(value);
}

export function isRepairStrategyKind(value: unknown): value is RepairStrategyKind {
  return typeof value === 'string' && (REPAIR_STRATEGY_KINDS as readonly string[]).includes(value);
}

function parseSeconds(duration?: string): number | undefined {
  const match = duration?.match(/([1-9]\d*)/);
  return match ? Number(match[1]) : undefined;
}

/**
 * Resolves a safe unshared prompt target for a node.
 * `allowedPromptConsumers` allows a prompt node wired only to `{keyframe.id, shot.id}`
 * (the standard Studio `Prompt -> T2I + I2V` pattern) without leaking edits to unrelated shots.
 */
export function resolveUnsharedPromptTarget(
  node: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
  allowedPromptConsumers?: ReadonlySet<string>,
): { node: FlowNode; source: 'node-config' | 'prompt-node' } | undefined {
  const incoming = edges.filter((e) => e.target === node.id && e.targetHandle === 'prompt');
  if (node.data.config.prompt?.trim() && !incoming.length) {
    return { node, source: 'node-config' };
  }
  if (node.data.config.prompt?.trim() && incoming.length) return undefined;
  if (incoming.length !== 1) return undefined;
  const edge = incoming[0];
  const outgoing = edges.filter((e) => e.source === edge.source && e.sourceHandle === edge.sourceHandle);
  const consumers = allowedPromptConsumers ?? new Set([node.id]);
  if (!outgoing.length || outgoing.some((e) => !consumers.has(e.target))) return undefined;
  const upstream = nodes.find((n) => n.id === edge.source);
  if (upstream?.data.kind !== 'prompt' || !upstream.data.config.prompt?.trim()) return undefined;
  return { node: upstream, source: 'prompt-node' };
}

/**
 * Finds an unshared upstream `t2i` Start Keyframe feeding an `i2v` or `interpolation` shot.
 * Returns `undefined` if no `t2i` feeds the start image or if any other shot shares the `t2i`.
 */
export function resolveUpstreamKeyframeTarget(
  shot: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
): UpstreamKeyframeTarget | undefined {
  if (shot.data.kind !== 'i2v' && shot.data.kind !== 'interpolation') return undefined;
  const startEdges = edges.filter(
    (e) => e.target === shot.id && (e.targetHandle === 'image' || e.targetHandle === 'startImage'),
  );
  if (startEdges.length !== 1) return undefined;

  const intermediateNodeIds: string[] = [];
  let cursor = nodes.find((n) => n.id === startEdges[0].source);
  for (let hop = 0; hop < 3 && cursor; hop++) {
    const outgoing = edges.filter((e) => e.source === cursor!.id);
    const expectedConsumer = intermediateNodeIds.length ? intermediateNodeIds[intermediateNodeIds.length - 1] : shot.id;
    // Every outgoing edge of this upstream image node must stay inside this single shot's chain.
    if (outgoing.some((e) => e.target !== expectedConsumer && e.target !== shot.id)) return undefined;

    if (cursor.data.kind === 't2i') {
      const allowedPromptConsumers = new Set<string>([cursor.id, shot.id, ...intermediateNodeIds]);
      const promptTarget = resolveUnsharedPromptTarget(cursor, nodes, edges, allowedPromptConsumers);
      if (!promptTarget) return undefined;
      return {
        keyframeNode: cursor,
        promptTargetNode: promptTarget.node,
        promptSource: promptTarget.source,
        intermediateNodeIds,
      };
    }

    if (cursor.data.kind === 'imageSelect' || cursor.data.kind === 'imageUpscale' || cursor.data.kind === 'imageWatermarkRemove') {
      intermediateNodeIds.push(cursor.id);
      const inEdges = edges.filter(
        (e) => e.target === cursor!.id && (e.targetHandle === 'image' || e.targetHandle === 'images'),
      );
      if (inEdges.length !== 1) return undefined;
      cursor = nodes.find((n) => n.id === inEdges[0].source);
      continue;
    }

    return undefined;
  }
  return undefined;
}

/**
 * Detects whether `shot` is fed by a continuous `videoLastFrame -> i2v/interpolation`
 * or `upstreamVideo -> extend` handoff.
 */
export function resolveContinuityChainSource(
  shot: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
): ContinuityChainInfo | undefined {
  if (shot.data.kind === 'i2v' || shot.data.kind === 'interpolation') {
    const startEdges = edges.filter(
      (e) => e.target === shot.id && (e.targetHandle === 'image' || e.targetHandle === 'startImage'),
    );
    if (startEdges.length !== 1) return undefined;
    const feeder = nodes.find((n) => n.id === startEdges[0].source);
    if (!feeder || feeder.data.kind !== 'videoLastFrame') return undefined;
    const videoEdges = edges.filter((e) => e.target === feeder.id && e.targetHandle === 'video');
    if (videoEdges.length !== 1) return undefined;
    const upstreamShot = nodes.find((n) => n.id === videoEdges[0].source);
    if (!upstreamShot) return undefined;
    return {
      upstreamShotNode: upstreamShot,
      viaLastFrameNode: feeder,
      upstreamPromptTarget: resolveUnsharedPromptTarget(upstreamShot, nodes, edges),
    };
  }
  if (shot.data.kind === 'extend') {
    const videoEdges = edges.filter((e) => e.target === shot.id && e.targetHandle === 'video');
    if (videoEdges.length !== 1) return undefined;
    const upstreamShot = nodes.find((n) => n.id === videoEdges[0].source);
    if (!upstreamShot) return undefined;
    return {
      upstreamShotNode: upstreamShot,
      upstreamPromptTarget: resolveUnsharedPromptTarget(upstreamShot, nodes, edges),
    };
  }
  return undefined;
}

function extractTemporalFindings(review?: VisionReview): DiagnosableFinding[] {
  if (!review || typeof review !== 'object') return [];
  const temporal = (review as unknown as { temporal?: { findings?: Array<Record<string, unknown>> } }).temporal;
  if (!temporal || !Array.isArray(temporal.findings)) return [];
  return temporal.findings.flatMap((raw): DiagnosableFinding[] => {
    if (!raw || typeof raw !== 'object') return [];
    const observation =
      typeof raw.observation === 'string' && raw.observation.trim()
        ? raw.observation
        : typeof raw.observedState === 'string' && raw.observedState.trim()
          ? raw.observedState
          : '';
    const suggestion =
      typeof raw.suggestion === 'string' && raw.suggestion.trim()
        ? raw.suggestion
        : typeof raw.suggestedRepair === 'string' && raw.suggestedRepair.trim()
          ? raw.suggestedRepair
          : typeof raw.expectedState === 'string' && raw.expectedState.trim()
            ? `Maintain expected state: ${raw.expectedState}`
            : '';
    if (!observation) return [];
    const severity =
      raw.severity === 'high' || raw.severity === 'medium' || raw.severity === 'low' ? raw.severity : 'high';
    const category =
      typeof raw.category === 'string' &&
      ['identity', 'wardrobe', 'location', 'style', 'composition', 'motion', 'artifact', 'action', 'other'].includes(
        raw.category,
      )
        ? (raw.category as VisionFinding['category'])
        : 'action';
    return [
      {
        category,
        severity,
        observation,
        suggestion,
        failureCause: isFailureCauseCode(raw.failureCause) ? raw.failureCause : undefined,
        defectType: typeof raw.defectType === 'string' ? raw.defectType : undefined,
        timestampRangeSec:
          Array.isArray(raw.timestampRangeSec) && raw.timestampRangeSec.length === 2
            ? [Number(raw.timestampRangeSec[0]), Number(raw.timestampRangeSec[1])]
            : undefined,
        expectedState: typeof raw.expectedState === 'string' ? raw.expectedState : undefined,
        observedState: typeof raw.observedState === 'string' ? raw.observedState : undefined,
        suggestedRepair: typeof raw.suggestedRepair === 'string' ? raw.suggestedRepair : undefined,
      },
    ];
  });
}

/**
 * Converts a QC finding (even when written as a negative "NO / DON'T" prohibition)
 * into a concrete affirmative physical occupancy / state clarity statement.
 */
export function rewriteFindingAffirmatively(
  finding: DiagnosableFinding,
  context?: {
    cause?: FailureCauseCode;
    originalPrompt?: string;
    bible?: FilmBible;
  },
): string {
  const rawSuggestion = (finding.suggestedRepair ?? finding.suggestion ?? '').replace(/\s+/g, ' ').trim();
  const observation = (finding.observedState ?? finding.observation ?? '').replace(/\s+/g, ' ').trim();
  const combined = `${observation} ${rawSuggestion}`;
  const prompt = context?.originalPrompt ?? '';

  // 1. Placement / containment defects (e.g. chicken outside bowl on cutting board)
  if (
    context?.cause === 'START_KEYFRAME_PLACEMENT_ERROR' ||
    finding.defectType === 'wrong_ingredient_location' ||
    /\b(?:outside\s+(?:the\s+)?(?:clear\s+)?(?:glass\s+)?(?:mixing\s+)?(?:bowl|box|pan|wok|cup|plate|container|vessel)|on\s+(?:the\s+)?(?:wooden\s+)?(?:cutting\s+)?board\s+instead\s+of\s+(?:inside|in))\b/i.test(
      combined,
    )
  ) {
    // If suggestion is already clean affirmative (no negative tokens) and explicitly specifies "inside", keep it.
    if (
      rawSuggestion &&
      !NEGATIVE_ONLY_PREFIX_RE.test(rawSuggestion) &&
      !NEGATIVE_TOKEN_RE.test(rawSuggestion) &&
      !/\bno\s+\w+/i.test(rawSuggestion) &&
      /\b(?:inside|within|resting\s+on|centered\s+in|empty)\b/i.test(rawSuggestion)
    ) {
      return ensureSentencePeriod(rawSuggestion);
    }
    const itemMatch =
      combined.match(/\b((?:raw\s+|cut\s+|diced\s+|sliced\s+|folded\s+){0,3}(?:chicken(?:\s+pieces?)?|meat|vegetables?|aromatics?|paper|ingredients?|items?))\b/i)?.[1] ??
      'prepared item';
    const containerMatch =
      combined.match(
        /(?:outside|inside|into|in)\s+(?:the\s+)?((?:clear\s+|transparent\s+)?(?:glass\s+|ceramic\s+|blue\s+|white\s+)?(?:mixing\s+)?(?:bowl|box|cup|pan|wok|plate|vessel|container))\b/i,
      )?.[1] ??
      combined.match(
        /\b((?:clear\s+|transparent\s+)?(?:glass\s+|ceramic\s+|blue\s+|white\s+)?(?:mixing\s+)?(?:bowl|box|cup|pan|wok|plate|vessel|container))\b/i,
      )?.[1] ??
      prompt.match(
        /\b((?:clear\s+|transparent\s+)?(?:glass\s+|ceramic\s+|blue\s+|white\s+)?(?:mixing\s+)?(?:bowl|box|pan|wok|plate|vessel|container|cup))\b/i,
      )?.[1] ??
      'designated container';
    const surfaceMatch =
      combined.match(/\b((?:wooden\s+)?(?:cutting\s+board|chopping\s+board|countertop|table\s+surface|board))\b/i)?.[1] ??
      'adjacent prep surface';
    const singularItem = itemMatch.replace(/\bpieces\b/i, 'piece').replace(/s$/i, '');
    return `Every ${singularItem} is already inside the ${containerMatch}; the ${surfaceMatch} is empty and clear of loose ingredients.`;
  }

  // 2. Prohibited human hand / actor ownership intrusion
  if (
    /\b(?:human\s+hand|offscreen\s+(?:helper|hand)|extra\s+hand|opposite\s+side\s+hand)\b/i.test(combined) &&
    (NEGATIVE_TOKEN_RE.test(rawSuggestion) || /\bno\s+human\b/i.test(rawSuggestion) || !rawSuggestion)
  ) {
    const actorName =
      context?.bible?.characters?.[0]?.name ??
      prompt.match(/\b(orange\s+(?:tabby\s+|cartoon\s+)?cat|tabby\s+cat|feline\s+chef|cat)\b/i)?.[1] ??
      'the primary character';
    const appendage = /\b(?:cat|feline|paw)\b/i.test(`${actorName} ${prompt} ${combined}`) ? 'own furry paws' : 'own hands';
    return `Only ${actorName}'s ${appendage} hold and operate every utensil and ingredient in frame.`;
  }

  // 3. Future-cut / intra-shot scene jump
  if (
    finding.defectType === 'unexpected_internal_cut' ||
    finding.defectType === 'premature_completion' ||
    /\b(?:hard\s+cut|internal\s+cut|jumps?\s+to\s+cook|premature(?:ly)?\s+cooked)\b/i.test(combined)
  ) {
    if (rawSuggestion && !NEGATIVE_ONLY_PREFIX_RE.test(rawSuggestion) && !NEGATIVE_TOKEN_RE.test(rawSuggestion) && !/\bno\s+\w+/i.test(rawSuggestion)) {
      return ensureSentencePeriod(rawSuggestion);
    }
    const expected = finding.expectedState?.trim();
    return expected
      ? `Continuous single-take shot maintaining ${expected} from opening frame through final hold.`
      : 'Continuous uninterrupted single-take shot remaining in the current scene state from opening frame to final hold.';
  }

  // 4. Camera gear / unwanted camera motion
  if (
    finding.defectType === 'camera_discontinuity' ||
    /\b(?:tripod|camera\s+(?:rig|gear)|unwanted\s+(?:zoom|pan|push-in))\b/i.test(combined)
  ) {
    if (rawSuggestion && !NEGATIVE_ONLY_PREFIX_RE.test(rawSuggestion) && !NEGATIVE_TOKEN_RE.test(rawSuggestion) && !/\bno\s+\w+/i.test(rawSuggestion)) {
      return ensureSentencePeriod(rawSuggestion);
    }
    return 'Steady locked-off camera composition with consistent framing and clean set edges throughout the shot.';
  }

  // 5. Audio / speech contamination
  if (
    finding.defectType === 'audio_mismatch' ||
    (/\b(?:background\s+music|voiceover|spoken\s+dialogue|narration)\b/i.test(combined) &&
      (NEGATIVE_TOKEN_RE.test(rawSuggestion) || /\bno\s+(?:music|voice|speech|dialogue)\b/i.test(rawSuggestion)))
  ) {
    return 'Pure natural diegetic room tone and physical action foley with closed-mouth silent performance.';
  }

  // 6. Wardrobe / prop color or material lock
  if (context?.cause === 'WARDROBE_PROP_COLOR_DRIFT') {
    if (rawSuggestion && !NEGATIVE_ONLY_PREFIX_RE.test(rawSuggestion) && !NEGATIVE_TOKEN_RE.test(rawSuggestion) && !/\bno\s+\w+/i.test(rawSuggestion)) {
      return ensureSentencePeriod(rawSuggestion);
    }
    const lockedGarment =
      `${prompt} ${context?.bible?.characters?.map((c) => c.description).join(' ') ?? ''}`.match(
        /\b((?:vivid\s+|bright\s+|forest\s+|emerald\s+|mustard[-\s]yellow\s+|coral[-\s]pink\s+)?(?:green|red|yellow|pink|white|black|navy|brown|orange)\s+(?:apron|coat|jacket|t-shirt|tee|shirt|dress|hat|uniform))\b/i,
      )?.[1] ??
      `${prompt}`.match(/\b((?:clear|transparent)\s+(?:glass\s+)?(?:bowl|cup|vessel|mixing\s+bowl))\b/i)?.[1];
    if (lockedGarment) {
      return `Maintain the exact ${lockedGarment} consistently across every frame with locked color and material fidelity.`;
    }
  }

  // 7. If suggestion is already affirmative (no negative-only prefix or "do not / don't / no X" list), preserve it cleanly!
  if (
    rawSuggestion &&
    !NEGATIVE_ONLY_PREFIX_RE.test(rawSuggestion) &&
    !NEGATIVE_TOKEN_RE.test(rawSuggestion) &&
    !/\bno\s+(?:extra|duplicate|human|music|voiceover|text|watermark|cut|platter|board)\b/i.test(rawSuggestion)
  ) {
    return ensureSentencePeriod(rawSuggestion.slice(0, 420));
  }

  // 8. General syntactic conversion of negative suggestions into affirmative physical state clauses
  const positiveFragments = rawSuggestion
    .split(/[.;]+/)
    .map((part) => part.trim())
    .filter(
      (part) =>
        part.length > 3 &&
        !NEGATIVE_ONLY_PREFIX_RE.test(part) &&
        !NEGATIVE_TOKEN_RE.test(part) &&
        !/^(?:no|not|without)\b/i.test(part),
    );

  if (positiveFragments.length > 0) {
    return ensureSentencePeriod(positiveFragments.join('; ').slice(0, 420));
  }

  if (finding.expectedState?.trim()) {
    return ensureSentencePeriod(`Visible scene state clearly shows ${finding.expectedState.trim()}`);
  }

  // Transform common negative imperatives ("Do not place X on Y; keep Z", "No extra bowls", "Don't drop the spoon")
  const extraPropMatch = rawSuggestion.match(/\b(?:no|don't\s+(?:add|show|duplicate)|do\s+not\s+(?:add|show|duplicate))\s+(?:extra|duplicate|additional|second)\s+([a-z0-9\s-]{2,35})/i);
  if (extraPropMatch) {
    const prop = extraPropMatch[1].trim().replace(/s$/i, '');
    return `Exactly one ${prop} remains visible in its designated position throughout the shot.`;
  }

  const keepInsteadMatch = rawSuggestion.match(/\b(?:instead\s+of|rather\s+than)\s+[^,;.]*[,;]\s*(.+)$/i);
  if (keepInsteadMatch && keepInsteadMatch[1].trim()) {
    return ensureSentencePeriod(keepInsteadMatch[1].trim());
  }

  // Last-resort affirmative synthesis grounded in observation
  const cleanedObs = observation.replace(/[.!?]+$/, '').slice(0, 220);
  return cleanedObs
    ? `Maintain consistent single-take physical state resolving observed defect (${cleanedObs}) with clear, unobstructed subject framing.`
    : 'Maintain consistent physical state, locked subject appearance, and single-take visual clarity from start to finish.';
}

function ensureSentencePeriod(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * Classifies a single finding into one or more of the 14 canonical FailureCauseCodes.
 */
export function classifyFindingCauses(
  finding: DiagnosableFinding,
  context?: {
    shot?: FlowNode;
    nodes?: FlowNode[];
    edges?: FlowEdge[];
    bible?: FilmBible;
    originalPrompt?: string;
    priorAttemptsOnNode?: number;
  },
): FailureCauseCode[] {
  const causes: FailureCauseCode[] = [];
  const push = (cause: FailureCauseCode) => {
    if (!causes.includes(cause)) causes.push(cause);
  };

  if (finding.failureCause && isFailureCauseCode(finding.failureCause)) {
    push(finding.failureCause);
  }

  const text = `${finding.observation ?? ''} ${finding.suggestion ?? ''} ${finding.observedState ?? ''} ${finding.expectedState ?? ''}`;
  const shot = context?.shot;
  const nodes = context?.nodes ?? [];
  const edges = context?.edges ?? [];
  const continuitySource = shot ? resolveContinuityChainSource(shot, nodes, edges) : undefined;
  const durationSec = parseSeconds(shot?.data.config.duration);
  const validDurations = shot ? durationOptions(shot.data.kind, shot.data.config).map(parseSeconds).filter((n): n is number => typeof n === 'number') : [];
  const maxDurationSec = validDurations.length ? Math.max(...validDurations) : undefined;
  const atDurationCeiling = durationSec !== undefined && maxDurationSec !== undefined && durationSec >= maxDurationSec;

  // Map Section 15 temporal defect types first
  switch (finding.defectType) {
    case 'wrong_ingredient_location':
      if (continuitySource) push('CONTINUITY_CHAIN_POISONED');
      push('START_KEYFRAME_PLACEMENT_ERROR');
      break;
    case 'identity_drift':
    case 'actor_duplication':
      push('CHARACTER_IDENTITY_DRIFT');
      break;
    case 'wrong_tool_usage':
      push('USER_INTENT_MISMATCH');
      break;
    case 'unexpected_text':
      push('POSTPROCESS_OR_OVERLAY_ARTIFACT');
      break;
    case 'audio_mismatch':
      if (/\b(?:nativeAudio|audio\s+disabled|model\s+does\s+not\s+output\s+audio|config)\b/i.test(text)) {
        push('MODEL_OR_CONFIG_MISMATCH');
      } else {
        push('PROMPT_AMBIGUITY_OR_CONFLICT');
      }
      break;
    case 'temporal_reversal':
      push('CONTINUITY_CHAIN_POISONED');
      break;
    case 'camera_discontinuity':
      if (continuitySource) push('CONTINUITY_CHAIN_POISONED');
      else push('PROMPT_AMBIGUITY_OR_CONFLICT');
      break;
    case 'unexpected_internal_cut':
    case 'premature_completion':
      push('PROMPT_AMBIGUITY_OR_CONFLICT');
      break;
    case 'incomplete_action':
      if (!atDurationCeiling && /\b(?:cut\s+off|ran\s+out\s+of\s+time|needs?\s+more\s+time|too\s+short|duration|before\s+finishing)\b/i.test(text)) {
        push('DURATION_INSUFFICIENT');
      } else if (durationSec !== undefined && maxDurationSec !== undefined && durationSec < maxDurationSec && !/\b(?:too\s+many\s+actions|multiple\s+steps|overload|compound|4\s+cuts|5\s+cuts)\b/i.test(text)) {
        push('DURATION_INSUFFICIENT');
      } else {
        push('ACTION_OVERLOAD_TRUNCATION');
      }
      break;
    case 'state_teleportation':
    case 'missing_intermediate_states':
    case 'unobserved_required_transfer':
      push('ACTION_OVERLOAD_TRUNCATION');
      break;
    case 'object_duplication':
    case 'object_disappearance':
      push('PROMPT_AMBIGUITY_OR_CONFLICT');
      break;
  }

  // Structural / runtime / capability cues in text & node state
  if (
    shot?.data.status === 'failed' ||
    !!shot?.data.errorCode ||
    /\b(?:provider\s+(?:error|offline|timeout|failed)|executor\s+(?:error|failed)|http\s+[45]\d\d|cdp\s+(?:timeout|failed)|corrupt\s+mp4|upload\s+failed)\b/i.test(
      text,
    )
  ) {
    push('PROVIDER_OR_EXECUTOR_ERROR');
  }

  if (
    /\b(?:missing\s+(?:port|edge|socket|connection|reference\s+wire)|disconnected\s+(?:port|input|reference)|shared\s+prompt|incompatible\s+socket|port\s+mismatch|wiring\s+error)\b/i.test(
      text,
    )
  ) {
    push('PORT_OR_CONNECTION_ERROR');
  }

  if (
    /\b(?:model\s+(?:capability|limitation|cannot\s+reliably|ceiling)|beyond\s+current\s+video\s+model|fine\s+finger\s+typography\s+limit|persistent\s+physics\s+limitation|capability\s+limit)\b/i.test(
      text,
    ) ||
    ((context?.priorAttemptsOnNode ?? 0) >= 2 && /\b(?:occlusion|physics\s+melt|distorted\s+anatomy|exact\s+repetition\s+count)\b/i.test(text))
  ) {
    push('MODEL_CAPABILITY_LIMITATION');
  }

  if (
    /\b(?:wrong\s+model|invalid\s+(?:model|aspect\s+ratio|resolution|duration\s+setting)|switch\s+(?:to\s+)?(?:omni|veo|interpolation|reference\s+mode)|aspect\s+ratio\s+mismatch|config\s+mismatch)\b/i.test(
      text,
    )
  ) {
    push('MODEL_OR_CONFIG_MISMATCH');
  }

  if (
    continuitySource &&
    (/\b(?:inherited|from\s+previous\s+(?:shot|clip)|videoLastFrame|poisoned\s+continuity|upstream\s+end\s+(?:frame|state)|already\s+(?:broken|wrong|outside|corrupted)\s+at\s+(?:start|0s|opening))\b/i.test(
      text,
    ) ||
      /\b(?:opening\s+frame|first\s+frame|start\s+frame|at\s+0(?:\.0)?s)\b/i.test(text))
  ) {
    push('CONTINUITY_CHAIN_POISONED');
  }

  if (
    finding.category === 'artifact' ||
    /\b(?:watermark|corner\s+(?:logo|badge|sparkle|overlay)|subtitle\s+overlay|burned[-\s]in\s+(?:text|caption|logo)|postprocess\s+cleanup)\b/i.test(
      text,
    )
  ) {
    push('POSTPROCESS_OR_OVERLAY_ARTIFACT');
  }

  if (
    /\b(?:opening\s+frame|start(?:ing)?\s+(?:frame|keyframe|state|layout)|initial\s+(?:placement|position|containment|frame)|keyframe|outside\s+(?:the\s+)?(?:clear\s+)?(?:glass\s+)?(?:mixing\s+)?(?:bowl|box|vessel|container)|on\s+(?:the\s+)?(?:wooden\s+)?(?:cutting\s+)?board\s+instead)\b/i.test(
      text,
    ) &&
    !causes.includes('CONTINUITY_CHAIN_POISONED')
  ) {
    push('START_KEYFRAME_PLACEMENT_ERROR');
  }

  if (
    /\b(?:duration\s+(?:too\s+short|insufficient)|increase\s+duration|extend\s+clip\s+length|cut\s+off\s+before\s+(?:completing|finishing)|needs?\s+(?:8|10|12|15)\s*s(?:ec)?)\b/i.test(
      text,
    )
  ) {
    push('DURATION_INSUFFICIENT');
  }

  if (
    /\b(?:action\s+overload|too\s+many\s+(?:actions|steps|operations|beats|repetitions)|rushed\s+multi[-\s]step|split\s+(?:into\s+two\s+shots|shot)|skipped\s+cycles?|compound\s+actions?)\b/i.test(
      text,
    )
  ) {
    push('ACTION_OVERLOAD_TRUNCATION');
  }

  if (
    /\b(?:contradict(?:ion|ory)|ambiguous\s+prompt|conflicting\s+(?:instructions|camera)|then\s+hard\s+cut\s+to|future[-\s]scene\s+leak|simultaneous\s+static\s+and\s+(?:pan|push|zoom))\b/i.test(
      `${text} ${context?.originalPrompt ?? ''}`,
    ) &&
    /\b(?:cut|jump|conflict|contradict|ambig|camera|premature)\b/i.test(text)
  ) {
    push('PROMPT_AMBIGUITY_OR_CONFLICT');
  }

  if (
    finding.category === 'wardrobe' ||
    /\b(?:wardrobe|outfit|apron|coat|jacket|shirt|trousers|dress|uniform|prop\s+color|vessel\s+material|opaque\s+instead\s+of\s+clear|blue\s+instead\s+of\s+green|color\s+drift)\b/i.test(
      text,
    )
  ) {
    push('WARDROBE_PROP_COLOR_DRIFT');
  }

  if (
    finding.category === 'identity' ||
    /\b(?:character\s+identity|different\s+(?:person|face|actor|cat|breed)|likeness\s+drift|face\s+mismatch)\b/i.test(
      text,
    )
  ) {
    push('CHARACTER_IDENTITY_DRIFT');
  }

  if (
    finding.category === 'style' ||
    finding.category === 'location' ||
    /\b(?:story\s+dna|medium\s+drift|3d\s+anime\s+to\s+photoreal|photoreal\s+instead\s+of\s+3d|narrative\s+tone\s+drift|world\s+setting\s+drift)\b/i.test(
      text,
    )
  ) {
    push('STORY_DNA_DRIFT');
  }

  if (
    /\b(?:user\s+intent|human\s+hand|offscreen\s+helper|wrong\s+(?:dish|core\s+subject|requested\s+object)|replaces\s+the\s+required|violates\s+requested)\b/i.test(
      text,
    )
  ) {
    push('USER_INTENT_MISMATCH');
  }

  // Fallback category mapping if no specific pattern matched yet
  if (causes.length === 0) {
    switch (finding.category) {
      case 'composition':
        push(shot?.data.kind === 'i2v' || shot?.data.kind === 't2i' ? 'START_KEYFRAME_PLACEMENT_ERROR' : 'PROMPT_AMBIGUITY_OR_CONFLICT');
        break;
      case 'motion':
        push(atDurationCeiling ? 'ACTION_OVERLOAD_TRUNCATION' : 'DURATION_INSUFFICIENT');
        break;
      case 'action':
        push('USER_INTENT_MISMATCH');
        break;
      default:
        push('PROMPT_AMBIGUITY_OR_CONFLICT');
        break;
    }
  }

  return causes;
}

export function diagnoseFailureCauses(
  findings: readonly DiagnosableFinding[],
  context?: {
    shot?: FlowNode;
    nodes?: FlowNode[];
    edges?: FlowEdge[];
    bible?: FilmBible;
    originalPrompt?: string;
    priorAttemptsOnNode?: number;
  },
): FailureCauseCode[] {
  const all: FailureCauseCode[] = [];
  for (const finding of findings) {
    for (const cause of classifyFindingCauses(finding, context)) {
      if (!all.includes(cause)) all.push(cause);
    }
  }
  return all;
}

function recommendNextDuration(shot: FlowNode, cause: FailureCauseCode): {
  nextDuration?: string;
  currentSeconds?: number;
  maxSeconds?: number;
} {
  const currentSeconds = parseSeconds(shot.data.config.duration);
  const options = durationOptions(shot.data.kind, shot.data.config);
  const parsed = options
    .map((label) => ({ label, seconds: parseSeconds(label) }))
    .filter((item): item is { label: string; seconds: number } => typeof item.seconds === 'number')
    .sort((a, b) => a.seconds - b.seconds);

  if (!parsed.length) return { currentSeconds };
  const maxSeconds = parsed[parsed.length - 1].seconds;
  if (currentSeconds === undefined) return { nextDuration: parsed[parsed.length - 1].label, maxSeconds };
  if (currentSeconds >= maxSeconds) return { currentSeconds, maxSeconds };

  // Prefer meaningful physical headroom bumps (e.g. 4s -> 8s on Veo, 6s -> 10s on Omni).
  const targetMin = cause === 'ACTION_OVERLOAD_TRUNCATION' || currentSeconds <= 4
    ? Math.max(currentSeconds + 4, 8)
    : currentSeconds + 4;
  const preferred = parsed.find((item) => item.seconds >= targetMin) ?? parsed.find((item) => item.seconds > currentSeconds);
  return {
    nextDuration: preferred?.label,
    currentSeconds,
    maxSeconds,
  };
}

/**
 * Diagnoses QC findings into the 14 canonical FailureCauseCodes and selects the
 * highest-leverage non-negative-prompt RepairStrategyKind, including Upstream Keyframe
 * Redirect, Continuity Chain Quarantine, Duration/Shot-Split Escalation, and Model Limitation stops.
 */
export function selectSelectiveRepairStrategy(input: {
  projectId: string;
  nodeId: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  bible?: FilmBible;
  review?: VisionReview;
  findings?: readonly DiagnosableFinding[];
  priorAttemptsOnNode?: number;
}): RepairStrategySelection {
  const { nodeId, nodes, edges, bible, review, priorAttemptsOnNode } = input;
  const shot = nodes.find((n) => n.id === nodeId);
  const directPromptTarget = shot ? resolveUnsharedPromptTarget(shot, nodes, edges) : undefined;
  const originalPrompt = directPromptTarget?.node.data.config.prompt ?? shot?.data.config.prompt ?? '';

  const baseFindings: DiagnosableFinding[] = [
    ...(input.findings ?? review?.findings ?? []),
    ...extractTemporalFindings(review),
  ];

  // Also detect structural node/wiring issues even when findings list is synthetic/minimal
  const structuralCauses: FailureCauseCode[] = [];
  if (shot) {
    if (shot.data.status === 'failed' || shot.data.errorCode) {
      structuralCauses.push('PROVIDER_OR_EXECUTOR_ERROR');
    }
    const promptIncoming = edges.filter((e) => e.target === shot.id && e.targetHandle === 'prompt');
    if (promptIncoming.length > 1) {
      structuralCauses.push('PORT_OR_CONNECTION_ERROR');
    } else if (promptIncoming.length === 1) {
      const src = promptIncoming[0];
      const shared = edges.filter((e) => e.source === src.source && e.sourceHandle === src.sourceHandle);
      const upstreamKeyframe = resolveUpstreamKeyframeTarget(shot, nodes, edges);
      const allowedSet = new Set<string>([
        shot.id,
        ...(upstreamKeyframe ? [upstreamKeyframe.keyframeNode.id, ...upstreamKeyframe.intermediateNodeIds] : []),
      ]);
      if (shared.some((e) => !allowedSet.has(e.target))) {
        structuralCauses.push('PORT_OR_CONNECTION_ERROR');
      }
    }
  }

  const findingDiagnoses: FindingDiagnosis[] = baseFindings.map((finding) => {
    const causes = classifyFindingCauses(finding, {
      shot,
      nodes,
      edges,
      bible,
      originalPrompt,
      priorAttemptsOnNode,
    });
    const primaryCause = causes[0];
    return {
      finding,
      causes,
      primaryCause,
      affirmativeClause: rewriteFindingAffirmatively(finding, {
        cause: primaryCause,
        originalPrompt,
        bible,
      }),
    };
  });

  const failureCauses: FailureCauseCode[] = [...structuralCauses];
  for (const fd of findingDiagnoses) {
    for (const c of fd.causes) {
      if (!failureCauses.includes(c)) failureCauses.push(c);
    }
  }
  if (!failureCauses.length) {
    failureCauses.push('PROMPT_AMBIGUITY_OR_CONFLICT');
  }

  const primaryCause = failureCauses[0];
  const affirmativeClauses = [...new Set(findingDiagnoses.map((d) => d.affirmativeClause).filter(Boolean))];
  const secondaryStrategies: RepairStrategyKind[] = [];
  const addSecondary = (s: RepairStrategyKind, primary: RepairStrategyKind) => {
    if (s !== primary && !secondaryStrategies.includes(s)) secondaryStrategies.push(s);
  };

  if (!shot) {
    return {
      nodeId,
      targetNodeId: nodeId,
      repairScope: 'none',
      failureCauses,
      primaryCause,
      primaryStrategy: 'escalate_human_review',
      secondaryStrategies: [],
      findingDiagnoses,
      affirmativeClauses,
      requiresPaidRender: false,
      haltsRetries: true,
      rationale: 'Target node not found in workflow snapshot.',
    };
  }

  // Priority 1: Persistent Model Capability Limitation -> record & stop immediately (0 wasted credits)
  if (failureCauses.includes('MODEL_CAPABILITY_LIMITATION')) {
    return {
      nodeId,
      targetNodeId: shot.id,
      repairScope: 'none',
      failureCauses,
      primaryCause: 'MODEL_CAPABILITY_LIMITATION',
      primaryStrategy: 'record_model_limitation_and_stop',
      secondaryStrategies: ['reduce_actions_or_split_shot', 'escalate_human_review'],
      findingDiagnoses,
      affirmativeClauses,
      modelLimitation: {
        nodeId: shot.id,
        model: shot.data.config.model ?? 'unknown',
        kind: shot.data.kind,
        cause: 'MODEL_CAPABILITY_LIMITATION',
        summary:
          findingDiagnoses.find((d) => d.causes.includes('MODEL_CAPABILITY_LIMITATION'))?.finding.observation ??
          'Persistent model capability ceiling reached; halted paid retries.',
      },
      requiresPaidRender: false,
      haltsRetries: true,
      rationale: 'Model capability ceiling detected; recording limitation and halting retries instead of burning credits.',
    };
  }

  // Priority 2: Provider or Executor Error -> operational review / recovery without mutating creative prompts
  if (failureCauses.includes('PROVIDER_OR_EXECUTOR_ERROR')) {
    return {
      nodeId,
      targetNodeId: shot.id,
      repairScope: 'none',
      failureCauses,
      primaryCause: 'PROVIDER_OR_EXECUTOR_ERROR',
      primaryStrategy: 'escalate_human_review',
      secondaryStrategies: [],
      findingDiagnoses,
      affirmativeClauses,
      requiresPaidRender: false,
      haltsRetries: false,
      rationale: 'Provider or executor error requires runtime/session check rather than creative prompt mutation.',
    };
  }

  // Priority 3: Zero-credit local postprocess / watermark / overlay cleanup
  if (
    failureCauses.length === 1 &&
    failureCauses[0] === 'POSTPROCESS_OR_OVERLAY_ARTIFACT'
  ) {
    return {
      nodeId,
      targetNodeId: shot.id,
      repairScope: 'local_postprocess',
      failureCauses,
      primaryCause: 'POSTPROCESS_OR_OVERLAY_ARTIFACT',
      primaryStrategy: 'zero_credit_postprocess',
      secondaryStrategies: ['escalate_human_review'],
      findingDiagnoses,
      affirmativeClauses,
      requiresPaidRender: false,
      haltsRetries: false,
      rationale: 'Corner overlay/watermark/text artifact should be routed to 0-credit local postprocess rather than paid rerender.',
    };
  }

  // Priority 4: Port or Connection Error
  if (failureCauses.includes('PORT_OR_CONNECTION_ERROR')) {
    return {
      nodeId,
      targetNodeId: shot.id,
      repairScope: 'graph_structure',
      failureCauses,
      primaryCause: 'PORT_OR_CONNECTION_ERROR',
      primaryStrategy: 'fix_graph_wiring',
      secondaryStrategies: ['escalate_human_review'],
      findingDiagnoses,
      affirmativeClauses,
      requiresPaidRender: false,
      haltsRetries: false,
      rationale: 'Graph wiring or shared-prompt socket conflict must be fixed structurally before generation.',
    };
  }

  // Priority 5: Continuity Chain Quarantine (`videoLastFrame -> i2v` or `extend` poisoned by upstream end state)
  const continuitySource = resolveContinuityChainSource(shot, nodes, edges);
  if (failureCauses.includes('CONTINUITY_CHAIN_POISONED') && continuitySource) {
    if (continuitySource.upstreamPromptTarget) {
      const upstreamPromptNode = continuitySource.upstreamPromptTarget.node;
      return {
        nodeId,
        targetNodeId: upstreamPromptNode.id,
        targetPromptSource: continuitySource.upstreamPromptTarget.source,
        repairScope: 'upstream_continuity_source',
        failureCauses,
        primaryCause: 'CONTINUITY_CHAIN_POISONED',
        primaryStrategy: 'change_transition_boundary',
        secondaryStrategies: ['affirmative_state_rewrite', 'add_or_lock_end_frame'],
        findingDiagnoses,
        affirmativeClauses,
        upstreamSourceShotId: continuitySource.upstreamShotNode.id,
        continuityQuarantine: {
          poisonedShotId: shot.id,
          upstreamSourceShotId: continuitySource.upstreamShotNode.id,
          viaLastFrameNodeId: continuitySource.viaLastFrameNode?.id,
          quarantineAction: 'redirect_to_upstream_shot',
          recommendedTransitionBoundary: 'anchored_keyframe_i2v',
          reason: `Downstream shot ${shot.id} inherited corrupted end state from ${continuitySource.upstreamShotNode.id}; redirecting repair upstream or breaking continuous chain to anchored keyframe_i2v.`,
        },
        requiresPaidRender: true,
        haltsRetries: false,
        rationale: `Quarantined poisoned continuous chain: targeting upstream shot ${continuitySource.upstreamShotNode.id} instead of re-rendering victim shot ${shot.id} in a loop.`,
      };
    }

    return {
      nodeId,
      targetNodeId: shot.id,
      repairScope: 'graph_structure',
      failureCauses,
      primaryCause: 'CONTINUITY_CHAIN_POISONED',
      primaryStrategy: 'change_transition_boundary',
      secondaryStrategies: ['switch_model_or_strategy', 'escalate_human_review'],
      findingDiagnoses,
      affirmativeClauses,
      upstreamSourceShotId: continuitySource.upstreamShotNode.id,
      continuityQuarantine: {
        poisonedShotId: shot.id,
        upstreamSourceShotId: continuitySource.upstreamShotNode.id,
        viaLastFrameNodeId: continuitySource.viaLastFrameNode?.id,
        quarantineAction: 'switch_to_anchored_keyframe_i2v',
        recommendedTransitionBoundary: 'anchored_keyframe_i2v',
        reason: `Upstream shot ${continuitySource.upstreamShotNode.id} cannot be prompt-edited safely; switch ${shot.id} from continuous videoLastFrame to anchored keyframe_i2v.`,
      },
      requiresPaidRender: false,
      haltsRetries: false,
      rationale: `Quarantined poisoned continuous chain: recommend switching ${shot.id} from continuous videoLastFrame to anchored keyframe_i2v.`,
    };
  }

  // Priority 6: Upstream Keyframe Redirect on `i2v` / `interpolation` fed by unshared `t2i`
  const upstreamKeyframe = resolveUpstreamKeyframeTarget(shot, nodes, edges);
  if (
    upstreamKeyframe &&
    failureCauses.some((c) =>
      c === 'START_KEYFRAME_PLACEMENT_ERROR' ||
      c === 'WARDROBE_PROP_COLOR_DRIFT' ||
      c === 'STORY_DNA_DRIFT' ||
      c === 'CHARACTER_IDENTITY_DRIFT',
    )
  ) {
    const keyframeOriginalPrompt = upstreamKeyframe.promptTargetNode.data.config.prompt ?? '';
    const keyframeClauses = findingDiagnoses.map((d) =>
      rewriteFindingAffirmatively(d.finding, {
        cause: d.primaryCause,
        originalPrompt: keyframeOriginalPrompt || originalPrompt,
        bible,
      }),
    );
    return {
      nodeId,
      targetNodeId: upstreamKeyframe.promptTargetNode.id,
      targetPromptSource: upstreamKeyframe.promptSource,
      repairScope: 'upstream_keyframe',
      failureCauses,
      primaryCause:
        failureCauses.find((c) =>
          ['START_KEYFRAME_PLACEMENT_ERROR', 'WARDROBE_PROP_COLOR_DRIFT', 'STORY_DNA_DRIFT', 'CHARACTER_IDENTITY_DRIFT'].includes(c),
        ) ?? primaryCause,
      primaryStrategy: 'upstream_keyframe_redirect',
      secondaryStrategies: ['affirmative_state_rewrite'],
      findingDiagnoses,
      affirmativeClauses: [...new Set(keyframeClauses.filter(Boolean))],
      upstreamKeyframeNodeId: upstreamKeyframe.keyframeNode.id,
      requiresPaidRender: true,
      haltsRetries: false,
      rationale: `Defect originates in upstream Start Keyframe ${upstreamKeyframe.keyframeNode.id}; redirecting affirmative rewrite to ${upstreamKeyframe.promptTargetNode.id} so Stage-1 keyframe is fixed before Stage-2 video.`,
    };
  }

  // Priority 7: Model or Config Mismatch
  if (failureCauses.includes('MODEL_OR_CONFIG_MISMATCH')) {
    return {
      nodeId,
      targetNodeId: directPromptTarget?.node.id ?? shot.id,
      targetPromptSource: directPromptTarget?.source,
      repairScope: 'node_config',
      failureCauses,
      primaryCause: 'MODEL_OR_CONFIG_MISMATCH',
      primaryStrategy: 'switch_model_or_strategy',
      secondaryStrategies: ['affirmative_state_rewrite'],
      findingDiagnoses,
      affirmativeClauses,
      requiresPaidRender: true,
      haltsRetries: false,
      rationale: 'Model, generation strategy, or node configuration does not match shot requirements.',
    };
  }

  // Priority 8: End-frame landing / interpolation lock when explicitly indicated
  const combinedText = baseFindings.map((f) => `${f.observation} ${f.suggestion}`).join(' ');
  if (
    /\b(?:lock\s+end\s+frame|add\s+end\s+(?:frame|image)|start[-\s]end\s+interpolation|endImage\s+anchor)\b/i.test(combinedText)
  ) {
    return {
      nodeId,
      targetNodeId: directPromptTarget?.node.id ?? shot.id,
      targetPromptSource: directPromptTarget?.source,
      repairScope: 'graph_structure',
      failureCauses,
      primaryCause,
      primaryStrategy: 'add_or_lock_end_frame',
      secondaryStrategies: ['affirmative_state_rewrite'],
      findingDiagnoses,
      affirmativeClauses,
      requiresPaidRender: true,
      haltsRetries: false,
      rationale: 'End-state landing drift requires locking an explicit end-frame anchor (interpolation).',
    };
  }

  // Priority 9: Duration Insufficient / Action Overload Truncation
  if (failureCauses.includes('DURATION_INSUFFICIENT') || failureCauses.includes('ACTION_OVERLOAD_TRUNCATION')) {
    const timingCause = failureCauses.includes('ACTION_OVERLOAD_TRUNCATION')
      ? 'ACTION_OVERLOAD_TRUNCATION'
      : 'DURATION_INSUFFICIENT';
    const dur = recommendNextDuration(shot, timingCause);
    const explicitSplitCue = /\b(?:split\s+(?:into\s+)?(?:two|2|\d+)\s+shots|split\s+shot|decompose\s+into\s+separate\s+shots|compound\s+multi[-\s]step)\b/i.test(
      combinedText,
    );

    if (dur.nextDuration && !explicitSplitCue) {
      addSecondary('reduce_actions_or_split_shot', 'increase_duration_within_capability');
      addSecondary('affirmative_state_rewrite', 'increase_duration_within_capability');
      return {
        nodeId,
        targetNodeId: directPromptTarget?.node.id ?? shot.id,
        targetPromptSource: directPromptTarget?.source,
        repairScope: directPromptTarget ? 'shot_prompt' : 'node_config',
        failureCauses,
        primaryCause: timingCause,
        primaryStrategy: 'increase_duration_within_capability',
        secondaryStrategies,
        findingDiagnoses,
        affirmativeClauses,
        recommendedDuration: dur.nextDuration,
        recommendedConfigPatch: { duration: dur.nextDuration },
        requiresPaidRender: true,
        haltsRetries: false,
        rationale: `Clip duration (${dur.currentSeconds ?? '?'}s) is shorter than physical action cycle; bumping within model capability to ${dur.nextDuration}.`,
      };
    }

    addSecondary('affirmative_state_rewrite', 'reduce_actions_or_split_shot');
    if ((shot.data.config.model ?? '').toLowerCase().includes('veo')) {
      addSecondary('switch_model_or_strategy', 'reduce_actions_or_split_shot');
    }
    return {
      nodeId,
      targetNodeId: directPromptTarget?.node.id ?? shot.id,
      targetPromptSource: directPromptTarget?.source,
      repairScope: directPromptTarget ? 'shot_prompt' : 'graph_structure',
      failureCauses,
      primaryCause: timingCause,
      primaryStrategy: 'reduce_actions_or_split_shot',
      secondaryStrategies,
      findingDiagnoses,
      affirmativeClauses,
      recommendedSplit: {
        shouldSplitShot: true,
        currentDurationSeconds: dur.currentSeconds,
        maxModelDurationSeconds: dur.maxSeconds,
        suggestedSubShots: 2,
        reason:
          dur.currentSeconds !== undefined && dur.maxSeconds !== undefined && dur.currentSeconds >= dur.maxSeconds
            ? `Shot is already at ${shot.data.config.model ?? 'model'} ceiling (${dur.maxSeconds}s); split atomic actions across 2 sequential shots.`
            : 'Compound action overload exceeds single-shot physical budget; simplify to one atomic action or split into 2 shots.',
      },
      requiresPaidRender: true,
      haltsRetries: false,
      rationale: 'Action budget exceeds single-clip ceiling; simplify beat density or split shot into 2 atomic shots.',
    };
  }

  // Priority 10: Unanchored Character Identity Drift on T2V -> recommend switching to reference/i2v or human review
  if (failureCauses.includes('CHARACTER_IDENTITY_DRIFT')) {
    const hasConnectedRef = edges.some(
      (e) => e.target === shot.id && ['references', 'image', 'startImage'].includes(e.targetHandle ?? ''),
    );
    const hasCanonBibleRef = Boolean(bible?.characters?.some((c) => Boolean(c.referenceMediaId)));
    if (!hasConnectedRef) {
      return {
        nodeId,
        targetNodeId: shot.id,
        repairScope: hasCanonBibleRef ? 'graph_structure' : 'none',
        failureCauses,
        primaryCause: 'CHARACTER_IDENTITY_DRIFT',
        primaryStrategy: hasCanonBibleRef ? 'switch_model_or_strategy' : 'escalate_human_review',
        secondaryStrategies: ['escalate_human_review'],
        findingDiagnoses,
        affirmativeClauses,
        requiresPaidRender: hasCanonBibleRef,
        haltsRetries: !hasCanonBibleRef,
        rationale: hasCanonBibleRef
          ? 'Film Bible has a canon character reference image that is not wired to this T2V shot; switch to reference/i2v with canon anchor.'
          : 'Character identity drift cannot be verified or repaired blindly without an anchored reference image.',
      };
    }
  }

  // Priority 11: Affirmative State / Occupancy Prompt Rewrite
  if (!directPromptTarget) {
    return {
      nodeId,
      targetNodeId: shot.id,
      repairScope: 'none',
      failureCauses,
      primaryCause,
      primaryStrategy: 'escalate_human_review',
      secondaryStrategies: ['fix_graph_wiring'],
      findingDiagnoses,
      affirmativeClauses,
      requiresPaidRender: false,
      haltsRetries: false,
      rationale: 'No unshared editable prompt target exists for this shot.',
    };
  }

  return {
    nodeId,
    targetNodeId: directPromptTarget.node.id,
    targetPromptSource: directPromptTarget.source,
    repairScope: 'shot_prompt',
    failureCauses,
    primaryCause,
    primaryStrategy: 'affirmative_state_rewrite',
    secondaryStrategies,
    findingDiagnoses,
    affirmativeClauses,
    requiresPaidRender: true,
    haltsRetries: false,
    rationale: 'Applying surgical affirmative state and physical occupancy rewrite without negative-prompt suffix stacking.',
  };
}
