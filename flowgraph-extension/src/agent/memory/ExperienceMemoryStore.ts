import { redactSensitiveText } from '../../shared/security';

export const EXPERIENCE_MEMORY_STORAGE_KEY = 'flowgraph.experienceMemory.v1';
export const MAX_ENTRIES = 200;
export const MAX_BYTES = 300_000;
export const MIN_PROMOTION_EVIDENCE_COUNT = 2;
export const MIN_PROMOTION_CONSISTENCY_RATE = 0.7;

export type RepairOutcome = 'improved' | 'unchanged' | 'regressed' | 'not_attempted';
export type LearningMechanism = 'prompt_skill_engine_calibration';
export type EpistemicStatus = 'verified' | 'hypothesis';

export type KnowledgeBucketName =
  | 'provenPromptPatterns'
  | 'failurePatterns'
  | 'modelSpecificLimitations'
  | 'timingRecommendations'
  | 'genreWorkflowStrategies'
  | 'successfulRepairPatterns';

export interface ExperienceBenchmarkRecord {
  id: string;
  genre: string;
  taskCategory: string;
  model: string;
  capabilityVersion: string;
  promptVersion: string;
  workflowVersion: string;
  shotDurationSec: number;
  actionComplexity: string;
  referenceStrategy: string;
  expectedResult: string;
  observedResult: string;
  failureClassification?: string;
  repairStrategy?: string;
  repairOutcome?: RepairOutcome;
  creditCost: number;
  renderLatencyMs: number;
  evidenceRefs: string[];
  commitSha: string;
  recordedAt: string;
  verifiedLive: boolean;
}

export type ExperienceBenchmarkInput = Omit<ExperienceBenchmarkRecord, 'id' | 'recordedAt'> & {
  id?: string;
  recordedAt?: string;
};

export interface ProvenPromptPattern {
  id: string;
  status: 'verified';
  genre: string;
  taskCategory: string;
  promptVersion: string;
  recommendedReferenceStrategy: string;
  summary: string;
  evidenceCount: number;
  consistencyRate: number;
  evidenceIds: string[];
}

export interface FailurePatternEntry {
  id: string;
  status: 'verified';
  genre: string;
  taskCategory: string;
  actionComplexity: string;
  failureClassification: string;
  summary: string;
  evidenceCount: number;
  consistencyRate: number;
  evidenceIds: string[];
}

export interface ModelLimitationEntry {
  id: string;
  status: 'verified';
  model: string;
  capabilityVersion: string;
  taskCategory: string;
  failureClassification: string;
  summary: string;
  evidenceCount: number;
  consistencyRate: number;
  evidenceIds: string[];
}

export interface TimingRecommendationEntry {
  id: string;
  status: 'verified';
  genre: string;
  taskCategory: string;
  actionComplexity: string;
  minVerifiedDurationSec: number;
  recommendedDurationSec: number;
  summary: string;
  evidenceCount: number;
  consistencyRate: number;
  evidenceIds: string[];
}

export interface GenreWorkflowStrategyEntry {
  id: string;
  status: 'verified';
  genre: string;
  referenceStrategy: string;
  model: string;
  workflowVersion: string;
  avgCreditCost: number;
  avgRenderLatencyMs: number;
  summary: string;
  evidenceCount: number;
  consistencyRate: number;
  evidenceIds: string[];
}

export interface SuccessfulRepairPatternEntry {
  id: string;
  status: 'verified';
  failureClassification: string;
  repairStrategy: string;
  summary: string;
  evidenceCount: number;
  consistencyRate: number;
  evidenceIds: string[];
}

export type HypothesisHoldReason =
  | 'SINGLE_RENDER_ONLY'
  | 'UNVERIFIED_OFFLINE_ONLY'
  | 'INCONSISTENT_OUTCOME_RATE'
  | 'MISSING_EVIDENCE_REFS';

export interface UnverifiedHypothesisEntry {
  id: string;
  status: 'hypothesis';
  targetBucket: KnowledgeBucketName;
  genre?: string;
  taskCategory?: string;
  model?: string;
  summary: string;
  evidenceCount: number;
  unverifiedCount: number;
  consistencyRate: number;
  holdReason: HypothesisHoldReason;
  evidenceIds: string[];
}

export interface SynthesizedExperienceKnowledge {
  learningMechanism: LearningMechanism;
  claimsModelWeightFineTuning: false;
  promotionPolicy: {
    minEvidenceCount: number;
    minConsistencyRate: number;
    requiresVerifiedLive: true;
  };
  totalRecords: number;
  verifiedLiveRecords: number;
  provenPromptPatterns: ProvenPromptPattern[];
  failurePatterns: FailurePatternEntry[];
  modelSpecificLimitations: ModelLimitationEntry[];
  timingRecommendations: TimingRecommendationEntry[];
  genreWorkflowStrategies: GenreWorkflowStrategyEntry[];
  successfulRepairPatterns: SuccessfulRepairPatternEntry[];
  unverifiedHypotheses: UnverifiedHypothesisEntry[];
}

