import type { FlowEdge, FlowNode, FlowNodeData } from '../ui/studio/model';
import { node, palette, paletteSpecForKind } from '../ui/studio/model';
import { WorkflowReconciler, type WorkflowSnapshot } from '../engine/WorkflowReconciler';
import {
  checkNodeConnectionSemantics,
  effectiveOutputPortType,
  evaluateEdgeConnection,
  findInvalidEdgesAfterMutation,
  nodePortCatalog,
  portTypesCompatible,
  type NodeLike,
} from '../ui/studio/ports';
import { STUDIO_SUPPORTED_KINDS } from '../ui/studio/studioGraphValidation';
import { validateGraph, type NodeSpecForValidation, type ValidationReport } from '../runtime/GraphValidator';
import { estimateCreditConsumption } from '../engine/WorkflowPreflightEngine';
import { checkDocumentedNodeCapability, isRetiredFlowModel } from './knowledge/flowCapabilitySnapshot';
import { APPROVAL_TTL_MS } from '../shared/approval-types';
import { deriveRegistryConfig } from '../ui/studio/flowModelRegistry';
import { calculateAutoLayout, calculateAutoLayoutResult } from '../ui/studio/autoLayout';
import { registryModelResolver } from '../runtime/registryModelResolver';
import { capabilityFor, runtimeCapabilityMatrix } from '../ui/studio/capabilities';
import type { AgentApprovalRequest, AgentTool, SceneSummary } from './types';
import { readFilmBible } from './filmBible';
import { rejectQcStyleDrift } from './qcStyleGuard';
import { collectDownstreamNodeIds, resetRuntimeStateForNodes } from '../ui/studio/reverseSyncInvalidation';

import type { SkillId } from './skills/registry';
import { compileVideoIntent, type CompiledPromptContradiction } from './planner/WorkflowPlanner';
import { parseVideoIntent, type Intent } from './planner/workflowIntentParser';
import { lockedTotalDurationSeconds, reconcileTimelineDuration } from './planner/timelineReconcile';
import { detectPromptContradictions } from './planner/PromptContradictionDetector';
import { optimizeWorkflowCandidates, type WorkflowQualityScores } from './planner/WorkflowConfigOptimizer';
import { resolveGenreProfile } from './genre/GenreIntelligence';
import {
  readCreativeBriefLock,
  validateCanonAgainstIntentLock,
  type CreativeBriefLock,
} from './brief/CreativeBriefLock';
import { getBlockingQualityGateReceipts } from './evaluation/GateVerdictTypes';
import type { RunReceipt } from '../ui/studio/workflowRunMode';
import { compileStoryDnaToVideoIntent, loadStoryDnas } from './story/UniversalStoryEngine';
import { cinematicDirection, evaluateScript, type Screenplay, type ScriptReport } from './screenplay/ScriptQualityGate';
import { reviewCreativeDepartments, type CreativeDepartmentReport } from './screenplay/CreativeDepartments';
import {
  validateWorkflowDefinitions,
  validateNewRequiredInputs,
  isLegacyPlanChunk,
  autoWireReferenceInputs,
} from './DirectorWorkflowArchitect';
import { productionContext, saveProductionCheckpoint, type ProductionDescriptor } from './memory/ProductionStateStore';
import { evaluateContinueSafety } from './policies/RecoveryPolicy';
import type { QcSnapshot } from './evaluation/AutonomousVisualQc';
import { inspectProductionQuality } from './evaluation/ProductionQualityGate';
import { readVisionReviews } from './visionQcEvidence';

import { DirectorMasterTools, type DirectorAudioAttachment } from './DirectorMasterTools';
import { setMediaBlob } from '../ui/studio/mediaStorage';
import { generateGatewayImage } from './gatewayImageClient';
import { ensureGatewayHostPermission, loadSettings } from '../ui/studio/SettingsModal';
import { explicitMasterSignoff, hasCompleteReviewEvidence } from './MasterSignoff';
import { MASTER_TOOL_DEFS, executeMasterTool } from './tools/masterTools';
import { BIBLE_TOOL_DEFS, executeBibleTool } from './tools/bibleTools';
import { FilmBibleTransaction } from './tools/FilmBibleTransaction';
import { normalizeToolArguments } from './tools/ToolArgumentNormalizer';
import { QC_REPAIR_TOOL_DEFS, executeQcRepairTool, type QcRepairState } from './tools/qcRepairTools';
import { studioAgentToolsByCategory } from '../../mcp-server/src/mcp/studioToolCatalog';
import { appendTemplateNodesToGraph, loadAllTemplates, sanitizeTemplateNodes } from '../ui/studio/workflowTemplates';
import { resolveTemplateWithVariables, substituteTemplateString, type VideoTemplateValues } from '../ui/studio/videoTemplateVariables';

export const GRAPH_TOOL_DEFS: AgentTool[] = studioAgentToolsByCategory('graph');
export const RENDER_TOOL_DEFS: AgentTool[] = studioAgentToolsByCategory('render');

export { MASTER_TOOL_DEFS, BIBLE_TOOL_DEFS, QC_REPAIR_TOOL_DEFS };

export const AGENT_TOOLS: AgentTool[] = [
  ...MASTER_TOOL_DEFS,
  ...QC_REPAIR_TOOL_DEFS,
  ...BIBLE_TOOL_DEFS,
  ...GRAPH_TOOL_DEFS,
  ...RENDER_TOOL_DEFS,
];

export interface DirectorImageAttachment {
  id: string;
  name: string;
  file: File;
  mimeType?: string;
}

export interface ToolExecutionContext {
  getAudioAttachments?: () => readonly DirectorAudioAttachment[];
  registerAudioAttachment?: (attachment: DirectorAudioAttachment) => void;
  getImageAttachments?: () => readonly DirectorImageAttachment[];
  getNodes: () => FlowNode[];
  setNodes: (updater: (prev: FlowNode[]) => FlowNode[]) => void;
  getEdges: () => FlowEdge[];
  setEdges: (updater: (prev: FlowEdge[]) => FlowEdge[]) => void;
  /** Single synchronous graph publication boundary for a validated candidate. */
  commitGraph?: (nodes: FlowNode[], edges: FlowEdge[]) => boolean;
  getActiveProject: () => { projectId: string } | null;
  getEffectiveServiceTier?: () => string | undefined;
  fullAccess?: () => boolean;
  onRequestApproval: (request: AgentApprovalRequest) => Promise<boolean>;
  /** Called once by the UI before the first graph mutation in an Agent run. */
  onBeforeGraphMutation?: (kind: string) => void;
  onRunWorkflow?: (mode?: 'continue' | 'restart') => void;
  getRunStatus?: () => string;
  getRunFeedback?: () => string;
  onCancelRun?: () => void;
  onWorkflowTitleChange?: (title: string) => void;
}

function parsePositiveDurationSeconds(value: unknown): number | undefined {
  const match = String(value ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?|giây)?$/i);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 0.5 ? parsed : undefined;
}

function stitchTransitionOverlapSeconds(config: Record<string, string>): number {
  const transition = String(config.transition ?? 'cut').trim().toLowerCase();
  if (transition === 'cut') return 0;
  if (transition === 'crossfade_1s') return 1;
  const match = String(config.transitionDuration ?? '0.5s').trim().match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?|giây)?$/i);
  const parsed = match ? Number(match[1]) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0.5;
}

function syncDownstreamStitchMetadata(
  nodes: FlowNode[],
  edges: FlowEdge[],
  editedNodeId: string,
  durationChanged: boolean,
  editedTitleExplicit: boolean,
): FlowNode[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const editedNode = nodeById.get(editedNodeId);
  if (!editedNode) return nodes;
  const targetStitchIds = new Set<string>();
  if (editedNode.data.kind === 'videoConcat') {
    targetStitchIds.add(editedNodeId);
  } else if (durationChanged) {
    for (const edge of edges) {
      if (edge.source === editedNodeId && edge.targetHandle === 'videos') {
        const dst = nodeById.get(edge.target);
        if (dst?.data.kind === 'videoConcat') targetStitchIds.add(dst.id);
      }
    }
  }
  if (!targetStitchIds.size) return nodes;

  const editedDurationSec = parsePositiveDurationSeconds(editedNode.data.config.duration);

  return nodes.map((node) => {
    if (!targetStitchIds.has(node.id)) return node;
    const videoEdges = edges.filter((e) => e.target === node.id && e.targetHandle === 'videos');
    if (!videoEdges.length) return node;

    const existingRaw = node.data.config.clipDurationsSeconds;
    let parsedArray: number[] | undefined;
    if (typeof existingRaw === 'string' && existingRaw.trim()) {
      try {
        const arr = JSON.parse(existingRaw);
        if (Array.isArray(arr) && arr.length === videoEdges.length) {
          const nums = arr.map((v) => Number(v));
          if (nums.every((n) => Number.isFinite(n) && n >= 0.5)) {
            parsedArray = nums;
          }
        }
      } catch {
        parsedArray = undefined;
      }
    }

    let updatedClipDurationsJson: string | undefined;
    let effectiveDurations: number[] | undefined = parsedArray ? [...parsedArray] : undefined;

    if (editedNode.data.kind !== 'videoConcat' && durationChanged && editedDurationSec !== undefined && effectiveDurations) {
      let modified = false;
      for (let i = 0; i < videoEdges.length; i += 1) {
        if (videoEdges[i].source === editedNodeId && effectiveDurations[i] !== editedDurationSec) {
          effectiveDurations[i] = editedDurationSec;
          modified = true;
        }
      }
      if (modified) {
        updatedClipDurationsJson = JSON.stringify(effectiveDurations);
      }
    }

    if (!effectiveDurations) {
      const derived = videoEdges.map((e) => parsePositiveDurationSeconds(nodeById.get(e.source)?.data.config.duration));
      if (derived.every((d): d is number => d !== undefined)) {
        effectiveDurations = derived;
      }
    }

    let nextTitle = node.data.title;
    const preserveCustomTitle = node.id === editedNodeId && editedTitleExplicit;
    if (!preserveCustomTitle && effectiveDurations && /^(Stitch\s*·\s*)\d+(?:\.\d+)?s$/i.test(node.data.title.trim())) {
      const overlap = stitchTransitionOverlapSeconds(node.data.config);
      const total = effectiveDurations.reduce(
        (sum, len, idx) => sum + len - (idx < effectiveDurations.length - 1 ? overlap : 0),
        0,
      );
      if (Number.isFinite(total) && total > 0) {
        const formatted = Math.round(total * 10) / 10;
        nextTitle = node.data.title.trim().replace(/\d+(?:\.\d+)?s$/i, `${formatted}s`);
      }
    }

    if (updatedClipDurationsJson === undefined && nextTitle === node.data.title) {
      return node;
    }

    return {
      ...node,
      data: {
        ...node.data,
        title: nextTitle,
        config:
          updatedClipDurationsJson !== undefined
            ? { ...node.data.config, clipDurationsSeconds: updatedClipDurationsJson }
            : node.data.config,
      },
    };
  });
}

const TIER_RELEVANT_NODE_KINDS = new Set([
  't2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend', 'imageUpscale', 'videoUpscale',
]);
const DERIVED_IDENTITY_CONFIG_KEYS = new Set([
  'serviceTier', 'estimatedCredits', 'registrySource', 'nativeAudio',
]);

function aliasesHasId(aliases: Map<string, string>, id: string): boolean { return [...aliases.values()].includes(id); }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

const DISALLOWED_CONFIG_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeNodeConfig(
  raw: unknown,
  allowUndefined: boolean,
  aliasLabel = 'node',
):
  | { ok: true; config: Record<string, string> }
  | { ok: false; error: 'INVALID_NODE_CONFIG' | 'INVALID_CONFIG_VALUE'; message: string } {
  if (raw === undefined) {
    return allowUndefined
      ? { ok: true, config: {} }
      : { ok: false, error: 'INVALID_NODE_CONFIG', message: `config phải là object ở ${aliasLabel}` };
  }
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'INVALID_NODE_CONFIG', message: `config phải là object ở ${aliasLabel}` };
  }
  const config: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (DISALLOWED_CONFIG_KEYS.has(key)) {
      return {
        ok: false,
        error: 'INVALID_CONFIG_VALUE',
        message: `config.${key} không được phép ở ${aliasLabel}`,
      };
    }
    if (
      typeof value !== 'string' &&
      typeof value !== 'boolean' &&
      !(typeof value === 'number' && Number.isFinite(value))
    ) {
      return {
        ok: false,
        error: 'INVALID_CONFIG_VALUE',
        message: `config.${key} không phải giá trị đơn giản ở ${aliasLabel}`,
      };
    }
    config[key] = String(value);
  }
  return { ok: true, config };
}

interface BuildWorkflowNodeInput {
  alias: string;
  kind: string;
  title?: string;
  config?: Record<string, unknown>;
  x?: number;
  y?: number;
}

interface BuildWorkflowEdgeInput {
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

interface BuildWorkflowResult {
  success: boolean;
  changed?: boolean;
  validated?: boolean;
  cancelled?: boolean;
  requiresApproval?: boolean;
  error?: string;
  reason?: string;
  mode?: 'reconcile' | 'append' | 'replace';
  productionMemory?: unknown;
  addedNodes?: number;
  addedEdges?: number;
  reconciliation?: {
    added: number;
    removed: string[];
    reused: string[];
    updated: string[];
    edgeAdds: number;
    edgeRemoves: string[];
  };
  autoWiredRefCount?: number;
  referenceRepairs?: ReturnType<typeof autoWireReferenceInputs>['repairs'];
  aliases?: Record<string, string>;
  errors?: Array<{ code: string; message: string; nodeIds: string[] }>;
  warnings?: ValidationReport['warnings'];
  message?: string;
}

interface AvailableNodesResult {
  availableNodes: Array<{
    kind: string;
    title: string;
    description: string;
    group: string;
    maturity: string;
    runtime: string;
    runnable: boolean;
    experimental: boolean;
    limits: string;
    inputs: Array<{
      id: string;
      type: string;
      required: boolean;
      multiple: boolean;
      connectable: boolean;
      configKey?: string;
      note?: string;
    }>;
    outputs: Array<{
      id: string;
      type: string;
      connectable: boolean;
      note?: string;
    }>;
    configKeys: string[];
    defaultConfig: Record<string, string>;
  }>;
  unavailableNodes: Array<{
    kind: string;
    status: string;
    description: string;
    reason: string;
  }>;
  internalRunnableNodes?: Array<{
    kind: string;
    title: string;
    runnable: boolean;
    inputs: Array<{ id: string; type: string; required: boolean; multiple: boolean; connectable: boolean; configKey?: string; note?: string }>;
    outputs: Array<{ id: string; type: string; connectable: boolean; note?: string }>;
    note: string;
  }>;
  semanticRestrictions?: string[];
  totalKinds: number;
  note: string;
  practicalRules: string[];
}

function sanitizeNodeErrorMessage(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/\bhttps?:\/\/[^\s?#]+\?[^\s)]+/gi, (url) => url.split('?')[0]).trim();
  return cleaned ? cleaned.slice(0, 500) : undefined;
}

interface CurrentGraphResult {
  nodeCount: number;
  edgeCount: number;
  nodes: Array<{
    id: string;
    kind: string;
    title: string;
    position: FlowNode['position'];
    config: Record<string, string>;
    status: string;
    errorCode?: string;
    errorMessage?: string;
    errorRetryable?: boolean;
    diagnosticId?: string;
  }>;
  edges: Array<{
    id: string;
    source: string;
    sourceHandle?: string | null;
    target: string;
    targetHandle?: string | null;
  }>;
}

type AddNodeResult =
  | {
      success: true;
      node: {
        id: string;
        kind: string;
        title: string;
        position: FlowNode['position'];
        config: Record<string, string>;
      };
    }
  | { success: false; error: string; message: string };

type UpdateNodeConfigResult =
  | {
      success: true;
      nodeId: string;
      updatedConfig: Record<string, string>;
      invalidatedNodeIds: string[];
      removedInvalidEdgeIds?: string[];
      mediaState: 'invalidated_pending_new_render' | 'unchanged';
    }
  | { success: false; error: string; message: string };

interface ConnectNodesResult {
  success: true;
  edge: FlowEdge;
}

interface DisconnectEdgeResult {
  success: true;
  removedEdgeId: string;
}

interface RemoveNodeResult {
  success: true;
  removedNodeId: string;
}

interface ClearCanvasResult {
  success: boolean;
  changed?: boolean;
  cancelled?: boolean;
  requiresApproval?: boolean;
  stale?: boolean;
  error?: string;
  message: string;
  removedNodeCount?: number;
  removedEdgeCount?: number;
}

interface AutoLayoutResult {
  success: true;
  strategy: string;
  layersCount: number;
  nodePositions: Record<string, { x: number; y: number }>;
}

interface RenderApprovalResult {
  success?: false;
  error?: string;
  nodeIds?: string[];
  approvalCompleted: boolean;
  approved: boolean;
  graphValid?: boolean;
  validationErrorCount?: number;
  validationErrors?: ValidationReport['errors'];
  mode?: 'continue' | 'restart';
  message: string;
}

function codedError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

interface TriggerRenderResult {
  success: boolean;
  requiresApproval?: boolean;
  error?: string;
  nodeIds?: string[];
  errors?: ValidationReport['errors'];
  mode?: 'continue' | 'restart';
  status?: string;
  message: string;
}

interface RunStatusResult {
  status: string;
  feedback: string;
  stats: {
    total: number;
    idle: number;
    running: number;
    success: number;
    error: number;
  };
  failedNodes?: Array<{
    id: string;
    title: string;
    errorCode?: string;
    errorMessage?: string;
    errorRetryable?: boolean;
    diagnosticId?: string;
  }>;
}

interface CancelRenderResult {
  success: boolean;
  message: string;
}

const ACTIONABLE_PLAN_WARNING_RE =
  /CAPABILITY_UNAVAILABLE|SPARSE_CHARACTER_DNA|NO_STRICT_ANCHOR_IN_NARRATIVE|unanchored|MISSING_EMOTIONAL_CLOSEUP|MISSING_VOICE_PROFILE|UNSPECIFIED_LIPSYNC_SPEAKER|TOO_MANY_SPEAKERS_PER_SHOT|DIALOGUE_TOO_LONG_FOR_DURATION|CONFLICTING_LIGHTING_WEATHER|MULTI_CAMERA_MOVE_IN_SHOT|ABSTRACT_BUZZWORD_OVERLOAD|CONFLICT|DUPLICATE|MISMATCH|avoid per-shot background music/i;

function classifyActionablePlanWarnings(warnings: readonly string[]): string[] {
  return warnings.filter((w) => ACTIONABLE_PLAN_WARNING_RE.test(w));
}

function readImageDimensionsFromDataUrl(dataUrl?: string): { width: number; height: number; isLowRes: boolean } | undefined {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return undefined;
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return undefined;
  try {
    const b64 = dataUrl.slice(comma + 1, comma + 1 + 8192);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    // PNG: 89 50 4E 47 ... IHDR width@16, height@20
    if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
      const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
      if (width > 0 && height > 0) return { width, height, isLowRes: width < 512 || height < 512 };
    }
    // JPEG: FF D8 ... SOF0/SOF1/SOF2 (FF C0..C2) height@+5, width@+7
    if (bytes.length >= 12 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let i = 2;
      while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xff) { i++; continue; }
        const marker = bytes[i + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          const height = (bytes[i + 5] << 8) | bytes[i + 6];
          const width = (bytes[i + 7] << 8) | bytes[i + 8];
          if (width > 0 && height > 0) return { width, height, isLowRes: width < 512 || height < 512 };
          break;
        }
        const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
        if (segLen < 2) break;
        i += 2 + segLen;
      }
    }
  } catch { /* ignore malformed base64 */ }
  return undefined;
}

