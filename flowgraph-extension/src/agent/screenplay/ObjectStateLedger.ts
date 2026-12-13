export type ObjectVisibility = 'visible' | 'occluded' | 'offscreen';
export type ObjectQuantity = number | 'unverified';

export interface ReservedPortionSpec {
  quantity: ObjectQuantity;
  unit?: string;
  location: string;
  container?: string;
  processingState: string;
  reason?: string;
}

export interface ObjectLedgerEntry {
  id: string;
  label: string;
  identity: string;
  location: string;
  container?: string;
  quantity?: ObjectQuantity;
  unit?: string;
  shape?: string;
  material?: string;
  color?: string;
  processingState: string;
  ownership?: string;
  visibility?: ObjectVisibility;
  orientation?: string;
  relationships?: string[];
  reservedPortion?: string | ReservedPortionSpec;
  allowedTransformations?: string[];
  monotonic?: boolean;
}

export interface ObjectTransition {
  shotId?: string;
  objectId: string;
  fromState: string;
  toState: string;
  sourceContainer?: string;
  destinationContainer?: string;
  toLocation?: string;
  toVisibility?: ObjectVisibility;
  sourceQuantityDelta?: number;
  destinationQuantityDelta?: number;
  pieceCountDelta?: number;
  transformationReason?: string;
  visuallyVerifiable?: boolean;
  observedSourceRemaining?: number;
  observedDestinationQuantity?: number;
  coexistingWholeObserved?: boolean;
  usesReservedPortion?: boolean;
}

export interface ShotObjectSnapshotAssertion {
  objectId: string;
  location?: string;
  container?: string;
  quantity?: ObjectQuantity;
  processingState?: string;
  coexistingStatesObserved?: string[];
}

export interface ShotObjectStep {
  shotId: string;
  transitions: ObjectTransition[];
  observedAfterShot?: ShotObjectSnapshotAssertion[];
}

export interface ObjectStateLedger {
  initialObjects: ObjectLedgerEntry[];
  transitions?: ObjectTransition[];
  shots?: ShotObjectStep[];
}

export type ConservationIssueCode =
  | 'UNKNOWN_LEDGER_OBJECT'
  | 'DUPLICATE_LEDGER_OBJECT'
  | 'OBJECT_PRECONDITION_STATE_MISMATCH'
  | 'SEASONING_STILL_IN_SOURCE_CUP'
  | 'UNOBSERVED_DESTINATION_GAIN'
  | 'NEGATIVE_SOURCE_QUANTITY'
  | 'SPONTANEOUS_OBJECT_DUPLICATION'
  | 'PIECE_COUNT_CUT_MISMATCH'
  | 'UNJUSTIFIED_WHOLE_AND_PROCESSED_COEXISTENCE'
  | 'MONOTONIC_STATE_REGRESSION'
  | 'DISALLOWED_OBJECT_TRANSFORMATION'
  | 'UNVERIFIED_COUNT_MARKED'
  | 'FABRICATED_EXACT_COUNT_BLOCKED';

export interface LedgerConservationIssue {
  code: ConservationIssueCode;
  severity: 'error' | 'warning';
  objectId: string;
  shotId?: string;
  detail: string;
}

export interface ShotLedgerSnapshots {
  shotId: string;
  beforeShot: ObjectLedgerEntry[];
  afterShot: ObjectLedgerEntry[];
  vacatedContainers: string[];
}

export interface ObjectConservationReport {
  valid: boolean;
  status: 'PASS' | 'BLOCKED' | 'REVIEW_REQUIRED';
  issues: LedgerConservationIssue[];
  shots: ShotLedgerSnapshots[];
  snapshotsByShot: Record<string, ShotLedgerSnapshots>;
  finalObjects: ObjectLedgerEntry[];
  vacatedContainers: string[];
}

const ENTRY_ALLOWED_KEYS = [
  'id',
  'label',
  'identity',
  'location',
  'container',
  'quantity',
  'unit',
  'shape',
  'material',
  'color',
  'processingState',
  'ownership',
  'visibility',
  'orientation',
  'relationships',
  'reservedPortion',
  'allowedTransformations',
  'monotonic',
] as const;

const TRANSITION_ALLOWED_KEYS = [
  'shotId',
  'objectId',
  'fromState',
  'toState',
  'sourceContainer',
  'destinationContainer',
  'toLocation',
  'toVisibility',
  'sourceQuantityDelta',
  'destinationQuantityDelta',
  'pieceCountDelta',
  'transformationReason',
  'visuallyVerifiable',
  'observedSourceRemaining',
  'observedDestinationQuantity',
  'coexistingWholeObserved',
  'usesReservedPortion',
] as const;

const SNAPSHOT_ASSERTION_KEYS = [
  'objectId',
  'location',
  'container',
  'quantity',
  'processingState',
  'coexistingStatesObserved',
] as const;

const LEDGER_ALLOWED_KEYS = ['initialObjects', 'transitions', 'shots'] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isText(v: unknown, max = 300): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
}

function isAbsent(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === 'string' && v.trim().length === 0);
}

function isOptText(v: unknown, max = 300): boolean {
  return isAbsent(v) || isText(v, max);
}

function isQuantity(v: unknown): v is ObjectQuantity {
  return v === 'unverified' || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100_000);
}

function isReservedPortion(v: unknown): boolean {
  if (isAbsent(v)) return true;
  if (isText(v, 300)) return true;
  if (!isRecord(v)) return false;
  const allowed = ['quantity', 'unit', 'location', 'container', 'processingState', 'reason'];
  if (!Object.keys(v).every((k) => allowed.includes(k))) return false;
  return (
    isQuantity(v.quantity) &&
    isOptText(v.unit, 80) &&
    isText(v.location, 200) &&
    isOptText(v.container, 200) &&
    isText(v.processingState, 200) &&
    isOptText(v.reason, 300)
  );
}

