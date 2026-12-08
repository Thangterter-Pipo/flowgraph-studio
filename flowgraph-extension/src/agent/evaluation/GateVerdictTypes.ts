import { redactSensitiveText } from '../../shared/security';

// ---------------------------------------------------------------------------
// 6-Tier Verification Model (Sections 11 & 16)
// ---------------------------------------------------------------------------

export type RenderSuccessTierStatus = 'PASS' | 'FAIL';
export type TechnicalTierStatus = 'PASS' | 'FAIL' | 'UNVERIFIED';
export type SemanticTierStatus = 'PASS' | 'FAIL' | 'REVIEW_REQUIRED' | 'UNVERIFIED';
export type ProductionAcceptanceTierStatus = 'PASS' | 'NOT_CLEARED' | 'UNVERIFIED';

export interface SixTierVerification {
  /** Tier 1: Did the provider render succeed with valid project-bound mediaId provenance? */
  renderSuccess: RenderSuccessTierStatus;
  /** Tier 2: Is the media payload decodable, non-empty, and non-black? */
  technical: TechnicalTierStatus;
  /** Tier 3: Do visible objects, actors, placement, containment, setting, and negative constraints match? */
  content: SemanticTierStatus;
  /** Tier 4: Is the material/action state valid (no premature completion on start frame; expected end state reached on end frame)? */
  stateTransition: SemanticTierStatus;
  /** Tier 5: Do locked wardrobe/identity/vessel attributes and cross-shot preconditions hold? */
  continuity: SemanticTierStatus;
  /** Tier 6: Production signoff clearance ('NOT_CLEARED' when any gate fails/requires review; 'UNVERIFIED' on single-frame pass until full film QC). */
  productionAcceptance: ProductionAcceptanceTierStatus;
}

export type GateDecisionStatus = 'PASS' | 'BLOCKED' | 'REVIEW_REQUIRED';
export type QualityGateType = 'start_frame' | 'end_state';
export type GateCheckItemStatus = 'PASS' | 'FAIL' | 'REVIEW_REQUIRED' | 'NOT_APPLICABLE' | 'UNVERIFIED';

export const START_FRAME_CHECKLIST_KEYS = [
  'character',
  'wardrobe',
  'objects',
  'countableQuantity',
  'spatialPlacement',
  'container',
  'materialState',
  'tools',
  'setting',
  'cameraAngle',
  'negativeConstraints',
  'noPrematureCompletion',
] as const;

export type StartFrameChecklistKey = (typeof START_FRAME_CHECKLIST_KEYS)[number];

export interface GateCheckedItems {
  character: GateCheckItemStatus;
  wardrobe: GateCheckItemStatus;
  objects: GateCheckItemStatus;
  countableQuantity: GateCheckItemStatus;
  spatialPlacement: GateCheckItemStatus;
  container: GateCheckItemStatus;
  materialState: GateCheckItemStatus;
  tools: GateCheckItemStatus;
  setting: GateCheckItemStatus;
  cameraAngle: GateCheckItemStatus;
  negativeConstraints: GateCheckItemStatus;
  noPrematureCompletion: GateCheckItemStatus;
}

export type GateFindingCategory =
  | StartFrameChecklistKey
  | 'provenance'
  | 'technical'
  | 'state_transition'
  | 'continuity'
  | 'precondition'
  | 'vision_unavailable';

export interface GateFinding {
  category: GateFindingCategory;
  severity: 'high' | 'medium' | 'low';
  expected?: string;
  observed: string;
  suggestion: string;
  blocking: boolean;
}

export interface QualityGateReceipt {
  gateType: QualityGateType;
  projectId: string;
  nodeId: string;
  mediaId: string;
  mediaFingerprint?: string;
  promptFingerprint?: string;
  verdict: GateDecisionStatus;
  code: string;
  tiers: SixTierVerification;
  checkedItems: GateCheckedItems;
  findings: GateFinding[];
  suggestedRepair?: string;
  checkedAt: number;
  evidenceSummary: string;
  sourceShotNodeId?: string;
  downstreamNodeIds?: string[];
  model?: string;
}

// ---------------------------------------------------------------------------
// Project-Level Gate Expectations Metadata (Optional localStorage config)
// ---------------------------------------------------------------------------

export interface ExpectedStartStateSpec {
  prompt?: string;
  character?: string | string[];
  wardrobeLocks?: string[] | Record<string, string>;
  hardConstraints?: string[];
  requiredObjects?: string[];
  countableQuantities?: Array<{ item: string; min?: number; max?: number; exact?: number }> | string[];
  spatialContainment?: string | string[];
  containerMaterialAssertions?: string[];
  materialStates?: string[];
  tools?: string[];
  setting?: string;
  cameraAngle?: string;
  negativeConstraints?: string[];
  forbiddenPrematureCompletion?: string[];
}

