// WorkflowRuntime (FG-0605) — runs a compiled workflow against real executors:
// validate → plan → execute ready nodes (bounded concurrency, FG-1001) → emit node
// events → error/retry/cancel handling. The runtime never simulates: unsupported
// kinds block before any provider call; every success comes from an executor result.
import type { NodeExecutor, RuntimeInputValue, RuntimeOutputs } from '../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../adapters/google-flow/GoogleFlowAdapter';
import { asText, type RuntimeValue } from './RuntimeValue';
import { ExecutionContext, raceWithSignal, type ActiveProject, type CachedNodeResult, type RuntimeCache } from './ExecutionContext';
import { CacheStore, fingerprintNode, isCacheableNodeKind } from './CacheStore';
import { planGraph, readyNodes, downstreamOf, sortConcatVideoEdges, type CompiledGraph, type PlanEdge } from './GraphPlanner';
import { selectReadyStage, executionStage, resolveEffectiveConcurrencyForStage, isProviderIndependent, VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT } from './executionPolicy';
import { validateGraph, type NodeSpecForValidation, type RuntimePlanEdge, type ValidationIssue, type ValidationReport } from './GraphValidator';
import { registryModelResolver } from './registryModelResolver';
import { retryGraphChanged, workflowRetrySnapshot } from './workflowSnapshot';
import { RuntimeError, toRuntimeError } from './RuntimeError';
import { attachTrustedProjectToNodeResult } from './mediaProvenance';
import { buildExecutors, supportedKinds } from './executors';
import { PollManager } from './PollManager';
import type { AccountStatus, FlowStatus } from '../shared/bridge';
import type { GateDecisionStatus, QualityGateReceipt } from '../agent/evaluation/GateVerdictTypes';

export type RuntimeNodeState = 'idle' | 'queued' | 'running' | 'success' | 'failed' | 'skipped';
export type RuntimeRunState = 'idle' | 'validating' | 'running' | 'paused' | 'success' | 'failed' | 'cancelled';

export interface RuntimeGateHookDecision {
  verdict: GateDecisionStatus;
  code?: string;
  message?: string;
  receipt?: QualityGateReceipt;
  /**
   * When true on a Stage-2 shot feeding a `videoLastFrame` node, defers End State
   * evaluation until `videoLastFrame` finishes extracting the actual ending JPEG.
   */
  deferToVideoLastFrame?: boolean;
}

export type RuntimeGateHookResult =
  | QualityGateReceipt
  | RuntimeGateHookDecision
  | void
  | undefined;

export interface StartFrameGateHookContext {
  runId: string;
  projectId: string;
  nodeId: string;
  node: NodeSpecForValidation;
  outputs: RuntimeOutputs;
  result?: RuntimeNodeEvent['result'];
  cacheHit: boolean;
  resolvedPrompt: string;
  dependentVideoNodeIds: string[];
  downstreamStage2PlusNodeIds: string[];
  nodes: readonly NodeSpecForValidation[];
  edges: readonly PlanEdge[];
  signal: AbortSignal;
}

export interface EndStateGateHookContext {
  runId: string;
  projectId: string;
  nodeId: string;
  node: NodeSpecForValidation;
  sourceShotNode?: NodeSpecForValidation;
  trigger: 'videoLastFrame' | 'shot';
  bridgeVideoLastFrameNodeIds: string[];
  outputs: RuntimeOutputs;
  result?: RuntimeNodeEvent['result'];
  cacheHit: boolean;
  resolvedPrompt: string;
  dependentShotNodeIds: string[];
  downstreamBlockedCandidateIds: string[];
  nodes: readonly NodeSpecForValidation[];
  edges: readonly PlanEdge[];
  signal: AbortSignal;
}

export interface RuntimeRunOptions {
  workflowId: string;
  activeProject: ActiveProject;
  account: AccountStatus;
  flow: FlowStatus;
  cache?: RuntimeCache;
  /** Force re-execution of cached nodes (user chose "run anyway" — FG-0904). */
  bypassCache?: boolean;
  bypassCacheNodeIds?: ReadonlySet<string>;
  /** Max generations executing concurrently (FG-1001). */
  concurrency?: number;
  /** Optional Anchor checkpoint: pause cleanly after Stage 1 image generation completes. */
  pauseAfterImageStage?: boolean;
  /** Keyframe gate mode: ALWAYS stop cleanly before entering Stage >= 2 (0 video credits). */
  stopAfterImageStage?: boolean;
  /** Initial completed node results from canvas (preserves already generated outputs across runs). */
  initialOutputs?: Map<string, RuntimeOutputs>;
  /** Initial completed node IDs from canvas. */
  initialCompleted?: Set<string>;
  /** Explicit transport route override (e.g. 'FLOW_UI' to bypass batch RPC). */
  transportPreference?: 'BATCH_RPC' | 'FLOW_UI';
  /** Quality mode: 'DRAFT' (fast preview, 720p, 4s) or 'MASTER' (high-fidelity). */
  qualityMode?: 'DRAFT' | 'MASTER';
  /** Section 11 — Start Frame QC Gate hook evaluated after Stage-1 keyframes feeding Stage-2 videos. */
  onAfterStartFrameNode?: (ctx: StartFrameGateHookContext) => Promise<RuntimeGateHookResult> | RuntimeGateHookResult;
  /** Section 16 — End State Gate hook evaluated after videoLastFrame or Stage-2 shots feeding downstream shots. */
  onAfterEndStateNode?: (ctx: EndStateGateHookContext) => Promise<RuntimeGateHookResult> | RuntimeGateHookResult;
}

export interface RuntimeNodeEvent {
  type: 'node';
  runId: string;
  nodeId: string;
  state: RuntimeNodeState;
  error?: { code: string; message: string; retryable: boolean; diagnosticId?: string; reason?: string };
  result?: { type: 'image' | 'video'; mediaId: string; previewUrl: string; mimeType?: string; fileName?: string; projectId?: string; watermarkStatus?: 'cleaned' | 'unchanged'; watermarkReason?: string };
  creditsUsed?: number;
  /** True when the node result was replayed from the project cache (no provider call). */
  cacheHit?: boolean;
  outputs?: RuntimeOutputs;
  /** True when this downstream node was skipped/blocked by a Start Frame or End State Quality Gate. */
  gateBlocked?: boolean;
  gateReceipt?: QualityGateReceipt;
}

