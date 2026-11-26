import type { FlowEdge, FlowNode, FlowNodeData } from '../ui/studio/model';
import { node, palette, paletteSpecForKind } from '../ui/studio/model';
import { WorkflowReconciler, type WorkflowSnapshot } from '../engine/WorkflowReconciler';
import { nodePortCatalog, portTypesCompatible } from '../ui/studio/ports';
import { validateGraph, type NodeSpecForValidation, type ValidationReport } from '../runtime/GraphValidator';
import { deriveRegistryConfig } from '../ui/studio/flowModelRegistry';
import { registryModelResolver } from '../runtime/registryModelResolver';
import { capabilityFor, runtimeCapabilityMatrix } from '../ui/studio/capabilities';
import type { AgentApprovalRequest, AgentTool, SceneSummary } from './types';
import { readFilmBible } from './filmBible';
import { rejectQcStyleDrift } from './qcStyleGuard';
import { collectDownstreamNodeIds, resetRuntimeStateForNodes } from '../ui/studio/reverseSyncInvalidation';

import type { SkillId } from './skills/registry';
import { compileVideoIntent } from './planner/WorkflowPlanner';
import { validateWorkflowDefinitions, validateNewRequiredInputs, isLegacyPlanChunk, autoWireReferenceInputs } from './DirectorWorkflowArchitect';
import { productionContext, saveProductionCheckpoint, type ProductionDescriptor } from './memory/ProductionStateStore';
import { evaluateContinueSafety } from './policies/RecoveryPolicy';
import type { QcSnapshot } from './evaluation/AutonomousVisualQc';
import { inspectProductionQuality } from './evaluation/ProductionQualityGate';
import { readVisionReviews } from './visionQcEvidence';

import { DirectorMasterTools, type DirectorAudioAttachment } from './DirectorMasterTools';
import { explicitMasterSignoff, hasCompleteReviewEvidence } from './MasterSignoff';
import { MASTER_TOOL_DEFS, executeMasterTool } from './tools/masterTools';
import { BIBLE_TOOL_DEFS, executeBibleTool } from './tools/bibleTools';
import { QC_REPAIR_TOOL_DEFS, executeQcRepairTool, type QcRepairState } from './tools/qcRepairTools';
import { GRAPH_TOOL_DEFS } from './tools/graphTools';
import { RENDER_TOOL_DEFS } from './tools/renderTools';

export { MASTER_TOOL_DEFS, BIBLE_TOOL_DEFS, QC_REPAIR_TOOL_DEFS, GRAPH_TOOL_DEFS, RENDER_TOOL_DEFS };

export const AGENT_TOOLS: AgentTool[] = [
  ...MASTER_TOOL_DEFS,
  ...QC_REPAIR_TOOL_DEFS,
  ...BIBLE_TOOL_DEFS,
  ...GRAPH_TOOL_DEFS,
  ...RENDER_TOOL_DEFS,
];

export interface ToolExecutionContext {
  getAudioAttachments?: () => readonly DirectorAudioAttachment[];
  getNodes: () => FlowNode[];
  setNodes: (updater: (prev: FlowNode[]) => FlowNode[]) => void;
  getEdges: () => FlowEdge[];
  setEdges: (updater: (prev: FlowEdge[]) => FlowEdge[]) => void;
  /** Single synchronous graph publication boundary for a validated candidate. */
  commitGraph?: (nodes: FlowNode[], edges: FlowEdge[]) => boolean;
  getActiveProject: () => { projectId: string } | null;
  getEffectiveServiceTier?: () => string | undefined;
  onRequestApproval: (request: AgentApprovalRequest) => Promise<boolean>;
  /** Called once by the UI before the first graph mutation in an Agent run. */
  onBeforeGraphMutation?: (kind: string) => void;
  onRunWorkflow?: (mode?: 'continue' | 'restart') => void;
  getRunStatus?: () => string;
  getRunFeedback?: () => string;
  onCancelRun?: () => void;
}

function aliasesHasId(aliases: Map<string, string>, id: string): boolean { return [...aliases.values()].includes(id); }

export class FlowGraphAgentToolRunner {
  private ctx: ToolExecutionContext;
  private nextNodeIdCounter = 1;
  /** Single-use render approval, tied to graph/project and run mode. */
  private approvedRender: { graph: string; mode: 'continue' | 'restart' } | null = null;
  private renderDispatchInFlight = false;
  private directorSkills = new Set<SkillId>();
  private directorSkillChars = 0;
  private directorPlan?: { id: string; graph: string; plan: ReturnType<typeof compileVideoIntent> };
  private qcState: QcRepairState = { qcInFlight: false, qcRequested: 0, directorPlanSequence: 0 };
  private workflowBuildInFlight = false;
  private planAttempted = false;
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
    this.directorSkills = new Set(ids);
    this.directorSkillChars = chars;
    this.directorPlan = undefined;
    this.appliedPlan = undefined;
    this.planAttempted = false;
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
          // serviceTier is an account-level entitlement synced by Studio UI effects
          // and must not invalidate a validated workflow graph identity.
          if (key === 'serviceTier') continue;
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
    if (!tier || !created.data.config.serviceTier || created.data.config.serviceTier === tier) return created;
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