export interface ExpectedShotEndStateSpec {
  shotPrompt?: string;
  expectedEndState?: string | string[];
  requiredCompletedActions?: string[];
  objectEndStates?: Record<string, string> | string[];
  character?: string | string[];
  wardrobeLocks?: string[] | Record<string, string>;
  hardConstraints?: string[];
  negativeConstraints?: string[];
}

export interface NextShotPreconditionsSpec {
  nextShotNodeId?: string;
  requiredPreconditions?: string[];
  boundaryType?: 'continuous' | 'same_scene_cut' | 'scene_jump';
  spatialHandoff?: string[];
  forbiddenCarryover?: string[];
}

export interface ProjectQualityGateConfig {
  startFrameGateEnabled?: boolean;
  endStateGateEnabled?: boolean;
  expectedStartStates?: Record<string, ExpectedStartStateSpec>;
  expectedEndStates?: Record<string, ExpectedShotEndStateSpec>;
  nextShotPreconditions?: Record<string, NextShotPreconditionsSpec>;
}

// ---------------------------------------------------------------------------
// Checklist & 6-Tier Helpers
// ---------------------------------------------------------------------------

export function createDefaultCheckedItems(
  defaultStatus: GateCheckItemStatus = 'UNVERIFIED',
): GateCheckedItems {
  return {
    character: defaultStatus,
    wardrobe: defaultStatus,
    objects: defaultStatus,
    countableQuantity: defaultStatus,
    spatialPlacement: defaultStatus,
    container: defaultStatus,
    materialState: defaultStatus,
    tools: defaultStatus,
    setting: defaultStatus,
    cameraAngle: defaultStatus,
    negativeConstraints: defaultStatus,
    noPrematureCompletion: defaultStatus,
  };
}

export function computeProductionAcceptanceTier(
  tiers: Omit<SixTierVerification, 'productionAcceptance'>,
  fullProductionVerified = false,
): ProductionAcceptanceTierStatus {
  if (
    tiers.renderSuccess === 'FAIL'
    || tiers.technical === 'FAIL'
    || tiers.content === 'FAIL'
    || tiers.content === 'REVIEW_REQUIRED'
    || tiers.stateTransition === 'FAIL'
    || tiers.stateTransition === 'REVIEW_REQUIRED'
    || tiers.continuity === 'FAIL'
    || tiers.continuity === 'REVIEW_REQUIRED'
  ) {
    return 'NOT_CLEARED';
  }
  if (
    fullProductionVerified
    && tiers.renderSuccess === 'PASS'
    && tiers.technical === 'PASS'
    && tiers.content === 'PASS'
    && tiers.stateTransition === 'PASS'
    && tiers.continuity === 'PASS'
  ) {
    return 'PASS';
  }
  return 'UNVERIFIED';
}

// ---------------------------------------------------------------------------
// Safe Sanitization & Per-Project Receipt Persistence
// ---------------------------------------------------------------------------

export const QUALITY_GATE_RECEIPTS_PREFIX = 'flowgraph.qualityGateReceipts.v1.';
export const QUALITY_GATE_CONFIG_PREFIX = 'flowgraph.qualityGateConfig.v1.';
const MAX_RECEIPTS_PER_PROJECT = 120;
const MAX_STORAGE_CHARS = 512_000;

export type GateStorageLike = Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'setItem' | 'removeItem'>>;

const memoryFallbackStorage = new Map<string, string>();

function sanitizeSafeText(raw: string | undefined, maxLen = 800): string {
  if (!raw || typeof raw !== 'string') return '';
  const withoutDataUrls = raw.replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+/gi, '[DATA_URL_REDACTED]');
  const withoutSignedQuery = withoutDataUrls.replace(/https?:\/\/[^\s"'<>]+/gi, '[MEDIA_URL_REDACTED]');
  return redactSensitiveText(withoutSignedQuery).trim().slice(0, maxLen);
}

export function qualityGateStorageKey(projectId: string): string {
  const trimmed = String(projectId ?? '').trim();
  if (!/^[\w.:-]{1,128}$/.test(trimmed)) {
    throw new Error('INVALID_GATE_PROJECT_ID');
  }
  return QUALITY_GATE_RECEIPTS_PREFIX + trimmed;
}

export function qualityGateConfigStorageKey(projectId: string): string {
  const trimmed = String(projectId ?? '').trim();
  if (!/^[\w.:-]{1,128}$/.test(trimmed)) {
    throw new Error('INVALID_GATE_PROJECT_ID');
  }
  return QUALITY_GATE_CONFIG_PREFIX + trimmed;
}

function resolveStorage(explicit?: GateStorageLike): GateStorageLike | undefined {
  if (explicit) return explicit;
  try {
    if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') {
      return localStorage;
    }
  } catch {
    // localStorage access denied in sandboxed context; fall back to memory map.
  }
  return undefined;
}