export interface RuntimeRunEvent {
  type: 'run';
  runId: string;
  state: RuntimeRunState;
  pausedStage?: number;
  gateBlocked?: boolean;
  gateCode?: string;
  blockedNodeIds?: string[];
  issues?: ValidationIssue[];
}

export type RuntimeEvent = RuntimeNodeEvent | RuntimeRunEvent;

export interface RuntimeEmit {
  (event: RuntimeEvent): void;
}

const DEFAULT_CONCURRENCY = 1;
const START_FRAME_GATE_SOURCE_KINDS = new Set(['t2i', 'imageSelect', 'imageUpscale', 'storyboardSplit']);
const STAGE_2_SHOT_KINDS = new Set(['t2v', 'i2v', 'interpolation', 'extend', 'reference']);
const START_FRAME_VIDEO_TARGET_HANDLES = new Set(['image', 'startImage', 'endImage', 'references']);
const LOCAL_VIDEO_PASS_THROUGH_KINDS = new Set(['videoWatermarkRemove', 'videoUpscale']);
/**
 * FG-1001 — Verified Google Flow concurrency cap.
 * Live provider evidence (2026-09-06): Google Flow operates over a single active
 * browser UI tab and debugger target (`chrome.debugger.attach`). Attempting concurrent
 * generation causes UI/debugger surface contention (`UI_NOT_READY` on the overlapping
 * branch). Therefore, the verified effective production limit is strictly 1.
 */
export { VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT } from './executionPolicy';

export function resolveEffectiveConcurrency(requested?: number): number {
  if (requested === undefined || requested === null || !Number.isFinite(requested) || requested < 1) {
    return DEFAULT_CONCURRENCY;
  }
  return Math.min(Math.floor(requested), VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT);
}

function allowsRetry(executor: NodeExecutor, error: RuntimeError): boolean {
  // No acceptance evidence is available here. Even older executor policies
  // permitting TIMEOUT must not cause an ambiguous provider resubmission.
  if (!isProviderIndependent(executor.kind) && error.code === 'TIMEOUT') return false;
  return error.retryable && (executor.retryable?.(error) ?? true);
}

function fingerprintRuntimeValue(value: RuntimeValue): unknown {
  if (value.type === 'image' || value.type === 'video' || value.type === 'media') {
    const media = value.value as { mediaId?: string; projectId?: string; type?: string } | null;
    return {
      type: value.type,
      mediaId: media?.mediaId ?? null,
      projectId: media?.projectId ?? null,
      mediaType: media?.type ?? null,
    };
  }
  return { type: value.type, value: value.value };
}

function fingerprintResolvedInputs(inputs: Record<string, RuntimeInputValue>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(inputs)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([handle, value]) => [
        handle,
        Array.isArray(value) ? value.map(fingerprintRuntimeValue) : fingerprintRuntimeValue(value),
      ]),
  );
}

function sortByPlanOrder(ids: Iterable<string>, planOrder: readonly string[]): string[] {
  const indexById = new Map(planOrder.map((id, idx) => [id, idx]));
  return [...new Set(ids)].sort((a, b) => (indexById.get(a) ?? 999_999) - (indexById.get(b) ?? 999_999));
}

function normalizeGateHookResult(
  raw: RuntimeGateHookResult,
  defaultBlockedCode: string,
  defaultReviewCode: string,
): {
  verdict: GateDecisionStatus;
  code?: string;
  message?: string;
  receipt?: QualityGateReceipt;
  deferToVideoLastFrame?: boolean;
} {
  if (!raw || typeof raw !== 'object') {
    return { verdict: 'PASS' };
  }
  if ('deferToVideoLastFrame' in raw && raw.deferToVideoLastFrame === true) {
    return { verdict: 'PASS', deferToVideoLastFrame: true };
  }
  const isReceipt = 'gateType' in raw && 'tiers' in raw && 'checkedItems' in raw;
  const receipt = isReceipt
    ? (raw as QualityGateReceipt)
    : (raw as RuntimeGateHookDecision).receipt;
  const verdict: GateDecisionStatus =
    raw.verdict === 'BLOCKED' || raw.verdict === 'REVIEW_REQUIRED' ? raw.verdict : 'PASS';
  const rawCode = typeof raw.code === 'string' && raw.code.trim() ? raw.code.trim() : receipt?.code;
  const code =
    verdict === 'BLOCKED'
      ? (rawCode || defaultBlockedCode)
      : verdict === 'REVIEW_REQUIRED'
        ? (rawCode || defaultReviewCode)
        : rawCode;
  const message =
    (!isReceipt && typeof (raw as RuntimeGateHookDecision).message === 'string'
      ? (raw as RuntimeGateHookDecision).message
      : undefined)
    || receipt?.evidenceSummary;
  return { verdict, code, message, receipt };
}