  public async executeTool(name: string, args: Record<string, any>, signal?: AbortSignal): Promise<any> {
    if (signal?.aborted) return { success: false, error: 'AGENT_ABORTED' };
    if (this.workflowBuildInFlight && ['plan_video_workflow', 'build_planned_video', 'build_workflow', 'add_node', 'update_node_config', 'connect_nodes', 'disconnect_edge', 'remove_node', 'clear_canvas', 'auto_layout', 'apply_selective_repair', 'trigger_render'].includes(name)) return { success: false, error: 'WORKFLOW_BUILD_IN_FLIGHT' };
    if ((this.ctx.getRunStatus?.() === 'running' || this.renderDispatchInFlight) && ['build_planned_video', 'build_workflow', 'add_node', 'update_node_config', 'connect_nodes', 'disconnect_edge', 'remove_node', 'clear_canvas', 'auto_layout', 'apply_selective_repair'].includes(name)) return { success: false, error: 'WORKFLOW_RUNTIME_BUSY', message: 'Workflow đang chạy render nên tạm khóa chỉnh sửa canvas. Vẫn có thể trò chuyện, xem tiến độ (get_run_status), cập nhật Film Bible/Story DNA hoặc hủy render (cancel_render).' };
    if (this.planAttempted && ['add_node', 'update_node_config', 'connect_nodes', 'disconnect_edge', 'remove_node', 'clear_canvas'].includes(name)) return { success: false, error: 'ATOMIC_PLAN_EDIT_BLOCKED', message: 'Apply or replan the complete DAG; use a separate turn for manual edits.' };
    if (this.planAttempted && !this.directorPlan && !this.appliedPlan && name === 'build_workflow') return { success: false, error: 'COMPILED_PLAN_REQUIRED', message: 'Repair the failed video plan before applying any workflow. ' + (this.planFailure ?? '') };
    if (['build_workflow', 'build_planned_video', 'add_node', 'update_node_config', 'connect_nodes', 'disconnect_edge',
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
      case 'list_custom_skills':
      case 'save_custom_skill':
      case 'import_github_skill':
      case 'analyze_youtube_video':
      case 'save_story_dna':
      case 'clone_story_variation':
      case 'get_film_bible':
      case 'update_film_bible':
        return executeBibleTool(name, args, { getActiveProjectId: () => this.getActiveProjectId(), initialProjectId: this.initialProjectId, getNodes: () => this.ctx.getNodes(), getEdges: () => this.ctx.getEdges(), directorSkills: this.directorSkills, getDirectorSkillChars: () => this.directorSkillChars, addDirectorSkillChars: (d) => { this.directorSkillChars += d; }, signal });
      case 'plan_video_workflow': {
        this.planAttempted = true;
        this.planFailure = undefined;
        this.directorPlan = undefined;
        this.appliedPlan = undefined;
        const projectId = this.getActiveProjectId();
        if (!projectId || projectId !== this.initialProjectId) return { success: false, error: 'PROJECT_REQUIRED_OR_CHANGED' };
        try {
          const effectiveTier = this.getValidEffectiveServiceTier();
          const planIntent = effectiveTier && args.intent && typeof args.intent === 'object' && !Array.isArray(args.intent) && !args.intent.serviceTier
            ? { ...args.intent, serviceTier: effectiveTier }
            : args.intent;
          const plan = compileVideoIntent(planIntent, projectId, this.ctx.getNodes(), this.ctx.getEdges(), { allowMissingReferenceFallback: true, allowPendingReferenceSource: true });
          const id = 'director-plan-' + (++this.qcState.directorPlanSequence);
          this.directorPlan = { id, graph: this.planEvidenceIdentity(), plan };
          return { success: true, planId: id, shotCount: plan.shotCount, methods: plan.methods, nodeCount: plan.nodes.length, edgeCount: plan.edges.length, targetDurationSeconds: plan.targetDurationSeconds, warnings: plan.warnings, graph: plan, atomic: plan.atomic, note: 'PLANNED only; apply the entire DAG in one build_planned_video call after explicit user intent. Never split it.' };
        } catch (error) { this.planFailure = error instanceof Error ? error.message : 'PLANNER_FAILED'; return { success: false, error: this.planFailure }; }
      }
      case 'build_planned_video': {
        const saved = this.directorPlan;
        if (!saved || saved.id !== args.planId || saved.graph !== this.planEvidenceIdentity() || this.getActiveProjectId() !== this.initialProjectId)
          return { success: false, error: 'STALE_OR_MISSING_DIRECTOR_PLAN' };
        if (args.mode !== undefined && args.mode !== 'reconcile' && args.mode !== 'append' && args.mode !== 'replace') return { success: false, error: 'INVALID_BUILD_MODE' };
        const mode = args.mode ?? 'reconcile';
        if (mode === 'replace' && saved.plan.edges.some(e => e.source.startsWith('existing:'))) return { success: false, error: 'REPLACE_REQUIRES_SELF_CONTAINED_PLAN', message: 'Plan uses existing sources; use append or replan without those references.' };
        const old = this.ctx.getNodes();
        const offsetY = mode === 'append' && old.length ? Math.max(...old.map(n => n.position.y)) + 600 : 0;
        this.workflowBuildInFlight = true;
        try {
          const result = await this.toolBuildWorkflow({ mode, nodes: saved.plan.nodes.map(n => ({ ...n, y: n.y + offsetY })), edges: saved.plan.edges }, saved.graph, saved.plan.descriptor, signal);
          if (result.success === true && result.changed === true) { this.directorPlan = undefined; this.appliedPlan = { id: saved.id, graph: this.planEvidenceIdentity(), mode, plan: saved.plan }; }
          return { ...result, planId: saved.id, atomic: result.success === true };
        } finally { this.workflowBuildInFlight = false; }
      }
      case 'get_available_nodes':
        return this.toolGetAvailableNodes();
      case 'build_workflow': {
        // A pending compiled video plan is authoritative for this build. Do not
        // let legacy manual chunks silently omit the planner's reference edges.
        if (this.directorPlan) {
          if (!Array.isArray(args?.nodes) || !args.nodes.length || !Array.isArray(args?.edges)) return { success: false, error: 'INVALID_WORKFLOW_SIZE' };
          const saved = this.directorPlan;
          if (!isLegacyPlanChunk(args, saved.plan, true)) return { success: false, error: 'PLAN_APPLICATION_REQUIRED', planId: saved.id, message: 'Apply the compiled plan via build_planned_video; do not rebuild unrelated manual chunks.' };
          const result = await this.executeTool('build_planned_video', { planId: saved.id, mode: args?.mode ?? 'reconcile' }, signal);
          return { ...result, ...(result.success === true ? { recovery: 'COMPILED_PLAN_APPLIED', planId: saved.id } : {}) };
        }
        // A repeated legacy chunk after applying a plan is not another build.
        // The graph must still match the commit receipt. Replan for new work.
        if (this.appliedPlan) {
          const applied = this.appliedPlan;
          if (applied.graph !== this.planEvidenceIdentity()) return { success: false, error: 'STALE_APPLIED_PLAN', message: 'Canvas changed; create a new plan before building.' };
          if ((args?.mode ?? 'reconcile') !== applied.mode) return { success: false, error: 'PLAN_MODE_CHANGED', message: 'Create a new plan before changing build mode.' };
          if (!isLegacyPlanChunk(args, applied.plan, false)) return { success: false, error: 'PLAN_ALREADY_APPLIED_REPLAN_REQUIRED', message: 'Additional work needs a new plan.' };
          return { success: true, changed: false, validated: true, atomic: true, alreadyApplied: true, planId: applied.id, recovery: 'PLAN_ALREADY_APPLIED', message: 'Compiled plan already committed; this manual chunk was not applied. Replan for additional work.' };
        }
        this.workflowBuildInFlight = true;
        try { return await this.toolBuildWorkflow(args as any, undefined, undefined, signal); } finally { this.workflowBuildInFlight = false; }
      }
      case 'get_current_graph':
        return this.toolGetCurrentGraph();
      case 'add_node':
        return this.toolAddNode(args as any);
      case 'update_node_config':
        return this.toolUpdateNodeConfig(args as any);
      case 'connect_nodes':
        return this.toolConnectNodes(args as any);
      case 'disconnect_edge':
        return this.toolDisconnectEdge(args as any);
      case 'remove_node':
        return this.toolRemoveNode(args as any);
      case 'clear_canvas':
        return this.toolClearCanvas();
      case 'auto_layout':
        return this.toolAutoLayout(args?.strategy);
      case 'validate_graph':
        return this.toolValidateGraph();
      case 'request_render_approval':
        return this.toolRequestRenderApproval(args as any);
      case 'trigger_render':
        return this.toolTriggerRender(args as any);
      case 'get_run_status':
        return this.toolGetRunStatus();
      case 'cancel_render':
        return this.toolCancelRender();
      default:
        throw new Error(`Công cụ không xác định: ${name}`);
    }
  }

  private toolGetAvailableNodes(): any {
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
    const unavailableNodes = runtimeCapabilityMatrix
      .filter(row => !row.executor)
      .map(row => ({
        kind: row.kind, status: row.runtime,
        description: paletteSpecForKind(row.kind)?.subtitle || row.note,
        reason: row.note
      }));
    // imageSelect has a palette specification, but no executable runtime row.
    unavailableNodes.push({
      kind: 'imageSelect', status: 'COMING_SOON',
      description: 'Batch image selector', reason: 'No registered executable selector for IMAGE_LIST.'
    });
    return {
      availableNodes: list,
      unavailableNodes,
      totalKinds: list.length,
      note: 'Catalog đọc từ palette/runtime hiện tại; không dùng node ẩn hoặc node thiếu executor. Chỉ dùng output connectable và cổng đúng kiểu. Tạo workflow nhiều cảnh bằng build_workflow, validate_graph trước khi báo thành công. Không tự render.',
      practicalRules: [
        'i2v cần IMAGE vào cổng image và PROMPT vào cổng prompt (hoặc config.prompt nếu hợp lệ).',
        't2i batchCount=1 dùng output image; batchCount>1 dùng output images và imageSelect.',
        't2v/i2v.lastFrame không connectable; dùng videoLastFrame riêng.',
        'videoConcat nhận nhiều VIDEO ở cổng videos, không tự tạo AUDIO.',
        'audioInput không có executor; không hứa sản xuất soundtrack qua node chưa hỗ trợ.',
        '4K upscale có thể cần tài khoản Ultra; không giả định entitlement.',
        'Cấu hình duration/model phải đúng registry; Omni hiện có 3–15 giây ở các mode được hỗ trợ.',
        'Nguồn imageInput/videoInput cần mediaId thực của đúng dự án.',
      ],
    };
  }

  private async toolBuildWorkflow(args: {
    mode?: 'reconcile' | 'append' | 'replace';
    nodes?: Array<{ alias: string; kind: string; title?: string; config?: Record<string, unknown>; x?: number; y?: number }>;
    edges?: Array<{ source: string; sourceHandle: string; target: string; targetHandle: string }>;
  }, expectedPlanEvidence?: string, productionDescriptor?: ProductionDescriptor, signal?: AbortSignal): Promise<any> {
    if (this.getActiveProjectId() !== this.initialProjectId) return { success: false, error: 'PROJECT_CHANGED' };
    if (this.ctx.getRunStatus?.() === 'running' || this.ctx.getNodes().some(n => n.data.status === 'running' || n.data.status === 'queued')) return { success: false, error: 'WORKFLOW_RUNTIME_BUSY' };
    const inputNodes = args?.nodes;
    const inputEdges = args?.edges;
    if (!Array.isArray(inputNodes) || !inputNodes.length || inputNodes.length > 100
      || !Array.isArray(inputEdges) || inputEdges.length > 300) {
      return { success: false, error: 'INVALID_WORKFLOW_SIZE', message: 'Kế hoạch phải có 1–100 node và 0–300 dây nối.' };
    }
    if (args.mode !== undefined && args.mode !== 'reconcile' && args.mode !== 'append' && args.mode !== 'replace') return { success: false, error: 'INVALID_BUILD_MODE' };
    const definitions = validateWorkflowDefinitions(inputNodes, inputEdges);
    if (definitions.length) return { success: false, validated: false, error: 'INVALID_WORKFLOW_DEFINITION', errors: definitions, message: 'Kế hoạch có node/edge không hợp lệ; canvas được giữ nguyên.' };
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
      if (entry.config && (typeof entry.config !== 'object' || Array.isArray(entry.config))) {
        return { success: false, error: 'INVALID_NODE_CONFIG', message: 'config phải là object ở ' + entry.alias };
      }
      const config: Record<string, string> = {};
      for (const [key, value] of Object.entries(entry.config || {})) {
        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
          return { success: false, error: 'INVALID_CONFIG_VALUE', message: 'config.' + key + ' không phải giá trị đơn giản ở ' + entry.alias };
        }
        config[key] = String(value);
      }
      let id = String(next++);
      while (existingIds.has(id) || aliasesHasId(aliases, id)) id = String(next++);
      aliases.set(entry.alias, id);
      const x = typeof entry.x === 'number' && Number.isFinite(entry.x) ? entry.x : 80 + (i % 4) * 360;
      const y = typeof entry.y === 'number' && Number.isFinite(entry.y) ? entry.y : 120 + Math.floor(i / 4) * 280;
      const newNode = this.applyEffectiveServiceTier(node(id, entry.kind, x, y, { title: entry.title?.slice(0, 120) || paletteSpecForKind(entry.kind)?.title, config, createdBy: 'ai' }));
      planned.push(newNode);
    }
    let newEdges: FlowEdge[] = [];
    const edgeKeys = new Set<string>();
    for (const edge of inputEdges) {
      const existingSource = mode !== 'replace' && edge.source.startsWith('existing:') ? previousNodes.find(n => n.id === edge.source.slice(9)) : undefined;
      const src = aliases.get(edge.source) ?? existingSource?.id;
      const dst = aliases.get(edge.target);
      if (!src || !dst) return { success: false, error: 'UNKNOWN_EDGE_ALIAS', message: 'Dây nối tham chiếu alias không tồn tại: ' + edge.source + ' → ' + edge.target };
      const sourceKind = (existingSource ?? planned.find(n => n.id === src))!.data.kind;
      const targetKind = planned.find(n => n.id === dst)!.data.kind;
      const output = nodePortCatalog[sourceKind]?.outputs.find(p => p.id === edge.sourceHandle && p.connectable !== false);
      const input = nodePortCatalog[targetKind]?.inputs.find(p => p.id === edge.targetHandle && p.connectable !== false);
      if (!output || !input || !portTypesCompatible(output.type, input.type)) {
        return { success: false, error: 'INVALID_EDGE_PORT', message: 'Cổng nối không hợp lệ: ' + edge.source + '.' + edge.sourceHandle + ' → ' + edge.target + '.' + edge.targetHandle };
      }
      const key = src + ':' + edge.sourceHandle + '>' + dst + ':' + edge.targetHandle;
      if (edgeKeys.has(key)) return { success: false, error: 'DUPLICATE_EDGE', message: 'Dây nối trùng: ' + key };
      edgeKeys.add(key);
      newEdges.push({
        id: 'e_' + key.replace(/[^a-zA-Z0-9]/g, '_'), source: src,
        sourceHandle: edge.sourceHandle, target: dst, targetHandle: edge.targetHandle, type: 'default'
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
      const projectId = this.getActiveProjectId() ?? 'preview-project';
      const snapshot: WorkflowSnapshot = { projectId, revision: 0, nodes: previousNodes, edges: previousEdges };
      // Only explicitly AI-owned nodes can be removed automatically. Legacy nodes may
      // participate as exact reuse candidates but remain protected from implicit deletion.
      const ownedIds = new Set(previousNodes.filter(n => n.data.createdBy === 'ai' && !n.data.locked && !n.data.pinned).map(n => n.id));
      const externalIds = new Set(newEdges.filter(e => existingIds.has(e.source)).map(e => e.source));
      let grow = true;
      while (grow) { grow = false; for (const e of previousEdges) if (externalIds.has(e.target) && !externalIds.has(e.source)) { externalIds.add(e.source); grow = true; } }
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
        const liveOutputIds = planned.filter(n => ['preview', 'download'].includes(n.data.kind) || !plannedOutSources.has(n.id)).map(n => delta.nodeIdMap[n.id] ?? n.id);
        const prevOutSources = new Set(previousEdges.map(e => e.source));
        const protectedOldOutputs = previousNodes.filter(n => (['preview', 'download'].includes(n.data.kind) || !prevOutSources.has(n.id)) && !ownedIds.has(n.id)).map(n => n.id);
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
      supportedKinds: new Set(runtimeCapabilityMatrix.filter(row => row.executor).map(row => row.kind)),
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
    this.ctx.onBeforeGraphMutation?.('build_workflow');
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

  private toolGetCurrentGraph(): any {
    const nodes = this.ctx.getNodes().map((n) => ({
      id: n.id,
      kind: n.data.kind,
      title: n.data.title,
      position: n.position,
      config: n.data.config,
      status: n.data.status,
    }));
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

  private toolAddNode(args: {
    kind: string;
    title?: string;
    x?: number;
    y?: number;
    config?: Record<string, string>;
  }): any {
    const kind = args.kind;
    const spec = paletteSpecForKind(kind);
    if (!spec) {
      throw new Error(`Loại node "${kind}" không tồn tại trong hệ thống.`);
    }

    const currentNodes = this.ctx.getNodes();
    const id = String(this.nextNodeIdCounter++);

    let x = args.x;
    let y = args.y;
    if (x === undefined || y === undefined) {
      // Tự động tính toán vị trí nối tiếp
      const count = currentNodes.length;
      x = 80 + (count % 4) * 320;
      y = 120 + Math.floor(count / 4) * 260;
    }

    const extra: Partial<FlowNodeData> = {};
    if (args.title) extra.title = args.title;
    if (args.config) extra.config = args.config;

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

  private toolUpdateNodeConfig(args: {
    nodeId: string;
    title?: string;
    expectedPrompt?: string;
    config: Record<string, string>;
  }): any {
    const currentNodes = this.ctx.getNodes();
    const target = currentNodes.find((n) => n.id === args.nodeId);
    if (!target) {
      throw new Error(`Không tìm thấy node có ID "${args.nodeId}".`);
    }

    if (args.expectedPrompt !== undefined && target.data.config.prompt !== args.expectedPrompt) {
      return {
        success: false, error: 'STALE_NODE_PROMPT',
        message: 'Prompt của node đã thay đổi; không ghi đè bằng đề xuất QC cũ.'
      };
    }
    if (args.expectedPrompt !== undefined && typeof args.config?.prompt === 'string') {
      const styleError = rejectQcStyleDrift(args.expectedPrompt, args.config.prompt);
      if (styleError) return {
        success: false, error: styleError,
        message: 'Đề xuất QC làm thay đổi phong cách hình ảnh gốc. Giữ style cũ và chỉ sửa lỗi được quan sát.'
      };
    }

    const updatedConfig = deriveRegistryConfig(target.data.kind, {
      ...target.data.config,
      ...args.config,
    });
    const configChanged = JSON.stringify(target.data.config) !== JSON.stringify(updatedConfig);
    const affected = configChanged
      ? collectDownstreamNodeIds([args.nodeId], this.ctx.getEdges())
      : new Set<string>();

    this.ctx.onBeforeGraphMutation?.('update_node_config');
    this.ctx.setNodes((prev) => {
      const patched = prev.map((n) => {
        if (n.id !== args.nodeId) return n;
        return {
          ...n,
          data: {
            ...n.data,
            title: args.title || n.data.title,
            config: updatedConfig,
          },
        };
      });
      // Semantic edits invalidate the edited node and EVERY downstream node,
      // including stale media/receipts. A green node cannot represent a new
      // prompt while still showing its predecessor's provider video ID.
      return configChanged ? resetRuntimeStateForNodes(patched, affected) : patched;
    });

    return {
      success: true,
      nodeId: args.nodeId,
      updatedConfig,
      invalidatedNodeIds: [...affected],
      mediaState: configChanged ? 'invalidated_pending_new_render' : 'unchanged',
    };
  }

  private toolConnectNodes(args: {
    sourceNodeId: string;
    sourceHandle: string;
    targetNodeId: string;
    targetHandle: string;
  }): any {
    const nodes = this.ctx.getNodes();
    const sourceNode = nodes.find((n) => n.id === args.sourceNodeId);
    const targetNode = nodes.find((n) => n.id === args.targetNodeId);

    if (!sourceNode) throw new Error(`Node nguồn ID "${args.sourceNodeId}" không tồn tại.`);
    if (!targetNode) throw new Error(`Node đích ID "${args.targetNodeId}" không tồn tại.`);

    const sourceSpec = nodePortCatalog[sourceNode.data.kind];
    const targetSpec = nodePortCatalog[targetNode.data.kind];

    if (!sourceSpec) throw new Error(`Không tìm thấy cấu hình cổng cho loại node "${sourceNode.data.kind}".`);
    if (!targetSpec) throw new Error(`Không tìm thấy cấu hình cổng cho loại node "${targetNode.data.kind}".`);

    const sourcePort = sourceSpec.outputs.find((p) => p.id === args.sourceHandle);
    const targetPort = targetSpec.inputs.find((p) => p.id === args.targetHandle);

    if (!sourcePort) {
      throw new Error(`Cổng ra "${args.sourceHandle}" không có trên node "${sourceNode.data.title}" (${sourceNode.data.kind}). Các cổng ra hợp lệ: ${sourceSpec.outputs.map((p) => p.id).join(', ')}`);
    }
    if (!targetPort) {
      throw new Error(`Cổng vào "${args.targetHandle}" không có trên node "${targetNode.data.title}" (${targetNode.data.kind}). Các cổng vào hợp lệ: ${targetSpec.inputs.map((p) => p.id).join(', ')}`);
    }

    if (!portTypesCompatible(sourcePort.type, targetPort.type)) {
      throw new Error(`Không tương thích kiểu dữ liệu: Cổng ra "${args.sourceHandle}" (${sourcePort.type}) không thể nối vào cổng vào "${args.targetHandle}" (${targetPort.type}).`);
    }

    const strokeColor =
      sourcePort.type === 'PROMPT'
        ? '#9a52f8'
        : sourcePort.type === 'IMAGE'
          ? '#4e9fff'
          : sourcePort.type === 'VIDEO'
            ? '#3ad39c'
            : '#888888';

    const edgeId = `e_${args.sourceNodeId}_${args.sourceHandle}__${args.targetNodeId}_${args.targetHandle}`;

    const newEdge: FlowEdge = {
      id: edgeId,
      source: args.sourceNodeId,
      sourceHandle: args.sourceHandle,
      target: args.targetNodeId,
      targetHandle: args.targetHandle,
      type: 'default',
      animated: false,
      style: { stroke: strokeColor },
    };

    this.ctx.onBeforeGraphMutation?.('connect_nodes');
    this.ctx.setEdges((prev) => {
      const filtered = prev.filter((e) => e.id !== edgeId);
      return [...filtered, newEdge];
    });

    return {
      success: true,
      edge: newEdge,
    };
  }

  private toolDisconnectEdge(args: { edgeId: string }): any {
    this.ctx.onBeforeGraphMutation?.('disconnect_edge');
    this.ctx.setEdges((prev) => prev.filter((e) => e.id !== args.edgeId));
    return { success: true, removedEdgeId: args.edgeId };
  }

  private toolRemoveNode(args: { nodeId: string }): any {
    this.ctx.onBeforeGraphMutation?.('remove_node');
    this.ctx.setNodes((prev) => prev.filter((n) => n.id !== args.nodeId));
    this.ctx.setEdges((prev) => prev.filter((e) => e.source !== args.nodeId && e.target !== args.nodeId));
    return { success: true, removedNodeId: args.nodeId };
  }

  private async toolClearCanvas(): Promise<any> {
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

  private toolAutoLayout(strategy: string = 'pipeline'): any {
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();

    // Sắp xếp phân tầng theo Topological Sort đơn giản
    const inDegree: Record<string, number> = {};
    const adj: Record<string, string[]> = {};
    for (const n of nodes) {
      inDegree[n.id] = 0;
      adj[n.id] = [];
    }
    for (const e of edges) {
      if (adj[e.source]) adj[e.source].push(e.target);
      if (inDegree[e.target] !== undefined) inDegree[e.target]++;
    }

    const layers: string[][] = [];
    let currentLayer = nodes.filter((n) => inDegree[n.id] === 0).map((n) => n.id);
    const visited = new Set<string>();

    while (currentLayer.length > 0) {
      layers.push(currentLayer);
      currentLayer.forEach((id) => visited.add(id));
      const nextLayer: string[] = [];
      for (const id of currentLayer) {
        for (const neighbor of adj[id] || []) {
          inDegree[neighbor]--;
          if (inDegree[neighbor] === 0 && !visited.has(neighbor)) {
            nextLayer.push(neighbor);
          }
        }
      }
      currentLayer = nextLayer;
    }

    // Các node mồ côi hoặc trong chu trình nếu còn sót
    const remaining = nodes.filter((n) => !visited.has(n.id)).map((n) => n.id);
    if (remaining.length > 0) {
      layers.push(remaining);
    }

    const positions: Record<string, { x: number; y: number }> = {};
    const X_GAP = 360;
    const Y_GAP = 280;
    const START_X = 80;
    const START_Y = 120;

    layers.forEach((layerNodeIds, layerIdx) => {
      layerNodeIds.forEach((nodeId, nodeIdxInLayer) => {
        const x = START_X + layerIdx * X_GAP;
        const y = START_Y + nodeIdxInLayer * Y_GAP;
        positions[nodeId] = { x, y };
      });
    });

    this.ctx.onBeforeGraphMutation?.('auto_layout');
    this.ctx.setNodes((prev) =>
      prev.map((n) => {
        const p = positions[n.id];
        return p ? { ...n, position: p } : n;
      })
    );

    return {
      success: true,
      strategy,
      layersCount: layers.length,
      nodePositions: positions,
    };
  }

  private toolValidateGraph(): ValidationReport {
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();
    const activeProject = this.ctx.getActiveProject();

    const nodeSpecs: NodeSpecForValidation[] = nodes.map((n) => {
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

    return validateGraph(nodeSpecs, edges, {
      activeProject: activeProject || { projectId: 'preview-project' },
      modelResolver: registryModelResolver,
    });
  }

  private renderPreflight(mode: 'continue' | 'restart'): { success: false; error: string; message: string; nodeIds?: string[] } | undefined {
    const projectId = this.getActiveProjectId();
    if (!projectId || projectId !== this.initialProjectId)
      return { success: false, error: 'PROJECT_REQUIRED_OR_CHANGED', message: 'Project changed; reopen the director for the active project.' };
    const nodes = this.ctx.getNodes();
    if (this.renderDispatchInFlight || this.ctx.getRunStatus?.() === 'running' || nodes.some(n => n.data.status === 'running' || n.data.status === 'queued'))
      return { success: false, error: 'RUN_ALREADY_ACTIVE', message: 'A runtime execution is already running or queued; inspect it first.' };
    if (mode === 'continue') {
      const safety = evaluateContinueSafety(projectId, nodes, this.ctx.getEdges());
      if (!safety.allowed) return {
        success: false, error: safety.reason || 'CONTINUE_PLAN_BLOCKED',
        nodeIds: [...new Set([...safety.successfulPaidAtRisk, ...safety.runtime.blocked])],
        message: 'Continue blocked: successful media or graph evidence cannot be reused safely. Inspect get_production_state; reconcile receipts or explicitly request restart with separate approval.'
      };
    }
    return undefined;
  }

  private async toolRequestRenderApproval(args: {
    title: string;
    summary: string;
    scenes: SceneSummary[];
    estimatedCredits?: string;
    mode?: 'continue' | 'restart';
  }): Promise<any> {
    this.approvedRender = null;
    const mode = args.mode === 'restart' ? 'restart' : 'continue';
    const safety = this.renderPreflight(mode);
    if (safety) return { ...safety, approvalCompleted: false, approved: false };
    const graphAtRequest = this.planEvidenceIdentity();
    const nodes = this.ctx.getNodes();
    const edges = this.ctx.getEdges();
    const validation = this.toolValidateGraph();

    const genNodes = nodes.filter((n) =>
      ['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extendVideo', 'videoUpscale', 'imageUpscale'].includes(n.data.kind),
    );
    const enrichedScenes: SceneSummary[] = (args.scenes || []).map((scene, idx) => {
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
      title: args.title,
      summary: args.summary + (mode === 'restart'
        ? ' | Chạy lại từ đầu: các bước đã hoàn thành có thể được tạo lại và tiêu thêm credit.'
        : ' | Chạy tiếp: ưu tiên tái sử dụng kết quả đã hoàn thành.'),
      scenes: enrichedScenes,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      estimatedCredits: args.estimatedCredits?.trim() || 'Chưa xác định',
      graphSnapshot: { nodes, edges },
    };

    const isApproved = await this.ctx.onRequestApproval(approvalRequest);
    const graphUnchanged = graphAtRequest === this.planEvidenceIdentity() && !this.renderPreflight(mode);
    if (isApproved && graphUnchanged) this.approvedRender = { graph: graphAtRequest, mode };
    return {
      approvalCompleted: true,
      approved: isApproved && graphUnchanged,
      mode,
      message: !graphUnchanged
        ? 'Canvas hoặc project đã thay đổi trong lúc duyệt; phải kiểm tra và duyệt lại.'
        : isApproved
          ? 'Phê duyệt một lần được ghi nhận cho đúng workflow và chế độ chạy.'
          : 'Người dùng đã từ chối render.',
    };
  }

  private async toolTriggerRender(args?: { mode?: 'continue' | 'restart' }): Promise<any> {
    const mode = args?.mode === 'restart' ? 'restart' : 'continue';
    const identity = this.planEvidenceIdentity();
    if (this.renderDispatchInFlight) {
      return { success: false, message: 'Đã có yêu cầu render đang được gửi.' };
    }
    if (!this.approvedRender || this.approvedRender.graph !== identity || this.approvedRender.mode !== mode) {
      return {
        success: false, requiresApproval: true,
        message: 'Render cần được phê duyệt riêng cho đúng project, workflow và chế độ chạy.'
      };
    }
    // Consume BEFORE dispatch so retries or repeated tool calls cannot reuse approval.
    this.approvedRender = null;
    const safety = this.renderPreflight(mode);
    if (safety) return safety;
    const report = this.toolValidateGraph();
    if (!report.valid) {
      return {
        success: false, message: 'Không thể render: workflow chưa hợp lệ.',
        errors: report.errors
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

  private toolGetRunStatus(): any {
    const status = this.ctx.getRunStatus?.() || 'idle';
    const feedback = this.ctx.getRunFeedback?.() || '';
    const nodes = this.ctx.getNodes();
    const stats = {
      total: nodes.length,
      idle: nodes.filter((n) => !n.data.status || n.data.status === 'idle').length,
      running: nodes.filter((n) => n.data.status === 'running').length,
      success: nodes.filter((n) => n.data.status === 'success').length,
      error: nodes.filter((n) => n.data.status === 'failed').length,
    };
    return {
      status,
      feedback,
      stats,
    };
  }

  private toolCancelRender(): any {
    if (this.ctx.onCancelRun) {
      this.ctx.onCancelRun();
      return { success: true, message: 'Đã gửi lệnh hủy tiến trình render tới Google Flow.' };
    }
    return { success: false, message: 'Bộ hủy render chưa được kết nối.' };
  }
}