function readRawKey(key: string, explicit?: GateStorageLike): string | null {
  const store = resolveStorage(explicit);
  if (store) {
    try {
      const value = store.getItem(key);
      if (value !== null) return value;
    } catch {
      // Fall back to in-memory map if storage throws.
    }
  }
  return memoryFallbackStorage.get(key) ?? null;
}

function writeRawKey(key: string, value: string, explicit?: GateStorageLike): void {
  const store = resolveStorage(explicit);
  if (store && typeof store.setItem === 'function') {
    try {
      store.setItem(key, value);
      memoryFallbackStorage.set(key, value);
      return;
    } catch {
      // Fall back to in-memory map on quota/security exceptions.
    }
  }
  memoryFallbackStorage.set(key, value);
}

function removeRawKey(key: string, explicit?: GateStorageLike): void {
  const store = resolveStorage(explicit);
  if (store && typeof store.removeItem === 'function') {
    try {
      store.removeItem(key);
    } catch {
      // Ignore storage removal errors.
    }
  }
  memoryFallbackStorage.delete(key);
}

const VALID_GATE_TYPES = new Set<string>(['start_frame', 'end_state']);
const VALID_DECISIONS = new Set<string>(['PASS', 'BLOCKED', 'REVIEW_REQUIRED']);
const VALID_RENDER_TIERS = new Set<string>(['PASS', 'FAIL']);
const VALID_TECH_TIERS = new Set<string>(['PASS', 'FAIL', 'UNVERIFIED']);
const VALID_SEMANTIC_TIERS = new Set<string>(['PASS', 'FAIL', 'REVIEW_REQUIRED', 'UNVERIFIED']);
const VALID_PROD_TIERS = new Set<string>(['PASS', 'NOT_CLEARED', 'UNVERIFIED']);
const VALID_ITEM_STATUS = new Set<string>(['PASS', 'FAIL', 'REVIEW_REQUIRED', 'NOT_APPLICABLE', 'UNVERIFIED']);

function isValidStoredReceipt(item: unknown, projectId: string): item is QualityGateReceipt {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const r = item as Record<string, unknown>;
  if (!VALID_GATE_TYPES.has(String(r.gateType))) return false;
  if (r.projectId !== projectId) return false;
  if (typeof r.nodeId !== 'string' || !r.nodeId.trim() || r.nodeId.length > 128) return false;
  if (typeof r.mediaId !== 'string' || r.mediaId.length > 256) return false;
  if (!VALID_DECISIONS.has(String(r.verdict))) return false;
  if (typeof r.code !== 'string' || !r.code.trim() || r.code.length > 120) return false;
  if (!Number.isFinite(r.checkedAt)) return false;
  if (typeof r.evidenceSummary !== 'string' || r.evidenceSummary.length > 1600) return false;
  if (!r.tiers || typeof r.tiers !== 'object' || Array.isArray(r.tiers)) return false;
  const t = r.tiers as Record<string, unknown>;
  if (
    !VALID_RENDER_TIERS.has(String(t.renderSuccess))
    || !VALID_TECH_TIERS.has(String(t.technical))
    || !VALID_SEMANTIC_TIERS.has(String(t.content))
    || !VALID_SEMANTIC_TIERS.has(String(t.stateTransition))
    || !VALID_SEMANTIC_TIERS.has(String(t.continuity))
    || !VALID_PROD_TIERS.has(String(t.productionAcceptance))
  ) {
    return false;
  }
  if (!r.checkedItems || typeof r.checkedItems !== 'object' || Array.isArray(r.checkedItems)) return false;
  const ci = r.checkedItems as Record<string, unknown>;
  for (const k of START_FRAME_CHECKLIST_KEYS) {
    if (!VALID_ITEM_STATUS.has(String(ci[k]))) return false;
  }
  if (!Array.isArray(r.findings) || r.findings.length > 32) return false;
  return true;
}