function resolveStartFrameGateTargets(
  nodeId: string,
  byId: ReadonlyMap<string, NodeSpecForValidation>,
  planEdges: PlanEdge[],
  planOrder: readonly string[],
): { dependentVideoNodeIds: string[]; downstreamStage2PlusNodeIds: string[] } | undefined {
  const sourceNode = byId.get(nodeId);
  if (!sourceNode || !START_FRAME_GATE_SOURCE_KINDS.has(sourceNode.kind)) {
    return undefined;
  }
  const dependentVideos = new Set<string>();
  const intermediateStage1 = new Set<string>();
  const visited = new Set<string>([nodeId]);
  const queue = [nodeId];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const edge of planEdges) {
      if (edge.source !== currentId) continue;
      const targetNode = byId.get(edge.target);
      if (!targetNode) continue;
      if (
        STAGE_2_SHOT_KINDS.has(targetNode.kind)
        && (!edge.targetHandle || START_FRAME_VIDEO_TARGET_HANDLES.has(edge.targetHandle))
      ) {
        dependentVideos.add(targetNode.id);
      } else if (
        executionStage(targetNode.kind) === 1
        && !START_FRAME_GATE_SOURCE_KINDS.has(targetNode.kind)
        && !visited.has(targetNode.id)
      ) {
        visited.add(targetNode.id);
        intermediateStage1.add(targetNode.id);
        queue.push(targetNode.id);
      }
    }
  }

  if (dependentVideos.size === 0) return undefined;

  const blocked = new Set<string>(dependentVideos);
  for (const passId of intermediateStage1) {
    const reachesDependent = downstreamOf(passId, planEdges).some((d) => dependentVideos.has(d));
    if (reachesDependent) blocked.add(passId);
  }
  for (const vidId of dependentVideos) {
    for (const d of downstreamOf(vidId, planEdges)) {
      blocked.add(d);
    }
  }
  // If a blocked keyframe also branches through another Stage-1 image step into a Stage-2 video,
  // block those Stage-2+ descendants as well so zero downstream video credits are spent.
  for (const d of downstreamOf(nodeId, planEdges)) {
    const dNode = byId.get(d);
    if (!dNode) continue;
    if (STAGE_2_SHOT_KINDS.has(dNode.kind)) {
      blocked.add(d);
      for (const sub of downstreamOf(d, planEdges)) blocked.add(sub);
    }
  }

  return {
    dependentVideoNodeIds: sortByPlanOrder(dependentVideos, planOrder),
    downstreamStage2PlusNodeIds: sortByPlanOrder(blocked, planOrder),
  };
}

function findUpstreamShotNode(
  nodeId: string,
  byId: ReadonlyMap<string, NodeSpecForValidation>,
  planEdges: PlanEdge[],
): NodeSpecForValidation | undefined {
  const visited = new Set<string>([nodeId]);
  let currentId = nodeId;
  for (let depth = 0; depth < 6; depth += 1) {
    const incoming = planEdges.filter(
      (edge) => edge.target === currentId && (!edge.targetHandle || edge.targetHandle === 'video' || edge.targetHandle === 'media'),
    );
    if (incoming.length === 0) return undefined;
    const upstream = byId.get(incoming[0].source);
    if (!upstream || visited.has(upstream.id)) return undefined;
    if (STAGE_2_SHOT_KINDS.has(upstream.kind)) return upstream;
    if (!LOCAL_VIDEO_PASS_THROUGH_KINDS.has(upstream.kind)) return undefined;
    visited.add(upstream.id);
    currentId = upstream.id;
  }
  return undefined;
}

function resolveEndStateGateTargets(
  nodeId: string,
  byId: ReadonlyMap<string, NodeSpecForValidation>,
  planEdges: PlanEdge[],
  planOrder: readonly string[],
  endStateClearedShots: ReadonlySet<string>,
): {
  trigger: 'videoLastFrame' | 'shot';
  sourceShotNode?: NodeSpecForValidation;
  bridgeVideoLastFrameNodeIds: string[];
  dependentShotNodeIds: string[];
  downstreamBlockedCandidateIds: string[];
} | undefined {
  const node = byId.get(nodeId);
  if (!node) return undefined;

  if (node.kind === 'videoLastFrame') {
    const sourceShotNode = findUpstreamShotNode(nodeId, byId, planEdges);
    if (sourceShotNode && endStateClearedShots.has(sourceShotNode.id)) {
      return undefined;
    }
    const dependentShots = new Set<string>();
    const intermediates = new Set<string>();
    const visited = new Set<string>([nodeId]);
    const queue = [nodeId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const edge of planEdges) {
        if (edge.source !== current) continue;
        const target = byId.get(edge.target);
        if (!target) continue;
        if (
          STAGE_2_SHOT_KINDS.has(target.kind)
          && (!edge.targetHandle || START_FRAME_VIDEO_TARGET_HANDLES.has(edge.targetHandle))
        ) {
          dependentShots.add(target.id);
        } else if (executionStage(target.kind) === 1 && !visited.has(target.id)) {
          visited.add(target.id);
          intermediates.add(target.id);
          queue.push(target.id);
        }
      }
    }
    if (dependentShots.size === 0) return undefined;
    const blocked = new Set<string>(dependentShots);
    for (const interId of intermediates) {
      if (downstreamOf(interId, planEdges).some((d) => dependentShots.has(d))) {
        blocked.add(interId);
      }
    }
    for (const shotId of dependentShots) {
      for (const d of downstreamOf(shotId, planEdges)) blocked.add(d);
    }
    return {
      trigger: 'videoLastFrame',
      sourceShotNode,
      bridgeVideoLastFrameNodeIds: [nodeId],
      dependentShotNodeIds: sortByPlanOrder(dependentShots, planOrder),
      downstreamBlockedCandidateIds: sortByPlanOrder(blocked, planOrder),
    };
  }

  if (STAGE_2_SHOT_KINDS.has(node.kind)) {
    const directShots = new Set<string>();
    const bridgedShots = new Set<string>();
    const bridgeVlfs = new Set<string>();
    const intermediates = new Set<string>();
    const visited = new Set<string>([nodeId]);
    const queue = [nodeId];

    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const edge of planEdges) {
        if (edge.source !== current) continue;
        const target = byId.get(edge.target);
        if (!target) continue;
        if (STAGE_2_SHOT_KINDS.has(target.kind)) {
          directShots.add(target.id);
        } else if (target.kind === 'videoLastFrame') {
          // Check if this videoLastFrame feeds any downstream STAGE_2_SHOT_KINDS
          const vlfTargets = resolveEndStateGateTargets(target.id, byId, planEdges, planOrder, new Set());
          if (vlfTargets && vlfTargets.dependentShotNodeIds.length > 0) {
            bridgeVlfs.add(target.id);
            for (const depShotId of vlfTargets.dependentShotNodeIds) bridgedShots.add(depShotId);
            for (const blkId of vlfTargets.downstreamBlockedCandidateIds) intermediates.add(blkId);
          }
        } else if (LOCAL_VIDEO_PASS_THROUGH_KINDS.has(target.kind) && !visited.has(target.id)) {
          visited.add(target.id);
          intermediates.add(target.id);
          queue.push(target.id);
        }
      }
    }

    const allDependentShots = new Set<string>([...directShots, ...bridgedShots]);
    if (allDependentShots.size === 0) return undefined;

    const blocked = new Set<string>([...bridgeVlfs, ...allDependentShots]);
    for (const interId of intermediates) {
      if (
        allDependentShots.has(interId)
        || bridgeVlfs.has(interId)
        || downstreamOf(interId, planEdges).some((d) => allDependentShots.has(d) || bridgeVlfs.has(d))
        || [...allDependentShots].some((shotId) => downstreamOf(shotId, planEdges).includes(interId))
      ) {
        blocked.add(interId);
      }
    }
    for (const vlfId of bridgeVlfs) {
      for (const d of downstreamOf(vlfId, planEdges)) blocked.add(d);
    }
    for (const shotId of allDependentShots) {
      for (const d of downstreamOf(shotId, planEdges)) blocked.add(d);
    }
    return {
      trigger: 'shot',
      sourceShotNode: node,
      bridgeVideoLastFrameNodeIds: sortByPlanOrder(bridgeVlfs, planOrder),
      dependentShotNodeIds: sortByPlanOrder(allDependentShots, planOrder),
      downstreamBlockedCandidateIds: sortByPlanOrder(blocked, planOrder),
    };
  }

  return undefined;
}