export class FlowGraphAgentToolRunner {
  private ctx: ToolExecutionContext;
  private nextNodeIdCounter = 1;
  /** Single-use render approval, tied to graph/project, run mode, and expiry TTL. */
  private approvedRender: {
    graph: string;
    mode: 'continue' | 'restart';
    approvedAt: number;
    expiresAt: number;
  } | null = null;
  private renderDispatchInFlight = false;
  private directorSkills = new Set<SkillId>();
  private readonly bibleTransaction = new FilmBibleTransaction();
  private directorSkillChars = 0;
  private directorPlan?: { id: string; graph: string; plan: ReturnType<typeof compileVideoIntent>; scriptReport: ScriptReport; storyIdentity?: {id:string;snapshot:string;updatedAt:string}; bibleRevision:number; screenplay?:Screenplay; departments:CreativeDepartmentReport; effectiveIntent: Intent; promptContradictions: CompiledPromptContradiction[]; overrideIntentLock?: boolean; readyToBuild: boolean };
  private qcState: QcRepairState = { qcInFlight: false, qcRequested: 0, directorPlanSequence: 0 };
  private workflowBuildInFlight = false;
  private planAttempted = false;
  private planPassCount = 0;
  private authoredScreenplayRequired = false;
  private selectedStoryId?:string;
  private planFailure?: string;
  private appliedPlan?: { id: string; graph: string; mode: 'reconcile' | 'append' | 'replace'; plan: ReturnType<typeof compileVideoIntent> };
  private masterSignoff?: { identity: string; id: string };
  private currentMasterQuality() {
    const snapshot = this.qcSnapshot();
    const reviews = readVisionReviews(snapshot.projectId);
    const quality = inspectProductionQuality(snapshot, reviews);
    const identity = JSON.stringify([this.planEvidenceIdentity(), snapshot.bible.revision, reviews]);
    return { quality, identity };
  }
  public authorizeMasterSignoff(currentUserRequest: string) {
    this.masterSignoff = undefined;
    if (!explicitMasterSignoff(currentUserRequest)) throw Error('MASTER_SIGNOFF_EXPLICIT_REQUEST_REQUIRED');
    const { quality, identity } = this.currentMasterQuality();
    if (!hasCompleteReviewEvidence(quality)) throw Error('MASTER_SIGNOFF_EVIDENCE_INCOMPLETE');
    const id = crypto.randomUUID();
    this.masterSignoff = { identity, id };
    return {
      success: true, signoffId: id, status: 'SIGN_OFF_OVERRIDE', sampleGate: quality.sampleGate,
      projectId: quality.projectId, shots: quality.shots, finals: quality.finals,
      note: 'User accepted the current reviewed cut with disclosed defects. Visual QC remains unchanged. Technical delivery checks mandatory.'
    };
  }
  private masterTools = new DirectorMasterTools(() => this.qcSnapshot(), () => this.ctx.getAudioAttachments?.() ?? []);

  private qcSnapshot(): QcSnapshot {
    const projectId = this.getActiveProjectId();
    if (!projectId || projectId !== this.initialProjectId) throw Error('PROJECT_REQUIRED_OR_CHANGED');
    if (this.ctx.getRunStatus?.() === 'running' || this.renderDispatchInFlight) throw Error('QC_RUNTIME_BUSY');
    return { projectId, nodes: this.ctx.getNodes(), edges: this.ctx.getEdges(), bible: readFilmBible(projectId) };
  }

  public beginDirectorContext(ids: readonly SkillId[], chars: number): void {
    this.bibleTransaction.reset();
    this.directorSkills = new Set(ids);
    this.directorSkillChars = chars;
    this.directorPlan = undefined;
    this.appliedPlan = undefined;
    this.planAttempted = false;
    this.planPassCount = 0;
    this.authoredScreenplayRequired = false;
    this.selectedStoryId = undefined;
    this.planFailure = undefined;
    this.qcState.selectiveRepair = undefined;
    this.qcState.qcRequested = 0;
    this.masterSignoff = undefined;
  }
  private readonly initialProjectId: string | undefined;

  private planEvidenceIdentity(): string {
    return JSON.stringify({
      graph: this.graphIdentity(), evidence: this.ctx.getNodes().map(n => ({
        id: n.id, status: n.data.status, mediaId: n.data.result?.mediaId, projectId: n.data.result?.projectId,
        mediaType: n.data.result?.type, receipt: n.data.runReceipt,
      }))
    });
  }

  public getGraphIdentity(): string { return this.graphIdentity(); }