export function sanitizeQualityGateReceipt(receipt: QualityGateReceipt): QualityGateReceipt {
  const sanitizedFindings: GateFinding[] = receipt.findings.slice(0, 24).map((f) => ({
    category: f.category,
    severity: f.severity,
    ...(f.expected !== undefined ? { expected: sanitizeSafeText(f.expected, 400) } : {}),
    observed: sanitizeSafeText(f.observed, 600) || 'Unspecified observation.',
    suggestion: sanitizeSafeText(f.suggestion, 600),
    blocking: Boolean(f.blocking),
  }));
  return {
    gateType: receipt.gateType,
    projectId: receipt.projectId.trim(),
    nodeId: receipt.nodeId.trim(),
    mediaId: receipt.mediaId.trim().slice(0, 256),
    ...(receipt.mediaFingerprint ? { mediaFingerprint: sanitizeSafeText(receipt.mediaFingerprint, 128) } : {}),
    ...(receipt.promptFingerprint ? { promptFingerprint: sanitizeSafeText(receipt.promptFingerprint, 128) } : {}),
    verdict: receipt.verdict,
    code: sanitizeSafeText(receipt.code, 100) || 'GATE_EVALUATED',
    tiers: { ...receipt.tiers },
    checkedItems: { ...receipt.checkedItems },
    findings: sanitizedFindings,
    ...(receipt.suggestedRepair ? { suggestedRepair: sanitizeSafeText(receipt.suggestedRepair, 800) } : {}),
    checkedAt: Number.isFinite(receipt.checkedAt) ? receipt.checkedAt : Date.now(),
    evidenceSummary: sanitizeSafeText(receipt.evidenceSummary, 1400) || 'Gate evaluation completed.',
    ...(receipt.sourceShotNodeId ? { sourceShotNodeId: receipt.sourceShotNodeId.trim().slice(0, 128) } : {}),
    ...(receipt.downstreamNodeIds?.length
      ? { downstreamNodeIds: receipt.downstreamNodeIds.slice(0, 64).map((id) => String(id).trim()).filter(Boolean) }
      : {}),
    ...(receipt.model ? { model: sanitizeSafeText(receipt.model, 120) } : {}),
  };
}

export function readQualityGateReceipts(
  projectId: string,
  storage?: GateStorageLike,
): QualityGateReceipt[] {
  let key: string;
  try {
    key = qualityGateStorageKey(projectId);
  } catch {
    return [];
  }
  const raw = readRawKey(key, storage);
  if (!raw || raw.length > MAX_STORAGE_CHARS) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const trimmedProjectId = projectId.trim();
    return parsed.filter((item) => isValidStoredReceipt(item, trimmedProjectId)).slice(-MAX_RECEIPTS_PER_PROJECT);
  } catch {
    return [];
  }
}

export function saveQualityGateReceipt(
  receipt: QualityGateReceipt,
  storage?: GateStorageLike,
): QualityGateReceipt {
  const clean = sanitizeQualityGateReceipt(receipt);
  let key: string;
  try {
    key = qualityGateStorageKey(clean.projectId);
  } catch {
    return clean;
  }
  const previous = readQualityGateReceipts(clean.projectId, storage);
  const filtered = previous.filter(
    (entry) => !(entry.gateType === clean.gateType && entry.nodeId === clean.nodeId),
  );
  const updated = [...filtered, clean].slice(-MAX_RECEIPTS_PER_PROJECT);
  const serialized = JSON.stringify(updated);
  if (serialized.length <= MAX_STORAGE_CHARS) {
    writeRawKey(key, serialized, storage);
  }
  return clean;
}

export function findQualityGateReceipt(
  projectId: string,
  nodeId: string,
  options?: {
    gateType?: QualityGateType;
    mediaId?: string;
    storage?: GateStorageLike;
  },
): QualityGateReceipt | undefined {
  const receipts = readQualityGateReceipts(projectId, options?.storage);
  for (let i = receipts.length - 1; i >= 0; i -= 1) {
    const entry = receipts[i];
    if (entry.nodeId !== nodeId) continue;
    if (options?.gateType && entry.gateType !== options.gateType) continue;
    if (options?.mediaId && entry.mediaId !== options.mediaId) continue;
    return entry;
  }
  return undefined;
}

export function getBlockingQualityGateReceipts(
  projectId: string,
  options?: {
    nodeIds?: ReadonlySet<string>;
    mediaIdByNodeId?: ReadonlyMap<string, string>;
    includeReviewRequired?: boolean;
    storage?: GateStorageLike;
  },
): QualityGateReceipt[] {
  const receipts = readQualityGateReceipts(projectId, options?.storage);
  const includeReview = options?.includeReviewRequired !== false;
  return receipts.filter((entry) => {
    if (options?.nodeIds && !options.nodeIds.has(entry.nodeId)) return false;
    if (options?.mediaIdByNodeId) {
      const currentMediaId = options.mediaIdByNodeId.get(entry.nodeId);
      if (currentMediaId && entry.mediaId !== currentMediaId) return false;
    }
    if (entry.verdict === 'BLOCKED') return true;
    if (includeReview && entry.verdict === 'REVIEW_REQUIRED') return true;
    return false;
  });
}

export function clearQualityGateReceipts(
  projectId?: string,
  storage?: GateStorageLike,
): void {
  if (!projectId) {
    memoryFallbackStorage.clear();
    return;
  }
  try {
    const key = qualityGateStorageKey(projectId);
    removeRawKey(key, storage);
  } catch {
    // Ignore invalid projectId on cleanup.
  }
}