export function isObjectLedgerEntry(v: unknown): v is ObjectLedgerEntry {
  if (!isRecord(v)) return false;
  if (!Object.keys(v).every((k) => (ENTRY_ALLOWED_KEYS as readonly string[]).includes(k))) return false;
  if (!isText(v.id, 100) || !isText(v.label, 200) || !isText(v.identity, 300) || !isText(v.location, 240)) {
    return false;
  }
  if (!isOptText(v.container, 200)) return false;
  if (v.quantity !== undefined && v.quantity !== null && !isQuantity(v.quantity)) return false;
  for (const field of ['unit', 'shape', 'material', 'color', 'ownership', 'orientation'] as const) {
    if (!isOptText(v[field], 160)) return false;
  }
  if (!isText(v.processingState, 240)) return false;
  if (!isAbsent(v.visibility) && !['visible', 'occluded', 'offscreen'].includes(String(v.visibility))) {
    return false;
  }
  if (
    v.relationships !== undefined && v.relationships !== null &&
    (!Array.isArray(v.relationships) || v.relationships.length > 24 || !v.relationships.every((r) => isText(r, 240)))
  ) {
    return false;
  }
  if (!isReservedPortion(v.reservedPortion)) return false;
  if (
    v.allowedTransformations !== undefined && v.allowedTransformations !== null &&
    (!Array.isArray(v.allowedTransformations) ||
      v.allowedTransformations.length > 32 ||
      !v.allowedTransformations.every((t) => isText(t, 200)))
  ) {
    return false;
  }
  if (v.monotonic !== undefined && v.monotonic !== null && typeof v.monotonic !== 'boolean') return false;
  return true;
}

export function describeObjectLedgerEntryIssues(v: unknown): string {
  if (!isRecord(v)) return 'expected object {id, label, identity, location, processingState}';
  const issues: string[] = [];
  const unknownKeys = Object.keys(v).filter((k) => !(ENTRY_ALLOWED_KEYS as readonly string[]).includes(k));
  if (unknownKeys.length) issues.push(`unknown key(s): [${unknownKeys.join(', ')}] (allowed: ${ENTRY_ALLOWED_KEYS.join(', ')})`);
  const missingReq = (['id', 'label', 'identity', 'location', 'processingState'] as const).filter((k) => !isText(v[k], k === 'id' ? 100 : k === 'label' ? 200 : k === 'identity' ? 300 : 240));
  if (missingReq.length) issues.push(`required non-empty string(s) missing/invalid: [${missingReq.join(', ')}]`);
  if (!isOptText(v.container, 200)) issues.push('container must be string <=200');
  if (v.quantity !== undefined && v.quantity !== null && !isQuantity(v.quantity)) issues.push(`quantity must be finite number 0..100000 or "unverified" (got ${JSON.stringify(v.quantity)})`);
  for (const field of ['unit', 'shape', 'material', 'color', 'ownership', 'orientation'] as const) {
    if (!isOptText(v[field], 160)) issues.push(`${field} must be string <=160`);
  }
  if (!isAbsent(v.visibility) && !['visible', 'occluded', 'offscreen'].includes(String(v.visibility))) issues.push(`visibility must be visible|occluded|offscreen (got ${JSON.stringify(v.visibility)})`);
  if (v.relationships !== undefined && v.relationships !== null && (!Array.isArray(v.relationships) || v.relationships.length > 24 || !v.relationships.every((r) => isText(r, 240)))) issues.push('relationships must be string[] (<=24)');
  if (!isReservedPortion(v.reservedPortion)) issues.push('reservedPortion invalid');
  if (v.allowedTransformations !== undefined && v.allowedTransformations !== null && (!Array.isArray(v.allowedTransformations) || v.allowedTransformations.length > 32 || !v.allowedTransformations.every((t) => isText(t, 200)))) issues.push('allowedTransformations must be string[] (<=32)');
  if (v.monotonic !== undefined && v.monotonic !== null && typeof v.monotonic !== 'boolean') issues.push('monotonic must be boolean');
  return issues.join('; ') || 'invalid ObjectLedgerEntry';
}

export function describeObjectTransitionIssues(v: unknown): string {
  if (!isRecord(v)) return 'expected object {objectId, fromState, toState, shotId?}';
  const issues: string[] = [];
  const unknownKeys = Object.keys(v).filter((k) => !(TRANSITION_ALLOWED_KEYS as readonly string[]).includes(k));
  if (unknownKeys.length) issues.push(`unknown key(s): [${unknownKeys.join(', ')}] (allowed: ${TRANSITION_ALLOWED_KEYS.join(', ')})`);
  const missingReq = (['objectId', 'fromState', 'toState'] as const).filter((k) => !isText(v[k], k === 'objectId' ? 100 : 240));
  if (missingReq.length) issues.push(`required non-empty string(s) missing/invalid: [${missingReq.join(', ')}]`);
  if (!isOptText(v.shotId, 80)) issues.push('shotId must be string <=80');
  if (!isOptText(v.sourceContainer, 200) || !isOptText(v.destinationContainer, 200)) issues.push('sourceContainer/destinationContainer must be string <=200');
  if (!isOptText(v.toLocation, 240)) issues.push('toLocation must be string <=240');
  if (!isAbsent(v.toVisibility) && !['visible', 'occluded', 'offscreen'].includes(String(v.toVisibility))) issues.push('toVisibility must be visible|occluded|offscreen');
  return issues.join('; ') || 'invalid ObjectTransition';
}

export function isObjectTransition(v: unknown): v is ObjectTransition {
  if (!isRecord(v)) return false;
  if (!Object.keys(v).every((k) => (TRANSITION_ALLOWED_KEYS as readonly string[]).includes(k))) return false;
  if (!isOptText(v.shotId, 80) || !isText(v.objectId, 100)) return false;
  if (!isText(v.fromState, 240) || !isText(v.toState, 240)) return false;
  if (!isOptText(v.sourceContainer, 200) || !isOptText(v.destinationContainer, 200)) return false;
  if (!isOptText(v.toLocation, 240)) return false;
  if (!isAbsent(v.toVisibility) && !['visible', 'occluded', 'offscreen'].includes(String(v.toVisibility))) {
    return false;
  }
  for (const numKey of [
    'sourceQuantityDelta',
    'destinationQuantityDelta',
    'pieceCountDelta',
    'observedSourceRemaining',
    'observedDestinationQuantity',
  ] as const) {
    const val = v[numKey];
    if (val !== undefined && val !== null && (typeof val !== 'number' || !Number.isFinite(val))) return false;
  }
  if (!isOptText(v.transformationReason, 300)) return false;
  if (v.visuallyVerifiable !== undefined && v.visuallyVerifiable !== null && typeof v.visuallyVerifiable !== 'boolean') return false;
  if (v.coexistingWholeObserved !== undefined && v.coexistingWholeObserved !== null && typeof v.coexistingWholeObserved !== 'boolean') return false;
  if (v.usesReservedPortion !== undefined && v.usesReservedPortion !== null && typeof v.usesReservedPortion !== 'boolean') return false;
  return true;
}