export interface ExperiencePriorsQuery {
  genre?: string;
  taskCategory?: string;
  model?: string;
  limit?: number;
}

export interface ExperiencePriorsResult extends SynthesizedExperienceKnowledge {
  query: ExperiencePriorsQuery;
  totalMatchingRecords: number;
  matchingRecords: ExperienceBenchmarkRecord[];
}

type ReadableStore = Pick<Storage, 'getItem'>;
type WritableStore = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;

interface ExperienceJournal {
  version: 1;
  learningMechanism: LearningMechanism;
  records: ExperienceBenchmarkRecord[];
}

let inMemoryFallbackRaw: string | null = null;
const utf8Encoder = new TextEncoder();

const URL_WITH_QUERY_RE = /\bhttps?:\/\/[^\s"'<>?]+\?[^\s"'<>]+/gi;
const EXTRA_COOKIE_RE =
  /\b(?:SID|HSID|SSID|APISID|SAPISID|NID|1P_JAR|AEC|SOCS|__Secure-[A-Za-z0-9_.-]+|__Host-[A-Za-z0-9_.-]+)=[^\s;,"']+/g;
const EXPLICIT_FAIL_OBSERVATION_RE =
  /^(?:FAIL(?:ED|URE)?|BLOCKED|ERROR|NEEDS_REGENERATION|UNVERIFIED)\b|\b(?:verdict\s*[:=]\s*(?:FAIL|BLOCKED|NEEDS_REGENERATION)|failed\s+to\s+complete|did\s+not\s+complete)\b/i;

function byteLength(text: string): number {
  return utf8Encoder.encode(text).byteLength;
}

function sanitizeField(value: string, maxLength = 500): string {
  const base = redactSensitiveText(String(value ?? ''))
    .replace(EXTRA_COOKIE_RE, '[REDACTED_COOKIE]')
    .replace(URL_WITH_QUERY_RE, (rawUrl) => {
      const qIdx = rawUrl.indexOf('?');
      return qIdx >= 0 ? `${rawUrl.slice(0, qIdx)}?[REDACTED_SIGNED_QUERY]` : rawUrl;
    })
    .trim();
  return base.length > maxLength ? base.slice(0, maxLength) : base;
}

function sanitizeOptionalField(value: string | undefined, maxLength = 300): string | undefined {
  if (value === undefined || value === null) return undefined;
  const cleaned = sanitizeField(value, maxLength);
  return cleaned.length > 0 ? cleaned : undefined;
}

function resolveReadableStore(explicit?: ReadableStore): ReadableStore {
  if (explicit && typeof explicit.getItem === 'function') {
    return explicit;
  }
  try {
    if (typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage && typeof globalThis.localStorage.getItem === 'function') {
      return globalThis.localStorage;
    }
  } catch {
    // Fall back to in-memory store when localStorage access is blocked.
  }
  return {
    getItem: (k: string) => (k === EXPERIENCE_MEMORY_STORAGE_KEY ? inMemoryFallbackRaw : null),
  };
}

function resolveWritableStore(explicit?: WritableStore): WritableStore {
  if (explicit && typeof explicit.getItem === 'function' && typeof explicit.setItem === 'function') {
    return explicit;
  }
  try {
    if (
      typeof globalThis.localStorage !== 'undefined' &&
      globalThis.localStorage &&
      typeof globalThis.localStorage.getItem === 'function' &&
      typeof globalThis.localStorage.setItem === 'function'
    ) {
      return globalThis.localStorage;
    }
  } catch {
    // Fall back to in-memory store when localStorage access is blocked.
  }
  return {
    getItem: (k: string) => (k === EXPERIENCE_MEMORY_STORAGE_KEY ? inMemoryFallbackRaw : null),
    setItem: (k: string, v: string) => {
      if (k === EXPERIENCE_MEMORY_STORAGE_KEY) inMemoryFallbackRaw = v;
    },
    removeItem: (k: string) => {
      if (k === EXPERIENCE_MEMORY_STORAGE_KEY) inMemoryFallbackRaw = null;
    },
  };
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

function sanitizeRecord(input: ExperienceBenchmarkInput): ExperienceBenchmarkRecord {
  const id = sanitizeField(
    input.id && input.id.trim() ? input.id : `exp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    128,
  );
  if (!id) throw new Error('INVALID_EXPERIENCE_ID');
  const genre = sanitizeField(input.genre, 80);
  const taskCategory = sanitizeField(input.taskCategory, 80);
  const model = sanitizeField(input.model, 120);
  if (!genre || !taskCategory || !model) {
    throw new Error('INVALID_EXPERIENCE_METADATA');
  }
  if (!Number.isFinite(input.shotDurationSec) || input.shotDurationSec <= 0) {
    throw new Error('INVALID_EXPERIENCE_DURATION');
  }
  if (!Number.isFinite(input.creditCost) || input.creditCost < 0) {
    throw new Error('INVALID_EXPERIENCE_CREDIT_COST');
  }
  if (!Number.isFinite(input.renderLatencyMs) || input.renderLatencyMs < 0) {
    throw new Error('INVALID_EXPERIENCE_LATENCY');
  }
  const allowedOutcomes: readonly RepairOutcome[] = ['improved', 'unchanged', 'regressed', 'not_attempted'];
  if (input.repairOutcome !== undefined && !allowedOutcomes.includes(input.repairOutcome)) {
    throw new Error('INVALID_REPAIR_OUTCOME');
  }

  const evidenceRefs = Array.isArray(input.evidenceRefs)
    ? input.evidenceRefs
        .slice(0, 24)
        .map((ref) => sanitizeField(ref, 240))
        .filter((ref) => ref.length > 0)
    : [];

  const failureClassification = sanitizeOptionalField(input.failureClassification, 120);
  const repairStrategy = sanitizeOptionalField(input.repairStrategy, 160);

  return {
    id,
    genre,
    taskCategory,
    model,
    capabilityVersion: sanitizeField(input.capabilityVersion || 'v1', 80),
    promptVersion: sanitizeField(input.promptVersion || 'v1', 80),
    workflowVersion: sanitizeField(input.workflowVersion || 'v1', 80),
    shotDurationSec: Math.round(input.shotDurationSec * 100) / 100,
    actionComplexity: sanitizeField(input.actionComplexity || 'atomic', 60),
    referenceStrategy: sanitizeField(input.referenceStrategy || 't2v', 60),
    expectedResult: sanitizeField(input.expectedResult, 500),
    observedResult: sanitizeField(input.observedResult, 500),
    ...(failureClassification ? { failureClassification } : {}),
    ...(repairStrategy ? { repairStrategy } : {}),
    ...(input.repairOutcome !== undefined ? { repairOutcome: input.repairOutcome } : {}),
    creditCost: Math.round(input.creditCost * 100) / 100,
    renderLatencyMs: Math.round(input.renderLatencyMs),
    evidenceRefs,
    commitSha: sanitizeField(input.commitSha || 'unknown', 64),
    recordedAt: sanitizeField(input.recordedAt || new Date().toISOString(), 64),
    verifiedLive: input.verifiedLive === true,
  };
}

function isValidStoredRecord(raw: unknown): raw is ExperienceBenchmarkRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    typeof r.genre === 'string' &&
    typeof r.taskCategory === 'string' &&
    typeof r.model === 'string' &&
    typeof r.capabilityVersion === 'string' &&
    typeof r.promptVersion === 'string' &&
    typeof r.workflowVersion === 'string' &&
    typeof r.shotDurationSec === 'number' &&
    Number.isFinite(r.shotDurationSec) &&
    typeof r.actionComplexity === 'string' &&
    typeof r.referenceStrategy === 'string' &&
    typeof r.expectedResult === 'string' &&
    typeof r.observedResult === 'string' &&
    typeof r.creditCost === 'number' &&
    Number.isFinite(r.creditCost) &&
    typeof r.renderLatencyMs === 'number' &&
    Number.isFinite(r.renderLatencyMs) &&
    Array.isArray(r.evidenceRefs) &&
    typeof r.commitSha === 'string' &&
    typeof r.recordedAt === 'string' &&
    typeof r.verifiedLive === 'boolean'
  );
}

export function readBenchmarkExperiences(storage?: ReadableStore): ExperienceBenchmarkRecord[] {
  const store = resolveReadableStore(storage);
  const raw = store.getItem(EXPERIENCE_MEMORY_STORAGE_KEY);
  if (!raw) return [];
  if (byteLength(raw) > MAX_BYTES) {
    throw new Error('EXPERIENCE_MEMORY_LIMIT_EXCEEDED');
  }
  const parsed = JSON.parse(raw) as Partial<ExperienceJournal>;
  if (
    !parsed ||
    parsed.version !== 1 ||
    parsed.learningMechanism !== 'prompt_skill_engine_calibration' ||
    !Array.isArray(parsed.records) ||
    parsed.records.length > MAX_ENTRIES ||
    !parsed.records.every(isValidStoredRecord)
  ) {
    throw new Error('INVALID_EXPERIENCE_MEMORY_JOURNAL');
  }
  return parsed.records;
}

export function recordBenchmarkExperience(
  input: ExperienceBenchmarkInput,
  storage?: WritableStore,
): ExperienceBenchmarkRecord {
  const store = resolveWritableStore(storage);
  const existing = readBenchmarkExperiences(store);
  const sanitized = sanitizeRecord(input);
  const deduped = existing.filter((r) => r.id !== sanitized.id);
  let records = [...deduped, sanitized].slice(-MAX_ENTRIES);

  let journal: ExperienceJournal = {
    version: 1,
    learningMechanism: 'prompt_skill_engine_calibration',
    records,
  };
  let encoded = JSON.stringify(journal);

  while (byteLength(encoded) > MAX_BYTES && records.length > 1) {
    records = records.slice(1);
    journal = {
      version: 1,
      learningMechanism: 'prompt_skill_engine_calibration',
      records,
    };
    encoded = JSON.stringify(journal);
  }

  if (byteLength(encoded) > MAX_BYTES) {
    throw new Error('EXPERIENCE_RECORD_EXCEEDS_MAX_BYTES');
  }

  try {
    store.setItem(EXPERIENCE_MEMORY_STORAGE_KEY, encoded);
  } catch (err) {
    if (!storage) {
      inMemoryFallbackRaw = encoded;
    } else {
      throw err;
    }
  }
  return sanitized;
}

export function clearExperienceMemory(storage?: WritableStore): void {
  inMemoryFallbackRaw = null;
  const store = resolveWritableStore(storage);
  try {
    if (typeof store.removeItem === 'function') {
      store.removeItem(EXPERIENCE_MEMORY_STORAGE_KEY);
    } else {
      store.setItem(
        EXPERIENCE_MEMORY_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          learningMechanism: 'prompt_skill_engine_calibration',
          records: [],
        } satisfies ExperienceJournal),
      );
    }
  } catch {
    // Ignore storage removal errors in restricted environments.
  }
}

function isCleanPassRecord(record: ExperienceBenchmarkRecord): boolean {
  if (record.failureClassification && record.failureClassification.trim().length > 0) {
    return false;
  }
  return !EXPLICIT_FAIL_OBSERVATION_RE.test(record.observedResult.trim());
}

function hasVerifiedEvidenceRefs(record: ExperienceBenchmarkRecord): boolean {
  return record.evidenceRefs.some((ref) => ref.trim().length > 0);
}

function isVerifiedEvidenceRecord(record: ExperienceBenchmarkRecord): boolean {
  return record.verifiedLive === true && hasVerifiedEvidenceRefs(record);
}

function deduplicateIndependentVerified(records: ExperienceBenchmarkRecord[]): ExperienceBenchmarkRecord[] {
  const seen = new Set<string>();
  const unique: ExperienceBenchmarkRecord[] = [];
  for (const r of records) {
    if (!isVerifiedEvidenceRecord(r)) continue;
    const evidenceSig = r.evidenceRefs
      .map((x) => x.trim())
      .filter(Boolean)
      .sort()
      .join('|');
    const key = evidenceSig || r.id;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(r);
  }
  return unique;
}

function determineHoldReason(
  allGroupRecords: ExperienceBenchmarkRecord[],
  verifiedConsistentCount: number,
  minEvidenceCount: number,
): HypothesisHoldReason {
  const liveRecords = allGroupRecords.filter((r) => r.verifiedLive);
  if (liveRecords.length === 0) return 'UNVERIFIED_OFFLINE_ONLY';
  if (liveRecords.every((r) => !hasVerifiedEvidenceRefs(r))) return 'MISSING_EVIDENCE_REFS';
  if (verifiedConsistentCount < minEvidenceCount) return 'SINGLE_RENDER_ONLY';
  return 'INCONSISTENT_OUTCOME_RATE';
}

function roundRate(num: number): number {
  return Math.round(num * 1000) / 1000;
}

export function synthesizeExperienceKnowledge(
  recordsInput?: readonly ExperienceBenchmarkRecord[],
  options: {
    minEvidenceCount?: number;
    minConsistencyRate?: number;
    storage?: ReadableStore;
  } = {},
): SynthesizedExperienceKnowledge {
  const minEvidenceCount = Math.max(2, options.minEvidenceCount ?? MIN_PROMOTION_EVIDENCE_COUNT);
  const minConsistencyRate = options.minConsistencyRate ?? MIN_PROMOTION_CONSISTENCY_RATE;
  const records = recordsInput ? [...recordsInput] : readBenchmarkExperiences(options.storage);

  const provenPromptPatterns: ProvenPromptPattern[] = [];
  const failurePatterns: FailurePatternEntry[] = [];
  const modelSpecificLimitations: ModelLimitationEntry[] = [];
  const timingRecommendations: TimingRecommendationEntry[] = [];
  const genreWorkflowStrategies: GenreWorkflowStrategyEntry[] = [];
  const successfulRepairPatterns: SuccessfulRepairPatternEntry[] = [];
  const unverifiedHypotheses: UnverifiedHypothesisEntry[] = [];
  const addedHypothesisIds = new Set<string>();

  const pushHypothesis = (entry: UnverifiedHypothesisEntry) => {
    if (addedHypothesisIds.has(entry.id)) return;
    addedHypothesisIds.add(entry.id);
    unverifiedHypotheses.push(entry);
  };

  // 1. Proven Prompt Patterns: grouped by (genre, taskCategory, promptVersion)
  const promptGroups = new Map<string, ExperienceBenchmarkRecord[]>();
  for (const r of records) {
    const k = `${normalizeToken(r.genre)}::${normalizeToken(r.taskCategory)}::${normalizeToken(r.promptVersion)}`;
    (promptGroups.get(k) ?? promptGroups.set(k, []).get(k)!).push(r);
  }
  for (const [groupKey, group] of promptGroups) {
    const sample = group[0];
    const verified = deduplicateIndependentVerified(group);
    const verifiedPasses = verified.filter(isCleanPassRecord);
    const unverifiedPasses = group.filter((r) => !isVerifiedEvidenceRecord(r) && isCleanPassRecord(r));
    if (verifiedPasses.length === 0 && unverifiedPasses.length === 0) continue;

    const rate = verified.length > 0 ? roundRate(verifiedPasses.length / verified.length) : 0;
    if (verifiedPasses.length >= minEvidenceCount && rate >= minConsistencyRate) {
      provenPromptPatterns.push({
        id: `prompt:${groupKey}`,
        status: 'verified',
        genre: sample.genre,
        taskCategory: sample.taskCategory,
        promptVersion: sample.promptVersion,
        recommendedReferenceStrategy: verifiedPasses[0].referenceStrategy,
        summary: `Prompt pattern ${sample.promptVersion} consistently succeeds for ${sample.genre}/${sample.taskCategory} (${verifiedPasses.length}/${verified.length} verified runs).`,
        evidenceCount: verifiedPasses.length,
        consistencyRate: rate,
        evidenceIds: verifiedPasses.map((r) => r.id),
      });
    } else {
      pushHypothesis({
        id: `hyp:prompt:${groupKey}`,
        status: 'hypothesis',
        targetBucket: 'provenPromptPatterns',
        genre: sample.genre,
        taskCategory: sample.taskCategory,
        model: sample.model,
        summary: `Candidate prompt pattern ${sample.promptVersion} for ${sample.genre}/${sample.taskCategory} awaits >= ${minEvidenceCount} corroborated live renders.`,
        evidenceCount: verifiedPasses.length,
        unverifiedCount: unverifiedPasses.length,
        consistencyRate: rate,
        holdReason: determineHoldReason(group, verifiedPasses.length, minEvidenceCount),
        evidenceIds: [...verifiedPasses, ...unverifiedPasses].map((r) => r.id),
      });
    }
  }

  // 2. Failure Patterns: grouped by (genre, taskCategory, actionComplexity, failureClassification)
  const failureConditionGroups = new Map<string, ExperienceBenchmarkRecord[]>();
  for (const r of records) {
    const condKey = `${normalizeToken(r.genre)}::${normalizeToken(r.taskCategory)}::${normalizeToken(r.actionComplexity)}`;
    (failureConditionGroups.get(condKey) ?? failureConditionGroups.set(condKey, []).get(condKey)!).push(r);
  }
  const failureCandidates = new Map<string, { condKey: string; records: ExperienceBenchmarkRecord[] }>();
  for (const r of records) {
    if (!r.failureClassification) continue;
    const condKey = `${normalizeToken(r.genre)}::${normalizeToken(r.taskCategory)}::${normalizeToken(r.actionComplexity)}`;
    const failKey = `${condKey}::${normalizeToken(r.failureClassification)}`;
    const bucket = failureCandidates.get(failKey) ?? { condKey, records: [] };
    bucket.records.push(r);
    failureCandidates.set(failKey, bucket);
  }
  for (const [failKey, { condKey, records: failRecs }] of failureCandidates) {
    const sample = failRecs[0];
    const condRecords = failureConditionGroups.get(condKey) ?? failRecs;
    const verifiedCond = deduplicateIndependentVerified(condRecords);
    const verifiedFail = deduplicateIndependentVerified(failRecs);
    const unverifiedFail = failRecs.filter((r) => !isVerifiedEvidenceRecord(r));
    const rate = verifiedCond.length > 0 ? roundRate(verifiedFail.length / verifiedCond.length) : 0;

    if (verifiedFail.length >= minEvidenceCount && rate >= minConsistencyRate) {
      failurePatterns.push({
        id: `failure:${failKey}`,
        status: 'verified',
        genre: sample.genre,
        taskCategory: sample.taskCategory,
        actionComplexity: sample.actionComplexity,
        failureClassification: sample.failureClassification!,
        summary: `Recurring failure ${sample.failureClassification} on ${sample.genre}/${sample.taskCategory} (${sample.actionComplexity}) across ${verifiedFail.length}/${verifiedCond.length} verified runs.`,
        evidenceCount: verifiedFail.length,
        consistencyRate: rate,
        evidenceIds: verifiedFail.map((r) => r.id),
      });
    } else {
      pushHypothesis({
        id: `hyp:failure:${failKey}`,
        status: 'hypothesis',
        targetBucket: 'failurePatterns',
        genre: sample.genre,
        taskCategory: sample.taskCategory,
        model: sample.model,
        summary: `Observed failure ${sample.failureClassification} on ${sample.genre}/${sample.taskCategory} (${sample.actionComplexity}) remains unpromoted (${verifiedFail.length} verified).`,
        evidenceCount: verifiedFail.length,
        unverifiedCount: unverifiedFail.length,
        consistencyRate: rate,
        holdReason: determineHoldReason(failRecs, verifiedFail.length, minEvidenceCount),
        evidenceIds: failRecs.map((r) => r.id),
      });
    }
  }

  // 3. Model-Specific Limitations: grouped by (model, capabilityVersion, taskCategory, failureClassification)
  const modelCondGroups = new Map<string, ExperienceBenchmarkRecord[]>();
  for (const r of records) {
    const mk = `${normalizeToken(r.model)}::${normalizeToken(r.capabilityVersion)}::${normalizeToken(r.taskCategory)}::${normalizeToken(r.actionComplexity)}`;
    (modelCondGroups.get(mk) ?? modelCondGroups.set(mk, []).get(mk)!).push(r);
  }
  const modelLimCandidates = new Map<string, { mk: string; records: ExperienceBenchmarkRecord[] }>();
  for (const r of records) {
    if (!r.failureClassification) continue;
    const mk = `${normalizeToken(r.model)}::${normalizeToken(r.capabilityVersion)}::${normalizeToken(r.taskCategory)}::${normalizeToken(r.actionComplexity)}`;
    const lk = `${mk}::${normalizeToken(r.failureClassification)}`;
    const entry = modelLimCandidates.get(lk) ?? { mk, records: [] };
    entry.records.push(r);
    modelLimCandidates.set(lk, entry);
  }
  for (const [lk, { mk, records: limRecs }] of modelLimCandidates) {
    const sample = limRecs[0];
    const condAll = modelCondGroups.get(mk) ?? limRecs;
    const verifiedCond = deduplicateIndependentVerified(condAll);
    const verifiedLim = deduplicateIndependentVerified(limRecs);
    const unverifiedLim = limRecs.filter((r) => !isVerifiedEvidenceRecord(r));
    const rate = verifiedCond.length > 0 ? roundRate(verifiedLim.length / verifiedCond.length) : 0;

    if (verifiedLim.length >= minEvidenceCount && rate >= minConsistencyRate) {
      modelSpecificLimitations.push({
        id: `modellim:${lk}`,
        status: 'verified',
        model: sample.model,
        capabilityVersion: sample.capabilityVersion,
        taskCategory: sample.taskCategory,
        failureClassification: sample.failureClassification!,
        summary: `${sample.model} (${sample.capabilityVersion}) exhibits ${sample.failureClassification} on ${sample.taskCategory} (${sample.actionComplexity}) in ${verifiedLim.length}/${verifiedCond.length} verified runs.`,
        evidenceCount: verifiedLim.length,
        consistencyRate: rate,
        evidenceIds: verifiedLim.map((r) => r.id),
      });
    } else {
      pushHypothesis({
        id: `hyp:modellim:${lk}`,
        status: 'hypothesis',
        targetBucket: 'modelSpecificLimitations',
        genre: sample.genre,
        taskCategory: sample.taskCategory,
        model: sample.model,
        summary: `Suspected model limitation ${sample.failureClassification} on ${sample.model} for ${sample.taskCategory} awaits corroboration.`,
        evidenceCount: verifiedLim.length,
        unverifiedCount: unverifiedLim.length,
        consistencyRate: rate,
        holdReason: determineHoldReason(limRecs, verifiedLim.length, minEvidenceCount),
        evidenceIds: limRecs.map((r) => r.id),
      });
    }
  }

  // 4. Timing Recommendations: grouped by (genre, taskCategory, actionComplexity)
  const timingGroups = new Map<string, ExperienceBenchmarkRecord[]>();
  for (const r of records) {
    const tk = `${normalizeToken(r.genre)}::${normalizeToken(r.taskCategory)}::${normalizeToken(r.actionComplexity)}`;
    (timingGroups.get(tk) ?? timingGroups.set(tk, []).get(tk)!).push(r);
  }
  for (const [tk, group] of timingGroups) {
    const sample = group[0];
    const verified = deduplicateIndependentVerified(group);
    const verifiedPasses = verified.filter(isCleanPassRecord);
    const unverifiedPasses = group.filter((r) => !isVerifiedEvidenceRecord(r) && isCleanPassRecord(r));
    if (verifiedPasses.length === 0 && unverifiedPasses.length === 0) continue;

    const minPassSec = verifiedPasses.length
      ? Math.min(...verifiedPasses.map((r) => r.shotDurationSec))
      : Math.min(...unverifiedPasses.map((r) => r.shotDurationSec));
    const atOrAboveDuration = verified.filter((r) => r.shotDurationSec >= minPassSec);
    const rate = atOrAboveDuration.length > 0 ? roundRate(verifiedPasses.length / atOrAboveDuration.length) : 0;

    if (verifiedPasses.length >= minEvidenceCount && rate >= minConsistencyRate) {
      const sortedDurations = verifiedPasses.map((r) => r.shotDurationSec).sort((a, b) => a - b);
      const medianSec = sortedDurations[Math.floor(sortedDurations.length / 2)];
      timingRecommendations.push({
        id: `timing:${tk}`,
        status: 'verified',
        genre: sample.genre,
        taskCategory: sample.taskCategory,
        actionComplexity: sample.actionComplexity,
        minVerifiedDurationSec: minPassSec,
        recommendedDurationSec: medianSec,
        summary: `Recommend >= ${medianSec}s (min verified ${minPassSec}s) for ${sample.genre}/${sample.taskCategory} (${sample.actionComplexity}) based on ${verifiedPasses.length} verified runs.`,
        evidenceCount: verifiedPasses.length,
        consistencyRate: rate,
        evidenceIds: verifiedPasses.map((r) => r.id),
      });
    } else {
      pushHypothesis({
        id: `hyp:timing:${tk}`,
        status: 'hypothesis',
        targetBucket: 'timingRecommendations',
        genre: sample.genre,
        taskCategory: sample.taskCategory,
        model: sample.model,
        summary: `Provisional timing ~${minPassSec}s for ${sample.genre}/${sample.taskCategory} (${sample.actionComplexity}) awaits >= ${minEvidenceCount} verified renders.`,
        evidenceCount: verifiedPasses.length,
        unverifiedCount: unverifiedPasses.length,
        consistencyRate: rate,
        holdReason: determineHoldReason(group, verifiedPasses.length, minEvidenceCount),
        evidenceIds: [...verifiedPasses, ...unverifiedPasses].map((r) => r.id),
      });
    }
  }

  // 5. Genre Workflow Strategies: grouped by (genre, workflowVersion, referenceStrategy, model)
  const strategyGroups = new Map<string, ExperienceBenchmarkRecord[]>();
  for (const r of records) {
    const sk = `${normalizeToken(r.genre)}::${normalizeToken(r.workflowVersion)}::${normalizeToken(r.referenceStrategy)}::${normalizeToken(r.model)}`;
    (strategyGroups.get(sk) ?? strategyGroups.set(sk, []).get(sk)!).push(r);
  }
  for (const [sk, group] of strategyGroups) {
    const sample = group[0];
    const verified = deduplicateIndependentVerified(group);
    const verifiedPasses = verified.filter(isCleanPassRecord);
    const unverifiedPasses = group.filter((r) => !isVerifiedEvidenceRecord(r) && isCleanPassRecord(r));
    if (verifiedPasses.length === 0 && unverifiedPasses.length === 0) continue;

    const rate = verified.length > 0 ? roundRate(verifiedPasses.length / verified.length) : 0;
    if (verifiedPasses.length >= minEvidenceCount && rate >= minConsistencyRate) {
      const avgCredits =
        Math.round(
          (verifiedPasses.reduce((sum, r) => sum + r.creditCost, 0) / verifiedPasses.length) * 100,
        ) / 100;
      const avgLatency = Math.round(
        verifiedPasses.reduce((sum, r) => sum + r.renderLatencyMs, 0) / verifiedPasses.length,
      );
      genreWorkflowStrategies.push({
        id: `strategy:${sk}`,
        status: 'verified',
        genre: sample.genre,
        referenceStrategy: sample.referenceStrategy,
        model: sample.model,
        workflowVersion: verifiedPasses.at(-1)!.workflowVersion,
        avgCreditCost: avgCredits,
        avgRenderLatencyMs: avgLatency,
        summary: `Strategy ${sample.referenceStrategy} on ${sample.model} verified for ${sample.genre} (${verifiedPasses.length}/${verified.length} runs, avg ${avgCredits} credits).`,
        evidenceCount: verifiedPasses.length,
        consistencyRate: rate,
        evidenceIds: verifiedPasses.map((r) => r.id),
      });
    } else {
      pushHypothesis({
        id: `hyp:strategy:${sk}`,
        status: 'hypothesis',
        targetBucket: 'genreWorkflowStrategies',
        genre: sample.genre,
        taskCategory: sample.taskCategory,
        model: sample.model,
        summary: `Candidate workflow strategy ${sample.referenceStrategy} on ${sample.model} for ${sample.genre} remains a hypothesis.`,
        evidenceCount: verifiedPasses.length,
        unverifiedCount: unverifiedPasses.length,
        consistencyRate: rate,
        holdReason: determineHoldReason(group, verifiedPasses.length, minEvidenceCount),
        evidenceIds: [...verifiedPasses, ...unverifiedPasses].map((r) => r.id),
      });
    }
  }

  // 6. Successful Repair Patterns: grouped by (failureClassification, repairStrategy)
  const repairGroups = new Map<string, ExperienceBenchmarkRecord[]>();
  for (const r of records) {
    if (!r.repairStrategy || !r.repairOutcome || r.repairOutcome === 'not_attempted') continue;
    const rk = `${normalizeToken(r.failureClassification ?? 'unclassified')}::${normalizeToken(r.repairStrategy)}`;
    (repairGroups.get(rk) ?? repairGroups.set(rk, []).get(rk)!).push(r);
  }
  for (const [rk, group] of repairGroups) {
    const sample = group[0];
    const verified = deduplicateIndependentVerified(group);
    const verifiedImproved = verified.filter((r) => r.repairOutcome === 'improved');
    const unverifiedImproved = group.filter(
      (r) => !isVerifiedEvidenceRecord(r) && r.repairOutcome === 'improved',
    );
    const rate = verified.length > 0 ? roundRate(verifiedImproved.length / verified.length) : 0;

    if (verifiedImproved.length >= minEvidenceCount && rate >= minConsistencyRate) {
      successfulRepairPatterns.push({
        id: `repair:${rk}`,
        status: 'verified',
        failureClassification: sample.failureClassification ?? 'UNCLASSIFIED',
        repairStrategy: sample.repairStrategy!,
        summary: `Repair strategy ${sample.repairStrategy} resolved ${sample.failureClassification ?? 'UNCLASSIFIED'} in ${verifiedImproved.length}/${verified.length} verified attempts.`,
        evidenceCount: verifiedImproved.length,
        consistencyRate: rate,
        evidenceIds: verifiedImproved.map((r) => r.id),
      });
    } else {
      pushHypothesis({
        id: `hyp:repair:${rk}`,
        status: 'hypothesis',
        targetBucket: 'successfulRepairPatterns',
        genre: sample.genre,
        taskCategory: sample.taskCategory,
        model: sample.model,
        summary: `Repair candidate ${sample.repairStrategy} for ${sample.failureClassification ?? 'UNCLASSIFIED'} has ${verifiedImproved.length}/${verified.length} verified improvements (rate ${rate}).`,
        evidenceCount: verifiedImproved.length,
        unverifiedCount: unverifiedImproved.length,
        consistencyRate: rate,
        holdReason: determineHoldReason(group, verifiedImproved.length, minEvidenceCount),
        evidenceIds: group.map((r) => r.id),
      });
    }
  }

  return {
    learningMechanism: 'prompt_skill_engine_calibration',
    claimsModelWeightFineTuning: false,
    promotionPolicy: {
      minEvidenceCount,
      minConsistencyRate,
      requiresVerifiedLive: true,
    },
    totalRecords: records.length,
    verifiedLiveRecords: deduplicateIndependentVerified(records).length,
    provenPromptPatterns,
    failurePatterns,
    modelSpecificLimitations,
    timingRecommendations,
    genreWorkflowStrategies,
    successfulRepairPatterns,
    unverifiedHypotheses,
  };
}

export function queryExperiencePriors(
  query: ExperiencePriorsQuery = {},
  storage?: ReadableStore,
): ExperiencePriorsResult {
  const all = readBenchmarkExperiences(storage);
  const genreFilter = query.genre ? normalizeToken(query.genre) : undefined;
  const taskFilter = query.taskCategory ? normalizeToken(query.taskCategory) : undefined;
  const modelFilter = query.model ? normalizeToken(query.model) : undefined;

  const filtered = all.filter((r) => {
    if (genreFilter && normalizeToken(r.genre) !== genreFilter) return false;
    if (taskFilter && normalizeToken(r.taskCategory) !== taskFilter) return false;
    if (modelFilter && normalizeToken(r.model) !== modelFilter) return false;
    return true;
  });

  const limit =
    typeof query.limit === 'number' && Number.isFinite(query.limit) && query.limit > 0
      ? Math.min(MAX_ENTRIES, Math.floor(query.limit))
      : 50;

  const synthesized = synthesizeExperienceKnowledge(filtered);
  return {
    ...synthesized,
    query,
    totalMatchingRecords: filtered.length,
    matchingRecords: filtered.slice(-limit),
  };
}