export function readProjectQualityGateConfig(
  projectId: string,
  storage?: GateStorageLike,
): ProjectQualityGateConfig | undefined {
  let key: string;
  try {
    key = qualityGateConfigStorageKey(projectId);
  } catch {
    return undefined;
  }
  const raw = readRawKey(key, storage);
  if (!raw || raw.length > MAX_STORAGE_CHARS) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    return parsed as ProjectQualityGateConfig;
  } catch {
    return undefined;
  }
}

export function saveProjectQualityGateConfig(
  projectId: string,
  config: ProjectQualityGateConfig,
  storage?: GateStorageLike,
): void {
  const key = qualityGateConfigStorageKey(projectId);
  const serialized = JSON.stringify(config);
  if (serialized.length <= MAX_STORAGE_CHARS) {
    writeRawKey(key, serialized, storage);
  }
}

export function clearProjectQualityGateConfig(
  projectId: string,
  storage?: GateStorageLike,
): void {
  try {
    removeRawKey(qualityGateConfigStorageKey(projectId), storage);
  } catch {
    // Ignore invalid projectId on cleanup.
  }
}

// ---------------------------------------------------------------------------
// Shared Tier-1 Provenance & Tier-2 Technical Image Payload Verification
// ---------------------------------------------------------------------------

export function verifyMediaProvenance(input: {
  projectId: string;
  mediaId: string;
  mediaProjectId?: string;
}): { valid: boolean; reason?: string } {
  const projectId = String(input.projectId ?? '').trim();
  const mediaId = String(input.mediaId ?? '').trim();
  if (!projectId) {
    return { valid: false, reason: 'Missing active projectId provenance.' };
  }
  if (!mediaId) {
    return { valid: false, reason: 'Missing provider mediaId provenance.' };
  }
  if (/^(?:mock:|fake:|placeholder:|unverified:)/i.test(mediaId)) {
    return { valid: false, reason: `Media ID "${mediaId}" is a non-production placeholder.` };
  }
  if (input.mediaProjectId !== undefined && input.mediaProjectId.trim() !== projectId) {
    return {
      valid: false,
      reason: `Media belongs to project "${input.mediaProjectId}" instead of active project "${projectId}".`,
    };
  }
  return { valid: true };
}

export function computeByteFingerprint(bytes: Uint8Array): string {
  let h = 2166136261;
  const step = bytes.byteLength > 65536 ? Math.max(1, Math.floor(bytes.byteLength / 32768)) : 1;
  for (let i = 0; i < bytes.byteLength; i += step) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return `img-v1-${bytes.byteLength.toString(36)}-${(h >>> 0).toString(16)}`;
}

export function computeTextFingerprint(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `txt-v1-${text.length.toString(36)}-${(h >>> 0).toString(16)}`;
}

export interface TechnicalImageInspectionResult {
  status: TechnicalTierStatus;
  code?: string;
  reason?: string;
  width?: number;
  height?: number;
  meanLuma?: number;
  byteLength?: number;
  mediaFingerprint?: string;
}

function decodeBase64ToBytes(base64: string): Uint8Array | undefined {
  const cleaned = base64.replace(/\s+/g, '');
  if (!cleaned || cleaned.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    return undefined;
  }
  try {
    if (typeof atob === 'function') {
      const binary = atob(cleaned);
      const out = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        out[i] = binary.charCodeAt(i);
      }
      return out;
    }
    const bufCtor = (globalThis as unknown as { Buffer?: { from(s: string, enc: string): Uint8Array } }).Buffer;
    if (bufCtor) {
      return new Uint8Array(bufCtor.from(cleaned, 'base64'));
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function readU16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readU16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] * 0x1000000)
    + ((bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3])
  ) >>> 0;
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset]
    | (bytes[offset + 1] << 8)
    | (bytes[offset + 2] << 16)
    | (bytes[offset + 3] * 0x1000000)
  ) >>> 0;
}

function readI32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset]
    | (bytes[offset + 1] << 8)
    | (bytes[offset + 2] << 16)
    | (bytes[offset + 3] << 24)
  );
}

function evaluateRgbaLuminance(
  data: Uint8ClampedArray | Uint8Array,
  pixelCount: number,
  channels: 1 | 3 | 4,
): { isBlack: boolean; meanLuma: number; maxLuma: number } {
  if (pixelCount <= 0) return { isBlack: true, meanLuma: 0, maxLuma: 0 };
  const sampleTarget = Math.min(pixelCount, 4096);
  const stridePixels = Math.max(1, Math.floor(pixelCount / sampleTarget));
  let sum = 0;
  let maxLuma = 0;
  let sampled = 0;
  for (let p = 0; p < pixelCount; p += stridePixels) {
    const idx = p * channels;
    if (idx + channels > data.length) break;
    let luma: number;
    if (channels === 1) {
      luma = data[idx];
    } else {
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const alpha = channels === 4 ? data[idx + 3] / 255 : 1;
      luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) * alpha;
    }
    sum += luma;
    if (luma > maxLuma) maxLuma = luma;
    sampled += 1;
  }
  if (sampled === 0) return { isBlack: true, meanLuma: 0, maxLuma: 0 };
  const meanLuma = sum / sampled;
  return {
    isBlack: maxLuma < 4 && meanLuma < 2,
    meanLuma,
    maxLuma,
  };
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