  private graphIdentity(): string {
    const projectId = this.ctx.getActiveProject()?.projectId ?? '';
    const canonicalize = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(canonicalize);
      if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(value as Record<string, unknown>).sort()) {
          // Account entitlement and derived display metadata synced by Studio UI effects
          // (e.g. Ultra serviceTier -> estimatedCredits) must not invalidate a validated graph identity.
          if (DERIVED_IDENTITY_CONFIG_KEYS.has(key)) continue;
          const v = (value as Record<string, unknown>)[key];
          if (v !== undefined) out[key] = canonicalize(v);
        }
        return out;
      }
      return value;
    };
    const nodes = this.ctx.getNodes().map(n => ({
      id: n.id, kind: n.data.kind, config: canonicalize(n.data.config),
    }));
    const edges = this.ctx.getEdges().map(e => ({
      id: e.id, source: e.source, target: e.target,
      sourceHandle: e.sourceHandle, targetHandle: e.targetHandle,
    }));
    return JSON.stringify({ projectId, nodes, edges });
  }

  constructor(ctx: ToolExecutionContext) {
    this.ctx = ctx;
    this.initialProjectId = ctx.getActiveProject()?.projectId;
    // Đồng bộ counter ID để không trùng lặp
    const currentNodes = ctx.getNodes();
    for (const n of currentNodes) {
      const num = parseInt(n.id, 10);
      if (!isNaN(num) && num >= this.nextNodeIdCounter) {
        this.nextNodeIdCounter = num + 1;
      }
    }
  }

  public getCompactStudioSnapshot(): string {
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();
    const tier = this.getValidEffectiveServiceTier() ?? 'default';
    const runnableKinds = palette
      .filter((spec) => !spec.paletteDisabled && runtimeCapabilityMatrix.some((r) => r.kind === spec.kind && r.executor))
      .map((spec) => spec.kind);
    const canvasLine = nodes.length === 0
      ? 'Canvas: EMPTY (0 nodes, 0 edges — ready for buildMode="replace").'
      : `Canvas: ${nodes.length} nodes, ${edges.length} edges — ${nodes.slice(0, 16).map((n) => `${n.id}:${n.data.kind}[${n.data.status}]`).join(', ')}${nodes.length > 16 ? ', ...' : ''}.`;
    return [
      'LIVE STUDIO SNAPSHOT (authoritative live state — do NOT redundantly call get_current_graph, get_available_nodes, get_film_bible, get_production_state, or get_production_handbook when this snapshot already suffices):',
      canvasLine,
      `Runnable node kinds: ${runnableKinds.join(', ')}.`,
      `Active Flow models (tier=${tier}): t2i=Nano Banana 2 (default universal) / Nano Banana 2 Lite; video=Omni 1.2 Flash (3-15s, exact duration) & Veo 3.1 - Lite (4/6/8s, no Extend); retired models forbidden.`,
    ].join('\n');
  }

  public getProductionContext(): string {
    const projectId = this.getActiveProjectId();
    if (!projectId || projectId !== this.initialProjectId) return '';
    try { return productionContext(projectId, this.ctx.getNodes(), this.ctx.getEdges()); }
    catch { return 'Production memory unavailable; call get_production_state for the exact error. Never infer missing evidence.'; }
  }

  public getActiveProjectId(): string | undefined {
    return this.ctx.getActiveProject()?.projectId;
  }

  private getValidEffectiveServiceTier(): 'SERVICE_TIER_ENTRY' | 'SERVICE_TIER_INTERMEDIATE' | 'SERVICE_TIER_ADVANCED' | undefined {
    const tier = this.ctx.getEffectiveServiceTier?.();
    return tier === 'SERVICE_TIER_ENTRY' || tier === 'SERVICE_TIER_INTERMEDIATE' || tier === 'SERVICE_TIER_ADVANCED'
      ? tier
      : undefined;
  }

  private applyEffectiveServiceTier(created: FlowNode): FlowNode {
    const tier = this.getValidEffectiveServiceTier();
    if (!tier) return created;
    if (!TIER_RELEVANT_NODE_KINDS.has(created.data.kind) && !created.data.config.serviceTier) return created;
    if (created.data.config.serviceTier === tier) return created;
    return {
      ...created,
      data: {
        ...created.data,
        config: deriveRegistryConfig(created.data.kind, {
          ...created.data.config,
          serviceTier: tier,
        }),
      },
    };
  }

  /**
   * Resets per-turn agent planning lock and per-call budgets before dispatching a standalone MCP tool call,
   * while preserving pending compiled director plans across consecutive MCP invocations.
   */
  public prepareForMcpCall(toolName: string): void {
    if (toolName !== 'build_workflow') {
      this.planAttempted = false;
    }
    if (toolName !== 'plan_video_workflow') {
      this.planPassCount = 0;
    }
    this.appliedPlan = undefined;
    this.directorSkills.clear();
    this.directorSkillChars = 0;
    if (!this.qcState.qcInFlight) {
      this.qcState.qcRequested = 0;
    }
  }

  /**
   * Dynamic tool JSON-RPC dispatcher. Uses `Promise<any>` at this boundary
   * because legacy unit tests access variant fields directly without narrowing.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Legacy RPC result variants are intentionally dynamic at this boundary.
  public async executeTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<any> {
    if (signal?.aborted) return { success: false, error: 'AGENT_ABORTED' };
    const normalized = normalizeToolArguments(AGENT_TOOLS.find(tool => tool.function.name === name), args);
    if (!normalized.success) {
      if (name === 'plan_video_workflow') {
        this.planAttempted = true;
        this.planFailure = normalized.error;
        this.directorPlan = undefined;
        this.appliedPlan = undefined;
      }
      return normalized;
    }
    args = normalized.args;
    if (this.workflowBuildInFlight && ['plan_video_workflow', 'build_planned_video', 'build_workflow', 'apply_workflow_template', 'add_node', 'import_chat_image', 'upload_media_to_canvas', 'generate_reference_image', 'update_node_config', 'connect_nodes', 'disconnect_edge', 'remove_node', 'clear_canvas', 'auto_layout', 'apply_selective_repair', 'trigger_render'].includes(name)) return { success: false, error: 'WORKFLOW_BUILD_IN_FLIGHT' };
    if ((this.ctx.getRunStatus?.() === 'running' || this.renderDispatchInFlight) && ['build_planned_video', 'build_workflow', 'apply_workflow_template', 'add_node', 'import_chat_image', 'upload_media_to_canvas', 'generate_reference_image', 'update_node_config', 'connect_nodes', 'disconnect_edge', 'remove_node', 'clear_canvas', 'auto_layout', 'apply_selective_repair'].includes(name)) return { success: false, error: 'WORKFLOW_RUNTIME_BUSY', message: 'Workflow đang chạy render nên tạm khóa chỉnh sửa canvas. Vẫn có thể trò chuyện, xem tiến độ (get_run_status), cập nhật Film Bible/Story DNA hoặc hủy render (cancel_render).' };
    const hasCommittedOrReadyPlan = Boolean(this.appliedPlan || this.directorPlan?.readyToBuild);
    if (
      this.planAttempted && (
        ['add_node', 'update_node_config', 'connect_nodes', 'disconnect_edge', 'remove_node', 'clear_canvas'].includes(name)
        || (hasCommittedOrReadyPlan && ['import_chat_image', 'generate_reference_image', 'upload_media_to_canvas'].includes(name))
      )
    ) return { success: false, error: 'ATOMIC_PLAN_EDIT_BLOCKED', message: 'Apply or replan the complete DAG; use a separate turn for manual edits.' };
    if (this.authoredScreenplayRequired && !this.directorPlan && !this.appliedPlan && ['build_workflow','add_node','update_node_config','connect_nodes','request_render_approval','trigger_render'].includes(name))
      return {success:false,error:'AUTHORED_SCREENPLAY_PLAN_REQUIRED'};
    if (this.directorPlan && ['request_render_approval','trigger_render'].includes(name) && this.directorPlan.scriptReport.status!=='UNVERIFIED')
      return {success:false,error:'BUILD_VALIDATED_SCREENPLAY_FIRST'};
    if (this.planAttempted && !this.directorPlan && !this.appliedPlan && name === 'build_workflow') return { success: false, error: 'COMPILED_PLAN_REQUIRED', message: 'Repair the failed video plan before applying any workflow. ' + (this.planFailure ?? '') };
    if (['build_workflow', 'build_planned_video', 'apply_workflow_template', 'add_node', 'import_chat_image', 'upload_media_to_canvas', 'generate_reference_image', 'update_node_config', 'connect_nodes', 'disconnect_edge',
      'remove_node', 'clear_canvas', 'auto_layout'].includes(name)) this.approvedRender = null;
    switch (name) {
      case 'get_master_sources':
      case 'prepare_master':
      case 'verify_master':
      case 'download_master':
        return executeMasterTool(name, args, { masterTools: this.masterTools, currentMasterQuality: () => this.currentMasterQuality(), getMasterSignoffIdentity: () => this.masterSignoff?.identity }, signal);
      case 'get_quality_action_plan':
      case 'run_autonomous_qc':
      case 'plan_selective_repair':
      case 'apply_selective_repair':
      case 'get_qc_repair_plan':
      case 'get_visual_qc_report':
        return executeQcRepairTool(name, args, { state: this.qcState, getActiveProjectId: () => this.getActiveProjectId(), initialProjectId: this.initialProjectId, getNodes: () => this.ctx.getNodes(), getEdges: () => this.ctx.getEdges(), qcSnapshot: () => this.qcSnapshot(), planEvidenceIdentity: () => this.planEvidenceIdentity(), clearApprovedRender: () => { this.approvedRender = null; }, validateGraph: () => this.toolValidateGraph(), onRequestApproval: (req) => this.ctx.onRequestApproval(req), updateNodeConfig: (a) => this.toolUpdateNodeConfig(a) }, signal);
      case 'get_production_state':
      case 'load_director_skills':
      case 'get_production_handbook':
      case 'list_custom_skills':
      case 'list_workflow_templates':
      case 'inspect_workflow_template':
      case 'save_workflow_template':
      case 'update_workflow_template':
      case 'delete_workflow_template':
      case 'save_custom_skill':
      case 'analyze_youtube_video':
      case 'save_story_dna':
      case 'clone_story_variation':
      case 'get_film_bible':
      case 'update_film_bible':
        {
          const pid = this.getActiveProjectId();
          const effectiveArgs = name === 'update_film_bible' && pid && pid === this.initialProjectId
            ? this.bibleTransaction.prepare(pid, args) : args;
          const pendingResult = executeBibleTool(name, effectiveArgs, { getActiveProjectId: () => this.getActiveProjectId(), initialProjectId: this.initialProjectId, getNodes: () => this.ctx.getNodes(), getEdges: () => this.ctx.getEdges(), directorSkills: this.directorSkills, getDirectorSkillChars: () => this.directorSkillChars, addDirectorSkillChars: (d) => { this.directorSkillChars += d; }, signal });
          // Bible reads/writes are synchronous: journal the receipt before yielding to another call.
          if ((name === 'get_film_bible' || name === 'update_film_bible') && pendingResult?.success && pendingResult.bible) {
            this.bibleTransaction.observe(pendingResult.bible, name === 'update_film_bible');
            if (name === 'update_film_bible') this.bibleTransaction.rememberId(args, effectiveArgs);
          }
          const result = await pendingResult;
          if (result?.success && normalized.normalizedCount) {
            result.normalizedCount = normalized.normalizedCount;
            result.recovery = 'TOOL_ARGUMENT_JSON_NORMALIZED';
          }
          if (name === 'update_film_bible' && result?.success) {
            if (effectiveArgs.expectedRevision !== args.expectedRevision) {
              result.recovery = 'FILM_BIBLE_SAFE_REBASE';
              result.originalRevision = args.expectedRevision;
            }
            if (effectiveArgs.id !== args.id) {
              result.idRecovery = 'FILM_BIBLE_SAFE_ID';
              result.recovery ??= 'FILM_BIBLE_SAFE_ID';
              result.canonicalId = effectiveArgs.id;
              result.originalId = args.id;
              result.message = 'Use canonicalId for all subsequent references; localized text belongs in fields.name.';
            }
          }
          if(result?.success && (name==='save_story_dna'||name==='clone_story_variation')){
            this.authoredScreenplayRequired=true;
            this.selectedStoryId=typeof result.dna?.id==='string'?result.dna.id:undefined;
            this.directorPlan=undefined;
            this.appliedPlan=undefined;
            this.approvedRender=null;
          }
          return result;
        }
      case 'apply_workflow_template':
        return this.toolApplyWorkflowTemplate(args, signal);
      case 'plan_video_workflow': {
        this.planAttempted = true;
        this.planFailure = undefined;
        this.directorPlan = undefined;
        this.appliedPlan = undefined;
        const projectId = this.getActiveProjectId();
        if (!projectId || projectId !== this.initialProjectId) return { success: false, error: 'PROJECT_REQUIRED_OR_CHANGED' };
        try {
          const effectiveTier = this.getValidEffectiveServiceTier();
          const normalizedStoryDnaArg = args.storyDnaId === undefined || args.storyDnaId === null
            || (typeof args.storyDnaId === 'string' && !args.storyDnaId.trim())
            ? undefined
            : args.storyDnaId;
          if(normalizedStoryDnaArg!==undefined||args.screenplay!==undefined)this.authoredScreenplayRequired=true;
          const storyId = normalizedStoryDnaArg ?? this.selectedStoryId;
          if(this.authoredScreenplayRequired&&args.screenplay===undefined&&storyId===undefined)throw new Error('AUTHORED_SCREENPLAY_REQUIRED');
          if(this.selectedStoryId&&storyId!==this.selectedStoryId)throw new Error('STORY_DNA_SELECTION_CHANGED');
          if(storyId===undefined&&this.authoredScreenplayRequired&&args.screenplay===undefined)throw new Error('STORY_DNA_SELECTION_REQUIRED');
          if (storyId !== undefined && (typeof storyId !== 'string' || !storyId.trim())) throw new Error('INVALID_STORY_DNA_ID');
          const story = storyId === undefined ? undefined : loadStoryDnas(projectId).find(d => d.id === storyId && d.projectId === projectId);
          if (storyId !== undefined && !story) throw new Error('STORY_DNA_NOT_FOUND_IN_PROJECT');
          const sourceIntent = args.intent ?? (story ? compileStoryDnaToVideoIntent(story) : undefined);
          if (!isPlainObject(sourceIntent)) {
            this.planFailure = 'INVALID_INTENT';
            return { success: false, error: 'INVALID_INTENT', argumentPath: 'arguments.intent', expectedType: 'object',
              actualType: sourceIntent === undefined ? 'undefined' : Array.isArray(sourceIntent) ? 'array' : typeof sourceIntent,
              message: 'Provide a structured intent object with genre, durationSeconds, aspectRatio, entities and shots, or omit intent and provide a valid saved storyDnaId. A saved Story DNA still requires an authored screenplay for build.' };
          }
          const planIntent = effectiveTier && !sourceIntent.serviceTier
            ? { ...sourceIntent, serviceTier: effectiveTier }
            : sourceIntent;
          const overrideLock = args.overrideIntentLock === true;
          const activeBible = readFilmBible(projectId);
          const activeLock: CreativeBriefLock | null = overrideLock
            ? null
            : (readCreativeBriefLock(projectId) ?? activeBible.creativeBriefLock ?? null);
          // Align an AI arithmetic slip in intent.durationSeconds with sum(shots) - crossfade
          // overlap, but never override a user-locked total duration.
          const timeline = reconcileTimelineDuration(planIntent, lockedTotalDurationSeconds(activeLock));
          const parsedIntent = parseVideoIntent(timeline.intent);
          const chatImages = this.ctx.getImageAttachments?.() ?? [];
          const strictEntities = parsedIntent.entities.filter((e) => e.consistency === 'strict');
          const stagedChatUploadNodes = this.ctx.getNodes().filter(
            (n) => n.data.kind === 'uploadImage' && String(n.data.config?.mediaId ?? '').trim().length > 0,
          );
          const anyStrictUsesRef = strictEntities.some((e) => Boolean(e.referenceNodeId?.trim()));
          if (chatImages.length > 0 && strictEntities.length > 0 && !anyStrictUsesRef && args.ignoreChatImages !== true) {
            if (stagedChatUploadNodes.length === 0) {
              this.planFailure = 'CHAT_IMAGES_NOT_IMPORTED_YET';
              return {
                success: false,
                error: 'CHAT_IMAGES_NOT_IMPORTED_YET',
                availableImages: chatImages.map((img, idx) => ({ index: idx + 1, id: img.id, name: img.name })),
                message: `User attached ${chatImages.length} reference image(s) (${chatImages.map((i) => i.name).join(', ')}), but none were imported onto the canvas yet and no strict entity sets referenceNodeId. Call import_chat_image for each character/reference image FIRST to get its nodeId, then re-call plan_video_workflow with entities[].referenceNodeId set to those nodeIds (do NOT generate duplicate DNA Sheet/Hero Ref for user-provided images). Set ignoreChatImages=true ONLY if the user explicitly asked to ignore their attached images.`,
              };
            }
            const localChatUploads = stagedChatUploadNodes.filter((n) => String(n.data.config?.mediaId ?? '').startsWith('local-chat-'));
            if (localChatUploads.length > 0) {
              this.planFailure = 'STAGED_CHAT_IMAGES_UNBOUND';
              return {
                success: false,
                error: 'STAGED_CHAT_IMAGES_UNBOUND',
                stagedUploadNodes: localChatUploads.map((n) => ({
                  nodeId: n.id,
                  title: n.data.title,
                  fileName: n.data.config?.fileName ?? n.data.config?.source ?? '',
                })),
                message: `${localChatUploads.length} user reference image node(s) are already staged on canvas (${localChatUploads.map((n) => `${n.id}:${n.data.title}`).join(', ')}), but no strict entity sets entities[].referenceNodeId. Bind those nodeIds via entities[].referenceNodeId so shots wire directly to the user's real images without generating duplicate DNA Sheet/Hero Ref nodes, then re-call plan_video_workflow.`,
              };
            }
          }
          if (activeLock) {
            const lockCheck = validateCanonAgainstIntentLock(activeLock, {
              entities: parsedIntent.entities,
              prompts: parsedIntent.shots.map((s) => ({
                id: s.id,
                text: [s.action, s.environment, s.spatial, s.initialContainment, s.startFrame, s.endFrame, parsedIntent.style]
                  .filter(Boolean)
                  .join(' . '),
              })),
            });
            const driftViolations = lockCheck.violations.filter(
              (v) => v.code === 'USER_INTENT_CANON_DRIFT' || v.code === 'FORBIDDEN_ELEMENT_INTRODUCED',
            );
            if (driftViolations.length > 0) {
              this.planFailure = 'USER_INTENT_CANON_DRIFT';
              return {
                success: false,
                error: 'USER_INTENT_CANON_DRIFT',
                violations: driftViolations,
                message: driftViolations.map((v) => v.message).join(' '),
              };
            }
          }
          const draftOmni = parsedIntent.shots.some((s) => s.durationSeconds > 8) && parsedIntent.qualityTarget !== 'master';
          const draftReport=evaluateScript(parsedIntent,args.screenplay,story,undefined,draftOmni?{genrePolicy:{modelFamily:'omni'}}:undefined);
          const screenplay=draftReport.status==='PASS'||draftReport.status==='REVIEW_REQUIRED'?structuredClone(args.screenplay as Screenplay):undefined;
          const visuals=new Map(screenplay?.shots.map(s=>[s.shotId,{visualStart:s.visualStart,visualEnd:s.visualEnd}]));
          const injectedHardConstraints = [...new Set([
            ...(parsedIntent.hardConstraints ?? []),
            ...(activeLock?.hardConstraints ?? []),
            ...(activeLock?.forbiddenElements.map((f) => `no ${f}`) ?? []),
          ])];
          const effectiveIntent: Intent = {
            ...parsedIntent,
            ...(parsedIntent.genreId === undefined && activeLock?.genreId ? { genreId: activeLock.genreId } : {}),
            ...(parsedIntent.mediumLock === undefined && activeLock?.lockedMedium ? { mediumLock: activeLock.lockedMedium } : {}),
            ...(injectedHardConstraints.length > 0 ? { hardConstraints: injectedHardConstraints } : {}),
            ...(parsedIntent.objectLedger === undefined && screenplay?.objectLedger
              ? { objectLedger: screenplay.objectLedger as unknown as Record<string, unknown> }
              : {}),
            shots: parsedIntent.shots.map((s) => {
              const spShot = screenplay?.shots.find((x) => x.shotId === s.id);
              const c = spShot?.cinematography;
              const direction = c ? cinematicDirection(c) : undefined;
              return {
                ...s,
                ...(direction ? { camera: direction.camera, ...(direction.lighting ? { lighting: direction.lighting } : {}) } : {}),
                ...(s.initialContainment === undefined && spShot?.initialContainment
                  ? { initialContainment: spShot.initialContainment }
                  : {}),
              };
            }),
          };
          const plan = compileVideoIntent(effectiveIntent, projectId, this.ctx.getNodes(), this.ctx.getEdges(), {
            allowMissingReferenceFallback: true,
            allowPendingReferenceSource: true,
            shotVisuals: visuals,
            creativeBriefLock: activeLock,
          });
          if (timeline.reconciled) {
            plan.warnings.push(`TIMELINE_DURATION_AUTO_RECONCILED: declared ${timeline.reconciled.declaredSeconds}s aligned to computed ${timeline.reconciled.computedSeconds}s (sum of shot durations minus crossfade overlap; no user-locked total).`);
          }
          const resolvedGenre = plan.genreProfile ?? resolveGenreProfile({
            genre: effectiveIntent.genreId ?? activeLock?.genreId ?? effectiveIntent.genre,
            prompt: `${effectiveIntent.genre} ${effectiveIntent.style ?? ''} ${effectiveIntent.shots.map((s) => s.action).join(' ')}`,
          });
          const promptContradictions: CompiledPromptContradiction[] = [...(plan.promptContradictions ?? [])];
          for (const pNode of plan.nodes) {
            if (pNode.kind !== 'prompt' || typeof pNode.config.prompt !== 'string') continue;
            if (promptContradictions.some((item) => item.nodeAlias === pNode.alias)) continue;
            const isKeyframePrompt = /(?:keyp|startp|endp|_dnap|^anchor\d+p)$/.test(pNode.alias);
            const checkRole = /endp$/.test(pNode.alias)
              ? 'end_frame'
              : /(?:keyp|startp)$/.test(pNode.alias)
                ? 'start_frame'
                : /(?:_dnap|^anchor\d+p)$/.test(pNode.alias)
                  ? 'reference'
                  : 'video';
            const found = detectPromptContradictions(pNode.config.prompt, {
              promptRole: checkRole,
              isStillKeyframe: isKeyframePrompt,
              hardConstraints: effectiveIntent.hardConstraints,
              mediumLock: effectiveIntent.mediumLock,
              style: effectiveIntent.style,
            });
            for (const contradiction of found) {
              promptContradictions.push({ nodeAlias: pNode.alias, promptRole: checkRole, contradiction });
            }
          }
          const blockingContradictions = promptContradictions.filter((c) => c.contradiction.severity === 'error');
          const id = 'director-plan-' + (++this.qcState.directorPlanSequence);
          this.planPassCount += 1;
          const actionableWarnings = classifyActionablePlanWarnings(plan.warnings);
          for (const bc of blockingContradictions) {
            const label = `${bc.contradiction.code}:${bc.shotId ?? bc.nodeAlias} — ${bc.contradiction.message}`;
            if (!actionableWarnings.some((w) => w.includes(bc.contradiction.code))) {
              actionableWarnings.push(label);
            }
          }
          const plannedVideoModels = plan.nodes
            .filter((n) => ['t2v', 'i2v', 'reference', 'interpolation', 'extend'].includes(n.kind))
            .map((n) => String(n.config?.model ?? '').toLowerCase());
          const inferredModelFamily: 'veo' | 'omni' | undefined =
            plannedVideoModels.length > 0 && plannedVideoModels.every((m) => m.includes('omni'))
              ? 'omni'
              : plannedVideoModels.length > 0 && plannedVideoModels.every((m) => m.includes('veo'))
                ? 'veo'
                : plannedVideoModels.some((m) => m.includes('omni'))
                  ? 'omni'
                  : undefined;
          const authoredGenrePolicy = isPlainObject(args.screenplay) && isPlainObject(args.screenplay.genrePolicy)
            ? (args.screenplay.genrePolicy as { genreAllowsEllipsis?: boolean; strictPhysicalProcess?: boolean; modelFamily?: 'veo' | 'omni' | 'auto'; empiricalPriors?: Record<string, { setupSeconds?: number; secondsPerRepetition?: number; transitionSeconds?: number; resultHoldSeconds?: number }> })
            : undefined;
          const scriptReport = evaluateScript(effectiveIntent, args.screenplay, story, actionableWarnings, {
            genrePolicy: {
              genreAllowsEllipsis: authoredGenrePolicy?.genreAllowsEllipsis ?? resolvedGenre.pacingPolicy.allowsEllipsis,
              strictPhysicalProcess: authoredGenrePolicy?.strictPhysicalProcess ?? (resolvedGenre.actionComplexityPolicy === 'strict_atomic_physical'),
              ...(authoredGenrePolicy?.modelFamily ?? inferredModelFamily
                ? { modelFamily: authoredGenrePolicy?.modelFamily ?? inferredModelFamily }
                : {}),
              ...(authoredGenrePolicy?.empiricalPriors ? { empiricalPriors: authoredGenrePolicy.empiricalPriors } : {}),
            },
          });
          const departments=reviewCreativeDepartments(effectiveIntent,screenplay,scriptReport,story);
          const capabilityBlockers = actionableWarnings.filter((w) => w.startsWith('CAPABILITY_UNAVAILABLE:'));
          const buildable=(scriptReport.status==='PASS'||scriptReport.status==='UNVERIFIED') && blockingContradictions.length === 0 && capabilityBlockers.length === 0;
          const selfReviewRequired = scriptReport.status === 'BLOCKED' || scriptReport.status === 'REVIEW_REQUIRED' || actionableWarnings.length > 0 || blockingContradictions.length > 0;
          const genreProfileSummary = {
            id: resolvedGenre.id,
            label: resolvedGenre.label,
            defaultStoryStructure: resolvedGenre.defaultStoryStructure,
            actionComplexityPolicy: resolvedGenre.actionComplexityPolicy,
            pacingPolicy: resolvedGenre.pacingPolicy,
            audioPolicy: {
              mode: resolvedGenre.audioPolicy.mode,
              allowsBackgroundMusic: resolvedGenre.audioPolicy.allowsBackgroundMusic,
              allowsVoiceover: resolvedGenre.audioPolicy.allowsVoiceover,
              primaryFoley: resolvedGenre.audioPolicy.primaryFoley,
            },
            preferredStrategies: resolvedGenre.modelPreferences.preferredStrategies,
          };
          let optimizerSummary: {
            recommendedCandidateId: string;
            recommendedLabel: string;
            totalScore: number;
            scores: WorkflowQualityScores;
            knownCredits: number;
            creditEstimateStatus?: 'known' | 'unverified';
            totalTrimWasteSeconds: number;
            hardConstraintsPreserved: boolean;
            candidateCount: number;
          } | undefined;
          try {
            const opt = optimizeWorkflowCandidates(
              effectiveIntent,
              undefined,
              resolvedGenre.qualityWeights,
            );
            optimizerSummary = {
              recommendedCandidateId: opt.recommended.candidateId,
              recommendedLabel: opt.recommended.label,
              totalScore: opt.recommended.totalScore,
              scores: opt.recommended.scores,
              knownCredits: opt.recommended.knownCredits,
              creditEstimateStatus: opt.recommended.knownCredits > 0 ? 'known' : 'unverified',
              totalTrimWasteSeconds: opt.recommended.totalTrimWasteSeconds,
              hardConstraintsPreserved: opt.recommended.hardConstraintsPreserved,
              candidateCount: opt.candidates.length,
            };
          } catch {
            optimizerSummary = undefined;
          }
          this.directorPlan = { id, graph: this.planEvidenceIdentity(), plan, scriptReport,
            ...(story ? {storyIdentity:{id:story.id,snapshot:JSON.stringify(story),updatedAt:story.updatedAt}} : {}),
            ...(screenplay?{screenplay}:{}),departments,bibleRevision: activeBible.revision,
            effectiveIntent, promptContradictions, ...(overrideLock ? { overrideIntentLock: true } : {}),
            readyToBuild: buildable && !selfReviewRequired };
          if(story)this.selectedStoryId=story.id;
          const note = selfReviewRequired && this.planPassCount >= 3
            ? 'REVIEW LIMIT REACHED. Unresolved issues remain; do not claim quality PASS. Correct issues or report blockers.'
            : selfReviewRequired
            ? `PLANNED (draft pass ${this.planPassCount}/3) with ${actionableWarnings.length} actionable quality warning(s). Run a professional Director/DOP self-review pass (hook & emotional arc, Character DNA & continuity, shot-scale variety & pacing, lip-sync/voice/audio hygiene, transitions), fix every actionable warning, and re-call plan_video_workflow (max 2 refinement passes, 0 credits) BEFORE calling build_planned_video(planId, mode) + validate_graph.`
            : 'PLANNED and passed pre-commit checks. For open-ended AI-authored prompts, if you spot any remaining creative/continuity gap on pass 1 you may run 1 optional refinement pass; otherwise immediately call build_planned_video(planId, mode) in one atomic step, then validate_graph, and include a brief professional self-review summary in your reply. Do NOT call update_node_config or add_node in this turn.';
          const blockingIssues = [
            ...capabilityBlockers.map((w) => String(w).slice(0, 260)),
            ...scriptReport.issues
              .filter((issue) => issue.severity === 'error' || scriptReport.status === 'REVIEW_REQUIRED')
              .map((issue) => `${issue.code}${issue.shotId ? `@${issue.shotId}` : ''}: ${String(issue.detail).slice(0, 220)}`),
            ...blockingContradictions.map((c) => `${c.contradiction.code}@${c.shotId ?? c.nodeAlias}: ${String(c.contradiction.message).slice(0, 220)}`),
          ].slice(0, 12);
          const blockedFixNote = buildable
            ? undefined
            : `BLOCKED (draft pass ${this.planPassCount}): fix ONLY the blockingIssues below in the screenplay/intent, keep the rest unchanged, then re-call plan_video_workflow with the corrected full payload. Preserve any saved Story DNA and required screenplay; never omit them to evade a quality gate. Do NOT call build_planned_video until buildable=true.`;
          const wantAutoBuild = args.autoBuild === true;
          if (wantAutoBuild && buildable) {
            const requestedBuildMode = args.buildMode;
            if (requestedBuildMode !== undefined && requestedBuildMode !== 'reconcile' && requestedBuildMode !== 'append' && requestedBuildMode !== 'replace') {
              return { success: false, error: 'INVALID_BUILD_MODE' };
            }
            const planUsesExistingRefs = plan.edges.some((e) => e.source.startsWith('existing:') || e.target.startsWith('existing:'));
            const requestedOrDefaultBuildMode = requestedBuildMode ?? (this.ctx.getNodes().length === 0 ? 'replace' : 'reconcile');
            const effectiveBuildMode =
              requestedOrDefaultBuildMode === 'replace' && planUsesExistingRefs
                ? 'reconcile'
                : requestedOrDefaultBuildMode;
            const buildResult = await this.executeTool('build_planned_video', { planId: id, mode: effectiveBuildMode }, signal);
            if (buildResult.success === true && buildResult.changed === true) {
              const validationResult = this.toolValidateGraph();
              const valid = validationResult.valid === true;
              return {
                success: true,
                ...(normalized.normalizedCount ? { normalizedCount: normalized.normalizedCount, recovery: 'TOOL_ARGUMENT_JSON_NORMALIZED' } : {}),
                planId: id,
                planPass: this.planPassCount,
                shotCount: plan.shotCount,
                methods: plan.methods,
                nodeCount: plan.nodes.length,
                edgeCount: plan.edges.length,
                targetDurationSeconds: plan.targetDurationSeconds,
                warnings: plan.warnings,
                actionableWarnings,
                promptContradictions,
                genreProfile: genreProfileSummary,
                ...(optimizerSummary ? { optimizerSummary } : {}),
                selfReviewRequired: false,
                scriptReport,
                buildable: true,
                departments,
                ...(story ? { storyDnaId: story.id, storyUpdatedAt: story.updatedAt, compiledIntent: effectiveIntent } : {}),
                graph: plan,
                atomic: plan.atomic,
                autoBuilt: true,
                buildMode: effectiveBuildMode,
                buildResult: {
                  success: true,
                  changed: true,
                  validated: buildResult.validated === true,
                  mode: effectiveBuildMode,
                  addedNodes: buildResult.addedNodes,
                  addedEdges: buildResult.addedEdges,
                  autoWiredRefCount: buildResult.autoWiredRefCount ?? 0,
                },
                validationResult,
                note: valid
                  ? 'PLANNED, BUILT, and VALIDATED in one atomic step (0 credits spent; no render started). Do NOT call build_planned_video, auto_layout, or validate_graph again — present a concise Vietnamese summary now.'
                  : 'PLANNED and BUILT, but validate_graph reported issues; inspect validationResult and repair.',
              };
            }
            return {
              success: false,
              error: String(buildResult.error ?? 'AUTO_BUILD_FAILED'),
              planId: id,
              buildResult,
              message: typeof buildResult.message === 'string' ? buildResult.message : 'Auto-build failed; call build_planned_video separately or adjust buildMode.',
            };
          }
          return {
            success: true,
            ...(normalized.normalizedCount ? { normalizedCount: normalized.normalizedCount, recovery: 'TOOL_ARGUMENT_JSON_NORMALIZED' } : {}),
            planId: id,
            planPass: this.planPassCount,
            shotCount: plan.shotCount,
            methods: plan.methods,
            nodeCount: plan.nodes.length,
            edgeCount: plan.edges.length,
            targetDurationSeconds: plan.targetDurationSeconds,
            warnings: plan.warnings,
            actionableWarnings,
            promptContradictions,
            genreProfile: genreProfileSummary,
            ...(optimizerSummary ? { optimizerSummary } : {}),
            selfReviewRequired,
            scriptReport,buildable,departments,
            ...(buildable ? {} : { blockingIssues, fixInstruction: blockedFixNote }),
            ...(story ? {storyDnaId:story.id,storyUpdatedAt:story.updatedAt,compiledIntent:effectiveIntent} : {}),
            // A blocked plan can never be built, so omit the large compiled graph to keep the
            // recovery context small and focused on the blocking issues.
            ...(buildable ? { graph: plan } : {}),
            atomic: plan.atomic,
            note,
          };
        } catch (error) {
          const raw = error instanceof Error ? error.message : 'PLANNER_FAILED';
          let sep = raw.indexOf(' — ');
          let sepLen = 3;
          // Some planner errors use "CODE: detail" instead of "CODE — detail"; keep that detail too.
          if (sep < 0) {
            const colon = /^[A-Z][A-Z0-9_]{2,}:\s/.exec(raw);
            if (colon) { sep = colon[0].indexOf(':'); sepLen = colon[0].length - sep; }
          }
          const code = sep >= 0 ? raw.slice(0, sep) : raw;
          const detail = sep >= 0 ? raw.slice(sep + sepLen).trim() : undefined;
          this.planFailure = code;
          return { success: false, error: code, ...(detail ? { message: detail } : {}) };
        }
      }
      case 'build_planned_video': {
        const saved = this.directorPlan;
        if (!saved || saved.id !== args.planId || saved.graph !== this.planEvidenceIdentity() || this.getActiveProjectId() !== this.initialProjectId)
          return { success: false, error: 'STALE_OR_MISSING_DIRECTOR_PLAN' };
        const buildProjectId = this.getActiveProjectId();
        if (buildProjectId && saved.overrideIntentLock !== true) {
          const activeLock = readCreativeBriefLock(buildProjectId) ?? readFilmBible(buildProjectId).creativeBriefLock ?? null;
          if (activeLock) {
            const lockCheck = validateCanonAgainstIntentLock(activeLock, {
              entities: saved.effectiveIntent.entities,
              prompts: saved.effectiveIntent.shots.map((s) => ({
                id: s.id,
                text: [s.action, s.environment, s.spatial, s.initialContainment, s.startFrame, s.endFrame, saved.effectiveIntent.style]
                  .filter(Boolean)
                  .join(' . '),
              })),
            });
            const driftViolations = lockCheck.violations.filter(
              (v) => v.code === 'USER_INTENT_CANON_DRIFT' || v.code === 'FORBIDDEN_ELEMENT_INTRODUCED',
            );
            if (driftViolations.length > 0) {
              return {
                success: false,
                error: 'USER_INTENT_CANON_DRIFT',
                violations: driftViolations,
                message: driftViolations.map((v) => v.message).join(' '),
              };
            }
          }
        }
        const highSeverityContradictions = saved.promptContradictions.filter(
          (c) => c.contradiction.severity === 'error',
        );
        if (highSeverityContradictions.length > 0) {
          return {
            success: false,
            error: 'PROMPT_CONTRADICTION_BLOCKED',
            contradictions: highSeverityContradictions,
            message: highSeverityContradictions
              .map((c) => `${c.nodeAlias} [${c.contradiction.code}]: ${c.contradiction.message}`)
              .join(' | '),
          };
        }
        const capabilityBlockers = saved.plan.warnings.filter((w) => w.startsWith('CAPABILITY_UNAVAILABLE:'));
        if (capabilityBlockers.length > 0) {
          return {
            success: false,
            error: 'CAPABILITY_UNAVAILABLE',
            blockingIssues: capabilityBlockers,
            message: capabilityBlockers.join(' | '),
          };
        }
        if (saved.scriptReport.status === 'BLOCKED' || saved.scriptReport.status === 'REVIEW_REQUIRED')
          return {success:false,error:'SCRIPT_QUALITY_GATE_BLOCKED',scriptReport:saved.scriptReport};
        const validateCreativeSource=()=>{
          if(saved.storyIdentity){
            const current=loadStoryDnas(this.initialProjectId).find(d=>d.id===saved.storyIdentity!.id&&d.projectId===this.initialProjectId);
            if(!current||JSON.stringify(current)!==saved.storyIdentity.snapshot)return 'STALE_STORY_DNA_REPLAN_REQUIRED';
          }
          if(saved.scriptReport.status!=='UNVERIFIED'&&this.initialProjectId&&readFilmBible(this.initialProjectId).revision!==saved.bibleRevision)return 'STALE_FILM_BIBLE_REPLAN_REQUIRED';
          if(this.directorPlan!==saved)return 'STALE_SCRIPT_PLAN';
          return undefined;
        };
        const creativeError=validateCreativeSource();
        if(creativeError)return {success:false,error:creativeError};
        if (args.mode !== undefined && args.mode !== 'reconcile' && args.mode !== 'append' && args.mode !== 'replace') return { success: false, error: 'INVALID_BUILD_MODE' };
        const mode = args.mode ?? 'reconcile';
        if (mode === 'replace' && saved.plan.edges.some(e => e.source.startsWith('existing:'))) {
          return {
            success: false,
            error: 'REPLACE_REQUIRES_SELF_CONTAINED_PLAN',
            message: 'Plan references existing canvas node(s), so mode="replace" is blocked. Either call build_planned_video(planId, mode="reconcile"|"append") to keep those references, OR re-call plan_video_workflow WITHOUT entities[].referenceNodeId (and autoBuild=true, buildMode="replace") to build a self-contained workflow.',
          };
        }
        const old = this.ctx.getNodes();
        const offsetY = mode === 'append' && old.length ? Math.max(...old.map(n => n.position.y)) + 600 : 0;
        this.workflowBuildInFlight = true;
        try {
          const descriptor:ProductionDescriptor={...saved.plan.descriptor,...(saved.screenplay&&saved.scriptReport.status==='PASS'?{creative:{
            screenplay:saved.screenplay,report:saved.scriptReport,departments:saved.departments,bibleRevision:saved.bibleRevision,
            ...(saved.storyIdentity?{storyDnaId:saved.storyIdentity.id,storyUpdatedAt:saved.storyIdentity.updatedAt}:{})
          }}:{})};
          const result = await this.toolBuildWorkflow({ mode, nodes: saved.plan.nodes.map(n => ({ ...n, y: n.y + offsetY })), edges: saved.plan.edges }, saved.graph, descriptor, signal,validateCreativeSource);
          if (result.success === true && result.changed === true) { this.directorPlan = undefined; this.appliedPlan = { id: saved.id, graph: this.planEvidenceIdentity(), mode, plan: saved.plan }; }
          return {
            ...result,
            planId: saved.id,
            scriptReport:saved.scriptReport,
            atomic: result.success === true,
            ...(result.success === true ? { note: 'Compiled DAG committed atomically with complete prompts. Do NOT call update_node_config/add_node/connect_nodes in this turn (blocked by atomic plan guard); run auto_layout (optional) and validate_graph, then report the summary.' } : {}),
          };
        } finally { this.workflowBuildInFlight = false; }
      }
      case 'get_available_nodes':
        return this.toolGetAvailableNodes();
      case 'build_workflow': {
        // A pending compiled video plan is authoritative for this build. Do not
        // let legacy manual chunks silently omit the planner's reference edges.
        if (this.directorPlan) {
          if (!Array.isArray(args.nodes) || !args.nodes.length || !Array.isArray(args.edges)) return { success: false, error: 'INVALID_WORKFLOW_SIZE' };
          const saved = this.directorPlan;
          if (!isLegacyPlanChunk(args, saved.plan, true)) return { success: false, error: 'PLAN_APPLICATION_REQUIRED', planId: saved.id, message: 'Apply the compiled plan via build_planned_video; do not rebuild unrelated manual chunks.' };
          const result = await this.executeTool('build_planned_video', { planId: saved.id, mode: args.mode ?? 'reconcile' }, signal);
          return { ...result, ...(result.success === true ? { recovery: 'COMPILED_PLAN_APPLIED', planId: saved.id } : {}) };
        }
        // A repeated legacy chunk after applying a plan is not another build.
        // The graph must still match the commit receipt. Replan for new work.
        if (this.appliedPlan) {
          const applied = this.appliedPlan;
          if (applied.graph !== this.planEvidenceIdentity()) return { success: false, error: 'STALE_APPLIED_PLAN', message: 'Canvas changed; create a new plan before building.' };
          if ((args.mode ?? 'reconcile') !== applied.mode) return { success: false, error: 'PLAN_MODE_CHANGED', message: 'Create a new plan before changing build mode.' };
          if (!isLegacyPlanChunk(args, applied.plan, false)) return { success: false, error: 'PLAN_ALREADY_APPLIED_REPLAN_REQUIRED', message: 'Additional work needs a new plan.' };
          return { success: true, changed: false, validated: true, atomic: true, alreadyApplied: true, planId: applied.id, recovery: 'PLAN_ALREADY_APPLIED', message: 'Compiled plan already committed; this manual chunk was not applied. Replan for additional work.' };
        }
        this.workflowBuildInFlight = true;
        try { return await this.toolBuildWorkflow(args, undefined, undefined, signal); } finally { this.workflowBuildInFlight = false; }
      }
      case 'get_current_graph':
        return this.toolGetCurrentGraph();
      case 'add_node':
        return this.toolAddNode(args);
      case 'import_chat_image':
      case 'upload_media_to_canvas':
      case 'generate_reference_image': {
        const res = name === 'import_chat_image'
          ? await this.toolImportChatImage(args)
          : name === 'upload_media_to_canvas'
            ? await this.toolUploadExternalMedia(args)
            : await this.toolGenerateReferenceImage(args, signal);
        if (res?.success === true && this.directorPlan && !this.directorPlan.readyToBuild) {
          this.directorPlan = undefined;
        }
        return res;
      }
      case 'update_node_config':
        return this.toolUpdateNodeConfig(args);
      case 'connect_nodes':
        return this.toolConnectNodes(args);
      case 'disconnect_edge':
        return this.toolDisconnectEdge(args);
      case 'remove_node':
        return this.toolRemoveNode(args);
      case 'clear_canvas':
        return this.toolClearCanvas();
      case 'auto_layout':
        return this.toolAutoLayout(args.strategy);
      case 'validate_graph':
        return this.toolValidateGraph();
      case 'request_render_approval':
        return this.toolRequestRenderApproval(args);
      case 'trigger_render':
        return this.toolTriggerRender(args);
      case 'get_run_status':
        return this.toolGetRunStatus();
      case 'cancel_render':
        return this.toolCancelRender();
      default:
        throw new Error(`Công cụ không xác định: ${name}`);
    }
  }

  private toolGetAvailableNodes(): AvailableNodesResult {
    // Runtime/palette registry is the single source of truth. Never suggest
    // deprecated/removed kinds, non-connectable ports or unsupported executor
    // paths as production-ready.
    const list = palette.map((spec) => {
      const ports = nodePortCatalog[spec.kind] || { inputs: [], outputs: [] };
      const cap = capabilityFor(spec.kind);
      const runtime = runtimeCapabilityMatrix.find(row => row.kind === spec.kind);
      return {
        kind: spec.kind, title: spec.title, description: spec.subtitle, group: spec.group,
        maturity: cap.maturity, runtime: runtime?.runtime || 'COMING_SOON',
        runnable: Boolean(runtime?.executor && !spec.paletteDisabled),
        experimental: Boolean(spec.experimental || cap.experimental),
        limits: cap.summary,
        inputs: ports.inputs.map(p => ({
          id: p.id, type: p.type, required: Boolean(p.required), multiple: Boolean(p.multiple),
          connectable: p.connectable !== false, configKey: p.configKey,
          note: p.note,
        })),
        outputs: ports.outputs.map(p => ({
          id: p.id, type: p.type, connectable: p.connectable !== false, note: p.note,
        })),
        configKeys: Object.keys(spec.config),
        defaultConfig: spec.config,
      };
    });
    const paletteKinds = new Set(palette.map((s) => s.kind));
    const internalRunnableNodes = runtimeCapabilityMatrix
      .filter((row) => row.executor && !paletteKinds.has(row.kind))
      .map((row) => {
        const spec = paletteSpecForKind(row.kind);
        const ports = nodePortCatalog[row.kind] || { inputs: [], outputs: [] };
        return {
          kind: row.kind,
          title: spec?.title || row.kind,
          runnable: true,
          inputs: ports.inputs.map((p) => ({
            id: p.id, type: p.type, required: Boolean(p.required), multiple: Boolean(p.multiple),
            connectable: p.connectable !== false, configKey: p.configKey, note: p.note,
          })),
          outputs: ports.outputs.map((p) => ({
            id: p.id, type: p.type, connectable: p.connectable !== false, note: p.note,
          })),
          note: row.note,
        };
      });
    const unavailableNodes = runtimeCapabilityMatrix
      .filter(row => !row.executor)
      .map(row => ({
        kind: row.kind, status: row.runtime,
        description: paletteSpecForKind(row.kind)?.subtitle || row.note,
        reason: row.note
      }));
    return {
      availableNodes: list,
      internalRunnableNodes,
      unavailableNodes,
      totalKinds: list.length,
      note: 'Catalog đọc từ palette/runtime hiện tại; không dùng node thiếu executor. Chỉ dùng output connectable và cổng đúng kiểu. Tạo workflow nhiều cảnh bằng build_workflow, validate_graph trước khi báo thành công. Không tự render.',
      semanticRestrictions: [
        'STORYBOARD_REQUIRES_UPSCALE: KHÔNG nối trực tiếp t2i / imageUpscale(1K) / imageWatermarkRemove(từ t2i 1K) → storyboardSplit. Bắt buộc đặt Image Upscale (2K/4K) TRƯỚC Storyboard Split.',
        'IMAGE_UPSCALE_REQUIRES_FLOW_IMAGE: Image Upscale (2K/4K) chỉ nhận ảnh do Google Flow sinh ra (t2i / imageInput Flow UUID); KHÔNG nhận uploadImage, imageWatermarkRemove, imageUpscale, videoLastFrame, storyboardSplit hoặc imageInput cục bộ.',
        'VIDEO_UPSCALE_REQUIRES_FLOW_CLIP: Video Upscale chỉ nhận clip video gốc từ Google Flow (t2v/i2v/interpolation/reference/extend/videoInput Flow UUID); KHÔNG nhận videoConcat, videoWatermarkRemove, videoUpscale hoặc videoInput cục bộ.',
        'EXTEND_REQUIRES_FLOW_CLIP: Extend / Edit Video chỉ nhận clip video gốc từ Google Flow; đặt TRƯỚC Stitch / Video Upscale / Xóa Watermark.',
      ],
      practicalRules: [
        'i2v bắt buộc có ĐÚNG 1 trong 2: cổng image (1 ảnh Start) HOẶC cổng references (1–3 ảnh Ref) — KHÔNG nối cả hai cùng lúc (CONFLICTING_IMAGE_INPUTS), kèm prompt.',
        'reference.references và i2v.references tối đa 3 ảnh tham chiếu (REFERENCE_LIMIT_EXCEEDED).',
        't2i và t2v chỉ dùng config.customPrompt khi config.promptSource === "Custom"; mặc định phải nối dây vào cổng prompt.',
        'storyboardSplit gridFormat="2x2" chỉ xuất shot1..shot4 (không dùng shot5..shot9); gridFormat="3x3" xuất shot1..shot9.',
        't2v/i2v.lastFrame và download.file không connectable; dùng videoLastFrame riêng để lấy khung cuối.',
        'videoConcat chỉ nhận nhiều VIDEO ở cổng videos, không đọc prompt và không tự tạo AUDIO.',
        'uploadImage (tạo bởi import_chat_image / upload_media_to_canvas / generate_reference_image) hợp lệ khi validate_graph nhưng không nối vào imageUpscale 2K/4K.',
        '4K upscale có thể cần tài khoản Ultra; extend mặc định dùng Edit Video (Omni 1.2 Flash).',
        'Nguồn imageInput/videoInput cần mediaId thực của đúng dự án; mediaInput chỉ nối vào IMAGE/VIDEO khớp config.mediaType.',
      ],
    };
  }

  private async toolBuildWorkflow(
    args: Record<string, unknown>,
    expectedPlanEvidence?: string,
    productionDescriptor?: ProductionDescriptor,
    signal?: AbortSignal,
    validateCreativeSource?:()=>string|undefined,
  ): Promise<BuildWorkflowResult> {
    if (this.getActiveProjectId() !== this.initialProjectId) return { success: false, error: 'PROJECT_CHANGED' };
    if (this.ctx.getRunStatus?.() === 'running' || this.ctx.getNodes().some(n => n.data.status === 'running' || n.data.status === 'queued')) return { success: false, error: 'WORKFLOW_RUNTIME_BUSY' };
    const rawNodes = args.nodes;
    const rawEdges = args.edges;
    if (!Array.isArray(rawNodes) || !rawNodes.length || rawNodes.length > 100
      || !Array.isArray(rawEdges) || rawEdges.length > 300) {
      return { success: false, error: 'INVALID_WORKFLOW_SIZE', message: 'Kế hoạch phải có 1–100 node và 0–300 dây nối.' };
    }
    if (args.mode !== undefined && args.mode !== 'reconcile' && args.mode !== 'append' && args.mode !== 'replace') return { success: false, error: 'INVALID_BUILD_MODE' };
    const definitions = validateWorkflowDefinitions(rawNodes, rawEdges);
    if (definitions.length) return { success: false, validated: false, error: 'INVALID_WORKFLOW_DEFINITION', errors: definitions, message: 'Kế hoạch có node/edge không hợp lệ; canvas được giữ nguyên.' };
    const inputNodes = rawNodes as BuildWorkflowNodeInput[];
    const inputEdges = rawEdges as BuildWorkflowEdgeInput[];
    const mode = args.mode ?? 'reconcile';
    const previousNodes = this.ctx.getNodes();
    const previousEdges = this.ctx.getEdges();
    const originalIdentity = this.graphIdentity();
    const originalEvidence = this.planEvidenceIdentity();
    const aliases = new Map<string, string>();
    const existingIds = new Set(previousNodes.map(n => n.id));
    let next = this.nextNodeIdCounter;
    const planned: FlowNode[] = [];
    const runnable = new Set(palette.filter(p => runtimeCapabilityMatrix.some(row =>
      row.kind === p.kind && row.executor && !p.paletteDisabled)).map(p => p.kind));

    for (let i = 0; i < inputNodes.length; i++) {
      const entry = inputNodes[i];
      if (!entry || typeof entry.alias !== 'string' || !/^[a-zA-Z][\w-]{0,63}$/.test(entry.alias)
        || aliases.has(entry.alias)) {
        return { success: false, error: 'INVALID_NODE_ALIAS', message: 'Alias node trùng hoặc không hợp lệ ở vị trí ' + (i + 1) };
      }
      if (!runnable.has(entry.kind)) return {
        success: false, error: 'UNSUPPORTED_NODE_KIND', message: 'Node ' + String(entry.kind) + ' chưa có executor hoạt động hoặc đã ẩn. Hãy chọn node từ get_available_nodes.',
      };
      const parsedConfig = sanitizeNodeConfig(entry.config, true, entry.alias);
      if (!parsedConfig.ok) {
        return { success: false, error: parsedConfig.error, message: parsedConfig.message };
      }
      const config = parsedConfig.config;
      let id = String(next++);
      while (existingIds.has(id) || aliasesHasId(aliases, id)) id = String(next++);
      aliases.set(entry.alias, id);
      const x = typeof entry.x === 'number' && Number.isFinite(entry.x) ? entry.x : 80 + (i % 4) * 360;
      const y = typeof entry.y === 'number' && Number.isFinite(entry.y) ? entry.y : 120 + Math.floor(i / 4) * 280;
      const newNode = this.applyEffectiveServiceTier(node(id, entry.kind, x, y, { title: entry.title?.slice(0, 120) || paletteSpecForKind(entry.kind)?.title, config, createdBy: 'ai' }));
      planned.push(newNode);
    }
    let newEdges: FlowEdge[] = [];
    const edgeKeys = new Set<string>(
      mode === 'append'
        ? previousEdges.map((e) => `${e.source}:${e.sourceHandle ?? ''}>${e.target}:${e.targetHandle ?? ''}`)
        : [],
    );
    for (const edge of inputEdges) {
      const existingSource = mode !== 'replace' && edge.source.startsWith('existing:') ? previousNodes.find(n => n.id === edge.source.slice(9)) : undefined;
      const existingTarget = mode !== 'replace' && edge.target.startsWith('existing:') ? previousNodes.find(n => n.id === edge.target.slice(9)) : undefined;
      const src = aliases.get(edge.source) ?? existingSource?.id;
      const dst = aliases.get(edge.target) ?? existingTarget?.id;
      if (!src || !dst) return { success: false, error: 'UNKNOWN_EDGE_ALIAS', message: 'Dây nối tham chiếu alias không tồn tại: ' + edge.source + ' → ' + edge.target };
      const sourceNodeObj = (existingSource ?? planned.find(n => n.id === src))!;
      const targetNodeObj = (existingTarget ?? planned.find(n => n.id === dst))!;
      const sourceKind = sourceNodeObj.data.kind;
      const targetKind = targetNodeObj.data.kind;
      const srcHandle = edge.sourceHandle.trim();
      const dstHandle = edge.targetHandle.trim();
      const output = nodePortCatalog[sourceKind]?.outputs.find(p => p.id === srcHandle && p.connectable !== false);
      const input = nodePortCatalog[targetKind]?.inputs.find(p => p.id === dstHandle && p.connectable !== false);
      const effectiveOutType = output ? effectiveOutputPortType(sourceNodeObj.data, output) : undefined;
      if (!output || !input || !effectiveOutType || !portTypesCompatible(effectiveOutType, input.type)) {
        const validOut = (nodePortCatalog[sourceKind]?.outputs ?? []).filter(p => p.connectable !== false).map(p => p.id).join(', ') || '(none)';
        const validIn = (nodePortCatalog[targetKind]?.inputs ?? []).filter(p => p.connectable !== false).map(p => p.id).join(', ') || '(none)';
        return {
          success: false,
          error: 'INVALID_EDGE_PORT',
          message: `Cổng nối không hợp lệ: ${edge.source}.${srcHandle} → ${edge.target}.${dstHandle} (${sourceKind} outputs: [${validOut}]; ${targetKind} inputs: [${validIn}]).`,
        };
      }
      const semantic = checkNodeConnectionSemantics(sourceNodeObj.data, targetNodeObj.data);
      if (!semantic.compatible) {
        return { success: false, error: semantic.code ?? 'INCOMPATIBLE_NODE_CONNECTION', message: semantic.reason ?? ('Không thể nối ' + sourceKind + ' → ' + targetKind) };
      }
      const key = src + ':' + srcHandle + '>' + dst + ':' + dstHandle;
      if (edgeKeys.has(key)) return { success: false, error: 'DUPLICATE_EDGE', message: 'Dây nối trùng: ' + key };
      edgeKeys.add(key);
      newEdges.push({
        id: 'e_' + key.replace(/[^a-zA-Z0-9]/g, '_'), source: src,
        sourceHandle: srcHandle, target: dst, targetHandle: dstHandle, type: 'default'
      });
    }
    // Compiled plans already contain their complete reference bindings. Legacy
    // manual batches may recover uniquely named anchors, before validation.
    const referenceRepair = expectedPlanEvidence === undefined ? autoWireReferenceInputs({ existingNodes: mode !== 'replace' ? previousNodes : [], existingEdges: mode !== 'replace' ? previousEdges : [], newNodes: planned, newEdges, projectId: this.getActiveProjectId() ?? '' }) : { edges: newEdges, repairs: [], issues: [] };
    newEdges = referenceRepair.edges;
    if (newEdges.length > 300) return { success: false, error: 'WORKFLOW_EDGE_LIMIT' };
    const initialSpecs = planned.map(n => ({ id: n.id, kind: n.data.kind, config: deriveRegistryConfig(n.data.kind, n.data.config || {}), inputs: nodePortCatalog[n.data.kind]?.inputs || [], outputs: nodePortCatalog[n.data.kind]?.outputs || [] }));
    const initialErrors = [...validateNewRequiredInputs(initialSpecs, newEdges), ...referenceRepair.issues];
    if (initialErrors.length) return { success: false, validated: false, error: 'WORKFLOW_VALIDATION_FAILED', errors: initialErrors, warnings: [] };
    let candidateNodes = mode === 'replace' ? planned : [...previousNodes, ...planned];
    let candidateEdges = mode === 'replace' ? newEdges : [...previousEdges, ...newEdges];
    let reconciliation: { added: number; removed: string[]; reused: string[]; updated: string[]; edgeAdds: number; edgeRemoves: string[] } | undefined;
    if (mode === 'reconcile') {
      const VIDEO_PIPELINE_KINDS = new Set(['t2v', 'i2v', 'reference', 'interpolation', 'extend', 'videoConcat']);
      const prevHasVideoBranch = previousNodes.length >= 4 && previousNodes.some((n) => VIDEO_PIPELINE_KINDS.has(n.data.kind));
      const plannedHasVideoBranch = planned.some((n) => VIDEO_PIPELINE_KINDS.has(n.data.kind));
      if (prevHasVideoBranch && !plannedHasVideoBranch) {
        return {
          success: false,
          validated: false,
          error: 'SURGICAL_EDIT_REQUIRED_PRESERVE_VIDEO_BRANCH',
          message: 'Canvas đang có sẵn các cảnh video/stitch; không dùng build_workflow(mode="reconcile") chỉ với node ảnh/upscale vì sẽ xóa mất các cảnh video hiện có. Hãy dùng add_node -> disconnect_edge -> connect_nodes -> auto_layout -> validate_graph để chèn/điều chỉnh trực tiếp trên workflow hiện tại.',
        };
      }
      const projectId = this.getActiveProjectId() ?? 'preview-project';
      const snapshot: WorkflowSnapshot = { projectId, revision: 0, nodes: previousNodes, edges: previousEdges };
      // Only explicitly AI-owned nodes can be removed automatically. Legacy nodes may
      // participate as exact reuse candidates but remain protected from implicit deletion.
      const ownedIds = new Set(previousNodes.filter(n => n.data.createdBy === 'ai' && !n.data.locked && !n.data.pinned).map(n => n.id));
      const externalIds = new Set<string>();
      for (const e of newEdges) {
        if (existingIds.has(e.source)) externalIds.add(e.source);
        if (existingIds.has(e.target)) externalIds.add(e.target);
      }
      let grow = true;
      while (grow) {
        grow = false;
        for (const e of previousEdges) {
          if (externalIds.has(e.target) && !externalIds.has(e.source)) {
            externalIds.add(e.source);
            grow = true;
          }
        }
      }
      const externalNodes = previousNodes.filter(n => externalIds.has(n.id));
      const externalEdges = previousEdges.filter(e => externalIds.has(e.source) && externalIds.has(e.target));
      try {
        const engine = new WorkflowReconciler({ preserveNodesWithMedia: true });
        const delta = engine.reconcileIntent(snapshot, { mode: 'update', nodes: [...externalNodes, ...planned], edges: [...externalEdges, ...newEdges], managedNodeIds: previousNodes.map(n => n.id), prune: false });
        const staged = engine.applyDeltaWithRollback(snapshot, delta);
        // Never silently discard a user/legacy node or a previous rendered branch.
        // Restore obsolete branches before scoped reachability GC; old output roots are
        // retained when they still consume protected media or belong to the user.
        const retained = new Set(staged.nodes.map(n => n.id));
        const removed = previousNodes.filter(n => !retained.has(n.id));
        for (const n of removed) { staged.nodes.push(n); retained.add(n.id); }
        const edgeIds = new Set(staged.edges.map(e => e.id));
        const deletedIds = new Set(removed.map(n => n.id));
        for (const e of previousEdges) if (!edgeIds.has(e.id) && (deletedIds.has(e.source) || deletedIds.has(e.target))) { staged.edges.push(e); edgeIds.add(e.id); }
        const plannedOutSources = new Set(newEdges.map(e => e.source));
        const liveOutputIds = planned.filter(n => ['download'].includes(n.data.kind) || !plannedOutSources.has(n.id)).map(n => delta.nodeIdMap[n.id] ?? n.id);
        const prevOutSources = new Set(previousEdges.map(e => e.source));
        const protectedOldOutputs = previousNodes.filter(n => (['download'].includes(n.data.kind) || !prevOutSources.has(n.id)) && !ownedIds.has(n.id)).map(n => n.id);
        const gc = new WorkflowReconciler({ preserveNodesWithMedia: true, managedNodeIds: [...ownedIds, ...planned.map(n => delta.nodeIdMap[n.id] ?? n.id).filter(id => !existingIds.has(id))], sinkNodeIds: [...new Set([...liveOutputIds, ...protectedOldOutputs])] });
        const cleaned = liveOutputIds.length ? gc.pruneOrphanNodes(staged).cleanedGraph : staged;
        candidateNodes = cleaned.nodes; candidateEdges = cleaned.edges;
        const finalIds = new Set(candidateNodes.map(n => n.id));
        for (const [alias, id] of aliases) { const mapped = delta.nodeIdMap[id] ?? id; if (!finalIds.has(mapped)) throw Error('PLANNED_NODE_PRUNED:' + alias); aliases.set(alias, mapped); }
        // Prevent visual overlap if any unrelated old nodes were preserved (e.g. user-owned or rendered media)
        const newlyAddedIds = new Set(candidateNodes.filter(n => !existingIds.has(n.id)).map(n => n.id));
        const keptOldNodes = candidateNodes.filter(n => existingIds.has(n.id) && !delta.reusedNodeIds.includes(n.id) && !externalIds.has(n.id));
        if (newlyAddedIds.size > 0 && keptOldNodes.length > 0) {
          const addedNodes = candidateNodes.filter(n => newlyAddedIds.has(n.id));
          const overlaps = addedNodes.some(a => keptOldNodes.some(o => Math.abs(a.position.x - o.position.x) < 260 && Math.abs(a.position.y - o.position.y) < 220));
          if (overlaps) {
            const minAddedY = Math.min(...addedNodes.map(n => n.position.y));
            const maxOldY = Math.max(...keptOldNodes.map(n => n.position.y));
            const shiftY = (maxOldY + 360) - minAddedY;
            if (shiftY > 0) { candidateNodes = candidateNodes.map(n => newlyAddedIds.has(n.id) ? { ...n, position: { x: n.position.x, y: n.position.y + shiftY } } : n); }
          }
        }
        reconciliation = { added: candidateNodes.filter(n => !existingIds.has(n.id)).length, removed: previousNodes.filter(n => !finalIds.has(n.id)).map(n => n.id), reused: delta.reusedNodeIds.filter(id => finalIds.has(id)), updated: delta.nodesToUpdate.map(n => n.id), edgeAdds: candidateEdges.filter(e => !previousEdges.some(o => o.id === e.id)).length, edgeRemoves: previousEdges.filter(e => !candidateEdges.some(o => o.id === e.id)).map(e => e.id) };
      } catch (e) { return { success: false, validated: false, error: 'WORKFLOW_RECONCILIATION_FAILED', message: e instanceof Error ? e.message : String(e) }; }
    }
    const nodeSpecs = candidateNodes.map(n => ({
      id: n.id, kind: n.data.kind, config: deriveRegistryConfig(n.data.kind, n.data.config || {}),
      inputs: nodePortCatalog[n.data.kind]?.inputs || [], outputs: nodePortCatalog[n.data.kind]?.outputs || [],
    }));
    const inputErrors = validateNewRequiredInputs(nodeSpecs.filter(n => [...aliases.values()].includes(n.id)), candidateEdges);
    const report = validateGraph(nodeSpecs, candidateEdges, {
      activeProject: this.ctx.getActiveProject() || { projectId: 'preview-project' },
      supportedKinds: STUDIO_SUPPORTED_KINDS,
      modelResolver: registryModelResolver,
    });
    inputErrors.push(...referenceRepair.issues);
    if (inputErrors.length) {
      for (const issue of inputErrors) if (!report.errors.some(e => e.code === issue.code && e.nodeIds.includes(issue.nodeIds[0]) && e.message === issue.message)) report.errors.push(issue);
      report.valid = false;
    }
    if (!report.valid) return {
      success: false, validated: false, error: 'WORKFLOW_VALIDATION_FAILED',
      errors: report.errors.map(e => ({ code: e.code, message: e.message, nodeIds: e.nodeIds })),
      warnings: report.warnings, message: 'Kế hoạch chưa hợp lệ, canvas được giữ nguyên.',
    };
    if ((mode === 'replace' && (previousNodes.length || previousEdges.length)) || (reconciliation?.removed.length ?? 0) > 0) {
      if (!this.ctx.onRequestApproval) return { success: false, requiresApproval: true, message: 'Cần xác nhận trước khi thay thế workflow.' };
      const approved = await this.ctx.onRequestApproval({
        id: 'build_' + Date.now(), kind: 'destructive', title: mode === 'replace' ? 'Thay thế workflow hiện tại?' : 'Dọn nhánh workflow AI không còn sử dụng?',
        summary: mode === 'replace' ? 'Thay ' + previousNodes.length + ' node và ' + previousEdges.length + ' đường nối bằng kế hoạch ' + planned.length + ' node và ' + newEdges.length + ' dây nối đã xác minh.' : 'Loại bỏ node AI không còn cần: ' + reconciliation?.removed.join(', ') + '. Giữ media hiện có.',
        scenes: [], nodeCount: previousNodes.length, edgeCount: previousEdges.length,
        graphSnapshot: { nodes: previousNodes, edges: previousEdges },
      });
      if (!approved) return { success: false, cancelled: true, message: 'Đã giữ nguyên canvas.' };
      const latestNodes = this.ctx.getNodes();
      const latestEdges = this.ctx.getEdges();
      if (this.graphIdentity() !== originalIdentity || latestNodes.length !== previousNodes.length || latestEdges.length !== previousEdges.length
        || latestNodes.some((node, i) => node.id !== previousNodes[i]?.id)
        || latestEdges.some((edge, i) => edge.id !== previousEdges[i]?.id)) {
        return {
          success: false, reason: 'STALE_GRAPH',
          message: 'Canvas đã thay đổi khi chờ xác nhận; không ghi đè dữ liệu mới. Hãy kiểm tra lại workflow.'
        };
      }
    }
    if (signal?.aborted) return { success: false, error: 'AGENT_ABORTED' };
    if (this.ctx.getRunStatus?.() === 'running' || this.ctx.getNodes().some(n => n.data.status === 'running' || n.data.status === 'queued')) return { success: false, error: 'WORKFLOW_RUNTIME_BUSY' };
    if (this.getActiveProjectId() !== this.initialProjectId || this.graphIdentity() !== originalIdentity || this.planEvidenceIdentity() !== originalEvidence) return { success: false, error: 'STALE_GRAPH', message: 'Canvas changed before commit; replan.' };
    if (expectedPlanEvidence !== undefined && expectedPlanEvidence !== this.planEvidenceIdentity())
      return { success: false, reason: 'STALE_PLAN_EVIDENCE', message: 'Media or graph changed before commit; replan.' };
    const creativeError=validateCreativeSource?.();
    if(creativeError)return {success:false,error:creativeError};
    this.ctx.onBeforeGraphMutation?.('build_workflow');
    if (mode === 'replace' || previousNodes.length === 0) {
      candidateNodes = calculateAutoLayout(candidateNodes, candidateEdges, { strategy: 'pipeline' });
    }
    if (this.ctx.commitGraph) {
      if (!this.ctx.commitGraph(candidateNodes, candidateEdges)) return { success: false, error: 'WORKFLOW_COMMIT_REJECTED', message: 'Canvas owner changed before commit.' };
    } else {
      this.ctx.setNodes(() => candidateNodes);
      this.ctx.setEdges(() => candidateEdges);
    }
    this.nextNodeIdCounter = next;
    let productionMemory: unknown = undefined;
    if (productionDescriptor) {
      try {
        const projectId = this.getActiveProjectId();
        if (!projectId || projectId !== this.initialProjectId) throw Error('PROJECT_CHANGED');
        productionMemory = { saved: true, ...saveProductionCheckpoint(projectId, productionDescriptor, Object.fromEntries(aliases), candidateNodes, candidateEdges) };
      } catch (error) {
        // Graph already committed. A storage failure must never make AI build it twice.
        productionMemory = { saved: false, warning: 'Workflow built; production checkpoint not saved: ' + (error instanceof Error ? error.message : 'storage unavailable') };
      }
    }
    return {
      success: true, changed: true, validated: true, mode, productionMemory,
      addedNodes: reconciliation?.added ?? planned.length, addedEdges: reconciliation?.edgeAdds ?? newEdges.length, reconciliation, autoWiredRefCount: referenceRepair.repairs.length, referenceRepairs: referenceRepair.repairs,
      aliases: Object.fromEntries(aliases), warnings: report.warnings,
      message: 'Đã dựng và xác minh toàn bộ workflow; chưa kích hoạt render.'
    };
  }

  private async toolApplyWorkflowTemplate(args: Record<string, unknown>, signal?: AbortSignal) {
    if (signal?.aborted) return { success: false, error: 'AGENT_ABORTED' };
    if (this.ctx.getRunStatus?.() === 'running' || this.ctx.getNodes().some((n) => n.data.status === 'running' || n.data.status === 'queued')) {
      return { success: false, error: 'WORKFLOW_RUNTIME_BUSY' };
    }
    const tid = typeof args.templateId === 'string' ? args.templateId.trim() : '';
    const tpl = loadAllTemplates().find((t) => t.id === tid);
    if (!tpl) return { success: false, error: 'TEMPLATE_NOT_FOUND', templateId: tid };

    const mode: 'replace' | 'append' = args.mode === 'append' ? 'append' : 'replace';
    const rawVars =
      args.variables && typeof args.variables === 'object' && !Array.isArray(args.variables)
        ? (Object.fromEntries(
            Object.entries(args.variables as Record<string, unknown>).filter(([, v]) => typeof v === 'string'),
          ) as VideoTemplateValues)
        : {};
    const promptOverrides =
      args.promptOverrides && typeof args.promptOverrides === 'object' && !Array.isArray(args.promptOverrides)
        ? (Object.fromEntries(
            Object.entries(args.promptOverrides as Record<string, unknown>).filter(([, v]) => typeof v === 'string'),
          ) as Record<string, string>)
        : {};

    const resolved = resolveTemplateWithVariables(tpl, rawVars);
    const PROMPT_OVERRIDE_GEN_KINDS = new Set(['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend']);
    const preTierIssues: Array<{ code: string; message: string; nodeIds: string[] }> = [];
    const sanitized = sanitizeTemplateNodes(resolved.nodes).map((n) => {
      const override = promptOverrides[n.id];
      let nextNode = n;
      if (typeof override === 'string' && override.trim()) {
        const substituted = substituteTemplateString(override.trim(), rawVars, tpl.defaultValues);
        const safeText = sanitizeNodeConfig({ prompt: substituted }, false, n.id);
        if (safeText.ok) {
          if (n.data.kind === 'prompt') {
            nextNode = { ...n, data: { ...n.data, config: { ...n.data.config, prompt: safeText.config.prompt } } };
          } else if (PROMPT_OVERRIDE_GEN_KINDS.has(n.data.kind) && n.data.config?.promptSource === 'Custom') {
            nextNode = { ...n, data: { ...n.data, config: { ...n.data.config, customPrompt: safeText.config.prompt } } };
          }
        }
      }
      const capBlock = checkDocumentedNodeCapability({ kind: nextNode.data.kind, config: nextNode.data.config });
      if (capBlock) {
        preTierIssues.push({ code: capBlock.code, message: capBlock.message, nodeIds: [nextNode.id] });
      } else if (nextNode.data.config?.model) {
        if (isRetiredFlowModel(nextNode.data.config.model)) {
          preTierIssues.push({
            code: 'RETIRED_MODEL',
            message: `Model "${nextNode.data.config.model}" đã ngừng hoạt động.`,
            nodeIds: [nextNode.id],
          });
        } else {
          const checkConfig: Record<string, string> = { ...nextNode.data.config };
          delete checkConfig.usageKey;
          const portSpec = nodePortCatalog[nextNode.data.kind] || { inputs: [], outputs: [] };
          const modelCheck = registryModelResolver({
            id: nextNode.id,
            kind: nextNode.data.kind,
            inputs: portSpec.inputs,
            outputs: portSpec.outputs,
            config: checkConfig,
          });
          if (!modelCheck.valid) {
            preTierIssues.push({
              code: 'UNSUPPORTED_MODEL',
              message: modelCheck.reason || `Model "${nextNode.data.config.model}" không hợp lệ.`,
              nodeIds: [nextNode.id],
            });
          }
        }
      }
      return this.applyEffectiveServiceTier(nextNode);
    });
    if (preTierIssues.length > 0) {
      return {
        success: false,
        validated: false,
        error: 'WORKFLOW_VALIDATION_FAILED',
        errors: preTierIssues,
        warnings: [],
      };
    }
    const templateEdges: FlowEdge[] = JSON.parse(JSON.stringify(resolved.edges));

    const previousNodes = this.ctx.getNodes();
    const previousEdges = this.ctx.getEdges();
    const originalIdentity = this.graphIdentity();

    let candidateNodes: FlowNode[];
    let candidateEdges: FlowEdge[];
    let appliedNodeIds: string[];

    if (mode === 'append' && previousNodes.length > 0) {
      const appended = appendTemplateNodesToGraph(previousNodes, previousEdges, sanitized, templateEdges);
      candidateNodes = [...previousNodes, ...appended.nodes];
      candidateEdges = [...previousEdges, ...appended.edges];
      appliedNodeIds = appended.appendedNodeIds;
    } else {
      candidateNodes = sanitized;
      candidateEdges = templateEdges;
      appliedNodeIds = sanitized.map((n) => n.id);
    }

    const activeProject = this.ctx.getActiveProject();
    const report = validateGraph(this.buildNodeSpecsForValidation(candidateNodes), candidateEdges, {
      activeProject: activeProject ?? { projectId: 'template-preview' },
      supportedKinds: STUDIO_SUPPORTED_KINDS,
      modelResolver: registryModelResolver,
    });
    if (!report.valid) {
      return {
        success: false,
        validated: false,
        error: 'WORKFLOW_VALIDATION_FAILED',
        errors: report.errors.map((e) => ({ code: e.code, message: e.message, nodeIds: e.nodeIds })),
        warnings: report.warnings,
      };
    }

    if (mode === 'replace' && (previousNodes.length > 0 || previousEdges.length > 0)) {
      if (!this.ctx.onRequestApproval) {
        return { success: false, requiresApproval: true, message: 'Cần xác nhận trước khi thay thế workflow hiện tại bằng mẫu.' };
      }
      const approved = await this.ctx.onRequestApproval({
        id: 'apply_tpl_' + Date.now(),
        kind: 'destructive',
        title: `Áp dụng mẫu "${tpl.title}"?`,
        summary: `Thay thế ${previousNodes.length} node hiện tại bằng mẫu "${tpl.title}" (${sanitized.length} node, ${templateEdges.length} dây nối).`,
        scenes: [],
        nodeCount: previousNodes.length,
        edgeCount: previousEdges.length,
        graphSnapshot: { nodes: previousNodes, edges: previousEdges },
      });
      if (!approved) return { success: false, cancelled: true, message: 'Đã giữ nguyên canvas.' };
      if (this.graphIdentity() !== originalIdentity) {
        return { success: false, reason: 'STALE_GRAPH', message: 'Canvas đã thay đổi trong lúc chờ xác nhận.' };
      }
    }

    if (signal?.aborted) return { success: false, error: 'AGENT_ABORTED' };
    if (this.ctx.getRunStatus?.() === 'running' || this.ctx.getNodes().some((n) => n.data.status === 'running' || n.data.status === 'queued')) {
      return { success: false, error: 'WORKFLOW_RUNTIME_BUSY' };
    }

    this.ctx.onBeforeGraphMutation?.('apply_workflow_template');
    if (this.ctx.commitGraph) {
      if (!this.ctx.commitGraph(candidateNodes, candidateEdges)) {
        return { success: false, error: 'WORKFLOW_COMMIT_REJECTED', message: 'Canvas owner changed before commit.' };
      }
    } else {
      this.ctx.setNodes(() => candidateNodes);
      this.ctx.setEdges(() => candidateEdges);
    }
    const maxNumericId = candidateNodes.reduce((max, n) => {
      if (!/^\d+$/.test(n.id)) return max;
      const parsed = Number.parseInt(n.id, 10);
      return Number.isFinite(parsed) && parsed > max ? parsed : max;
    }, 0);
    if (maxNumericId >= this.nextNodeIdCounter) {
      this.nextNodeIdCounter = maxNumericId + 1;
    }
    if (mode === 'replace') {
      this.ctx.onWorkflowTitleChange?.(tpl.title || 'Workflow');
    }

    return {
      success: true,
      changed: true,
      validated: true,
      templateId: tpl.id,
      title: tpl.title,
      mode,
      nodeCount: candidateNodes.length,
      edgeCount: candidateEdges.length,
      addedNodes: sanitized.length,
      addedEdges: templateEdges.length,
      appliedNodeIds,
      warnings: report.warnings,
      message:
        mode === 'append'
          ? `Đã chèn thêm mẫu "${tpl.title}" (${sanitized.length} node) vào canvas; chưa kích hoạt render.`
          : `Đã nạp nguyên vẹn mẫu "${tpl.title}" (${sanitized.length} node) lên canvas; chưa kích hoạt render.`,
    };
  }

  private toolGetCurrentGraph(): CurrentGraphResult {
    const nodes = this.ctx.getNodes().map((n) => {
      const imageMeta = readImageDimensionsFromDataUrl(n.data.result?.previewUrl);
      const errorMessage = sanitizeNodeErrorMessage(n.data.errorMessage);
      return {
        id: n.id,
        kind: n.data.kind,
        title: n.data.title,
        position: n.position,
        config: n.data.config,
        status: n.data.status,
        ...(n.data.errorCode ? { errorCode: n.data.errorCode } : {}),
        ...(errorMessage ? { errorMessage } : {}),
        ...(typeof n.data.errorRetryable === 'boolean' ? { errorRetryable: n.data.errorRetryable } : {}),
        ...(n.data.diagnosticId ? { diagnosticId: n.data.diagnosticId } : {}),
        ...(imageMeta ? { imageMeta } : {}),
      };
    });
    const edges = this.ctx.getEdges().map((e) => ({
      id: e.id,
      source: e.source,
      sourceHandle: e.sourceHandle,
      target: e.target,
      targetHandle: e.targetHandle,
    }));
    return {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodes,
      edges,
    };
  }

  private toolAddNode(args: Record<string, unknown>): AddNodeResult {
    const kind = typeof args.kind === 'string' ? args.kind : '';
    const spec = paletteSpecForKind(kind);
    if (!spec) {
      throw new Error(`Loại node "${String(args.kind)}" không tồn tại trong hệ thống.`);
    }
    const runtimeRow = runtimeCapabilityMatrix.find((row) => row.kind === kind);
    if (!runtimeRow?.executor || spec.paletteDisabled || capabilityFor(kind).maturity === 'COMING_SOON') {
      return {
        success: false,
        error: 'UNSUPPORTED_NODE_KIND',
        message: `Node "${kind}" chưa có executor hoạt động trong runtime hiện tại. Hãy chọn node runnable từ get_available_nodes.`,
      };
    }
    const parsedConfig = sanitizeNodeConfig(args.config, true, kind);
    if (!parsedConfig.ok) {
      return { success: false, error: parsedConfig.error, message: parsedConfig.message };
    }

    const currentNodes = this.ctx.getNodes();
    const id = String(this.nextNodeIdCounter++);

    const hasValidCoords =
      typeof args.x === 'number' &&
      Number.isFinite(args.x) &&
      typeof args.y === 'number' &&
      Number.isFinite(args.y);
    const count = currentNodes.length;
    const x = hasValidCoords ? (args.x as number) : 80 + (count % 4) * 320;
    const y = hasValidCoords ? (args.y as number) : 120 + Math.floor(count / 4) * 260;

    const extra: Partial<FlowNodeData> = {};
    if (typeof args.title === 'string' && args.title) extra.title = args.title.slice(0, 120);
    if (args.config !== undefined) extra.config = parsedConfig.config;

    const newNode = this.applyEffectiveServiceTier(node(id, kind, x, y, extra));
    this.ctx.onBeforeGraphMutation?.('add_node');
    this.ctx.setNodes((prev) => [...prev, newNode]);

    return {
      success: true,
      node: {
        id: newNode.id,
        kind: newNode.data.kind,
        title: newNode.data.title,
        position: newNode.position,
        config: newNode.data.config,
      },
    };
  }

  private async fileToDataUrl(file: File, fallbackMime = 'image/png'): Promise<string> {
    const mime = file.type || fallbackMime;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return `data:${mime};base64,${btoa(binary)}`;
  }

  private async toolImportChatImage(args: Record<string, unknown>) {
    const attachments = this.ctx.getImageAttachments?.() ?? [];
    if (attachments.length === 0) {
      return {
        success: false,
        error: 'NO_CHAT_IMAGE_ATTACHMENTS',
        message: 'Không có ảnh nào do người dùng đính kèm hoặc dán trong khung chat.',
      };
    }

    const attachmentId = typeof args.attachmentId === 'string' ? args.attachmentId.trim() : '';
    const rawIndex = typeof args.index === 'number' && Number.isInteger(args.index) ? args.index : undefined;
    let selected: DirectorImageAttachment | undefined;

    if (attachmentId) {
      selected = attachments.find((a) => a.id === attachmentId || a.name === attachmentId);
    } else if (rawIndex !== undefined) {
      selected = attachments[rawIndex - 1];
    } else if (attachments.length === 1) {
      selected = attachments[0];
    }

    if (!selected) {
      return {
        success: false,
        error: 'CHAT_IMAGE_NOT_FOUND',
        message: 'Không xác định được ảnh cần nhập. Hãy truyền đúng attachmentId hoặc index (tính từ 1).',
        availableImages: attachments.map((a, idx) => ({ index: idx + 1, id: a.id, name: a.name })),
      };
    }

    const dataUrl = await this.fileToDataUrl(selected.file, selected.mimeType || 'image/png');
    const mimeType = selected.mimeType || selected.file.type || 'image/png';
    return this.stageImageDataUrlToCanvas({
      dataUrl,
      mimeType,
      fileName: selected.name,
      mediaIdPrefix: 'local-chat-',
      mutationKind: 'import_chat_image',
      args,
    });
  }

  private async toolUploadExternalMedia(args: Record<string, unknown>) {
    const rawDataUrl = typeof args.dataUrl === 'string' ? args.dataUrl.trim() : '';
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawDataUrl);
    if (!match?.[1] || !match[2]) {
      return {
        success: false,
        error: 'INVALID_EXTERNAL_MEDIA_PAYLOAD',
        message: 'Thiếu payload data:mimeType;base64 hợp lệ để nạp media vào Studio.',
      };
    }

    const declaredMime = match[1].trim().toLowerCase();
    const cleanBase64 = match[2].replace(/\s+/g, '');
    let decoded: Uint8Array;
    try {
      const binary = atob(cleanBase64);
      decoded = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        decoded[i] = binary.charCodeAt(i);
      }
    } catch {
      return {
        success: false,
        error: 'INVALID_BASE64_MEDIA',
        message: 'Không thể giải mã base64 media payload.',
      };
    }

    if (decoded.byteLength === 0) {
      return {
        success: false,
        error: 'EMPTY_MEDIA_PAYLOAD',
        message: 'Tệp media rỗng (0 byte).',
      };
    }

    const rawFileName =
      typeof args.fileName === 'string' && args.fileName.trim()
        ? args.fileName.trim().slice(0, 120)
        : declaredMime.startsWith('audio/')
          ? `mcp-audio-${Date.now()}.mp3`
          : `mcp-image-${Date.now()}.png`;
    const mimeType =
      typeof args.mimeType === 'string' && args.mimeType.trim()
        ? args.mimeType.trim().toLowerCase()
        : declaredMime;
    const normalizedDataUrl = `data:${mimeType};base64,${cleanBase64}`;

    if (
      mimeType === 'image/png'
      || mimeType === 'image/jpeg'
      || mimeType === 'image/webp'
      || mimeType === 'image/gif'
    ) {
      if (decoded.byteLength > 20 * 1024 * 1024) {
        return {
          success: false,
          error: 'MEDIA_SIZE_LIMIT_EXCEEDED',
          message: 'Ảnh vượt giới hạn 20 MB khi nạp vào Canvas.',
        };
      }
      const staged = await this.stageImageDataUrlToCanvas({
        dataUrl: normalizedDataUrl,
        mimeType,
        fileName: rawFileName,
        mediaIdPrefix: 'local-mcp-',
        mutationKind: 'upload_media_to_canvas',
        args,
      });
      return {
        ...staged,
        mediaKind: 'image',
        byteSize: decoded.byteLength,
      };
    }

    if (mimeType.startsWith('audio/')) {
      if (decoded.byteLength > 35 * 1024 * 1024) {
        return {
          success: false,
          error: 'MEDIA_SIZE_LIMIT_EXCEEDED',
          message: 'Tệp âm thanh vượt giới hạn 35 MB.',
        };
      }
      if (!this.ctx.registerAudioAttachment) {
        return {
          success: false,
          error: 'AUDIO_STAGING_UNAVAILABLE',
          message: 'Phiên Studio hiện tại chưa hỗ trợ nạp audio stem trực tiếp qua MCP.',
        };
      }
      const rawAttId =
        typeof args.attachmentId === 'string' && args.attachmentId.trim()
          ? args.attachmentId.trim().slice(0, 80)
          : `mcp-audio-${crypto.randomUUID().slice(0, 10)}`;
      const audioBytes = new Uint8Array(decoded.byteLength);
      audioBytes.set(decoded);
      const file = new File([audioBytes], rawFileName, { type: mimeType });
      this.ctx.registerAudioAttachment({ id: rawAttId, file });
      return {
        success: true,
        changed: false,
        mediaKind: 'audio',
        attachmentId: rawAttId,
        fileName: rawFileName,
        mimeType,
        byteSize: decoded.byteLength,
        message:
          `Đã nạp audio stem "${rawFileName}" vào Studio với attachmentId="${rawAttId}". Hãy gọi get_master_sources để kiểm tra hoặc prepare_master để trộn master.`,
      };
    }

    return {
      success: false,
      error: 'UNSUPPORTED_EXTERNAL_MEDIA_TYPE',
      message:
        `Không hỗ trợ định dạng "${mimeType}". Hỗ trợ ảnh PNG/JPEG/WEBP/GIF (vào Canvas) hoặc audio MP3/WAV/OGG/M4A/AAC/FLAC (làm stem hậu kỳ).`,
    };
  }

  private async stageImageDataUrlToCanvas(params: {
    dataUrl: string;
    mimeType: string;
    fileName: string;
    mediaIdPrefix: 'local-chat-' | 'local-mcp-';
    mutationKind: string;
    args: Record<string, unknown>;
  }) {
    const { dataUrl, mimeType, fileName, mediaIdPrefix, mutationKind, args } = params;
    const localMediaId = `${mediaIdPrefix}${crypto.randomUUID().slice(0, 12)}`;
    await setMediaBlob(localMediaId, dataUrl);

    const currentNodes = this.ctx.getNodes();
    const targetNodeId = typeof args.targetNodeId === 'string' ? args.targetNodeId.trim() : '';
    const existingTarget = targetNodeId ? currentNodes.find((n) => n.id === targetNodeId) : undefined;
    const displayTitle = (typeof args.title === 'string' && args.title.trim())
      ? args.title.trim().slice(0, 120)
      : (fileName.length > 28 ? `${fileName.slice(0, 26)}…` : fileName);

    if (existingTarget && (existingTarget.data.kind === 'uploadImage' || existingTarget.data.kind === 'imageInput')) {
      const currentEdges = this.ctx.getEdges();
      const downstream = collectDownstreamNodeIds([existingTarget.id], currentEdges);
      downstream.delete(existingTarget.id);
      const nextLikes: NodeLike[] = currentNodes.map((n) => ({
        id: n.id,
        kind: n.data.kind,
        config: n.id === existingTarget.id
          ? { ...n.data.config, source: fileName, fileName, mediaId: localMediaId, mediaType: 'IMAGE' }
          : n.data.config,
      }));
      const invalidEdges = findInvalidEdgesAfterMutation(new Set([existingTarget.id]), nextLikes, currentEdges);
      this.ctx.onBeforeGraphMutation?.(mutationKind);
      this.ctx.setNodes((prev) => {
        const patched = prev.map((n) => (
          n.id !== existingTarget.id
            ? n
            : {
                ...n,
                data: {
                  ...n.data,
                  title: displayTitle,
                  status: 'idle' as const,
                  runReceipt: undefined,
                  cacheHit: false,
                  errorMessage: undefined,
                  errorCode: undefined,
                  errorRetryable: undefined,
                  diagnosticId: undefined,
                  config: {
                    ...n.data.config,
                    source: fileName,
                    fileName,
                    mediaId: localMediaId,
                    mediaType: 'IMAGE',
                  },
                  result: {
                    type: 'image' as const,
                    mediaId: localMediaId,
                    previewUrl: dataUrl,
                    fileName,
                    mimeType,
                  },
                },
              }
        ));
        return downstream.size > 0 ? resetRuntimeStateForNodes(patched, downstream) : patched;
      });
      if (invalidEdges.size > 0) {
        this.ctx.setEdges((prev) => prev.filter((e) => !invalidEdges.has(e.id)));
      }
      return {
        success: true,
        updatedExisting: true,
        nodeId: existingTarget.id,
        kind: existingTarget.data.kind,
        title: displayTitle,
        mediaId: localMediaId,
        fileName,
        mimeType,
        ...(invalidEdges.size > 0 ? { removedInvalidEdgeIds: [...invalidEdges] } : {}),
      };
    }

    const id = String(this.nextNodeIdCounter++);
    const hasValidCoords = typeof args.x === 'number' && Number.isFinite(args.x)
      && typeof args.y === 'number' && Number.isFinite(args.y);
    const count = currentNodes.length;
    const x = hasValidCoords ? (args.x as number) : (existingTarget ? existingTarget.position.x - 320 : 80 + (count % 4) * 320);
    const y = hasValidCoords ? (args.y as number) : (existingTarget ? existingTarget.position.y : 120 + Math.floor(count / 4) * 260);

    const newNode = this.applyEffectiveServiceTier(node(id, 'uploadImage', x, y, {
      title: displayTitle,
      status: 'idle',
      config: {
        source: fileName,
        fileName,
        mediaId: localMediaId,
        mediaType: 'IMAGE',
      },
      result: {
        type: 'image',
        mediaId: localMediaId,
        previewUrl: dataUrl,
        fileName,
        mimeType,
      },
    }));

    this.ctx.onBeforeGraphMutation?.(mutationKind);
    this.ctx.setNodes((prev) => [...prev, newNode]);

    let connectedTo: { nodeId: string; handle: string } | undefined;
    let connectionWarning: string | undefined;
    if (existingTarget) {
      const requestedHandle = typeof args.targetHandle === 'string' && args.targetHandle.trim()
        ? args.targetHandle.trim()
        : undefined;
      const spec = nodePortCatalog[existingTarget.data.kind];
      const existingTargetEdges = this.ctx.getEdges().filter((e) => e.target === existingTarget.id);
      const defaultHandle = existingTarget.data.kind === 't2i' || existingTarget.data.kind === 'reference'
        ? 'references'
        : existingTarget.data.kind === 'i2v'
          ? (existingTargetEdges.some((e) => e.targetHandle === 'references') ? 'references' : 'image')
          : existingTarget.data.kind === 'interpolation'
            ? (existingTargetEdges.some((e) => e.targetHandle === 'startImage') ? 'endImage' : 'startImage')
            : spec?.inputs.find((p) => p.type === 'IMAGE' || p.type === 'MEDIA')?.id;
      const chosenHandle = requestedHandle ?? defaultHandle;
      if (chosenHandle) {
        try {
          this.toolConnectNodes({
            sourceNodeId: newNode.id,
            targetNodeId: existingTarget.id,
            sourceHandle: 'image',
            targetHandle: chosenHandle,
          });
          connectedTo = { nodeId: existingTarget.id, handle: chosenHandle };
        } catch (err) {
          connectionWarning = err instanceof Error ? err.message : 'Không thể tự động nối vào node đích.';
        }
      }
    }

    return {
      success: true,
      nodeId: newNode.id,
      kind: newNode.data.kind,
      title: newNode.data.title,
      mediaId: localMediaId,
      fileName,
      mimeType,
      ...(connectedTo ? { connectedTo } : {}),
      ...(connectionWarning ? { connectionWarning } : {}),
    };
  }

  private async toolGenerateReferenceImage(args: Record<string, unknown>, signal?: AbortSignal) {
    const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
    if (!prompt) {
      return { success: false, error: 'IMAGE_PROMPT_REQUIRED', message: 'Cần cung cấp prompt mô tả ảnh tham chiếu.' };
    }
    const settings = loadSettings();
    if ((settings.aiRefImageSource ?? 'google_flow') === 'google_flow') {
      const currentNodes = this.ctx.getNodes();
      const targetNodeId = typeof args.targetNodeId === 'string' ? args.targetNodeId.trim() : '';
      const existingTarget = currentNodes.find(n => n.id === targetNodeId);
      if (targetNodeId && !existingTarget) {
        return { success: false, error: 'NODE_NOT_FOUND', message: 'Không tìm thấy node đích.' };
      }
      const aspectRatio = typeof args.aspectRatio === 'string' && args.aspectRatio.trim()
        ? args.aspectRatio.trim() : settings.defaultAspectRatio || '16:9';
      const model = (settings.defaultImageModel || 'IMAGE_MODEL_NANO_BANANA_2')
        .replace(/^IMAGE_MODEL_/, '').replace(/_/g, ' ');
      const tier = this.getValidEffectiveServiceTier() ?? 'SERVICE_TIER_INTERMEDIATE';
      const config = deriveRegistryConfig('t2i', {
        model, aspectRatio, serviceTier: tier, batchCount: '1', promptSource: 'Input',
      });
      const hasCoords = typeof args.x === 'number' && Number.isFinite(args.x)
        && typeof args.y === 'number' && Number.isFinite(args.y);
      const x = hasCoords ? args.x as number : existingTarget ? existingTarget.position.x - 320 : 400 + (currentNodes.length % 4) * 640;
      const y = hasCoords ? args.y as number : existingTarget ? existingTarget.position.y : 120 + Math.floor(currentNodes.length / 4) * 260;
      const promptNode = node(String(this.nextNodeIdCounter++), 'prompt', x - 320, y, {
        config: { prompt }, createdBy: 'ai',
      });
      const imageNode = this.applyEffectiveServiceTier(node(String(this.nextNodeIdCounter++), 't2i', x, y, {
        title: typeof args.title === 'string' && args.title.trim() ? args.title.trim().slice(0, 120) : 'AI Ref · Nano Banana',
        config, createdBy: 'ai',
      }));
      const candidateNodes = [...currentNodes, promptNode, imageNode];
      const candidateEdges = [...this.ctx.getEdges()];
      const nodesById = new Map<string, NodeLike>(candidateNodes.map(n => [n.id, { id: n.id, kind: n.data.kind, config: n.data.config }]));
      const appendEdge = (source: FlowNode, target: FlowNode, sourceHandle: string, targetHandle: string) => {
        const checked = evaluateEdgeConnection({
          sourceNode: nodesById.get(source.id)!, targetNode: nodesById.get(target.id)!,
          sourceHandle, targetHandle, edges: candidateEdges, supportedKinds: STUDIO_SUPPORTED_KINDS, nodesById,
        });
        if (!checked.ok) return { success: false as const, error: checked.code, message: checked.reason };
        candidateEdges.push({
          id: `e_${source.id}_${checked.sourceHandle}__${target.id}_${checked.targetHandle}`,
          source: source.id, target: target.id, sourceHandle: checked.sourceHandle, targetHandle: checked.targetHandle,
          type: 'default', animated: false, style: { stroke: sourceHandle === 'prompt' ? '#9a52f8' : '#4e9fff' },
        });
      };
      const promptEdgeError = appendEdge(promptNode, imageNode, 'prompt', 'prompt');
      if (promptEdgeError) return promptEdgeError;
      let connectedTo: { nodeId: string; handle: string } | undefined;
      if (existingTarget) {
        const incoming = candidateEdges.filter(e => e.target === existingTarget.id);
        const kind = existingTarget.data.kind;
        const handle = typeof args.targetHandle === 'string' && args.targetHandle.trim() ? args.targetHandle.trim()
          : kind === 't2i' || kind === 'reference' ? 'references'
          : kind === 'i2v' ? (incoming.some(e => e.targetHandle === 'references') ? 'references' : 'image')
          : kind === 'interpolation' ? (incoming.some(e => e.targetHandle === 'startImage') ? 'endImage' : 'startImage')
          : nodePortCatalog[kind]?.inputs.find(p => p.type === 'IMAGE' || p.type === 'MEDIA')?.id;
        if (!handle) return { success: false, error: 'PORT_SPEC_NOT_FOUND', message: 'Node đích không có cổng ảnh phù hợp.' };
        const targetEdgeError = appendEdge(imageNode, existingTarget, 'image', handle);
        if (targetEdgeError) return targetEdgeError;
        connectedTo = { nodeId: existingTarget.id, handle };
      }
      const nextNodes = existingTarget
        ? resetRuntimeStateForNodes(candidateNodes, collectDownstreamNodeIds([existingTarget.id], candidateEdges))
        : candidateNodes;
      this.ctx.onBeforeGraphMutation?.('generate_reference_image');
      if (this.ctx.commitGraph) {
        if (!this.ctx.commitGraph(nextNodes, candidateEdges)) {
          return { success: false, error: 'GRAPH_COMMIT_FAILED', message: 'Không thể cập nhật Canvas.' };
        }
      } else {
        this.ctx.setNodes(() => nextNodes);
        this.ctx.setEdges(() => candidateEdges);
      }
      return {
        success: true, provider: 'google_flow', promptNodeId: promptNode.id, nodeId: imageNode.id,
        kind: 't2i', requiresRender: true, ...(connectedTo ? { connectedTo } : {}),
        message: 'Đã dựng node ảnh tham chiếu Google Flow. Ảnh chưa được render; cần chạy workflow qua cơ chế duyệt render hiện có.',
      };
    }
    const baseUrl = (settings.aiGatewayUrl || '').trim();
    const model = (settings.aiImageModel || '').trim();
    if (!baseUrl || !model) {
      return {
        success: false,
        error: 'GATEWAY_IMAGE_NOT_CONFIGURED',
        message: 'Chưa cấu hình URL AI Gateway hoặc Model sinh ảnh trong Cài đặt → Google Flow & AI Gateway.',
      };
    }
    const perm = await ensureGatewayHostPermission(baseUrl);
    if (!perm.granted) {
      return { success: false, error: 'GATEWAY_HOST_PERMISSION_DENIED', message: 'Chưa được cấp quyền truy cập host AI Gateway.' };
    }

    const aspectRatio = typeof args.aspectRatio === 'string' && args.aspectRatio.trim()
      ? args.aspectRatio.trim()
      : (settings.defaultAspectRatio || '16:9');
    let generated: Awaited<ReturnType<typeof generateGatewayImage>>;
    try {
      generated = await generateGatewayImage({
        baseUrl,
        apiKey: settings.aiApiKey,
        model,
        prompt,
        aspectRatio,
        signal,
      });
    } catch (err) {
      return {
        success: false,
        error: 'GATEWAY_IMAGE_GENERATION_FAILED',
        message: err instanceof Error ? err.message : 'Không thể sinh ảnh qua AI Gateway.',
      };
    }

    const localMediaId = `local-gw-img-${crypto.randomUUID().slice(0, 12)}`;
    await setMediaBlob(localMediaId, generated.dataUrl);

    if (settings.autoImportRefImages === false) {
      return {
        success: true,
        changed: false,
        importedToCanvas: false,
        mediaId: localMediaId,
        model: generated.model,
        size: generated.size,
        message: `Đã sinh ảnh tham chiếu bằng ${generated.model} (${generated.size}), chưa tự tạo node vì tùy chọn tự nhập vào Canvas đang tắt.`,
      };
    }

    const currentNodes = this.ctx.getNodes();
    const targetNodeId = typeof args.targetNodeId === 'string' ? args.targetNodeId.trim() : '';
    const existingTarget = targetNodeId ? currentNodes.find((n) => n.id === targetNodeId) : undefined;
    const displayTitle = (typeof args.title === 'string' && args.title.trim())
      ? args.title.trim().slice(0, 120)
      : `AI Ref · ${model.split('/').pop() || 'Image'}`;
    const ext = generated.mimeType.includes('jpeg') ? 'jpg' : generated.mimeType.includes('webp') ? 'webp' : 'png';
    const fileName = `${localMediaId}.${ext}`;

    const id = String(this.nextNodeIdCounter++);
    const hasValidCoords = typeof args.x === 'number' && Number.isFinite(args.x)
      && typeof args.y === 'number' && Number.isFinite(args.y);
    const count = currentNodes.length;
    const x = hasValidCoords ? (args.x as number) : (existingTarget ? existingTarget.position.x - 320 : 80 + (count % 4) * 320);
    const y = hasValidCoords ? (args.y as number) : (existingTarget ? existingTarget.position.y : 120 + Math.floor(count / 4) * 260);

    const newNode = this.applyEffectiveServiceTier(node(id, 'uploadImage', x, y, {
      title: displayTitle,
      status: 'idle',
      config: {
        source: fileName,
        fileName,
        mediaId: localMediaId,
        mediaType: 'IMAGE',
      },
      result: {
        type: 'image',
        mediaId: localMediaId,
        previewUrl: generated.dataUrl,
        fileName,
        mimeType: generated.mimeType,
      },
    }));

    this.ctx.onBeforeGraphMutation?.('generate_reference_image');
    this.ctx.setNodes((prev) => [...prev, newNode]);

    let connectedTo: { nodeId: string; handle: string } | undefined;
    let connectionWarning: string | undefined;
    if (existingTarget) {
      const requestedHandle = typeof args.targetHandle === 'string' && args.targetHandle.trim()
        ? args.targetHandle.trim()
        : undefined;
      const spec = nodePortCatalog[existingTarget.data.kind];
      const existingTargetEdges = this.ctx.getEdges().filter((e) => e.target === existingTarget.id);
      const defaultHandle = existingTarget.data.kind === 't2i' || existingTarget.data.kind === 'reference'
        ? 'references'
        : existingTarget.data.kind === 'i2v'
          ? (existingTargetEdges.some((e) => e.targetHandle === 'references') ? 'references' : 'image')
          : existingTarget.data.kind === 'interpolation'
            ? (existingTargetEdges.some((e) => e.targetHandle === 'startImage') ? 'endImage' : 'startImage')
            : spec?.inputs.find((p) => p.type === 'IMAGE' || p.type === 'MEDIA')?.id;
      const chosenHandle = requestedHandle ?? defaultHandle;
      if (chosenHandle) {
        try {
          this.toolConnectNodes({
            sourceNodeId: newNode.id,
            targetNodeId: existingTarget.id,
            sourceHandle: 'image',
            targetHandle: chosenHandle,
          });
          connectedTo = { nodeId: existingTarget.id, handle: chosenHandle };
        } catch (err) {
          connectionWarning = err instanceof Error ? err.message : 'Không thể tự động nối vào node đích.';
        }
      }
    }

    return {
      success: true,
      importedToCanvas: true,
      nodeId: newNode.id,
      kind: newNode.data.kind,
      title: newNode.data.title,
      mediaId: localMediaId,
      model: generated.model,
      size: generated.size,
      ...(connectedTo ? { connectedTo } : {}),
      ...(connectionWarning ? { connectionWarning } : {}),
      message: connectedTo
        ? `Đã sinh ảnh tham chiếu (${generated.model}, ${generated.size}) thành node uploadImage (${newNode.id}) và nối vào ${connectedTo.nodeId}.${connectedTo.handle}.`
        : `Đã sinh ảnh tham chiếu (${generated.model}, ${generated.size}) thành node uploadImage (${newNode.id}). Có thể truyền referenceNodeId="${newNode.id}" hoặc nối vào i2v/reference.`,
    };
  }

  private toolUpdateNodeConfig(args: Record<string, unknown>): UpdateNodeConfigResult {
    const nodeId = typeof args.nodeId === 'string' ? args.nodeId : '';
    const currentNodes = this.ctx.getNodes();
    const target = currentNodes.find((n) => n.id === nodeId);
    if (!target) {
      throw new Error(`Không tìm thấy node có ID "${String(args.nodeId)}".`);
    }

    const expectedPrompt = args.expectedPrompt !== undefined ? String(args.expectedPrompt) : undefined;
    if (expectedPrompt !== undefined && target.data.config.prompt !== expectedPrompt) {
      return {
        success: false, error: 'STALE_NODE_PROMPT',
        message: 'Prompt của node đã thay đổi; không ghi đè bằng đề xuất QC cũ.'
      };
    }
    const parsedConfig = sanitizeNodeConfig(args.config, false, nodeId);
    if (!parsedConfig.ok) {
      return { success: false, error: parsedConfig.error, message: parsedConfig.message };
    }
    if (expectedPrompt !== undefined && typeof parsedConfig.config.prompt === 'string') {
      const styleError = rejectQcStyleDrift(expectedPrompt, parsedConfig.config.prompt);
      if (styleError) return {
        success: false, error: styleError,
        message: 'Đề xuất QC làm thay đổi phong cách hình ảnh gốc. Giữ style cũ và chỉ sửa lỗi được quan sát.'
      };
    }

    const updatedConfig = deriveRegistryConfig(target.data.kind, {
      ...target.data.config,
      ...parsedConfig.config,
    });
    const configChanged = JSON.stringify(target.data.config) !== JSON.stringify(updatedConfig);
    const currentEdges = this.ctx.getEdges();
    const affected = configChanged
      ? collectDownstreamNodeIds([nodeId], currentEdges)
      : new Set<string>();
    const durationChanged = String(target.data.config.duration ?? '') !== String(updatedConfig.duration ?? '');
    const stitchMetaChanged =
      target.data.kind === 'videoConcat' && (
        String(target.data.config.transition ?? '') !== String(updatedConfig.transition ?? '') ||
        String(target.data.config.transitionDuration ?? '') !== String(updatedConfig.transitionDuration ?? '') ||
        String(target.data.config.clipDurationsSeconds ?? '') !== String(updatedConfig.clipDurationsSeconds ?? '')
      );

    const nextTitle = typeof args.title === 'string' && args.title ? args.title : undefined;
    const nextLikes: NodeLike[] = currentNodes.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      config: n.id === nodeId ? updatedConfig : n.data.config,
    }));
    const invalidEdgeIds = configChanged
      ? findInvalidEdgesAfterMutation(new Set([nodeId]), nextLikes, currentEdges)
      : new Set<string>();
    this.ctx.onBeforeGraphMutation?.('update_node_config');
    this.ctx.setNodes((prev) => {
      const patched = prev.map((n) => {
        if (n.id !== nodeId) return n;
        return {
          ...n,
          data: {
            ...n.data,
            title: nextTitle || n.data.title,
            config: updatedConfig,
          },
        };
      });
      const synced = configChanged && (durationChanged || stitchMetaChanged)
        ? syncDownstreamStitchMetadata(patched, currentEdges, nodeId, durationChanged, Boolean(nextTitle))
        : patched;
      // Semantic edits invalidate the edited node and EVERY downstream node,
      // including stale media/receipts. A green node cannot represent a new
      // prompt while still showing its predecessor's provider video ID.
      return configChanged ? resetRuntimeStateForNodes(synced, affected) : synced;
    });
    if (invalidEdgeIds.size > 0) {
      this.ctx.setEdges((prev) => prev.filter((e) => !invalidEdgeIds.has(e.id)));
    }

    return {
      success: true,
      nodeId,
      updatedConfig,
      invalidatedNodeIds: [...affected],
      ...(invalidEdgeIds.size > 0 ? { removedInvalidEdgeIds: [...invalidEdgeIds] } : {}),
      mediaState: configChanged ? 'invalidated_pending_new_render' : 'unchanged',
    };
  }

  private toolConnectNodes(args: Record<string, unknown>): ConnectNodesResult {
    const sourceNodeId = typeof args.sourceNodeId === 'string' ? args.sourceNodeId.trim() : '';
    const sourceHandleRaw = typeof args.sourceHandle === 'string' ? args.sourceHandle.trim() : '';
    const targetNodeId = typeof args.targetNodeId === 'string' ? args.targetNodeId.trim() : '';
    const targetHandleRaw = typeof args.targetHandle === 'string' ? args.targetHandle.trim() : '';

    const nodes = this.ctx.getNodes();
    const sourceNode = nodes.find((n) => n.id === sourceNodeId);
    const targetNode = nodes.find((n) => n.id === targetNodeId);

    if (!sourceNode) throw codedError('NODE_NOT_FOUND', `Node nguồn ID "${String(args.sourceNodeId)}" không tồn tại.`);
    if (!targetNode) throw codedError('NODE_NOT_FOUND', `Node đích ID "${String(args.targetNodeId)}" không tồn tại.`);

    if (!nodePortCatalog[sourceNode.data.kind]) {
      throw codedError('PORT_SPEC_NOT_FOUND', `Không tìm thấy cấu hình cổng cho loại node "${sourceNode.data.kind}".`);
    }
    if (!nodePortCatalog[targetNode.data.kind]) {
      throw codedError('PORT_SPEC_NOT_FOUND', `Không tìm thấy cấu hình cổng cho loại node "${targetNode.data.kind}".`);
    }

    const existingEdges = this.ctx.getEdges();
    const nodesById = new Map<string, NodeLike>(
      nodes.map((n) => [n.id, { id: n.id, kind: n.data.kind, config: n.data.config }]),
    );
    const checked = evaluateEdgeConnection({
      sourceNode: { id: sourceNode.id, kind: sourceNode.data.kind, config: sourceNode.data.config },
      targetNode: { id: targetNode.id, kind: targetNode.data.kind, config: targetNode.data.config },
      sourceHandle: sourceHandleRaw,
      targetHandle: targetHandleRaw,
      edges: existingEdges,
      supportedKinds: STUDIO_SUPPORTED_KINDS,
      nodesById,
    });
    if (!checked.ok) {
      throw codedError(checked.code, checked.reason);
    }

    const { sourceHandle, targetHandle, sourcePort } = checked;

    const strokeColor =
      sourcePort.type === 'PROMPT'
        ? '#9a52f8'
        : sourcePort.type === 'IMAGE'
          ? '#4e9fff'
          : sourcePort.type === 'VIDEO'
            ? '#3ad39c'
            : '#888888';

    const edgeId = `e_${sourceNodeId}_${sourceHandle}__${targetNodeId}_${targetHandle}`;

    const newEdge: FlowEdge = {
      id: edgeId,
      source: sourceNodeId,
      sourceHandle,
      target: targetNodeId,
      targetHandle,
      type: 'default',
      animated: false,
      style: { stroke: strokeColor },
    };

    const nextEdges = [...existingEdges.filter((e) => e.id !== edgeId), newEdge];
    const affected = collectDownstreamNodeIds([targetNodeId], nextEdges);

    this.ctx.onBeforeGraphMutation?.('connect_nodes');
    this.ctx.setEdges((prev) => {
      const filtered = prev.filter((e) => e.id !== edgeId);
      return [...filtered, newEdge];
    });
    if (affected.size > 0) {
      this.ctx.setNodes((prev) => resetRuntimeStateForNodes(prev, affected));
    }

    return {
      success: true,
      edge: newEdge,
    };
  }

  private toolDisconnectEdge(args: Record<string, unknown>): DisconnectEdgeResult {
    const edgeId = typeof args.edgeId === 'string' ? args.edgeId : '';
    const currentEdges = this.ctx.getEdges();
    const targetEdge = currentEdges.find((e) => e.id === edgeId);
    const affected = targetEdge
      ? collectDownstreamNodeIds([targetEdge.target], currentEdges)
      : new Set<string>();
    this.ctx.onBeforeGraphMutation?.('disconnect_edge');
    this.ctx.setEdges((prev) => prev.filter((e) => e.id !== edgeId));
    if (affected.size > 0) {
      this.ctx.setNodes((prev) => resetRuntimeStateForNodes(prev, affected));
    }
    return { success: true, removedEdgeId: edgeId };
  }

  private toolRemoveNode(args: Record<string, unknown>): RemoveNodeResult {
    const nodeId = typeof args.nodeId === 'string' ? args.nodeId : '';
    const currentEdges = this.ctx.getEdges();
    const affected = collectDownstreamNodeIds([nodeId], currentEdges);
    affected.delete(nodeId);
    this.ctx.onBeforeGraphMutation?.('remove_node');
    this.ctx.setNodes((prev) => {
      const remaining = prev.filter((n) => n.id !== nodeId);
      return affected.size > 0 ? resetRuntimeStateForNodes(remaining, affected) : remaining;
    });
    this.ctx.setEdges((prev) => prev.filter((e) => e.source !== nodeId && e.target !== nodeId));
    return { success: true, removedNodeId: nodeId };
  }

  private async toolClearCanvas(): Promise<ClearCanvasResult> {
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();

    if (nodes.length === 0 && edges.length === 0) {
      return {
        success: true,
        changed: false,
        message: 'Canvas đã trống, không có gì cần xóa.',
        removedNodeCount: 0,
        removedEdgeCount: 0,
      };
    }

    if (!this.ctx.onRequestApproval) {
      return {
        success: false,
        requiresApproval: true,
        message: 'Cần người dùng xác nhận trước khi làm trống canvas.',
      };
    }

    const projectIdAtRequest = this.getActiveProjectId();
    const graphAtRequest = this.planEvidenceIdentity();

    const approved = await this.ctx.onRequestApproval({
      id: `mutation_${Date.now()}`,
      kind: 'destructive',
      title: 'Làm trống canvas?',
      summary: `Thao tác này sẽ xóa ${nodes.length} node và ${edges.length} đường nối khỏi canvas hiện tại. Bạn vẫn có thể hoàn tác sau khi xác nhận.`,
      scenes: [],
      nodeCount: nodes.length,
      edgeCount: edges.length,
      graphSnapshot: { nodes, edges },
    });

    if (!approved) {
      return {
        success: false,
        cancelled: true,
        message: 'Đã giữ nguyên canvas theo yêu cầu của người dùng.',
        removedNodeCount: 0,
        removedEdgeCount: 0,
      };
    }

    if (
      this.getActiveProjectId() !== projectIdAtRequest ||
      this.planEvidenceIdentity() !== graphAtRequest
    ) {
      return {
        success: false,
        changed: false,
        stale: true,
        error: 'STALE_CLEAR_CANVAS_APPROVAL',
        message: 'Canvas hoặc project đã thay đổi trong lúc chờ xác nhận; đã hủy lệnh làm trống để tránh xóa nhầm dữ liệu mới.',
        removedNodeCount: 0,
        removedEdgeCount: 0,
      };
    }

    this.ctx.onBeforeGraphMutation?.('clear_canvas');
    this.ctx.setNodes(() => []);
    this.ctx.setEdges(() => []);
    this.nextNodeIdCounter = 1;
    return {
      success: true,
      changed: true,
      message: 'Canvas đã được làm trống.',
      removedNodeCount: nodes.length,
      removedEdgeCount: edges.length,
    };
  }

  private toolAutoLayout(strategyArg: unknown = 'pipeline'): AutoLayoutResult {
    const strategy = typeof strategyArg === 'string' && strategyArg ? strategyArg : 'pipeline';
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();
    const computed = calculateAutoLayoutResult(nodes, edges, { strategy });

    this.ctx.onBeforeGraphMutation?.('auto_layout');
    this.ctx.setNodes((prev) =>
      prev.map((n) => {
        const p = computed.positions[n.id];
        return p ? { ...n, position: p } : n;
      })
    );

    return {
      success: true,
      strategy,
      layersCount: computed.layersCount,
      nodePositions: computed.positions,
    };
  }

  private buildNodeSpecsForValidation(nodes: FlowNode[]): NodeSpecForValidation[] {
    return nodes.map((n) => {
      const portSpec = nodePortCatalog[n.data.kind] || { inputs: [], outputs: [] };
      const canonicalConfig = deriveRegistryConfig(n.data.kind, n.data.config || {});
      return {
        id: n.id,
        kind: n.data.kind,
        inputs: portSpec.inputs,
        outputs: portSpec.outputs,
        config: canonicalConfig,
      };
    });
  }

  private toolValidateGraph(): ValidationReport {
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();
    const activeProject = this.ctx.getActiveProject();
    const nodeSpecs = this.buildNodeSpecsForValidation(nodes);

    const report = validateGraph(nodeSpecs, edges, {
      activeProject,
      supportedKinds: STUDIO_SUPPORTED_KINDS,
      modelResolver: registryModelResolver,
    });
    const capabilityWarnings = nodes
      .filter((n) => n.data.status !== 'success')
      .flatMap((n) => {
        const block = checkDocumentedNodeCapability({ kind: n.data.kind, config: n.data.config });
        return block
          ? [{ severity: 'WARNING' as const, code: block.code, message: block.message, nodeIds: [n.id] }]
          : [];
      });
    return capabilityWarnings.length > 0
      ? { ...report, warnings: [...report.warnings, ...capabilityWarnings] }
      : report;
  }

  private computeEstimatedCreditsLabel(nodes: FlowNode[], genNodeCount: number): string {
    if (genNodeCount === 0) return 'Chưa xác định';
    const credit = estimateCreditConsumption(this.buildNodeSpecsForValidation(nodes));
    if (credit.estimatedCredits !== null) {
      return `${credit.estimatedCredits} credits`;
    }
    if (credit.knownCredits > 0) {
      return `>= ${credit.knownCredits} credits (một số bước chưa xác định)`;
    }
    return 'Chưa xác định';
  }

  private renderPreflight(mode: 'continue' | 'restart'): { success: false; error: string; message: string; nodeIds?: string[] } | undefined {
    const projectId = this.getActiveProjectId();
    if (!projectId || projectId !== this.initialProjectId)
      return { success: false, error: 'PROJECT_REQUIRED_OR_CHANGED', message: 'Project changed; reopen the director for the active project.' };
    const nodes = this.ctx.getNodes();
    if (this.renderDispatchInFlight || this.ctx.getRunStatus?.() === 'running' || nodes.some(n => n.data.status === 'running' || n.data.status === 'queued'))
      return { success: false, error: 'RUN_ALREADY_ACTIVE', message: 'A runtime execution is already running or queued; inspect it first.' };
    let scheduledNodes = nodes;
    if (mode === 'continue') {
      const edges = this.ctx.getEdges();
      const safety = evaluateContinueSafety(projectId, nodes, edges);
      if (!safety.allowed) return {
        success: false, error: safety.reason || 'CONTINUE_PLAN_BLOCKED',
        nodeIds: [...new Set([...safety.successfulPaidAtRisk, ...safety.runtime.blocked])],
        message: 'Continue blocked: successful media or graph evidence cannot be reused safely. Inspect get_production_state; reconcile receipts or explicitly request restart with separate approval.'
      };
      const runNodeIds = new Set(safety.runtime.run);
      scheduledNodes = nodes.filter((n) => runNodeIds.has(n.id));
      const VIDEO_SHOT_KINDS = new Set(['t2v', 'i2v', 'reference', 'interpolation', 'extend']);
      const pendingVideoIds = new Set(
        nodes.filter((n) => VIDEO_SHOT_KINDS.has(n.data.kind) && n.data.status !== 'success').map((n) => n.id),
      );
      if (pendingVideoIds.size > 0) {
        const candidateGateNodeIds = new Set<string>();
        const mediaIdByNodeId = new Map<string, string>();
        for (const n of nodes) {
          if (n.data.status !== 'success') continue;
          const downstream = collectDownstreamNodeIds([n.id], edges);
          downstream.delete(n.id);
          let feedsPendingShot = false;
          for (const pid of pendingVideoIds) {
            if (downstream.has(pid)) {
              feedsPendingShot = true;
              break;
            }
          }
          if (!feedsPendingShot) continue;
          candidateGateNodeIds.add(n.id);
          const resultMediaId = n.data.result?.mediaId;
          if (typeof resultMediaId === 'string' && resultMediaId.trim()) {
            mediaIdByNodeId.set(n.id, resultMediaId.trim());
          } else {
            const receipt = n.data.runReceipt as RunReceipt | undefined;
            const out = receipt?.outputs?.image ?? receipt?.outputs?.video;
            const val = out && !Array.isArray(out) ? (out.value as { mediaId?: string } | undefined) : undefined;
            if (typeof val?.mediaId === 'string' && val.mediaId.trim()) {
              mediaIdByNodeId.set(n.id, val.mediaId.trim());
            }
          }
        }
        if (candidateGateNodeIds.size > 0) {
          const blockingReceipts = getBlockingQualityGateReceipts(projectId, {
            nodeIds: candidateGateNodeIds,
            mediaIdByNodeId,
          });
          if (blockingReceipts.length > 0) {
            const hasStartFrameGateBlock = blockingReceipts.some((r) => r.gateType === 'start_frame');
            return {
              success: false,
              error: hasStartFrameGateBlock ? 'START_FRAME_QC_GATE_BLOCKED' : 'END_STATE_GATE_BLOCKED',
              nodeIds: [...new Set(blockingReceipts.map((r) => r.nodeId))],
              message: blockingReceipts
                .map((r) => `[${r.code}] node ${r.nodeId}: ${r.suggestedRepair || r.evidenceSummary}`)
                .join(' | '),
            };
          }
        }
      }
    }
    const capabilityBlocks = scheduledNodes
      .map((n) => ({ nodeId: n.id, block: checkDocumentedNodeCapability({ kind: n.data.kind, config: n.data.config }) }))
      .filter((item): item is { nodeId: string; block: NonNullable<ReturnType<typeof checkDocumentedNodeCapability>> } => item.block !== null);
    if (capabilityBlocks.length > 0) {
      return {
        success: false,
        error: 'CAPABILITY_UNAVAILABLE',
        nodeIds: capabilityBlocks.map((item) => item.nodeId),
        message: capabilityBlocks.map((item) => `[${item.nodeId}] ${item.block.message}`).join(' | '),
      };
    }
    return undefined;
  }

  private async toolRequestRenderApproval(args: Record<string, unknown>): Promise<RenderApprovalResult> {
    this.approvedRender = null;
    const mode = args.mode === 'restart' ? 'restart' : 'continue';
    const safety = this.renderPreflight(mode);
    if (safety) return { ...safety, approvalCompleted: false, approved: false };
    const graphAtRequest = this.planEvidenceIdentity();
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();
    const validation = this.toolValidateGraph();

    const genNodes = nodes.filter((n) =>
      ['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend', 'videoUpscale', 'imageUpscale'].includes(n.data.kind),
    );
    const rawScenes = Array.isArray(args.scenes) ? args.scenes : [];
    const enrichedScenes: SceneSummary[] = rawScenes
      .filter((s): s is SceneSummary => isPlainObject(s))
      .map((scene, idx) => {
        const matched = genNodes[idx];
        const model = scene.model || (typeof matched?.data?.config?.model === 'string' ? matched.data.config.model : undefined);
        const duration = scene.duration || (typeof matched?.data?.config?.duration === 'string' ? matched.data.config.duration : undefined);
        return {
          ...scene,
          ...(model ? { model } : {}),
          ...(duration ? { duration } : {}),
        };
      });

    const approvalRequest: AgentApprovalRequest = {
      id: `apr_${Date.now()}`,
      kind: 'render',
      mode,
      graphValid: validation.valid,
      validationErrorCount: validation.errors.length,
      title: typeof args.title === 'string' ? args.title : '',
      summary: (typeof args.summary === 'string' ? args.summary : '') + (mode === 'restart'
        ? ' | Chạy lại từ đầu: các bước đã hoàn thành có thể được tạo lại và tiêu thêm credit.'
        : ' | Chạy tiếp: ưu tiên tái sử dụng kết quả đã hoàn thành.'),
      scenes: enrichedScenes,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      estimatedCredits: this.computeEstimatedCreditsLabel(nodes, genNodes.length),
      graphSnapshot: { nodes, edges },
    };

    const isApproved = await this.ctx.onRequestApproval(approvalRequest);
    const graphUnchanged = graphAtRequest === this.planEvidenceIdentity() && !this.renderPreflight(mode);
    if (isApproved && graphUnchanged) {
      const now = Date.now();
      this.approvedRender = {
        graph: graphAtRequest,
        mode,
        approvedAt: now,
        expiresAt: now + APPROVAL_TTL_MS,
      };
    }
    return {
      approvalCompleted: true,
      approved: isApproved && graphUnchanged,
      graphValid: validation.valid,
      validationErrorCount: validation.errors.length,
      ...(validation.errors.length > 0 ? { validationErrors: validation.errors } : {}),
      mode,
      message: !graphUnchanged
        ? 'Canvas hoặc project đã thay đổi trong lúc duyệt; phải kiểm tra và duyệt lại.'
        : isApproved
          ? 'Phê duyệt một lần được ghi nhận cho đúng workflow và chế độ chạy.'
          : 'Người dùng đã từ chối render.',
    };
  }

  private async toolTriggerRender(args?: Record<string, unknown>): Promise<TriggerRenderResult> {
    const mode = args?.mode === 'restart' ? 'restart' : 'continue';
    const identity = this.planEvidenceIdentity();
    if (this.renderDispatchInFlight) {
      return { success: false, message: 'Đã có yêu cầu render đang được gửi.' };
    }
    const hasFullAccess = this.ctx.fullAccess?.() === true;
    const hasMatchingApproval =
      Boolean(this.approvedRender)
      && this.approvedRender!.graph === identity
      && this.approvedRender!.mode === mode;
    if (!hasFullAccess && !hasMatchingApproval) {
      return {
        success: false, requiresApproval: true,
        message: 'Render cần được phê duyệt riêng cho đúng project, workflow và chế độ chạy.'
      };
    }
    if (!hasFullAccess && this.approvedRender && Date.now() >= this.approvedRender.expiresAt) {
      this.approvedRender = null;
      return {
        success: false, requiresApproval: true,
        message: 'Phê duyệt render đã hết hạn (quá 5 phút). Vui lòng gọi request_render_approval lại trước khi chạy.'
      };
    }
    // Consume BEFORE dispatch so retries or repeated tool calls cannot reuse approval.
    this.approvedRender = null;
    const safety = this.renderPreflight(mode);
    if (safety) return safety;
    const report = this.toolValidateGraph();
    if (!report.valid) {
      return {
        success: false,
        error: 'WORKFLOW_VALIDATION_FAILED',
        message: 'Không thể render: workflow chưa hợp lệ.',
        errors: report.errors,
      };
    }
    if (!this.ctx.onRunWorkflow) {
      return { success: false, message: 'Chưa kết nối bộ điều khiển render.' };
    }
    this.renderDispatchInFlight = true;
    try {
      await this.ctx.onRunWorkflow(mode);
    } finally {
      this.renderDispatchInFlight = false;
    }
    return {
      success: true, mode,
      message: 'Đã gửi lệnh render tới runtime; chưa xác nhận video đầu ra hoàn thành.',
      status: this.ctx.getRunStatus?.() ?? 'submitted'
    };
  }

  private toolGetRunStatus(): RunStatusResult {
    const status = this.ctx.getRunStatus?.() || 'idle';
    const feedback = this.ctx.getRunFeedback?.() || '';
    const nodes = this.ctx.getNodes();
    const failed = nodes.filter((n) => n.data.status === 'failed');
    const stats = {
      total: nodes.length,
      idle: nodes.filter((n) => !n.data.status || n.data.status === 'idle').length,
      running: nodes.filter((n) => n.data.status === 'running').length,
      success: nodes.filter((n) => n.data.status === 'success').length,
      error: failed.length,
    };
    const failedNodes = failed.length
      ? failed.map((n) => {
          const errorMessage = sanitizeNodeErrorMessage(n.data.errorMessage);
          return {
            id: n.id,
            title: n.data.title,
            ...(n.data.errorCode ? { errorCode: n.data.errorCode } : {}),
            ...(errorMessage ? { errorMessage } : {}),
            ...(typeof n.data.errorRetryable === 'boolean' ? { errorRetryable: n.data.errorRetryable } : {}),
            ...(n.data.diagnosticId ? { diagnosticId: n.data.diagnosticId } : {}),
          };
        })
      : undefined;
    return {
      status,
      feedback,
      stats,
      ...(failedNodes ? { failedNodes } : {}),
    };
  }

  private toolCancelRender(): CancelRenderResult {
    if (this.ctx.onCancelRun) {
      this.ctx.onCancelRun();
      return { success: true, message: 'Đã gửi lệnh hủy tiến trình render tới Google Flow.' };
    }
    return { success: false, message: 'Bộ hủy render chưa được kết nối.' };
  }
}