interface RunSession {
  runId: string;
  context: ExecutionContext;
  completed: Set<string>;
  failed: Set<string>;
  gateBlocked: Set<string>;
  reviewPaused: Set<string>;
  endStateClearedShots: Set<string>;
  startFrameReviewPauseCode?: string;
  endStateReviewPauseCode?: string;
  firstGateBlockCode?: string;
  hardVelocityStop?: boolean;
  outputs: Map<string, RuntimeOutputs>;
  planEdges: PlanEdge[];
  plan: CompiledGraph;
  abort: AbortController;
  retrySnapshot: string;
}

export class WorkflowRuntime {
  private readonly adapter: GoogleFlowAdapter;
  private readonly executors: ReadonlyMap<string, NodeExecutor>;
  private readonly poller: PollManager;
  private readonly projectCaches = new Map<string, CacheStore>();
  private activeRun: RunSession | null = null;

  constructor(adapter: GoogleFlowAdapter, executorOverrides?: ReadonlyMap<string, NodeExecutor>) {
    this.adapter = adapter;
    this.poller = new PollManager();
    const base = buildExecutors(adapter, this.poller);
    if (executorOverrides && executorOverrides.size > 0) {
      const merged = new Map(base);
      for (const [kind, exec] of executorOverrides.entries()) merged.set(kind, exec);
      this.executors = merged;
    } else {
      this.executors = base;
    }
  }

  private cacheForProject(projectId: string): CacheStore {
    let cache = this.projectCaches.get(projectId);
    if (!cache) {
      if (this.projectCaches.size >= 10) {
        const oldest = this.projectCaches.keys().next().value;
        if (oldest !== undefined) {
          this.projectCaches.get(oldest)?.clear();
          this.projectCaches.delete(oldest);
        }
      }
      cache = new CacheStore(projectId);
      this.projectCaches.set(projectId, cache);
    }
    return cache;
  }

  /** Clear cached results for a project (FG-0206 switch & reset / FG-0902 invalidation). */
  clearProjectCache(projectId: string): void {
    this.projectCaches.get(projectId)?.clear();
    this.projectCaches.delete(projectId);
  }

  validate(nodes: NodeSpecForValidation[], edges: RuntimePlanEdge[], activeProject: ActiveProject | null): ValidationReport {
    return validateGraph(nodes, edges, {
      activeProject,
      supportedKinds: supportedKinds,
      modelResolver: registryModelResolver,
    });
  }

  async run(nodes: NodeSpecForValidation[], edges: RuntimePlanEdge[], options: RuntimeRunOptions, emit: RuntimeEmit): Promise<void> {
    const session = await this.prepareRun(nodes, edges, options, emit);
    await this.executeSession(session, nodes, options, emit, true);
  }

  /** FG-0805 — retry every retryable failed node; upstream successes are preserved. */
  async retryFailed(nodes: NodeSpecForValidation[], edges: RuntimePlanEdge[], options: RuntimeRunOptions, emit: RuntimeEmit): Promise<void> {
    const session = this.activeRun;
    if (!session) throw new RuntimeError('PROVIDER_ERROR', 'No run session to retry.');
    this.assertRetryGraphUnchanged(session, nodes, edges, options);
    const retryable = [...session.failed].filter((nodeId) => this.canRetry(session, nodeId, nodes));
    if (!retryable.length) throw new RuntimeError('INVALID_INPUT', 'No retryable failures to retry.');
    for (const nodeId of retryable) {
      session.failed.delete(nodeId);
      // Nodes skipped because of this failure must be reopened as well, otherwise
      // the retried node can succeed while its downstream remains permanently skipped.
      for (const downstream of downstreamOf(nodeId, session.planEdges)) {
        if (!session.context.failureFor(downstream)) session.failed.delete(downstream);
      }
    }
    await this.executeSession(session, nodes, options, emit, false);
  }

  /** FG-0804 — retry one selected node and resume downstream (never reruns upstream). */
  async retryNode(nodeId: string, nodes: NodeSpecForValidation[], edges: RuntimePlanEdge[], options: RuntimeRunOptions, emit: RuntimeEmit): Promise<void> {
    const session = this.activeRun;
    if (!session) throw new RuntimeError('PROVIDER_ERROR', 'No run session to retry.');
    this.assertRetryGraphUnchanged(session, nodes, edges, options);
    if (!this.canRetry(session, nodeId, nodes)) throw new RuntimeError('INVALID_INPUT', `Node ${nodeId} has no retryable failure.`, { nodeId });
    session.failed.delete(nodeId);
    for (const downstream of downstreamOf(nodeId, session.planEdges)) {
      if (!session.context.failureFor(downstream)) session.failed.delete(downstream);
    }
    await this.executeSession(session, nodes, options, emit, false);
  }