async function tryInspectPngPixels(
  idatCompressed: Uint8Array,
  width: number,
  height: number,
  colorType: number,
): Promise<{ isBlack: boolean; meanLuma: number } | undefined> {
  if (typeof DecompressionStream === 'undefined') return undefined;
  const channels: 1 | 3 | 4 | undefined = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 6 ? 4 : undefined;
  if (!channels) return undefined;
  if (width * height > 4_194_304) return undefined;
  try {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    void writer.write(new Uint8Array(idatCompressed)).catch(() => undefined);
    void writer.close().catch(() => undefined);
    const decompressedBuf = await new Response(ds.readable).arrayBuffer();
    const raw = new Uint8Array(decompressedBuf);
    const rowBytes = width * channels;
    const expectedLen = height * (1 + rowBytes);
    if (raw.byteLength < expectedLen) return undefined;
    const pixels = new Uint8Array(width * height * channels);
    for (let y = 0; y < height; y += 1) {
      const filterType = raw[y * (1 + rowBytes)];
      const srcOffset = y * (1 + rowBytes) + 1;
      const dstOffset = y * rowBytes;
      const prevOffset = (y - 1) * rowBytes;
      for (let x = 0; x < rowBytes; x += 1) {
        const rawByte = raw[srcOffset + x];
        const left = x >= channels ? pixels[dstOffset + x - channels] : 0;
        const up = y > 0 ? pixels[prevOffset + x] : 0;
        const upLeft = y > 0 && x >= channels ? pixels[prevOffset + x - channels] : 0;
        let recon = rawByte;
        if (filterType === 1) recon = (rawByte + left) & 0xff;
        else if (filterType === 2) recon = (rawByte + up) & 0xff;
        else if (filterType === 3) recon = (rawByte + ((left + up) >> 1)) & 0xff;
        else if (filterType === 4) recon = (rawByte + paethPredictor(left, up, upLeft)) & 0xff;
        pixels[dstOffset + x] = recon;
      }
    }
    const stats = evaluateRgbaLuminance(pixels, width * height, channels);
    return { isBlack: stats.isBlack, meanLuma: stats.meanLuma };
  } catch {
    return undefined;
  }
}

function parseJpegStructure(bytes: Uint8Array): { valid: boolean; width?: number; height?: number; scanBytes?: number } {
  if (bytes.byteLength < 20 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return { valid: false };
  }
  let offset = 2;
  let width: number | undefined;
  let height: number | undefined;
  let scanBytes = 0;
  while (offset + 1 < bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < bytes.byteLength && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.byteLength) break;
    const marker = bytes[offset];
    offset += 1;
    if (marker === 0xd9) break; // EOI
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.byteLength) return { valid: false };
    const segLen = readU16BE(bytes, offset);
    if (segLen < 2 || offset + segLen > bytes.byteLength) return { valid: false };
    if (
      marker === 0xc0 || marker === 0xc1 || marker === 0xc2
      || marker === 0xc3 || marker === 0xc5 || marker === 0xc6
      || marker === 0xc7 || marker === 0xc9 || marker === 0xca || marker === 0xcb
    ) {
      if (segLen < 8) return { valid: false };
      height = readU16BE(bytes, offset + 3);
      width = readU16BE(bytes, offset + 5);
    }
    if (marker === 0xda) {
      // SOS: entropy-coded scan follows until EOI or end of buffer
      scanBytes = bytes.byteLength - (offset + segLen);
      break;
    }
    offset += segLen;
  }
  if (!width || !height || width <= 0 || height <= 0 || scanBytes <= 0) {
    return { valid: false };
  }
  return { valid: true, width, height, scanBytes };
}