export function isObjectStateLedger(v: unknown): v is ObjectStateLedger {
  if (!isRecord(v)) return false;
  if (!Object.keys(v).every((k) => (LEDGER_ALLOWED_KEYS as readonly string[]).includes(k))) return false;
  if (
    !Array.isArray(v.initialObjects) ||
    v.initialObjects.length > 80 ||
    !v.initialObjects.every((o) => isObjectLedgerEntry(o))
  ) {
    return false;
  }
  if (
    v.transitions !== undefined && v.transitions !== null &&
    (!Array.isArray(v.transitions) || v.transitions.length > 200 || !v.transitions.every((t) => isObjectTransition(t)))
  ) {
    return false;
  }
  if (v.shots !== undefined && v.shots !== null) {
    if (!Array.isArray(v.shots) || v.shots.length > 48) return false;
    for (const s of v.shots) {
      if (!isRecord(s) || !Object.keys(s).every((k) => ['shotId', 'transitions', 'observedAfterShot'].includes(k))) {
        return false;
      }
      if (!isText(s.shotId, 80)) return false;
      if (!Array.isArray(s.transitions) || !s.transitions.every((t) => isObjectTransition(t))) return false;
      if (s.observedAfterShot !== undefined && s.observedAfterShot !== null) {
        if (!Array.isArray(s.observedAfterShot) || s.observedAfterShot.length > 80) return false;
        for (const a of s.observedAfterShot) {
          if (
            !isRecord(a) ||
            !Object.keys(a).every((k) => (SNAPSHOT_ASSERTION_KEYS as readonly string[]).includes(k)) ||
            !isText(a.objectId, 100) ||
            !isOptText(a.location, 240) ||
            !isOptText(a.container, 200) ||
            (a.quantity !== undefined && a.quantity !== null && !isQuantity(a.quantity)) ||
            !isOptText(a.processingState, 240) ||
            (a.coexistingStatesObserved !== undefined && a.coexistingStatesObserved !== null &&
              (!Array.isArray(a.coexistingStatesObserved) ||
                !a.coexistingStatesObserved.every((c) => isText(c, 160))))
          ) {
            return false;
          }
        }
      }
    }
  }
  return true;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const CUT_OR_SPLIT_RE =
  /\b(cut|cuts|cutting|slice|sliced|slicing|chop|chopped|chopping|dice|diced|dicing|mince|minced|mincing|halve|halved|quarter|quartered|split|splitting|divide|divided|shred|shredded|julienne|julienned|crush|crushed|tear|torn|cắt|thái|băm|chẻ|tách)\b/i;

const POUR_OR_TRANSFER_RE =
  /\b(pour|poured|pouring|transfer|transferred|transferring|scoop|scooped|move|moved|place|placed|dump|dumped|empty|emptied|decant|drizzle|add|added|đổ|rót|chuyển|cho\s+vào)\b/i;

const UNCOUNTABLE_GRANULAR_OR_LIQUID_STATE_RE =
  /\b(minced|finely\s+chopped|paste|crushed|powder|droplets|emulsified|dissolved|submerged|simmering\s+in\s+broth)\b/i;

// Independent irreversible physical axes: once at rank >= 1, reverting to rank 0 is physically impossible without reservedPortion.
interface IrreversibleAxis {
  name: string;
  initialRe: RegExp;
  processedRe: RegExp;
}

const IRREVERSIBLE_AXES: readonly IrreversibleAxis[] = [
  {
    name: 'structural_division',
    initialRe: /\b(whole|intact|uncut|undivided|single\s+whole)\b/i,
    processedRe:
      /\b(cut|sliced|chopped|diced|minced|halved|quartered|julienned|shredded|crushed|pieces|chunks|slices)\b/i,
  },
  {
    name: 'thermal_cooking',
    initialRe: /\b(raw|uncooked|unheated|fresh\s+raw)\b/i,
    processedRe:
      /\b(cooked|seared|sauteed|stir[\s-]fried|fried|boiled|simmered|braised|baked|roasted|grilled|caramelized|charred|golden[\s-]brown)\b/i,
  },
  {
    name: 'crease_fold_geometry',
    initialRe: /\b(unfolded\s+flat|uncreased|flat\s+uncreased|pristine\s+flat|flat\s+sheet|flat)\b/i,
    processedRe: /\b(folded|creased|origami|pleated|crimped)\b/i,
  },
  {
    name: 'mixture_dissolution',
    initialRe: /\b(unmixed|separated|unseasoned|dry\s+uncoated)\b/i,
    processedRe: /\b(mixed|marinated|coated|dissolved|emulsified|blended|homogenized)\b/i,
  },
];

function detectMonotonicRegression(
  fromState: string,
  toState: string,
  exitedStates: ReadonlySet<string>,
): string | undefined {
  for (const axis of IRREVERSIBLE_AXES) {
    const wasProcessed = axis.processedRe.test(fromState) && !axis.initialRe.test(fromState);
    const becomesInitial = axis.initialRe.test(toState) && !axis.processedRe.test(toState);
    if (wasProcessed && becomesInitial) {
      return `Irreversible ${axis.name} regression ("${fromState}" -> "${toState}")`;
    }
  }
  const normalizedTo = norm(toState);
  if (normalizedTo !== norm(fromState) && exitedStates.has(normalizedTo)) {
    return `State reverted to previously exited state "${toState}" from "${fromState}"`;
  }
  return undefined;
}

function cloneEntry(e: ObjectLedgerEntry): ObjectLedgerEntry {
  return {
    ...e,
    ...(e.relationships ? { relationships: [...e.relationships] } : {}),
    ...(e.allowedTransformations ? { allowedTransformations: [...e.allowedTransformations] } : {}),
    ...(typeof e.reservedPortion === 'object' && e.reservedPortion !== null
      ? { reservedPortion: { ...e.reservedPortion } }
      : {}),
  };
}

function computeVacatedContainers(
  everOccupiedContainers: ReadonlySet<string>,
  currentEntries: Iterable<ObjectLedgerEntry>,
): string[] {
  const occupiedNow = new Set<string>();
  for (const e of currentEntries) {
    if (e.container && e.quantity !== 0 && norm(e.processingState) !== 'empty' && e.visibility !== 'offscreen') {
      occupiedNow.add(norm(e.container));
    }
  }
  const vacated: string[] = [];
  for (const c of everOccupiedContainers) {
    if (!occupiedNow.has(norm(c))) {
      vacated.push(c);
    }
  }
  return vacated;
}

export function validateObjectStateConservation(
  ledger: ObjectStateLedger,
  orderedShotIds?: readonly string[],
): ObjectConservationReport {
  const issues: LedgerConservationIssue[] = [];
  const stateMap = new Map<string, ObjectLedgerEntry>();
  const exitedStatesByObject = new Map<string, Set<string>>();
  const everOccupiedContainers = new Set<string>();

  for (const initial of ledger.initialObjects) {
    if (stateMap.has(initial.id)) {
      issues.push({
        code: 'DUPLICATE_LEDGER_OBJECT',
        severity: 'error',
        objectId: initial.id,
        detail: `Duplicate initial ledger object ID "${initial.id}".`,
      });
      continue;
    }
    const copy = cloneEntry(initial);
    // Unverified-count honesty check on initial state
    if (
      typeof copy.quantity === 'number' &&
      copy.quantity > 12 &&
      (copy.visibility === 'occluded' || UNCOUNTABLE_GRANULAR_OR_LIQUID_STATE_RE.test(copy.processingState))
    ) {
      issues.push({
        code: 'UNVERIFIED_COUNT_MARKED',
        severity: 'warning',
        objectId: copy.id,
        detail: `Initial object "${copy.id}" declares exact quantity=${copy.quantity} in state "${copy.processingState}" (${copy.visibility ?? 'visible'}); marking quantity as "unverified" to prevent fabricated precision.`,
      });
      copy.quantity = 'unverified';
    }
    if (copy.container && copy.quantity !== 0 && norm(copy.processingState) !== 'empty') {
      everOccupiedContainers.add(copy.container.trim());
    }
    stateMap.set(copy.id, copy);
    exitedStatesByObject.set(copy.id, new Set());
  }

  // Normalize steps across shots
  const stepMap = new Map<string, ShotObjectStep>();
  const stepOrder: string[] = [];

  if (orderedShotIds?.length) {
    for (const id of orderedShotIds) {
      stepOrder.push(id);
      stepMap.set(id, { shotId: id, transitions: [] });
    }
  }

  if (ledger.shots?.length) {
    for (const s of ledger.shots) {
      if (!stepMap.has(s.shotId)) {
        stepOrder.push(s.shotId);
        stepMap.set(s.shotId, { shotId: s.shotId, transitions: [], observedAfterShot: [] });
      }
      const bucket = stepMap.get(s.shotId)!;
      bucket.transitions.push(...s.transitions);
      if (s.observedAfterShot?.length) {
        bucket.observedAfterShot = [...(bucket.observedAfterShot ?? []), ...s.observedAfterShot];
      }
    }
  }

  if (ledger.transitions?.length) {
    for (const [idx, t] of ledger.transitions.entries()) {
      const sid = t.shotId ?? orderedShotIds?.[0] ?? `step_${idx + 1}`;
      if (!stepMap.has(sid)) {
        stepOrder.push(sid);
        stepMap.set(sid, { shotId: sid, transitions: [] });
      }
      stepMap.get(sid)!.transitions.push(t);
    }
  }

  const shotSnapshots: ShotLedgerSnapshots[] = [];
  const snapshotsByShot: Record<string, ShotLedgerSnapshots> = {};

  for (const shotId of stepOrder) {
    const step = stepMap.get(shotId)!;
    const beforeShot = [...stateMap.values()].map(cloneEntry);
    const transitionedInShot = new Set<string>();
    const emptiedSourceContainersInShot = new Map<string, string>(); // normContainer -> objectId

    for (const t of step.transitions) {
      const current = stateMap.get(t.objectId);
      if (!current) {
        issues.push({
          code: 'UNKNOWN_LEDGER_OBJECT',
          severity: 'error',
          objectId: t.objectId,
          shotId,
          detail: `Transition references undeclared object "${t.objectId}".`,
        });
        continue;
      }

      transitionedInShot.add(t.objectId);
      const hasReserved = Boolean(current.reservedPortion);
      const reservedStateMatches =
        typeof current.reservedPortion === 'object' &&
        current.reservedPortion !== null &&
        norm(current.reservedPortion.processingState) === norm(t.fromState);

      if (norm(current.processingState) !== norm(t.fromState) && !(hasReserved && (t.usesReservedPortion || reservedStateMatches))) {
        issues.push({
          code: 'OBJECT_PRECONDITION_STATE_MISMATCH',
          severity: 'error',
          objectId: t.objectId,
          shotId,
          detail: `Object "${t.objectId}" expected fromState="${t.fromState}", but ledger holds "${current.processingState}".`,
        });
      }

      // Allowed transformations guard
      if (current.allowedTransformations?.length) {
        const reasonAndTarget = `${t.transformationReason ?? ''} ${t.toState}`.toLowerCase();
        const permitted = current.allowedTransformations.some((allowed) =>
          reasonAndTarget.includes(allowed.trim().toLowerCase()),
        );
        if (!permitted) {
          issues.push({
            code: 'DISALLOWED_OBJECT_TRANSFORMATION',
            severity: 'error',
            objectId: t.objectId,
            shotId,
            detail: `Object "${t.objectId}" transition "${t.fromState}" -> "${t.toState}" (${t.transformationReason ?? 'unspecified'}) is outside allowedTransformations=[${current.allowedTransformations.join(', ')}].`,
          });
        }
      }

      // Law 3: Monotonic processing state check
      const isMonotonic = current.monotonic ?? true;
      const exited = exitedStatesByObject.get(t.objectId)!;
      if (isMonotonic && !(hasReserved && (t.usesReservedPortion || reservedStateMatches))) {
        const regression = detectMonotonicRegression(current.processingState, t.toState, exited);
        if (regression) {
          issues.push({
            code: 'MONOTONIC_STATE_REGRESSION',
            severity: 'error',
            objectId: t.objectId,
            shotId,
            detail: `Object "${t.objectId}" violated monotonic state conservation: ${regression} without an explicit reservedPortion.`,
          });
        }
      }

      // Law 2: Whole-and-chopped / processed coexistence check
      if (t.coexistingWholeObserved && !hasReserved) {
        issues.push({
          code: 'UNJUSTIFIED_WHOLE_AND_PROCESSED_COEXISTENCE',
          severity: 'error',
          objectId: t.objectId,
          shotId,
          detail: `Object "${t.objectId}" shows both whole/initial ("${t.fromState}") and processed ("${t.toState}") forms simultaneously without a declared reservedPortion.`,
        });
      }

      // Law 1: Source-decrease / destination-increase conservation on transfers & pours
      const effectiveSource = t.sourceContainer ?? current.container;
      const isContainerTransfer =
        Boolean(t.destinationContainer && effectiveSource && norm(t.destinationContainer) !== norm(effectiveSource)) ||
        POUR_OR_TRANSFER_RE.test(`${t.transformationReason ?? ''} ${t.toState}`);

      if (effectiveSource) {
        everOccupiedContainers.add(effectiveSource.trim());
      }

      if (isContainerTransfer || t.sourceQuantityDelta !== undefined || t.destinationQuantityDelta !== undefined) {
        const srcDelta = t.sourceQuantityDelta;
        const dstDelta = t.destinationQuantityDelta;

        // Source failed to decrease during transfer/pour into destination
        if (srcDelta !== undefined && srcDelta >= 0 && (dstDelta === undefined || dstDelta > 0) && Boolean(effectiveSource && t.destinationContainer)) {
          issues.push({
            code: 'SEASONING_STILL_IN_SOURCE_CUP',
            severity: 'error',
            objectId: t.objectId,
            shotId,
            detail: `Transfer of "${t.objectId}" from "${effectiveSource}" to "${t.destinationContainer}" declared sourceQuantityDelta=${srcDelta} (must be < 0) while destination gained material.`,
          });
        }

        // Observed remaining in source cup after depletion/pour
        if (t.observedSourceRemaining !== undefined) {
          const priorNumeric = typeof current.quantity === 'number' ? current.quantity : undefined;
          const expectedRemaining =
            priorNumeric !== undefined
              ? srcDelta !== undefined
                ? priorNumeric + srcDelta
                : t.destinationContainer
                  ? 0
                  : priorNumeric
              : t.destinationContainer
                ? 0
                : undefined;
          if (
            (expectedRemaining !== undefined && t.observedSourceRemaining > expectedRemaining + 1e-6) ||
            (priorNumeric !== undefined && t.destinationContainer && t.observedSourceRemaining >= priorNumeric - 1e-6)
          ) {
            issues.push({
              code: 'SEASONING_STILL_IN_SOURCE_CUP',
              severity: 'error',
              objectId: t.objectId,
              shotId,
              detail: `Object "${t.objectId}" still observed in source container "${effectiveSource ?? 'source'}" (observed=${t.observedSourceRemaining}, expected=${expectedRemaining ?? 0}) after pour/transfer to "${t.destinationContainer ?? 'destination'}".`,
            });
          }
        }

        // Destination gained more than source lost, or gained with no source & no split
        if (dstDelta !== undefined && dstDelta > 0) {
          if (srcDelta === undefined && !effectiveSource && (t.pieceCountDelta ?? 0) <= 0) {
            issues.push({
              code: 'UNOBSERVED_DESTINATION_GAIN',
              severity: 'error',
              objectId: t.objectId,
              shotId,
              detail: `Object "${t.objectId}" gained +${dstDelta} in "${t.destinationContainer ?? 'destination'}" with no declared sourceContainer or source depletion.`,
            });
          } else if (srcDelta !== undefined && srcDelta < 0 && dstDelta > Math.abs(srcDelta) + 1e-6 && (t.pieceCountDelta ?? 0) <= 0) {
            issues.push({
              code: 'UNOBSERVED_DESTINATION_GAIN',
              severity: 'error',
              objectId: t.objectId,
              shotId,
              detail: `Destination "${t.destinationContainer ?? 'destination'}" gained +${dstDelta} of "${t.objectId}", exceeding source depletion (${srcDelta}).`,
            });
          }
        }

        if (typeof current.quantity === 'number' && srcDelta !== undefined && current.quantity + srcDelta < -1e-6) {
          issues.push({
            code: 'NEGATIVE_SOURCE_QUANTITY',
            severity: 'error',
            objectId: t.objectId,
            shotId,
            detail: `Object "${t.objectId}" source depletion (${srcDelta}) exceeds available quantity (${current.quantity}).`,
          });
        }

        if (
          t.observedDestinationQuantity !== undefined &&
          dstDelta !== undefined &&
          t.observedDestinationQuantity > dstDelta + (typeof current.quantity === 'number' && current.container === t.destinationContainer ? current.quantity : 0) + 1e-6
        ) {
          issues.push({
            code: 'UNOBSERVED_DESTINATION_GAIN',
            severity: 'error',
            objectId: t.objectId,
            shotId,
            detail: `Destination "${t.destinationContainer ?? 'destination'}" shows observed quantity ${t.observedDestinationQuantity} exceeding transferred amount ${dstDelta}.`,
          });
        }
      }

      // Law 2: Piece-count increase matching cut/split events
      const isCutOrSplit = CUT_OR_SPLIT_RE.test(`${t.transformationReason ?? ''} ${t.toState}`);
      if (t.pieceCountDelta !== undefined) {
        if (t.pieceCountDelta > 0 && !isCutOrSplit) {
          issues.push({
            code: 'SPONTANEOUS_OBJECT_DUPLICATION',
            severity: 'error',
            objectId: t.objectId,
            shotId,
            detail: `Object "${t.objectId}" piece count increased by +${t.pieceCountDelta} during "${t.transformationReason ?? t.toState}" without any cut/split action.`,
          });
        }
        if (typeof current.quantity === 'number') {
          const nextQty = current.quantity + t.pieceCountDelta;
          if (nextQty < 0) {
            issues.push({
              code: 'NEGATIVE_SOURCE_QUANTITY',
              severity: 'error',
              objectId: t.objectId,
              shotId,
              detail: `Object "${t.objectId}" pieceCountDelta (${t.pieceCountDelta}) results in negative count (${nextQty}).`,
            });
          } else {
            current.quantity = nextQty;
          }
        }
      }

      // Law 4: Unverified-count honesty
      if (
        t.visuallyVerifiable === false ||
        t.toVisibility === 'occluded' ||
        (typeof current.quantity === 'number' &&
          current.quantity > 12 &&
          UNCOUNTABLE_GRANULAR_OR_LIQUID_STATE_RE.test(t.toState))
      ) {
        if (typeof current.quantity === 'number') {
          issues.push({
            code: 'UNVERIFIED_COUNT_MARKED',
            severity: 'warning',
            objectId: t.objectId,
            shotId,
            detail: `Object "${t.objectId}" quantity after "${t.toState}" is not visually countable; marking quantity as "unverified" instead of fabricating exact count.`,
          });
        }
        current.quantity = 'unverified';
      }

      // Apply state & spatial evolution
      if (norm(current.processingState) !== norm(t.toState)) {
        exited.add(norm(current.processingState));
      }
      current.processingState = t.toState;
      if (t.destinationContainer) {
        if (effectiveSource && norm(effectiveSource) !== norm(t.destinationContainer)) {
          emptiedSourceContainersInShot.set(norm(effectiveSource), t.objectId);
        }
        current.container = t.destinationContainer;
        everOccupiedContainers.add(t.destinationContainer.trim());
        if (!t.toLocation) {
          current.location = `inside ${t.destinationContainer}`;
        }
      }
      if (t.toLocation) {
        current.location = t.toLocation;
      }
      if (t.toVisibility) {
        current.visibility = t.toVisibility;
      }
    }

    // Validate post-shot observed assertions if provided
    if (step.observedAfterShot?.length) {
      for (const obs of step.observedAfterShot) {
        const current = stateMap.get(obs.objectId);
        if (!current) {
          issues.push({
            code: 'UNKNOWN_LEDGER_OBJECT',
            severity: 'error',
            objectId: obs.objectId,
            shotId,
            detail: `Post-shot assertion references undeclared object "${obs.objectId}".`,
          });
          continue;
        }

        // Coexistence check
        if (obs.coexistingStatesObserved && obs.coexistingStatesObserved.length >= 2 && !current.reservedPortion) {
          issues.push({
            code: 'UNJUSTIFIED_WHOLE_AND_PROCESSED_COEXISTENCE',
            severity: 'error',
            objectId: obs.objectId,
            shotId,
            detail: `Post-shot observation for "${obs.objectId}" reports coexisting states [${obs.coexistingStatesObserved.join(', ')}] without a declared reservedPortion.`,
          });
        }

        // Source container retention check
        if (
          obs.container &&
          emptiedSourceContainersInShot.get(norm(obs.container)) === obs.objectId &&
          obs.quantity !== 0
        ) {
          issues.push({
            code: 'SEASONING_STILL_IN_SOURCE_CUP',
            severity: 'error',
            objectId: obs.objectId,
            shotId,
            detail: `Object "${obs.objectId}" was transferred out of "${obs.container}" into "${current.container}", yet post-shot observation still places it in "${obs.container}".`,
          });
        }

        // Unobserved container move / destination gain without transition
        if (
          obs.container &&
          current.container &&
          norm(obs.container) !== norm(current.container) &&
          !transitionedInShot.has(obs.objectId)
        ) {
          issues.push({
            code: 'UNOBSERVED_DESTINATION_GAIN',
            severity: 'error',
            objectId: obs.objectId,
            shotId,
            detail: `Object "${obs.objectId}" appeared in "${obs.container}" (expected "${current.container}") with no recorded transfer transition in shot "${shotId}".`,
          });
        }

        // Exact count fabrication check when ledger marked unverified
        if (current.quantity === 'unverified' && typeof obs.quantity === 'number') {
          issues.push({
            code: 'FABRICATED_EXACT_COUNT_BLOCKED',
            severity: 'error',
            objectId: obs.objectId,
            shotId,
            detail: `Object "${obs.objectId}" has visually uncountable quantity ("unverified"), but assertion fabricates exact numeric quantity=${obs.quantity}.`,
          });
        } else if (
          typeof current.quantity === 'number' &&
          typeof obs.quantity === 'number' &&
          Math.abs(current.quantity - obs.quantity) > 1e-6
        ) {
          const code: ConservationIssueCode = transitionedInShot.has(obs.objectId)
            ? 'PIECE_COUNT_CUT_MISMATCH'
            : obs.quantity > current.quantity
              ? 'UNOBSERVED_DESTINATION_GAIN'
              : 'PIECE_COUNT_CUT_MISMATCH';
          issues.push({
            code,
            severity: 'error',
            objectId: obs.objectId,
            shotId,
            detail: `Object "${obs.objectId}" expected quantity=${current.quantity}, but post-shot observation claims quantity=${obs.quantity}.`,
          });
        }

        // Monotonic regression in observed state
        if (obs.processingState && (current.monotonic ?? true) && !current.reservedPortion) {
          const exited = exitedStatesByObject.get(obs.objectId)!;
          const reg = detectMonotonicRegression(current.processingState, obs.processingState, exited);
          if (reg) {
            issues.push({
              code: 'MONOTONIC_STATE_REGRESSION',
              severity: 'error',
              objectId: obs.objectId,
              shotId,
              detail: `Observed state "${obs.processingState}" for "${obs.objectId}" regresses from "${current.processingState}": ${reg}.`,
            });
          }
        }
      }
    }

    const afterShot = [...stateMap.values()].map(cloneEntry);
    const vacatedContainers = computeVacatedContainers(everOccupiedContainers, afterShot);
    const snap: ShotLedgerSnapshots = {
      shotId,
      beforeShot,
      afterShot,
      vacatedContainers,
    };
    shotSnapshots.push(snap);
    snapshotsByShot[shotId] = snap;
  }

  const finalObjects = [...stateMap.values()].map(cloneEntry);
  const finalVacated = computeVacatedContainers(everOccupiedContainers, finalObjects);
  const hasError = issues.some((i) => i.severity === 'error');
  const status = hasError ? 'BLOCKED' : issues.length > 0 ? 'REVIEW_REQUIRED' : 'PASS';

  return {
    valid: !hasError,
    status,
    issues,
    shots: shotSnapshots,
    snapshotsByShot,
    finalObjects,
    vacatedContainers: finalVacated,
  };
}

export interface KeyframeInitialClauseOptions {
  shotId?: string;
  phase?: 'beforeShot' | 'afterShot';
  vacatedContainers?: readonly string[];
}

const NUMBER_WORDS: Readonly<Record<number, string>> = {
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
  9: 'nine',
  10: 'ten',
  11: 'eleven',
  12: 'twelve',
};

const TOOL_LABEL_RE = /\b(spoon|fork|knife|chopsticks|spatula|ladle|whisk|tongs|peeler|scissors|brush|stylus|ruler)\b/i;
const VESSEL_CONTAINER_RE = /\b(cup|mug|pitcher|jug|beaker|jar|glass|bottle|ramekin|cruet)\b/i;
const LIQUID_OR_POURABLE_RE = /\b(liquid|sauce|seasoning|marinade|oil|water|broth|stock|vinegar|syrup|milk|dressing)\b/i;
const DIVIDED_PIECE_STATE_RE = /\b(cut|sliced|diced|chopped|cubed|halved|quartered|pieces|chunks|slices)\b/i;
const FUTURE_MOTION_LEAK_RE = /\b(will\s+be|about\s+to|going\s+to|then\s+\w+|ready\s+to\s+pour|being\s+poured)\b/gi;
const NEUTRAL_STATES = new Set(['clean', 'intact', 'ready', 'unpoured', 'default', 'normal', 'standard', 'resting']);

function withArticle(noun: string, article: 'the' | 'one' = 'the'): string {
  const trimmed = noun.trim();
  if (/^(the|a|an|one|two|three|four|five|every|all)\b/i.test(trimmed)) return trimmed;
  return `${article} ${trimmed}`;
}

function cleanStaticDescriptor(text: string): string {
  return text.replace(FUTURE_MOTION_LEAK_RE, '').replace(/\s+/g, ' ').trim();
}

function buildNounPhrase(entry: ObjectLedgerEntry, omitGenericState = true): string {
  const parts: string[] = [];
  const state = cleanStaticDescriptor(entry.processingState);
  if (state && !(omitGenericState && NEUTRAL_STATES.has(norm(state)))) {
    parts.push(state);
  }
  if (entry.color && !parts.join(' ').toLowerCase().includes(entry.color.toLowerCase())) {
    parts.push(entry.color.trim());
  }
  if (
    entry.material &&
    !parts.join(' ').toLowerCase().includes(entry.material.toLowerCase()) &&
    !entry.label.toLowerCase().includes(entry.material.toLowerCase())
  ) {
    parts.push(entry.material.trim());
  }
  parts.push(entry.label.trim());
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function formatSingleObjectClause(entry: ObjectLedgerEntry): string | undefined {
  if (entry.visibility === 'offscreen') return undefined;

  const stateNorm = norm(entry.processingState);
  const labelClean = buildNounPhrase(entry, true);

  // Explicit empty container / surface entry
  if (stateNorm === 'empty' || entry.quantity === 0) {
    const surfaceName = [entry.color, entry.material, entry.label]
      .filter((x) => x && !entry.label.toLowerCase().includes(x.toLowerCase()))
      .concat(entry.label)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return `${surfaceName} is empty`;
  }

  // Vessel entry whose processingState already expresses holding content (e.g. "holds liquid seasoning")
  if (/^(holds?|holding|filled\s+with|containing)\b/i.test(entry.processingState.trim())) {
    const countPrefix =
      entry.quantity === 1
        ? 'one'
        : typeof entry.quantity === 'number'
          ? (NUMBER_WORDS[entry.quantity] ?? String(entry.quantity))
          : 'the';
    const vesselBase = [entry.color, entry.material, entry.label]
      .filter(Boolean)
      .filter((val, idx, arr) => idx === arr.length - 1 || !entry.label.toLowerCase().includes(val!.toLowerCase()))
      .join(' ')
      .trim();
    const verbClause = entry.processingState
      .trim()
      .replace(/^holding\b/i, 'holds')
      .replace(/^containing\b/i, 'holds');
    const loc = cleanStaticDescriptor(entry.location);
    return `${withArticle(vesselBase, countPrefix === 'one' ? 'one' : 'the').replace(/^the\b/, countPrefix)} ${verbClause}${loc ? ` ${loc}` : ''}`.trim();
  }

  // Tool resting inside or beside a container
  if (TOOL_LABEL_RE.test(entry.label) || norm(entry.orientation ?? '') === 'resting') {
    const toolNoun = buildNounPhrase(entry, true);
    if (entry.container) {
      const containerRef = withArticle(entry.container, 'the');
      if (entry.location && !/^inside\b/i.test(entry.location.trim()) && /\b(beside|next\s+to|on|across)\b/i.test(entry.location)) {
        return `${toolNoun} rests ${cleanStaticDescriptor(entry.location)}`;
      }
      return `${toolNoun} rests inside ${containerRef}`;
    }
    return `${toolNoun} rests ${cleanStaticDescriptor(entry.location)}`;
  }

  // Liquid / seasoning inside a small source vessel positioned relative to another container (e.g. "one clear cup holds liquid seasoning beside the bowl")
  if (
    entry.container &&
    VESSEL_CONTAINER_RE.test(entry.container) &&
    LIQUID_OR_POURABLE_RE.test(`${entry.label} ${entry.identity} ${entry.unit ?? ''}`)
  ) {
    const vesselPhrase = withArticle(entry.container, 'one');
    const externalLoc =
      entry.location && !norm(entry.location).includes(norm(entry.container))
        ? ` ${cleanStaticDescriptor(entry.location)}`
        : '';
    return `${vesselPhrase} holds ${labelClean}${externalLoc}`;
  }

  // Divided / multi-piece or unverified-count items inside a container -> universal affirmative containment!
  if (entry.container) {
    const containerPhrase = withArticle(entry.container, 'the');
    const isPluralOrDivided =
      entry.quantity === 'unverified' ||
      (typeof entry.quantity === 'number' && entry.quantity > 1) ||
      DIVIDED_PIECE_STATE_RE.test(entry.processingState);

    if (isPluralOrDivided) {
      const singularLabel = labelClean.replace(/\bpieces$/i, 'piece').replace(/\bslices$/i, 'slice');
      const unitSuffix =
        entry.unit && !singularLabel.toLowerCase().endsWith(entry.unit.toLowerCase()) && !/\b(piece|slice|chunk|cube)\b/i.test(singularLabel)
          ? ` ${entry.unit.replace(/s$/i, '')}`
          : !/\b(piece|slice|chunk|cube|stalk|clove|leaf|sheet)\b/i.test(singularLabel) &&
              DIVIDED_PIECE_STATE_RE.test(entry.processingState)
            ? ' piece'
            : '';
      return `Every ${singularLabel}${unitSuffix} is already inside ${containerPhrase}`;
    }

    const qtyWord =
      typeof entry.quantity === 'number' ? (NUMBER_WORDS[entry.quantity] ?? String(entry.quantity)) : 'the';
    return `${qtyWord} ${labelClean} is already inside ${containerPhrase}`;
  }

  // Standalone object on a surface/location
  const loc = cleanStaticDescriptor(entry.location);
  const locPrep = /^(on|in|inside|at|beside|next\s+to|under|above|across|center)\b/i.test(loc) ? loc : `on ${loc}`;
  if (typeof entry.quantity === 'number' && entry.quantity > 1) {
    const qtyWord = NUMBER_WORDS[entry.quantity] ?? String(entry.quantity);
    return `${qtyWord} ${labelClean} are positioned ${locPrep}`;
  }
  if (entry.quantity === 1) {
    return `one ${labelClean} is positioned ${locPrep}`;
  }
  return `${labelClean} is positioned ${locPrep}`;
}

/**
 * Generates unambiguous affirmative spatial/material containment clauses for Shot k start keyframes.
 * Never uses negative prompts ("no chicken on board") or future motion verbs; always states
 * exact container occupancy and vacated-surface emptiness affirmatively.
 */
export function composeKeyframeInitialStateClause(
  source: readonly ObjectLedgerEntry[] | ObjectStateLedger | ObjectConservationReport,
  options: KeyframeInitialClauseOptions = {},
): string {
  let entries: readonly ObjectLedgerEntry[] = [];
  let autoVacated: readonly string[] = [];

  if (Array.isArray(source)) {
    entries = source;
  } else if ('snapshotsByShot' in source && 'finalObjects' in source) {
    const report = source as ObjectConservationReport;
    if (options.shotId && report.snapshotsByShot[options.shotId]) {
      const snap = report.snapshotsByShot[options.shotId];
      entries = (options.phase ?? 'beforeShot') === 'afterShot' ? snap.afterShot : snap.beforeShot;
      if ((options.phase ?? 'beforeShot') === 'beforeShot') {
        const idx = report.shots.findIndex((s) => s.shotId === options.shotId);
        autoVacated = idx > 0 ? report.shots[idx - 1].vacatedContainers : [];
      } else {
        autoVacated = snap.vacatedContainers;
      }
    } else {
      entries = report.finalObjects;
      autoVacated = report.vacatedContainers;
    }
  } else {
    const ledger = source as ObjectStateLedger;
    const report = validateObjectStateConservation(ledger, options.shotId ? [options.shotId] : undefined);
    if (options.shotId && report.snapshotsByShot[options.shotId]) {
      const snap = report.snapshotsByShot[options.shotId];
      entries = (options.phase ?? 'beforeShot') === 'afterShot' ? snap.afterShot : snap.beforeShot;
      const idx = report.shots.findIndex((s) => s.shotId === options.shotId);
      autoVacated = (options.phase ?? 'beforeShot') === 'afterShot'
        ? snap.vacatedContainers
        : idx > 0
          ? report.shots[idx - 1].vacatedContainers
          : [];
    } else {
      entries = report.finalObjects;
      autoVacated = report.vacatedContainers;
    }
  }

  const clauses: string[] = [];
  const explicitlyDescribedEmpty = new Set<string>();

  for (const e of entries) {
    if (norm(e.processingState) === 'empty' || e.quantity === 0) {
      explicitlyDescribedEmpty.add(norm(e.label));
    }
  }

  const vacatedAll = [...autoVacated, ...(options.vacatedContainers ?? [])];
  const vacatedClauses: string[] = [];
  const seenVacated = new Set<string>();
  for (const v of vacatedAll) {
    const key = norm(v);
    if (!key || seenVacated.has(key) || explicitlyDescribedEmpty.has(key)) continue;
    // Double check not currently occupied in `entries`
    const stillOccupied = entries.some(
      (e) => e.container && norm(e.container) === key && e.quantity !== 0 && norm(e.processingState) !== 'empty',
    );
    if (!stillOccupied) {
      seenVacated.add(key);
      vacatedClauses.push(`${v.trim()} is empty`);
    }
  }

  // Order smoothly: primary contained items -> vacated surfaces -> supporting vessels & tools
  let insertedVacated = false;
  for (const entry of entries) {
    const clause = formatSingleObjectClause(entry);
    if (!clause) continue;
    clauses.push(clause);
    if (!insertedVacated && vacatedClauses.length > 0) {
      clauses.push(...vacatedClauses);
      insertedVacated = true;
    }
  }
  if (!insertedVacated && vacatedClauses.length > 0) {
    clauses.push(...vacatedClauses);
  }

  if (clauses.length === 0) return '';
  const joined = clauses.join('; ');
  return joined.charAt(0).toUpperCase() + joined.slice(1) + '.';
}