  /** FG-0806 — abort the active run and best-effort provider cancel of in-flight jobs. */
  async cancel(): Promise<void> {
    const session = this.activeRun;
    if (!session) return;
    session.abort.abort();
    // Cancel only provider media jobs whose real mediaId is known. A graph nodeId is
    // not a provider mediaId, so sending failed node ids here was a no-op at best.
    for (const mediaId of session.context.activeMediaIds) {
      void this.adapter.cancel({ projectId: session.context.activeProject.projectId, mediaId }).catch(() => undefined);
    }
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private canRetry(session: RunSession, nodeId: string, nodes: NodeSpecForValidation[]): boolean {
    if (session.context.aborted || !session.failed.has(nodeId) || session.completed.has(nodeId)) return false;
    const failure = session.context.failureFor(nodeId);
    const node = nodes.find((candidate) => candidate.id === nodeId);
    const executor = node && this.executors.get(node.kind);
    return !!failure && !!executor && allowsRetry(executor, failure);
  }

  private assertRetryGraphUnchanged(
    session: RunSession,
    nodes: NodeSpecForValidation[],
    edges: RuntimePlanEdge[],
    options: RuntimeRunOptions,
  ): void {
    session.context.throwIfAborted();
    if (session.context.activeProject.projectId !== options.activeProject.projectId) {
      throw new RuntimeError('PROJECT_ISOLATION', 'Cannot retry in a different project.');
    }
    const report = this.validate(nodes, edges, options.activeProject);
    if (!report.valid) {
      throw new RuntimeError('INVALID_INPUT', 'Workflow validation failed — see the pre-run report.');
    }
    if (retryGraphChanged(session.retrySnapshot, nodes, edges)) {
      throw new RuntimeError(
        'INVALID_INPUT',
        'Workflow graph or config changed since this run failed. Run the workflow fresh instead of retrying.',
      );
    }
  }

  private async prepareRun(nodes: NodeSpecForValidation[], edges: RuntimePlanEdge[], options: RuntimeRunOptions, emit: RuntimeEmit): Promise<RunSession> {
    this.activeRun?.abort.abort();
    const runId = crypto.randomUUID();
    const cache = options.cache ?? this.cacheForProject(options.activeProject.projectId);
    const abort = new AbortController();
    const context = new ExecutionContext({
      runId,
      workflowId: options.workflowId,
      activeProject: options.activeProject,
      account: options.account,
      flow: options.flow,
      abortSignal: abort.signal,
      cache,
      transportPreference: options.transportPreference,
      qualityMode: options.qualityMode,
    });
    const rawPlanEdges: PlanEdge[] = edges.map((edge) => ({ ...edge, sourceHandle: edge.sourceHandle ?? undefined, targetHandle: edge.targetHandle ?? undefined }));
    const nodeMetaById = new Map(nodes.map((node) => [node.id, node]));
    const planEdges = sortConcatVideoEdges(rawPlanEdges, nodeMetaById);
    const plan = planGraph(
      nodes.map((node) => ({ id: node.id, kind: node.kind, title: node.title, position: node.position })),
      planEdges,
    );

    emit({ type: 'run', runId, state: 'validating' });
    const report = this.validate(nodes, edges, options.activeProject);
    if (!report.valid) {
      emit({ type: 'run', runId, state: 'failed', issues: report.errors });
      throw new RuntimeError('INVALID_INPUT', 'Workflow validation failed — see the pre-run report.');
    }
    emit({ type: 'run', runId, state: 'running' });

    const session: RunSession = {
      runId,
      context,
      completed: new Set(options.initialCompleted ? [...options.initialCompleted] : []),
      failed: new Set(),
      gateBlocked: new Set(),
      reviewPaused: new Set(),
      endStateClearedShots: new Set(),
      outputs: new Map(options.initialOutputs ? [...options.initialOutputs.entries()] : []),
      planEdges,
      plan,
      abort,
      retrySnapshot: workflowRetrySnapshot(nodes, edges),
    };
    this.activeRun = session;
    return session;
  }

  private async executeSession(session: RunSession, nodes: NodeSpecForValidation[], options: RuntimeRunOptions, emit: RuntimeEmit, emitQueued: boolean): Promise<void> {
    const { runId, context, completed, failed, planEdges } = session;

    const byId = new Map(nodes.map((node) => [node.id, node]));
    let newlyExecutedImageStage = false;
    let stoppedAtStageGate = false;
    const queuedEmitted = new Set<string>();

    try {
      for (const nodeId of session.plan.disconnected) {
        if (!completed.has(nodeId) && !failed.has(nodeId)) {
          completed.add(nodeId);
          emit({ type: 'node', runId, nodeId, state: 'skipped' });
        }
      }
      for (;;) {
        // On abort the batch workers drain quickly; break instead of throwing so
        // the cancelled run event is still emitted before the promise rejects.
        if (context.aborted) break;
        if (session.hardVelocityStop) {
          for (const node of nodes) {
            if (!completed.has(node.id) && !failed.has(node.id) && !session.gateBlocked.has(node.id)) {
              failed.add(node.id);
              emit({ type: 'node', runId, nodeId: node.id, state: 'skipped' });
            }
          }
          break;
        }

        const excludedFromReady = (session.gateBlocked.size > 0 || session.reviewPaused.size > 0)
          ? new Set([...failed, ...session.gateBlocked, ...session.reviewPaused])
          : failed;
        const ready = readyNodes(session.plan.order, planEdges, completed, excludedFromReady);
        if (!ready.length) break;
        const staged = selectReadyStage(ready, byId);
        if (!staged.length) break;

        const firstNode = byId.get(staged[0]);
        const stage = firstNode ? executionStage(firstNode.kind) : 99;
        if (
          stage >= 2
          && (
            options.stopAfterImageStage === true
            || (options.pauseAfterImageStage === true && newlyExecutedImageStage)
            || Boolean(session.startFrameReviewPauseCode)
          )
        ) {
          if (failed.size === 0) {
            emit({
              type: 'run',
              runId,
              state: 'paused',
              pausedStage: 1,
              ...(session.startFrameReviewPauseCode ? { gateCode: session.startFrameReviewPauseCode } : {}),
              ...(session.gateBlocked.size > 0
                ? { gateBlocked: true, blockedNodeIds: [...session.gateBlocked] }
                : {}),
            });
            return;
          }
          stoppedAtStageGate = true;
          break;
        }
        if (emitQueued) {
          for (const id of staged) {
            if (!queuedEmitted.has(id)) {
              queuedEmitted.add(id);
              emit({ type: 'node', runId, nodeId: id, state: 'queued' });
            }
          }
        }

        const stageConcurrency = Math.min(
          resolveEffectiveConcurrencyForStage(stage, options.concurrency),
          resolveEffectiveConcurrency(options.concurrency),
        );
        // Strictly sequential execution: dispatch exactly one ready node per tick so the
        // current node finishes completely (including post-node gates) before the next starts.
        const batch = staged.slice(0, 1);

        await this.executeBatch(session, byId, batch, options, emit, stageConcurrency, this.executors);
        if (stage === 1 && batch.some((id) => {
          const kind = byId.get(id)?.kind;
          return (completed.has(id) || failed.has(id)) && kind !== 'imageWatermarkRemove';
        })) {
          newlyExecutedImageStage = true;
        }

        // A failed node blocks only its downstream — independent branches keep running.
        for (const nodeId of [...failed]) {
          for (const downstream of downstreamOf(nodeId, planEdges)) {
            if (!completed.has(downstream) && !failed.has(downstream) && !session.gateBlocked.has(downstream)) {
              failed.add(downstream);
              emit({ type: 'node', runId, nodeId: downstream, state: 'skipped' });
            }
          }
        }
      }

      if (!context.aborted && failed.size === 0 && (session.startFrameReviewPauseCode || session.endStateReviewPauseCode || options.stopAfterImageStage === true)) {
        const pausedStage = session.startFrameReviewPauseCode || options.stopAfterImageStage === true ? 1 : 2;
        const gateCode = session.startFrameReviewPauseCode ?? session.endStateReviewPauseCode;
        emit({
          type: 'run',
          runId,
          state: 'paused',
          pausedStage,
          ...(gateCode ? { gateCode } : {}),
          ...(session.gateBlocked.size > 0
            ? { gateBlocked: true, blockedNodeIds: [...session.gateBlocked] }
            : {}),
        });
        return;
      }

      const allDone = nodes.every(
        (node) => completed.has(node.id) || failed.has(node.id) || session.gateBlocked.has(node.id),
      );
      const hasFailureOrGateBlock = failed.size > 0 || session.gateBlocked.size > 0;
      const runState: RuntimeRunState = context.aborted
        ? 'cancelled'
        : !hasFailureOrGateBlock ? 'success' : (allDone || stoppedAtStageGate) ? 'failed' : 'cancelled';
      emit({
        type: 'run',
        runId,
        state: runState,
        ...(session.gateBlocked.size > 0
          ? {
            gateBlocked: true,
            ...(session.firstGateBlockCode ? { gateCode: session.firstGateBlockCode } : {}),
            blockedNodeIds: [...session.gateBlocked],
          }
          : {}),
      });
      if (runState === 'cancelled') throw new RuntimeError('CANCELLED', 'Run was cancelled.');
      if (runState === 'failed') {
        const first = [...failed].find((id) => context.failureFor(id));
        if (first) throw context.failureFor(first) as RuntimeError;
      }
    } catch (error) {
      if (error instanceof RuntimeError) throw error;
      throw toRuntimeError(error);
    } finally {
      if (context.aborted && this.activeRun === session) this.activeRun = null;
    }
  }

  private async evaluatePostNodeGates(
    session: RunSession,
    byId: Map<string, NodeSpecForValidation>,
    node: NodeSpecForValidation,
    nodeOutputs: RuntimeOutputs,
    trustedResult: RuntimeNodeEvent['result'],
    cacheHit: boolean,
    resolvedPrompt: string,
    options: RuntimeRunOptions,
    emit: RuntimeEmit,
  ): Promise<void> {
    if (session.context.aborted) return;
    const { runId, completed, failed, planEdges, abort } = session;
    const allNodes = [...byId.values()];

    if (options.onAfterStartFrameNode) {
      const sfTargets = resolveStartFrameGateTargets(node.id, byId, planEdges, session.plan.order);
      if (sfTargets) {
        let rawResult: RuntimeGateHookResult;
        try {
          rawResult = await options.onAfterStartFrameNode({
            runId,
            projectId: options.activeProject.projectId,
            nodeId: node.id,
            node,
            outputs: nodeOutputs,
            result: trustedResult,
            cacheHit,
            resolvedPrompt,
            dependentVideoNodeIds: sfTargets.dependentVideoNodeIds,
            downstreamStage2PlusNodeIds: sfTargets.downstreamStage2PlusNodeIds,
            nodes: allNodes,
            edges: planEdges,
            signal: abort.signal,
          });
        } catch (gateError) {
          if (session.context.aborted) return;
          rawResult = {
            verdict: 'REVIEW_REQUIRED',
            code: 'START_FRAME_GATE_ERROR',
            message: gateError instanceof Error ? gateError.message : 'Start Frame QC Gate threw unexpectedly.',
          };
        }
        if (session.context.aborted) return;
        const decision = normalizeGateHookResult(rawResult, 'START_FRAME_QC_BLOCKED', 'VISION_MODEL_NOT_CONFIGURED');
        if (decision.verdict === 'BLOCKED') {
          const blockCode = decision.code || 'START_FRAME_QC_BLOCKED';
          const blockMessage = decision.message || 'Blocked by Start Frame QC Gate before Stage-2 video generation.';
          session.firstGateBlockCode ??= blockCode;
          for (const downstreamId of sfTargets.downstreamStage2PlusNodeIds) {
            if (!completed.has(downstreamId) && !failed.has(downstreamId) && !session.gateBlocked.has(downstreamId)) {
              session.gateBlocked.add(downstreamId);
              emit({
                type: 'node',
                runId,
                nodeId: downstreamId,
                state: 'skipped',
                gateBlocked: true,
                ...(decision.receipt ? { gateReceipt: decision.receipt } : {}),
                error: {
                  code: blockCode,
                  message: blockMessage,
                  retryable: false,
                  reason: blockCode,
                },
              });
            }
          }
        } else if (decision.verdict === 'REVIEW_REQUIRED') {
          const reviewCode = decision.code || 'VISION_MODEL_NOT_CONFIGURED';
          session.startFrameReviewPauseCode ??= reviewCode;
          for (const downstreamId of sfTargets.downstreamStage2PlusNodeIds) {
            if (!completed.has(downstreamId) && !failed.has(downstreamId)) {
              session.reviewPaused.add(downstreamId);
            }
          }
        }
      }
    }

    if (options.onAfterEndStateNode) {
      const esTargets = resolveEndStateGateTargets(
        node.id,
        byId,
        planEdges,
        session.plan.order,
        session.endStateClearedShots,
      );
      if (esTargets) {
        let rawResult: RuntimeGateHookResult;
        try {
          rawResult = await options.onAfterEndStateNode({
            runId,
            projectId: options.activeProject.projectId,
            nodeId: node.id,
            node,
            sourceShotNode: esTargets.sourceShotNode,
            trigger: esTargets.trigger,
            bridgeVideoLastFrameNodeIds: esTargets.bridgeVideoLastFrameNodeIds,
            outputs: nodeOutputs,
            result: trustedResult,
            cacheHit,
            resolvedPrompt,
            dependentShotNodeIds: esTargets.dependentShotNodeIds,
            downstreamBlockedCandidateIds: esTargets.downstreamBlockedCandidateIds,
            nodes: allNodes,
            edges: planEdges,
            signal: abort.signal,
          });
        } catch (gateError) {
          if (session.context.aborted) return;
          rawResult = {
            verdict: 'REVIEW_REQUIRED',
            code: 'END_STATE_GATE_ERROR',
            message: gateError instanceof Error ? gateError.message : 'End State Gate threw unexpectedly.',
          };
        }
        if (session.context.aborted) return;
        const decision = normalizeGateHookResult(rawResult, 'END_STATE_GATE_BLOCKED', 'VISION_MODEL_NOT_CONFIGURED');
        if (decision.deferToVideoLastFrame) {
          return;
        }
        if (decision.verdict === 'PASS') {
          if (esTargets.trigger === 'shot' && esTargets.bridgeVideoLastFrameNodeIds.length > 0) {
            session.endStateClearedShots.add(node.id);
          }
        } else if (decision.verdict === 'BLOCKED') {
          const blockCode = decision.code || 'END_STATE_GATE_BLOCKED';
          const blockMessage = decision.message || 'Blocked by End State Gate before downstream shot dispatch.';
          session.firstGateBlockCode ??= blockCode;
          for (const downstreamId of esTargets.downstreamBlockedCandidateIds) {
            if (!completed.has(downstreamId) && !failed.has(downstreamId) && !session.gateBlocked.has(downstreamId)) {
              session.gateBlocked.add(downstreamId);
              emit({
                type: 'node',
                runId,
                nodeId: downstreamId,
                state: 'skipped',
                gateBlocked: true,
                ...(decision.receipt ? { gateReceipt: decision.receipt } : {}),
                error: {
                  code: blockCode,
                  message: blockMessage,
                  retryable: false,
                  reason: blockCode,
                },
              });
            }
          }
        } else if (decision.verdict === 'REVIEW_REQUIRED') {
          const reviewCode = decision.code || 'VISION_MODEL_NOT_CONFIGURED';
          session.endStateReviewPauseCode ??= reviewCode;
          for (const downstreamId of esTargets.downstreamBlockedCandidateIds) {
            if (!completed.has(downstreamId) && !failed.has(downstreamId)) {
              session.reviewPaused.add(downstreamId);
            }
          }
        }
      }
    }
  }

  private async executeBatch(
    session: RunSession,
    byId: Map<string, NodeSpecForValidation>,
    ready: string[],
    options: RuntimeRunOptions,
    emit: RuntimeEmit,
    concurrency: number,
    executors: ReadonlyMap<string, NodeExecutor>,
  ): Promise<void> {
    const { runId, context, completed, failed, outputs, planEdges, abort } = session;
    const queue = [...ready];
    let cursor = 0;
    const runPostNodeGates = this.evaluatePostNodeGates.bind(this);

    async function worker(): Promise<void> {
      for (;;) {
        const index = cursor++;
        if (index >= queue.length || context.aborted || session.hardVelocityStop) return;
        const nodeId = queue[index];
        const node = byId.get(nodeId);
        if (!node) {
          failed.add(nodeId);
          emit({ type: 'node', runId, nodeId, state: 'failed', error: { code: 'UNSUPPORTED_NODE', message: 'Node definition missing.', retryable: false } });
          continue;
        }
        const executor = executors.get(node.kind);
        if (!executor) {
          failed.add(nodeId);
          emit({ type: 'node', runId, nodeId, state: 'failed', error: { code: 'UNSUPPORTED_NODE', message: `No runtime executor for "${node.kind}".`, retryable: false } });
          continue;
        }

        emit({ type: 'node', runId, nodeId, state: 'running' });
        let succeededOutputs: RuntimeOutputs | undefined;
        let succeededResult: RuntimeNodeEvent['result'];
        let succeededCacheHit = false;
        let resolvedPrompt = String(node.config.prompt ?? '');
        try {
          context.throwIfAborted();
          const inputValues: Record<string, RuntimeInputValue> = {};
          for (const edge of planEdges.filter((candidate) => candidate.target === nodeId)) {
            const sourceOutput = outputs.get(edge.source)?.[edge.sourceHandle ?? ''];
            if (sourceOutput !== undefined) {
              const handle = edge.targetHandle ?? '';
              const existing = inputValues[handle];
              if (existing === undefined) {
                inputValues[handle] = sourceOutput;
              } else if (Array.isArray(existing)) {
                inputValues[handle] = [...existing, ...(Array.isArray(sourceOutput) ? sourceOutput : [sourceOutput])];
              } else {
                inputValues[handle] = [existing, ...(Array.isArray(sourceOutput) ? sourceOutput : [sourceOutput])];
              }
            }
          }

          resolvedPrompt = asText(inputValues.prompt)
            ?? ((node.kind === 't2i' || node.kind === 't2v') && node.config.promptSource === 'Custom'
              ? String(node.config.customPrompt ?? '')
              : String(node.config.prompt ?? ''));

          // FG-0902 — cache hit short-circuits provider calls (credit protection).
          const upstreamMediaIds = Object.values(inputValues)
            .flatMap((val) => (Array.isArray(val) ? val : [val]))
            .map((value) => (value.type === 'image' || value.type === 'video' ? (value.value as { mediaId?: string })?.mediaId : undefined))
            .filter((value): value is string => Boolean(value));
          const fingerprint = fingerprintNode({
            nodeKind: node.kind,
            config: node.config,
            // Cache identity must use the resolved Prompt input, not only node.config.prompt.
            // Otherwise two T2I/T2V nodes fed by different Prompt nodes can collide and
            // incorrectly reuse the first node's generated media.
            prompt: resolvedPrompt,
            model: String(node.config.usageKey ?? node.config.model ?? ''),
            seed: node.config.seed,
            upstreamMediaIds,
            resolvedInputs: fingerprintResolvedInputs(inputValues),
            projectId: options.activeProject.projectId,
            qualityMode: options.qualityMode ?? 'MASTER',
          });
          const cached = options.bypassCache || options.bypassCacheNodeIds?.has(nodeId) || !isCacheableNodeKind(node.kind)
            ? undefined
            : context.cache?.get(fingerprint);
          if (cached) {
            const cachedOutputs = cached.output as RuntimeOutputs;
            const cachedResult = attachTrustedProjectToNodeResult(
              (cached.fullOutput as { result?: RuntimeNodeEvent['result'] } | undefined)?.result,
              options.activeProject.projectId,
            );
            outputs.set(nodeId, cachedOutputs);
            completed.add(nodeId);
            emit({
              type: 'node',
              runId,
              nodeId,
              state: 'success',
              result: cachedResult,
              creditsUsed: 0,
              cacheHit: true,
              outputs: cachedOutputs,
            });
            succeededOutputs = cachedOutputs;
            succeededResult = cachedResult;
            succeededCacheHit = true;
          } else {
            const execContext = {
              runId,
              nodeId,
              inputs: inputValues,
              config: node.config,
              context,
            };
            const preflight = executor.validate(execContext);
            if (!preflight.valid) {
              throw new RuntimeError('INVALID_INPUT', preflight.errors.join(' ') || 'Executor rejected node inputs.', { nodeId });
            }
            const execPromise = executor.execute(execContext, abort.signal);
            let output;
            try {
              output = await raceWithSignal(execPromise, abort.signal);
            } catch (error) {
              void execPromise.catch(() => undefined);
              throw error;
            }
            context.throwIfAborted();

            const trustedResult = attachTrustedProjectToNodeResult(output.result, options.activeProject.projectId);
            outputs.set(nodeId, output.outputs);
            if (isCacheableNodeKind(node.kind)) {
              context.cache?.set(fingerprint, { nodeId, output: output.outputs, fullOutput: output, fingerprint, completedAt: new Date().toISOString() });
            }
            completed.add(nodeId);
            emit({ type: 'node', runId, nodeId, state: 'success', outputs: output.outputs, result: trustedResult, creditsUsed: output.creditsUsed });
            succeededOutputs = output.outputs;
            succeededResult = trustedResult;
            succeededCacheHit = false;
          }
        } catch (error) {
          const normalized = toRuntimeError(error, nodeId);
          const hardRefusal = normalized.reason === 'PUBLIC_ERROR_UNUSUAL_ACTIVITY'
            || normalized.reason === 'LOCAL_GENERATION_HOLD'
            || /PUBLIC_ERROR_UNUSUAL_ACTIVITY|LOCAL_GENERATION_HOLD|local generation hold|TOO_MUCH_TRAFFIC|hoạt động bất thường|tiện ích trình duyệt sửa đổi trang|unusual activity/i.test(normalized.message);
          if (hardRefusal) session.hardVelocityStop = true;
          const runtimeError = new RuntimeError(normalized.code, normalized.message, {
            nodeId, reason: normalized.reason, retryable: !hardRefusal && allowsRetry(executor, normalized),
          });
          context.fail(nodeId, runtimeError);
          failed.add(nodeId);
          emit({
            type: 'node',
            runId,
            nodeId,
            state: 'failed',
            error: {
              code: runtimeError.code,
              message: runtimeError.message,
              retryable: runtimeError.retryable,
              diagnosticId: runtimeError.diagnosticId,
              ...(runtimeError.reason ? { reason: runtimeError.reason } : {}),
            },
          });
        }

        if (succeededOutputs !== undefined) {
          await runPostNodeGates(
            session,
            byId,
            node,
            succeededOutputs,
            succeededResult,
            succeededCacheHit,
            resolvedPrompt,
            options,
            emit,
          );
        }
      }
    }

    // Enforce strict sequential execution: never spawn concurrent node workers.
    void concurrency;
    await worker();
  }
}

export { supportedKinds as supportsRuntimeKind } from './executors';
export { fingerprintNode, isCacheableNodeKind } from './CacheStore';
export type { CachedNodeResult, RuntimeCache };