export async function inspectTechnicalImagePayload(input: {
  dataUrl?: string;
  imageBlob?: Blob | Uint8Array;
  rgbaPixels?: { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
  previewUrl?: string;
}): Promise<TechnicalImageInspectionResult> {
  if (input.rgbaPixels) {
    const { width, height, data } = input.rgbaPixels;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      return {
        status: 'FAIL',
        code: 'TECHNICAL_INVALID_DIMENSIONS',
        reason: 'Decoded RGBA pixel buffer has invalid dimensions.',
      };
    }
    if (!data || data.length < width * height * 4) {
      return {
        status: 'FAIL',
        code: 'TECHNICAL_TRUNCATED_PIXELS',
        reason: 'Decoded RGBA pixel buffer is shorter than width * height * 4.',
      };
    }
    const rawBytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const mediaFingerprint = computeByteFingerprint(rawBytes);
    const stats = evaluateRgbaLuminance(data, width * height, 4);
    if (stats.isBlack) {
      return {
        status: 'FAIL',
        code: 'TECHNICAL_BLACK_IMAGE',
        reason: 'Image pixel check failed: frame is completely black.',
        width,
        height,
        meanLuma: stats.meanLuma,
        byteLength: data.byteLength,
        mediaFingerprint,
      };
    }
    return {
      status: 'PASS',
      width,
      height,
      meanLuma: stats.meanLuma,
      byteLength: data.byteLength,
      mediaFingerprint,
    };
  }

  let bytes: Uint8Array | undefined;
  const candidateDataUrl = input.dataUrl
    ?? (input.previewUrl && /^data:/i.test(input.previewUrl) ? input.previewUrl : undefined);

  if (candidateDataUrl !== undefined) {
    const match = candidateDataUrl.trim().match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]*)$/i);
    if (!match) {
      return {
        status: 'FAIL',
        code: 'TECHNICAL_INVALID_DATA_URL',
        reason: 'Image dataUrl is malformed or does not carry base64 image data.',
      };
    }
    const decoded = decodeBase64ToBytes(match[2]);
    if (!decoded || decoded.byteLength === 0) {
      return {
        status: 'FAIL',
        code: 'TECHNICAL_EMPTY_IMAGE_BYTES',
        reason: 'Image dataUrl decoded to zero bytes or invalid base64.',
      };
    }
    bytes = decoded;
  } else if (input.imageBlob instanceof Uint8Array) {
    bytes = input.imageBlob;
  } else if (input.imageBlob && typeof (input.imageBlob as Blob).arrayBuffer === 'function') {
    const blob = input.imageBlob as Blob;
    if (blob.size <= 0) {
      return {
        status: 'FAIL',
        code: 'TECHNICAL_EMPTY_IMAGE_BYTES',
        reason: 'Image Blob is empty (0 bytes).',
      };
    }
    bytes = new Uint8Array(await blob.arrayBuffer());
  }

  if (!bytes) {
    return {
      status: 'UNVERIFIED',
      reason: 'Image bytes/dataUrl were not provided locally; pixel-level technical check remains unverified.',
    };
  }

  if (bytes.byteLength < 16) {
    return {
      status: 'FAIL',
      code: 'TECHNICAL_EMPTY_IMAGE_BYTES',
      reason: `Image payload is truncated (${bytes.byteLength} bytes).`,
      byteLength: bytes.byteLength,
      mediaFingerprint: computeByteFingerprint(bytes),
    };
  }

  const mediaFingerprint = computeByteFingerprint(bytes);

  // 1. PNG
  if (
    bytes.byteLength >= 33
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    const ihdrTag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (ihdrTag !== 'IHDR') {
      return { status: 'FAIL', code: 'TECHNICAL_CORRUPT_PNG', reason: 'PNG missing IHDR header.', mediaFingerprint };
    }
    const width = readU32BE(bytes, 16);
    const height = readU32BE(bytes, 20);
    const bitDepth = bytes[24];
    const colorType = bytes[25];
    const interlace = bytes[28];
    if (!width || !height || width > 32768 || height > 32768) {
      return { status: 'FAIL', code: 'TECHNICAL_INVALID_DIMENSIONS', reason: 'PNG has invalid dimensions.', mediaFingerprint };
    }
    const idatParts: Uint8Array[] = [];
    let hasIend = false;
    let pos = 8;
    while (pos + 8 <= bytes.byteLength) {
      const len = readU32BE(bytes, pos);
      const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
      if (pos + 12 + len > bytes.byteLength) {
        return { status: 'FAIL', code: 'TECHNICAL_CORRUPT_PNG', reason: 'PNG chunk truncated.', mediaFingerprint };
      }
      if (type === 'IDAT' && len > 0) {
        idatParts.push(bytes.subarray(pos + 8, pos + 8 + len));
      } else if (type === 'IEND') {
        hasIend = true;
        break;
      }
      pos += 12 + len;
    }
    if (!hasIend || idatParts.length === 0) {
      return { status: 'FAIL', code: 'TECHNICAL_CORRUPT_PNG', reason: 'PNG missing IDAT or IEND chunk.', mediaFingerprint };
    }
    if (interlace === 0 && bitDepth === 8) {
      const totalLen = idatParts.reduce((acc, part) => acc + part.byteLength, 0);
      const merged = new Uint8Array(totalLen);
      let cursor = 0;
      for (const part of idatParts) {
        merged.set(part, cursor);
        cursor += part.byteLength;
      }
      const pixelStats = await tryInspectPngPixels(merged, width, height, colorType);
      if (pixelStats?.isBlack) {
        return {
          status: 'FAIL',
          code: 'TECHNICAL_BLACK_IMAGE',
          reason: 'Decoded PNG pixels are completely black.',
          width,
          height,
          meanLuma: pixelStats.meanLuma,
          byteLength: bytes.byteLength,
          mediaFingerprint,
        };
      }
      return {
        status: 'PASS',
        width,
        height,
        meanLuma: pixelStats?.meanLuma,
        byteLength: bytes.byteLength,
        mediaFingerprint,
      };
    }
    return {
      status: 'PASS',
      width,
      height,
      byteLength: bytes.byteLength,
      mediaFingerprint,
    };
  }

  // 2. JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const jpeg = parseJpegStructure(bytes);
    if (!jpeg.valid) {
      return {
        status: 'FAIL',
        code: 'TECHNICAL_CORRUPT_JPEG',
        reason: 'JPEG stream is missing valid frame dimensions or entropy scan.',
        byteLength: bytes.byteLength,
        mediaFingerprint,
      };
    }
    if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined') {
      try {
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }));
        try {
          const sampleW = Math.min(32, Math.max(1, bitmap.width));
          const sampleH = Math.min(32, Math.max(1, bitmap.height));
          const canvas = new OffscreenCanvas(sampleW, sampleH);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(bitmap, 0, 0, sampleW, sampleH);
            const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
            const stats = evaluateRgbaLuminance(imgData.data, sampleW * sampleH, 4);
            if (stats.isBlack) {
              return {
                status: 'FAIL',
                code: 'TECHNICAL_BLACK_IMAGE',
                reason: 'Decoded JPEG pixels are completely black.',
                width: jpeg.width,
                height: jpeg.height,
                meanLuma: stats.meanLuma,
                byteLength: bytes.byteLength,
                mediaFingerprint,
              };
            }
            return {
              status: 'PASS',
              width: jpeg.width,
              height: jpeg.height,
              meanLuma: stats.meanLuma,
              byteLength: bytes.byteLength,
              mediaFingerprint,
            };
          }
        } finally {
          bitmap.close();
        }
      } catch {
        return {
          status: 'FAIL',
          code: 'TECHNICAL_CORRUPT_JPEG',
          reason: 'Browser image decoder rejected JPEG payload.',
          byteLength: bytes.byteLength,
          mediaFingerprint,
        };
      }
    }
    return {
      status: 'PASS',
      width: jpeg.width,
      height: jpeg.height,
      byteLength: bytes.byteLength,
      mediaFingerprint,
    };
  }

  // 3. BMP
  if (bytes.byteLength >= 54 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const pixelOffset = readU32LE(bytes, 10);
    const width = Math.abs(readI32LE(bytes, 18));
    const height = Math.abs(readI32LE(bytes, 22));
    const bpp = readU16LE(bytes, 28);
    if (!width || !height || pixelOffset >= bytes.byteLength) {
      return { status: 'FAIL', code: 'TECHNICAL_CORRUPT_BMP', reason: 'BMP header has invalid dimensions or offset.', mediaFingerprint };
    }
    if (bpp === 24 || bpp === 32) {
      const channels = bpp === 32 ? 4 : 3;
      const availablePixels = Math.floor((bytes.byteLength - pixelOffset) / channels);
      const stats = evaluateRgbaLuminance(bytes.subarray(pixelOffset), Math.min(width * height, availablePixels), channels);
      if (stats.isBlack) {
        return {
          status: 'FAIL',
          code: 'TECHNICAL_BLACK_IMAGE',
          reason: 'Decoded BMP pixels are completely black.',
          width,
          height,
          meanLuma: stats.meanLuma,
          byteLength: bytes.byteLength,
          mediaFingerprint,
        };
      }
    }
    return { status: 'PASS', width, height, byteLength: bytes.byteLength, mediaFingerprint };
  }

  // 4. GIF
  if (
    bytes.byteLength >= 16
    && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46
    && bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
  ) {
    const width = readU16LE(bytes, 6);
    const height = readU16LE(bytes, 8);
    if (!width || !height) {
      return { status: 'FAIL', code: 'TECHNICAL_INVALID_DIMENSIONS', reason: 'GIF has zero dimensions.', mediaFingerprint };
    }
    return { status: 'PASS', width, height, byteLength: bytes.byteLength, mediaFingerprint };
  }

  // 5. WebP
  if (
    bytes.byteLength >= 30
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return { status: 'PASS', byteLength: bytes.byteLength, mediaFingerprint };
  }

  return {
    status: 'FAIL',
    code: 'TECHNICAL_UNDECODABLE_IMAGE',
    reason: 'Image bytes do not match a valid PNG, JPEG, WebP, GIF, or BMP container.',
    byteLength: bytes.byteLength,
    mediaFingerprint,
  };
}
