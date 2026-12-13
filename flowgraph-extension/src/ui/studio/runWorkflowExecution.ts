// runWorkflowExecution.ts — Studio run/stop/retry orchestration (extracted from main.tsx).
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { FlowGraphSettings } from './SettingsModal';
import type { FlowEdge, FlowNode, RunStatus } from './model';
import { syncValuesForNode } from './studioHelpers';
import type { StudioConnection } from './useStudioConnection';
import { computeRunBlockReason } from './useStudioConnection';
import {
  buildRunModePlan,
  collectKeyframeNodeIds,
  createRunReceipt,
  isPaidProviderNodeKind,
  runNodeSignatures,
  verifyReceiptLocalArtifacts,
  type WorkflowRunMode,
} from './workflowRunMode';
import {
  PENDING_RUN_ID,
  acceptRuntimeEvent,
  isLiveRun,
  type RunGeneration,
} from './runGenerationGuard';
import {
  buildValidationSpecs as buildSpecs,
  isLocalWatermarkOnlyImageInput,
  validateWorkflowGraph as validateStudioWorkflowGraph,
} from './studioGraphValidation';
import { recordRun } from './useRunHistory';
import { isBatchRefusal, markBatchRefused, resolveRunTransport } from './batchTransportFallback';
import { RealGoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { mediaFromOutput, reconcileRuntimeNodeEvent } from './nodeMediaReconciliation';
import {
  WorkflowRuntime,
  type RuntimeEvent,
  type RuntimeRunOptions,
} from '../../runtime/WorkflowRuntime';
import { RuntimeError } from '../../runtime/RuntimeError';
import { supportedKinds } from '../../runtime/executors';
import { runPreflightCheck, type ProviderSnapshot } from '../../engine/WorkflowPreflightEngine';
import { checkDocumentedNodeCapability } from '../../agent/knowledge/flowCapabilitySnapshot';
import { workflowRetrySnapshot } from '../../runtime/workflowSnapshot';
import type { FlowSyncController } from '../../shared/sync/FlowSyncController';
import type { SyncNodeKind } from '../../shared/sync/SyncCapabilityRegistry';
import {
  readProjectQualityGateConfig,
  type ExpectedShotEndStateSpec,
  type ExpectedStartStateSpec,
  type NextShotPreconditionsSpec,
} from '../../agent/evaluation/GateVerdictTypes';
import {
  evaluateStartFrameQcGate,
  type StartFrameVisualInspector,
} from '../../agent/evaluation/StartFrameQcGate';
import {
  evaluateEndStateGate,
  type EndStateVisualInspector,
} from '../../agent/evaluation/EndStateGate';
import { t } from '../i18n/i18n';

export interface NodeErrorInfo {
  code: string;
  message: string;
  retryable: boolean;
  diagnosticId?: string;
  reason?: string;
}

export interface RunWorkflowExecutionContext {
  nodes: FlowNode[];
  edges: FlowEdge[];
  preflightProbe?: () => Promise<ProviderSnapshot>;
  currentGraph?: () => { nodes: FlowNode[]; edges: FlowEdge[]; projectId?: string };
  setNodes: Dispatch<SetStateAction<FlowNode[]>>;
  connection: StudioConnection;
  settings: FlowGraphSettings;
  qualityMode: 'DRAFT' | 'MASTER';
  activeWorkflowId: string;
  workflowName: string;
  runStatus: RunStatus;
  setRunStatus: Dispatch<SetStateAction<RunStatus>>;
  setRunError: Dispatch<SetStateAction<NodeErrorInfo | undefined>>;
  setValidationIssues: Dispatch<SetStateAction<string[]>>;
  setRunFeedback: Dispatch<SetStateAction<string>>;
  setRunMenuOpen: Dispatch<SetStateAction<boolean>>;
  setCreditsBefore: Dispatch<SetStateAction<number | undefined>>;
  setCreditsAfter?: Dispatch<SetStateAction<number | undefined>>;
  setLiveEvents: Dispatch<SetStateAction<Array<RuntimeEvent & { timestamp: number; kind: string; projectId: string; workflowId: string }>>>;
  setConfirmRerun: Dispatch<SetStateAction<string[]>>;
  creditsBefore: number | undefined;
  pendingRunModeRef: MutableRefObject<WorkflowRunMode>;
  runStartingRef: MutableRefObject<boolean>;
  cancelRef: MutableRefObject<boolean>;
  runtimeRef: MutableRefObject<WorkflowRuntime | null>;
  runGenerationRef: MutableRefObject<RunGeneration | undefined>;
  runEpochRef: MutableRefObject<number>;
  cancelledRunEpochsRef: MutableRefObject<Set<number>>;
  syncControllerRef: MutableRefObject<FlowSyncController | null>;
  syncWriteQueueRef: MutableRefObject<Promise<void>>;
  onAfterStartFrameNode?: RuntimeRunOptions['onAfterStartFrameNode'];
  onAfterEndStateNode?: RuntimeRunOptions['onAfterEndStateNode'];
  startFrameInspector?: StartFrameVisualInspector;
  endStateInspector?: EndStateVisualInspector;
}

function isEnabledGateFlag(value: string | undefined): boolean {
  if (!value) return false;
  const norm = value.trim().toLowerCase();
  return norm === 'true' || norm === '1' || norm === 'enabled' || norm === 'strict' || norm === 'yes';
}

function parseJsonOrStringList(raw: string | undefined): string[] | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const items = parsed.map((x) => String(x).trim()).filter(Boolean);
        return items.length ? items : undefined;
      }
    } catch {
      // Fall through to single-string wrapping.
    }
  }
  return [trimmed];
}

function parseExpectedStartStateConfig(
  rawConfig: Record<string, string | undefined>,
  fallbackPrompt: string,
  base?: ExpectedStartStateSpec,
): ExpectedStartStateSpec {
  let fromJson: ExpectedStartStateSpec = {};
  const rawSpec = rawConfig.expectedStartState;
  if (rawSpec && rawSpec.trim()) {
    const trimmed = rawSpec.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          fromJson = parsed as ExpectedStartStateSpec;
        }
      } catch {
        fromJson = { spatialContainment: trimmed };
      }
    } else {
      fromJson = { spatialContainment: trimmed };
    }
  }
  const containment = parseJsonOrStringList(rawConfig.initialContainment);
  const hardConstraints = parseJsonOrStringList(rawConfig.hardConstraints);
  return {
    prompt: fallbackPrompt || base?.prompt,
    ...base,
    ...fromJson,
    ...(containment && !fromJson.spatialContainment ? { spatialContainment: containment } : {}),
    ...(hardConstraints && !fromJson.hardConstraints ? { hardConstraints } : {}),
  };
}

function parseExpectedEndStateConfig(
  rawConfig: Record<string, string | undefined>,
  fallbackPrompt: string,
  base?: ExpectedShotEndStateSpec,
): ExpectedShotEndStateSpec {
  let fromJson: ExpectedShotEndStateSpec = {};
  const rawSpec = rawConfig.expectedEndState;
  if (rawSpec && rawSpec.trim()) {
    const trimmed = rawSpec.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          fromJson = parsed as ExpectedShotEndStateSpec;
        }
      } catch {
        fromJson = { expectedEndState: trimmed };
      }
    } else {
      fromJson = { expectedEndState: trimmed };
    }
  }
  const hardConstraints = parseJsonOrStringList(rawConfig.hardConstraints);
  return {
    shotPrompt: fallbackPrompt || base?.shotPrompt,
    ...base,
    ...fromJson,
    ...(hardConstraints && !fromJson.hardConstraints ? { hardConstraints } : {}),
  };
}

export function buildStudioQualityGateHooks(
  nodes: FlowNode[],
  projectId: string,
  overrides?: {
    onAfterStartFrameNode?: RuntimeRunOptions['onAfterStartFrameNode'];
    onAfterEndStateNode?: RuntimeRunOptions['onAfterEndStateNode'];
    startFrameInspector?: StartFrameVisualInspector;
    endStateInspector?: EndStateVisualInspector;
  },
): Pick<RuntimeRunOptions, 'onAfterStartFrameNode' | 'onAfterEndStateNode'> {
  const projectCfg = projectId ? readProjectQualityGateConfig(projectId) : undefined;
  const nodeHasStartGateMeta = (n: FlowNode) => Boolean(
    isEnabledGateFlag(n.data.config.startFrameGate)
    || isEnabledGateFlag(n.data.config.requireStartFrameQc)
    || n.data.config.expectedStartState?.trim()
    || n.data.config.initialContainment?.trim(),
  );
  const nodeHasEndGateMeta = (n: FlowNode) => Boolean(
    isEnabledGateFlag(n.data.config.endStateGate)
    || isEnabledGateFlag(n.data.config.requireEndStateGate)
    || n.data.config.expectedEndState?.trim()
    || n.data.config.requiredPreconditions?.trim(),
  );

  const startGateActive = Boolean(
    overrides?.onAfterStartFrameNode
    || projectCfg?.startFrameGateEnabled
    || (projectCfg?.expectedStartStates && Object.keys(projectCfg.expectedStartStates).length > 0)
    || nodes.some(nodeHasStartGateMeta),
  );
  const endGateActive = Boolean(
    overrides?.onAfterEndStateNode
    || projectCfg?.endStateGateEnabled
    || (projectCfg?.expectedEndStates && Object.keys(projectCfg.expectedEndStates).length > 0)
    || (projectCfg?.nextShotPreconditions && Object.keys(projectCfg.nextShotPreconditions).length > 0)
    || nodes.some(nodeHasEndGateMeta),
  );

  if (!startGateActive && !endGateActive) {
    return {};
  }

  const hooks: Pick<RuntimeRunOptions, 'onAfterStartFrameNode' | 'onAfterEndStateNode'> = {};

  if (overrides?.onAfterStartFrameNode) {
    hooks.onAfterStartFrameNode = overrides.onAfterStartFrameNode;
  } else if (startGateActive) {
    hooks.onAfterStartFrameNode = async (hookCtx) => {
      const flowNode = nodes.find((n) => n.id === hookCtx.nodeId);
      const depFlowNodes = hookCtx.dependentVideoNodeIds
        .map((id) => nodes.find((n) => n.id === id))
        .filter((n): n is FlowNode => Boolean(n));
      const baseSpec = projectCfg?.expectedStartStates?.[hookCtx.nodeId];
      const targeted = Boolean(
        projectCfg?.startFrameGateEnabled
        || baseSpec
        || (flowNode && nodeHasStartGateMeta(flowNode))
        || depFlowNodes.some(nodeHasStartGateMeta),
      );
      if (!targeted) return { verdict: 'PASS' };

      const mergedRawConfig: Record<string, string | undefined> = {
        ...(depFlowNodes[0]?.data.config ?? {}),
        ...(flowNode?.data.config ?? hookCtx.node.config),
      };
      const expectedStartState = parseExpectedStartStateConfig(
        mergedRawConfig,
        hookCtx.resolvedPrompt,
        baseSpec,
      );
      const outputMedia = mediaFromOutput(hookCtx.outputs, hookCtx.projectId);
      const mediaId = hookCtx.result?.mediaId ?? outputMedia?.mediaId ?? '';
      const previewUrl = hookCtx.result?.previewUrl ?? outputMedia?.previewUrl;
      return evaluateStartFrameQcGate({
        projectId: hookCtx.projectId,
        nodeId: hookCtx.nodeId,
        mediaId,
        mediaProjectId: hookCtx.result?.projectId ?? outputMedia?.projectId,
        previewUrl,
        expectedStartState,
        downstreamNodeIds: hookCtx.dependentVideoNodeIds,
        inspectVisual: overrides?.startFrameInspector,
        signal: hookCtx.signal,
      });
    };
  }

  if (overrides?.onAfterEndStateNode) {
    hooks.onAfterEndStateNode = overrides.onAfterEndStateNode;
  } else if (endGateActive) {
    hooks.onAfterEndStateNode = async (hookCtx) => {
      if (hookCtx.trigger === 'shot' && hookCtx.bridgeVideoLastFrameNodeIds.length > 0) {
        return { verdict: 'PASS', deferToVideoLastFrame: true };
      }
      const sourceShotId = hookCtx.sourceShotNode?.id ?? hookCtx.nodeId;
      const sourceFlowNode = nodes.find((n) => n.id === sourceShotId);
      const gateFlowNode = nodes.find((n) => n.id === hookCtx.nodeId);
      const depFlowNodes = hookCtx.dependentShotNodeIds
        .map((id) => nodes.find((n) => n.id === id))
        .filter((n): n is FlowNode => Boolean(n));

      const baseEndSpec =
        projectCfg?.expectedEndStates?.[sourceShotId]
        ?? projectCfg?.expectedEndStates?.[hookCtx.nodeId];
      const firstDepId = hookCtx.dependentShotNodeIds[0];
      const basePrecond: NextShotPreconditionsSpec | undefined = firstDepId
        ? projectCfg?.nextShotPreconditions?.[firstDepId]
        : undefined;

      const targeted = Boolean(
        projectCfg?.endStateGateEnabled
        || baseEndSpec
        || basePrecond
        || (sourceFlowNode && nodeHasEndGateMeta(sourceFlowNode))
        || (gateFlowNode && nodeHasEndGateMeta(gateFlowNode))
        || depFlowNodes.some(nodeHasEndGateMeta),
      );
      if (!targeted) return { verdict: 'PASS' };

      const expectedEndState = parseExpectedEndStateConfig(
        {
          ...(sourceFlowNode?.data.config ?? hookCtx.sourceShotNode?.config ?? {}),
          ...(gateFlowNode?.data.config ?? hookCtx.node.config),
        },
        hookCtx.resolvedPrompt,
        baseEndSpec,
      );
      const depPrecondList = parseJsonOrStringList(depFlowNodes[0]?.data.config.requiredPreconditions);
      const nextShotPreconditions: NextShotPreconditionsSpec | undefined =
        basePrecond || depPrecondList
          ? {
            nextShotNodeId: firstDepId,
            ...basePrecond,
            ...(depPrecondList && !basePrecond?.requiredPreconditions
              ? { requiredPreconditions: depPrecondList }
              : {}),
          }
          : firstDepId
            ? { nextShotNodeId: firstDepId }
            : undefined;

      const outputMedia = mediaFromOutput(hookCtx.outputs, hookCtx.projectId);
      const mediaId = hookCtx.result?.mediaId ?? outputMedia?.mediaId ?? '';
      const previewUrl = hookCtx.result?.previewUrl ?? outputMedia?.previewUrl;
      return evaluateEndStateGate({
        projectId: hookCtx.projectId,
        nodeId: hookCtx.nodeId,
        sourceShotNodeId: sourceShotId,
        mediaId,
        mediaProjectId: hookCtx.result?.projectId ?? outputMedia?.projectId,
        previewUrl,
        expectedEndState,
        nextShotPreconditions,
        downstreamNodeIds: hookCtx.dependentShotNodeIds,
        inspectVisual: overrides?.endStateInspector,
        signal: hookCtx.signal,
      });
    };
  }

  return hooks;
}

function getRuntime(runtimeRef: MutableRefObject<WorkflowRuntime | null>): WorkflowRuntime {
  if (!runtimeRef.current) {
    runtimeRef.current = new WorkflowRuntime(new RealGoogleFlowAdapter());
    (window as unknown as { studioRuntime?: WorkflowRuntime }).studioRuntime = runtimeRef.current;
  }
  return runtimeRef.current;
}

export { isLocalWatermarkOnlyImageInput };

export function validateWorkflowGraph(
  nodes: FlowNode[],
  edges: FlowEdge[],
  activeProjectId: string | undefined,
) {
  return validateStudioWorkflowGraph(nodes, edges, activeProjectId, supportedKinds);
}

async function reconcileLockedGateBeforeRun(
  connection: StudioConnection,
  runStatusForGate: RunStatus,
): Promise<{
  unlocked: boolean;
  block: ReturnType<typeof computeRunBlockReason>;
  account: StudioConnection['account'];
  flow: StudioConnection['flow'];
}> {
  let unlocked = connection.isCanvasUnlocked;
  let block = connection.runBlockReason;
  let account = connection.account;
  let flow = connection.flow;
  if (!unlocked) {
    try {
      console.log('[runWorkflow] Gate locked. Attempting bounded live health reconciliation...');
      await Promise.all([connection.refreshAccount(), connection.refreshFlow()]);
      const freshAccountRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('flowgraph.accountStatus') : null;
      const freshFlowRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('flowgraph.flowStatus') : null;
      account = freshAccountRaw ? JSON.parse(freshAccountRaw) : connection.account;
      flow = freshFlowRaw ? JSON.parse(freshFlowRaw) : connection.flow;
      block = computeRunBlockReason(account, flow, connection.activeProject, runStatusForGate);
      unlocked = block === null;
    } catch (err) {
      console.warn(
        '[runWorkflow] Reconciliation failed, proceeding with displayed gate:',
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  return { unlocked, block, account, flow };
}

export async function executeRunWorkflow(
  ctx: RunWorkflowExecutionContext,
  failureMode = false,
  _allowExperimental = false,
  restartConfirmed = false,
  mode: WorkflowRunMode = 'continue',
  forceTransport?: 'BATCH_RPC' | 'FLOW_UI',
): Promise<void> {
  const {
    nodes,
    edges,
    setNodes,
    connection,
    settings,
    qualityMode,
    activeWorkflowId,
    workflowName,
    runStatus,
    setRunStatus,
    setRunError,
    setValidationIssues,
    setRunFeedback,
    setRunMenuOpen,
    setCreditsBefore,
    setCreditsAfter,
    setLiveEvents,
    setConfirmRerun,
    creditsBefore,
    pendingRunModeRef,
    runStartingRef,
    cancelRef,
    runtimeRef,
    runGenerationRef,
    runEpochRef,
    cancelledRunEpochsRef,
    syncControllerRef,
    syncWriteQueueRef,
  } = ctx;

  void failureMode;
  console.log('[runWorkflow] Triggered! Status:', runStatus, 'isCanvasUnlocked:', connection.isCanvasUnlocked, 'block:', connection.runBlockReason);

  if (runStatus === 'running' || runStartingRef.current) {
    console.log('[runWorkflow] Already running, click ignored.');
    return;
  }

  runStartingRef.current = true;
  setRunMenuOpen(false);
  setRunFeedback('');
  try {
    const activeProjectId = connection.activeProject?.projectId ?? '';
    const verifiedLocalArtifactIds = mode === 'restart'
      ? undefined
      : await verifyReceiptLocalArtifacts(nodes, activeProjectId);
    const runPlan = buildRunModePlan(mode, nodes, edges, activeProjectId, { verifiedLocalArtifactIds, qualityMode });
    if (mode === 'restart') {
      runPlan.run = nodes.map((n) => n.id);
      runPlan.bypassCacheNodeIds = new Set(runPlan.run);
      runPlan.blocked = [];
      runPlan.blockReason = undefined;
    }

    const {
      unlocked: currentUnlocked,
      block: currentBlock,
      account: reconciledAccount,
      flow: reconciledFlow,
    } = await reconcileLockedGateBeforeRun(connection, runStatus);

    try {
      const win = window as unknown as {
        __runDiagnostic?: Record<string, unknown>;
        __lastValidationReport?: { valid?: boolean; errors?: Array<{ code?: string }> };
      };
      const lastReport = win.__lastValidationReport;
      win.__runDiagnostic = {
        ts: new Date().toISOString(),
        runStatus,
        accountState: connection.account?.state,
        flowState: connection.flow?.state,
        hasActiveProject: !!connection.activeProject?.projectId,
        activeProjectShort: connection.activeProject?.projectId?.slice(0, 8),
        blockCode: currentBlock?.code,
        blockMessage: currentBlock?.message,
        lastValidation: lastReport
          ? {
            valid: lastReport.valid,
            errorCodes: lastReport.errors?.map((e) => e.code).slice(0, 5),
          }
          : undefined,
      };
    } catch {
      /* diagnostic best-effort */
    }

    if (!currentUnlocked) {
      const block = currentBlock || { code: 'GATE_LOCKED', message: t('Canvas đang bị khóa', 'Canvas is locked') };
      console.info('[runWorkflow] Blocked after reconciliation check:', `${block.code}: ${block.message}`);
      setRunError({ code: block.code, message: block.message, retryable: true });
      setRunStatus('error');
      return;
    }

    if (mode !== 'restart' && runPlan.blocked.length) {
      if (!restartConfirmed) {
        pendingRunModeRef.current = mode;
        setConfirmRerun(runPlan.blocked);
        runStartingRef.current = false;
        return;
      }
      // Protect completed T2V assets even when the user confirms a generic Continue.
      const completedVideoWithoutReceipt = runPlan.blocked.filter((id) => {
        const candidate = nodes.find((node) => node.id === id);
        return candidate?.data.kind === 't2v' && candidate.data.status === 'success';
      });
      if (completedVideoWithoutReceipt.length) {
        setRunError({
          code: 'MISSING_T2V_RECEIPT',
          message: 'Cannot safely Continue: completed T2V scenes lack verified run receipts; no provider media was regenerated.',
          retryable: false
        });
        setRunStatus('error');
        return;
      }
      runPlan.run = Array.from(new Set([...runPlan.run, ...runPlan.blocked]));
      runPlan.bypassCacheNodeIds = new Set([...Array.from(runPlan.bypassCacheNodeIds), ...runPlan.blocked]);
      runPlan.blocked = [];
      runPlan.blockReason = undefined;
    }

    const keyframeScopeIds = mode === 'keyframes'
      ? collectKeyframeNodeIds(nodes.map((n) => ({ id: n.id, kind: n.data.kind })), edges)
      : undefined;
    const useKeyframeScope = Boolean(keyframeScopeIds && keyframeScopeIds.size > 0);
    const validationNodes = useKeyframeScope
      ? nodes.filter((n) => keyframeScopeIds!.has(n.id))
      : nodes;
    const validationEdges = useKeyframeScope
      ? edges.filter((e) => keyframeScopeIds!.has(e.source) && keyframeScopeIds!.has(e.target))
      : edges;
    const report = validateWorkflowGraph(validationNodes, validationEdges, connection.activeProject?.projectId);
    console.log('[runWorkflow] Validation report:', report);
    (window as unknown as { __lastValidationReport?: unknown }).__lastValidationReport = report;
    setValidationIssues(report.errors.map((issue) => `${issue.code}: ${issue.message}`));
    if (!report.valid) {
      const errorSummary = report.errors
        .map((issue) => `${issue.code}${issue.nodeIds?.length ? `[${issue.nodeIds.join(',')}]` : ''}: ${issue.message}`)
        .join(' | ');
      console.info('[runWorkflow] Validation failed:', errorSummary || 'VALIDATION_FAILED');
      const firstError = report.errors[0];
      const nodeObj = firstError?.nodeIds?.[0] ? nodes.find((n) => n.id === firstError.nodeIds![0]) : null;
      const nodeName = nodeObj?.data?.title || nodeObj?.data?.kind || 'Node';
      const specificMessage = firstError
        ? `[${nodeName}] ${firstError.message}`
        : t(
          'Quy trình còn lỗi kết nối, vui lòng kiểm tra các cổng bắt buộc.',
          'The workflow has connection errors. Please check all required ports.',
        );
      setRunError({
        code: firstError?.code || 'VALIDATION_FAILED',
        message: specificMessage,
        retryable: false,
      });
      setRunStatus('error');
      return;
    }

    if (!runPlan.run.length) {
      setRunError(undefined);
      setRunFeedback(
        mode === 'keyframes'
          ? t(
            'Tất cả ảnh Keyframe đã sẵn sàng. Hãy kiểm tra trên canvas rồi bấm Chạy để render video Veo 3.1.',
            'All Keyframe images are ready. Review them on the canvas, then click Run to render Veo 3.1 videos.',
          )
          : t(
            'Không có công việc cần chạy. Các đầu ra hiện tại vẫn hợp lệ.',
            'Nothing to run. Current outputs are still valid.',
          ),
      );
      return;
    }
    if (mode === 'restart' && !restartConfirmed) {
      pendingRunModeRef.current = 'restart';
      setConfirmRerun(runPlan.run);
      return;
    }

    const startEpoch = runEpochRef.current;
    const specsBefore = buildSpecs(nodes, edges);
    const identity = workflowRetrySnapshot(specsBefore, edges);
    const preflightKeyframeIds = mode === 'keyframes'
      ? collectKeyframeNodeIds(specsBefore, edges)
      : undefined;
    const preflightSpecs = preflightKeyframeIds
      ? specsBefore.filter((s) => preflightKeyframeIds.has(s.id))
      : specsBefore;
    const preflightNodeIds = new Set(preflightSpecs.map((s) => s.id));
    const preflightEdges = mode === 'keyframes'
      ? edges.filter((e) => preflightNodeIds.has(e.source) && preflightNodeIds.has(e.target))
      : edges;
    const preflight = await runPreflightCheck({ nodes: preflightSpecs, edges: preflightEdges }, {
      projectId: connection.activeProject?.projectId ?? '',
      provider: { accountState: reconciledAccount.state, flowState: reconciledFlow.state, projectId: reconciledFlow.projectId, credits: connection.credits?.credits, serviceTier: connection.credits?.serviceTier },
      probeProvider: ctx.preflightProbe, completedNodeIds: runPlan.initialCompleted, requireConfiguredInputs: true,
    });
    if (runEpochRef.current !== startEpoch) return;
    const current = ctx.currentGraph?.();
    if (current && (current.projectId !== connection.activeProject?.projectId || workflowRetrySnapshot(buildSpecs(current.nodes, current.edges), current.edges) !== identity)) {
      setRunError({ code: 'STALE_PREFLIGHT', message: 'Workflow changed during preflight. Run again.', retryable: true }); setRunStatus('error'); return;
    }
    console.info('[FlowGraph][Preflight]', { status: preflight.status, errorCodes: preflight.errors.map(x => x.code), warningCodes: preflight.warnings.map(x => x.code), knownCredits: preflight.credit.knownCredits, estimatedCredits: preflight.credit.estimatedCredits, availableCredits: preflight.availableCredits });
    if (!preflight.valid) {
      setValidationIssues(preflight.errors.map(x => x.code + ': ' + x.message));
      setRunError({ code: preflight.errors[0].code, message: preflight.errors[0].message, retryable: false }); setRunStatus('error'); return;
    }
    if (preflight.warnings.length) setRunFeedback(preflight.warnings.map(x => x.code + ': ' + x.message).join(' '));

    const generationNode = nodes.find((node) => ['t2i', 'i2v', 't2v'].includes(node.data.kind));
    if (generationNode && syncControllerRef.current) {
      try {
        await syncWriteQueueRef.current;
        const values = syncValuesForNode(generationNode, nodes, edges);
        const preflight = syncControllerRef.current.preflight({
          projectId: connection.activeProject!.projectId,
          nodeKind: generationNode.data.kind as SyncNodeKind,
          values,
          uiVerified: true,
        });
        console.log('[runWorkflow] Preflight result:', preflight);
      } catch (err) {
        console.warn('[runWorkflow] Non-blocking preflight exception:', err instanceof Error ? err.message : String(err));
      }
    }

    if (runEpochRef.current !== startEpoch) return;
    const latest = ctx.currentGraph?.();
    if (latest && (latest.projectId !== connection.activeProject?.projectId || workflowRetrySnapshot(buildSpecs(latest.nodes, latest.edges), latest.edges) !== identity)) { setRunError({ code: 'STALE_PREFLIGHT', message: 'Workflow changed before execution.', retryable: true }); setRunStatus('error'); return; }
    cancelRef.current = false;
    setRunStatus('running');
    setRunError(undefined);
    const projectIdAtStart = connection.activeProject!.projectId;
    const epochAtStart = ++runEpochRef.current;
    runGenerationRef.current = { runId: PENDING_RUN_ID, projectId: projectIdAtStart };
    setCreditsBefore(connection.credits?.credits);
    setCreditsAfter?.(connection.credits?.credits);
    setNodes((current) => current.map((node) => {
      if (runPlan.initialCompleted.has(node.id)) {
        return { ...node, data: { ...node.data, status: 'success' } };
      }
      if (!runPlan.bypassCacheNodeIds.has(node.id)) return node;
      return {
        ...node,
        data: {
          ...node.data,
          status: 'queued',
          runReceipt: undefined,
          cacheHit: false,
          result: ['imageInput', 'videoInput', 'mediaInput', 'uploadImage'].includes(node.data.kind) ? node.data.result : undefined,
          errorMessage: undefined,
          errorCode: undefined,
          errorRetryable: undefined,
          diagnosticId: undefined,
        },
      };
    }));

    const specs = mode === 'keyframes' ? preflightSpecs : buildSpecs(nodes, edges);
    const runtimeEdges = mode === 'keyframes' ? preflightEdges : edges;
    const runEvents: RuntimeEvent[] = [];
    setLiveEvents([]);
    const { transport, stickyFlowUi } = resolveRunTransport(forceTransport, localStorage);
    if (stickyFlowUi) {
      setRunFeedback(
        t(
          'Google Flow vừa từ chối đường gửi batch, lần chạy này tự dùng giao diện Flow (Flow UI).',
          'Google Flow rejected batch dispatch; this run will automatically use Flow UI.',
        ),
      );
    }
    let batchRefusalNoted = false;
    const noteBatchRefusal = (error: { code?: string; reason?: string; message?: string } | undefined) => {
      if (batchRefusalNoted || transport === 'FLOW_UI' || !isBatchRefusal(error)) return;
      batchRefusalNoted = true;
      markBatchRefused(localStorage);
      setRunFeedback(
        t(
          'Lần chạy tiếp theo sẽ tự dùng giao diện Flow (Flow UI). Node lỗi không được gửi lại tự động.',
          'The next run will automatically use Flow UI. Failed nodes will not be resubmitted automatically.',
        ),
      );
    };
    let lastForwardedNodeError: { code?: string; message?: string; retryable?: boolean; reason?: string } | undefined;
    const emit = (event: RuntimeEvent) => {
      if (!acceptRuntimeEvent(event, projectIdAtStart, runGenerationRef.current, epochAtStart, runEpochRef.current)) return;
      if (runGenerationRef.current?.runId === PENDING_RUN_ID && event.runId) {
        runGenerationRef.current = { runId: event.runId, projectId: projectIdAtStart };
      }
      runEvents.push(event);
      setLiveEvents((prev) => [...prev.slice(-499), {
        ...event,
        projectId: projectIdAtStart,
        workflowId: activeWorkflowId,
        timestamp: Date.now(),
        kind: event.type === 'node' ? (event.state === 'success' ? 'node:result' : 'node:status') : 'run:state',
      }]);
      (window as unknown as { __lastLiveEvent?: RuntimeEvent }).__lastLiveEvent = event;
      if (event.type === 'node') {
        const signature = runPlan.signatures.get(event.nodeId);
        const receipt = event.state === 'success' && event.outputs && signature
          ? createRunReceipt(signature, event.outputs) : undefined;
        // One functional state update binds status, media result and run receipt.
        // Never leave a green success node with a missing or mismatched media ID.
        setNodes((current) => current.map((node) =>
          node.id === event.nodeId
            ? reconcileRuntimeNodeEvent(node, event, projectIdAtStart, receipt).node
            : node,
        ));
        const target = nodes.find((node) => node.id === event.nodeId);
        const mapping = target
          ? reconcileRuntimeNodeEvent(target, event, projectIdAtStart, receipt).error
          : undefined;
        if (mapping) {
          const error = { code: mapping.code, message: mapping.message, retryable: false };
          lastForwardedNodeError = error;
          setRunError(error);
          setRunStatus('error');
          console.warn(
            '[FlowGraph] Media reconciliation blocked invalid success:',
            `nodeId=${event.nodeId} runId=${event.runId} code=${mapping.code}`,
          );
        }
        if (event.error) {
          lastForwardedNodeError = event.error;
          noteBatchRefusal(event.error);
        }
        if (event.creditsUsed !== undefined) {
          setCreditsAfter?.((value) => (value ?? creditsBefore ?? 0) - event.creditsUsed!);
        }

        try {
          if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
            void chrome.runtime.sendMessage({
              type: 'FLOWGRAPH_EVENT',
              runId: event.runId,
              kind: event.state === 'success' ? 'node:result' : 'node:status',
              nodeId: event.nodeId,
              status: event.state,
              error: event.error
                ? { code: event.error.code, message: event.error.message, retryable: event.error.retryable }
                : undefined,
              result: event.result
                ? { type: event.result.type, mediaId: event.result.mediaId, fileName: event.result.fileName }
                : undefined,
            }).catch(() => { });
          }
        } catch {
          /* ignore */
        }
      } else if (event.type === 'run') {
        if (event.state === 'success') {
          setRunStatus('success');
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('flowgraph:project-autosync-checkpoint', {
              detail: { checkpoint: 'complete', projectId: projectIdAtStart },
            }));
          }
        }
        if (event.state === 'failed') {
          setRunStatus('error');
          if (event.gateBlocked && lastForwardedNodeError) {
            setRunError({
              code: lastForwardedNodeError.code || event.gateCode || 'QUALITY_GATE_BLOCKED',
              message: lastForwardedNodeError.message || 'Quality Gate blocked downstream video execution.',
              retryable: Boolean(lastForwardedNodeError.retryable),
              reason: lastForwardedNodeError.reason,
            });
          }
        }
        if (event.state === 'cancelled') setRunStatus('ready');
        if (event.state === 'paused') {
          setNodes((current) => current.map((n) => (
            n.data.status === 'queued' ? { ...n, data: { ...n.data, status: 'idle' } } : n
          )));
          setRunStatus('ready');
          setRunFeedback(
            event.gateCode
              ? t(
                'Tạm dừng trước bước render video kế tiếp ({gateCode}): cần kiểm tra Visual QC hoặc cấu hình Vision model (0 credit video phát sinh cho các cảnh chờ duyệt).',
                'Paused before the next video render ({gateCode}): check Visual QC or Vision model settings (0 video credits spent on pending scenes).',
                { gateCode: event.gateCode },
              )
              : t(
                'Đã tạo xong ảnh Keyframe (0 credit video). Kiểm tra ảnh trên canvas rồi bấm Chạy để render Veo 3.1.',
                'Keyframe images finished (0 video credits). Review them on the canvas, then click Run to render Veo 3.1.',
              ),
          );
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('flowgraph:project-autosync-checkpoint', {
              detail: { checkpoint: 'keyframes', projectId: projectIdAtStart },
            }));
          }
        }

        try {
          if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
            void chrome.runtime.sendMessage({
              type: 'FLOWGRAPH_EVENT',
              runId: event.runId,
              kind: event.state === 'failed' ? 'run:error' : 'run:state',
              status: event.state,
              error: event.issues && event.issues.length > 0
                ? { code: 'VALIDATION_FAILED', message: event.issues[0].message, retryable: false }
                : event.state === 'failed' && lastForwardedNodeError
                  ? {
                    code: lastForwardedNodeError.code,
                    message: lastForwardedNodeError.message,
                    retryable: lastForwardedNodeError.retryable,
                    reason: lastForwardedNodeError.reason,
                  }
                  : undefined,
            }).catch(() => { });
          }
        } catch {
          /* ignore */
        }
      }
    };

    const { initialOutputs, initialCompleted, bypassCacheNodeIds } = runPlan;
    const gateHooks = buildStudioQualityGateHooks(nodes, projectIdAtStart, {
      onAfterStartFrameNode: ctx.onAfterStartFrameNode,
      onAfterEndStateNode: ctx.onAfterEndStateNode,
      startFrameInspector: ctx.startFrameInspector,
      endStateInspector: ctx.endStateInspector,
    });
    const startedAt = new Date().toISOString();
    try {
      await getRuntime(runtimeRef).run(
        specs,
        runtimeEdges,
        {
          workflowId: activeWorkflowId,
          activeProject: connection.activeProject!,
          account: reconciledAccount,
          flow: reconciledFlow,
          bypassCacheNodeIds,
          initialOutputs,
          initialCompleted,
          concurrency: 1,
          pauseAfterImageStage: settings.pauseAfterImageStage === true,
          stopAfterImageStage: mode === 'keyframes',
          transportPreference: transport,
          qualityMode,
          ...(gateHooks.onAfterStartFrameNode ? { onAfterStartFrameNode: gateHooks.onAfterStartFrameNode } : {}),
          ...(gateHooks.onAfterEndStateNode ? { onAfterEndStateNode: gateHooks.onAfterEndStateNode } : {}),
        },
        emit,
      );
    } catch (error) {
      if (isLiveRun(epochAtStart, runEpochRef.current, runGenerationRef.current, projectIdAtStart)) {
        const runtimeError = error instanceof RuntimeError
          ? error
          : new RuntimeError('PROVIDER_ERROR', error instanceof Error ? error.message : String(error));
        noteBatchRefusal(runtimeError);
        const isLocalHold = runtimeError.reason === 'LOCAL_GENERATION_HOLD'
          || /LOCAL_GENERATION_HOLD|local generation hold/i.test(runtimeError.message);
        const isUnusual = !isLocalHold && (runtimeError.reason === 'PUBLIC_ERROR_UNUSUAL_ACTIVITY'
          || /UNUSUAL_ACTIVITY|TOO_MUCH_TRAFFIC|hoạt động bất thường|unusual activity/i.test(runtimeError.message));
        const displayMessage = isUnusual
          ? t(
            'Google Flow báo hoạt động bất thường (UNUSUAL_ACTIVITY). Đã dừng gửi yêu cầu mới. Hãy kiểm tra trực tiếp tab Flow và hoàn tất xác minh nếu được yêu cầu; không tự gửi lại hoặc đổi transport để vượt qua từ chối.',
            'Google Flow reported unusual activity (UNUSUAL_ACTIVITY). Stopped sending new requests. Inspect the Flow tab directly and complete verification if prompted; do not auto-retry or switch transport to bypass the block.',
          )
          : runtimeError.message;
        setRunError({
          code: runtimeError.code,
          message: displayMessage,
          retryable: !isUnusual && !isLocalHold && runtimeError.retryable,
          diagnosticId: runtimeError.diagnosticId,
          reason: runtimeError.reason,
        });
        setRunStatus('error');
      }
    } finally {
      const forcedStatus = cancelledRunEpochsRef.current.delete(epochAtStart) ? 'cancelled' as const : undefined;
      if (settings.enableDebugLogs) {
        recordRun(runEvents, startedAt, activeWorkflowId, workflowName, {
          projectId: projectIdAtStart,
          projectName: connection.activeProject?.projectName ?? projectIdAtStart,
          selectedAt: connection.activeProject?.selectedAt ?? new Date().toISOString(),
        }, forcedStatus);
      }
      if (typeof connection.refreshAccount === 'function') {
        void connection.refreshAccount();
      }
    }
  } finally {
    runStartingRef.current = false;
  }
}

export function stopWorkflowRun(ctx: Pick<
  RunWorkflowExecutionContext,
  | 'cancelRef'
  | 'cancelledRunEpochsRef'
  | 'runEpochRef'
  | 'runGenerationRef'
  | 'runtimeRef'
  | 'setNodes'
  | 'setRunStatus'
>): void {
  ctx.cancelRef.current = true;
  ctx.cancelledRunEpochsRef.current.add(ctx.runEpochRef.current);
  ctx.runEpochRef.current += 1;
  ctx.runGenerationRef.current = undefined;
  void getRuntime(ctx.runtimeRef).cancel();
  ctx.setNodes((current) => current.map((node) => (
    node.data.status === 'running' || node.data.status === 'queued'
      ? { ...node, data: { ...node.data, status: 'idle' } }
      : node
  )));
  ctx.setRunStatus('ready');
}

/**
 * Isolate the selected failed node and its dependencies. A node-level Retry
 * must not be blocked by an unrelated downstream incomplete node.
 * Upstream receipts are checked by buildRunModePlan before any paid request.
 */
export function retryNodeScope(nodes: FlowNode[], edges: FlowEdge[], targetId: string) {
  const included = new Set<string>([targetId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of edges) {
      if (included.has(edge.target) && !included.has(edge.source)) {
        included.add(edge.source);
        changed = true;
      }
    }
  }
  return {
    nodes: nodes.filter((node) => included.has(node.id)),
    edges: edges.filter((edge) => included.has(edge.source) && included.has(edge.target)),
  };
}

export async function retryFailedNodeRun(
  ctx: RunWorkflowExecutionContext,
  nodeId: string,
): Promise<void> {
  if (ctx.runStatus === 'running' || ctx.runStartingRef?.current) return;
  if (ctx.runStartingRef) ctx.runStartingRef.current = true;
  try {
    const latestAtRetry = ctx.currentGraph?.();
    const nodes = latestAtRetry?.nodes ?? ctx.nodes;
    const edges = latestAtRetry?.edges ?? ctx.edges;
    const {
      setNodes,
      connection,
      settings,
      qualityMode,
      activeWorkflowId,
      setRunStatus,
      setRunError,
      setRunFeedback,
      setValidationIssues,
      runtimeRef,
      runGenerationRef,
      runEpochRef,
    } = ctx;

    const reportRetryFailure = (code: string, message: string, retryable = false) => {
      setNodes((current) => current.map((n) => (
        n.id === nodeId && (n.data.status === 'queued' || n.data.status === 'running')
          ? {
            ...n,
            data: {
              ...n.data,
              status: 'failed',
              errorCode: code,
              errorMessage: message,
              errorRetryable: retryable,
            },
          }
          : n
      )));
      setRunError?.({ code, message, retryable });
      setRunFeedback?.(message);
      setRunStatus('error');
    };

    const {
      unlocked: retryUnlocked,
      block: retryBlock,
      account: reconciledAccount,
      flow: reconciledFlow,
    } = await reconcileLockedGateBeforeRun(connection, ctx.runStatus);
    if (!retryUnlocked) {
      const block = retryBlock ?? {
        code: 'GATE_LOCKED',
        message: t(
          'Canvas đang bị khóa. Hãy kết nối Google Flow và chọn đúng dự án trước khi thử lại node.',
          'Canvas is locked. Connect Google Flow and select the matching project before retrying this node.',
        ),
      };
      reportRetryFailure(block.code, block.message, true);
      return;
    }

    const projectIdAtStart = connection.activeProject?.projectId;
    if (!projectIdAtStart) {
      reportRetryFailure(
        'PROJECT_REQUIRED',
        t(
          'Chưa chọn dự án Google Flow nên chưa thể thử lại node này.',
          'No Google Flow project selected; cannot retry this node yet.',
        ),
        true,
      );
      return;
    }

    const retryTarget = nodes.find((n) => n.id === nodeId);
    if (retryTarget) {
      const capabilityBlock = checkDocumentedNodeCapability({ kind: retryTarget.data.kind, config: retryTarget.data.config });
      if (capabilityBlock) {
        setValidationIssues?.([`${capabilityBlock.code}: ${capabilityBlock.message}`]);
        reportRetryFailure(capabilityBlock.code, capabilityBlock.message, false);
        return;
      }
    }

    const effectiveQualityMode = qualityMode ?? 'MASTER';
    const storage = typeof localStorage !== 'undefined' ? localStorage : undefined;
    const { transport: transportPreference } = storage
      ? resolveRunTransport(undefined, storage)
      : { transport: undefined };
    const retryGateHooks = buildStudioQualityGateHooks(nodes, projectIdAtStart, {
      onAfterStartFrameNode: ctx.onAfterStartFrameNode,
      onAfterEndStateNode: ctx.onAfterEndStateNode,
      startFrameInspector: ctx.startFrameInspector,
      endStateInspector: ctx.endStateInspector,
    });
    const sharedRunOptions = {
      workflowId: activeWorkflowId,
      activeProject: connection.activeProject!,
      account: reconciledAccount,
      flow: reconciledFlow,
      concurrency: 1,
      transportPreference,
      qualityMode: effectiveQualityMode,
      ...(retryGateHooks.onAfterStartFrameNode ? { onAfterStartFrameNode: retryGateHooks.onAfterStartFrameNode } : {}),
      ...(retryGateHooks.onAfterEndStateNode ? { onAfterEndStateNode: retryGateHooks.onAfterEndStateNode } : {}),
    };

    setRunError?.(undefined);
    setRunFeedback?.('');
    const signatures = runNodeSignatures(nodes, edges, projectIdAtStart, effectiveQualityMode);
    const epochAtStart = ++runEpochRef.current;
    runGenerationRef.current = { runId: PENDING_RUN_ID, projectId: projectIdAtStart };
    setRunStatus('running');
    setNodes((current) => current.map((n) => (
      n.id === nodeId
        ? {
          ...n,
          data: {
            ...n.data,
            status: 'queued',
            errorMessage: undefined,
            errorCode: undefined,
            errorRetryable: undefined,
            diagnosticId: undefined,
          },
        }
        : n
    )));
    const specs = buildSpecs(nodes, edges);
    let reconciliationFailed = false;
    let usedScopedFallback = false;
    const handleEvent = (event: RuntimeEvent) => {
      if (!acceptRuntimeEvent(event, projectIdAtStart, runGenerationRef.current, epochAtStart, runEpochRef.current)) return;
      if (runGenerationRef.current?.runId === PENDING_RUN_ID && event.runId) {
        runGenerationRef.current = { runId: event.runId, projectId: projectIdAtStart };
      }
      ctx.setLiveEvents?.((prev) => [...prev.slice(-499), {
        ...event,
        projectId: projectIdAtStart,
        workflowId: activeWorkflowId,
        timestamp: Date.now(),
        kind: event.type === 'node' ? (event.state === 'success' ? 'node:result' : 'node:status') : 'run:state',
      }]);
      if (event.type === 'node') {
        const signature = signatures.get(event.nodeId);
        const receipt = event.state === 'success' && event.outputs && signature
          ? createRunReceipt(signature, event.outputs) : undefined;
        let reconciliationError: { code: string; message: string } | undefined;
        setNodes((current) => current.map((node) => {
          if (node.id !== event.nodeId) return node;
          const outcome = reconcileRuntimeNodeEvent(node, event, projectIdAtStart, receipt);
          if (outcome.error) reconciliationError = outcome.error;
          return outcome.node;
        }));
        if (!reconciliationError) {
          const fallbackTarget = nodes.find((node) => node.id === event.nodeId);
          reconciliationError = fallbackTarget
            ? reconcileRuntimeNodeEvent(fallbackTarget, event, projectIdAtStart, receipt).error
            : undefined;
        }
        if (reconciliationError) {
          reconciliationFailed = true;
          setRunError?.({
            code: reconciliationError.code,
            message: reconciliationError.message,
            retryable: false,
          });
          setRunStatus('error');
        }
        if (event.error) {
          setRunError?.({
            code: event.error.code,
            message: event.error.message,
            retryable: Boolean(event.error.retryable),
            reason: event.error.reason,
          });
        }
      } else if (event.type === 'run') {
        if (event.state === 'success' && !reconciliationFailed) {
          setRunStatus('success');
          if (usedScopedFallback) {
            const downstreamSkipped = new Set<string>();
            const queue = [nodeId];
            while (queue.length) {
              const src = queue.pop()!;
              for (const e of edges) {
                if (e.source === src && !downstreamSkipped.has(e.target)) {
                  downstreamSkipped.add(e.target);
                  queue.push(e.target);
                }
              }
            }
            if (downstreamSkipped.size > 0) {
              setNodes((current) => current.map((n) => (
                downstreamSkipped.has(n.id) && n.data.status === 'skipped'
                  ? { ...n, data: { ...n.data, status: 'idle' } }
                  : n
              )));
              setRunFeedback?.(
                t(
                  'Đã chạy xong node thử lại. Bấm Tiếp tục chạy (Continue) để chạy tiếp các bước phía sau.',
                  'Retried node finished. Click Run (Continue) to proceed with downstream steps.',
                ),
              );
            }
          }
        }
        if (event.state === 'failed') setRunStatus('error');
        if (event.state === 'cancelled') setRunStatus('ready');
        if (event.state === 'paused') {
          setNodes((current) => current.map((n) => (
            n.data.status === 'queued' ? { ...n, data: { ...n.data, status: 'idle' } } : n
          )));
          setRunStatus('ready');
          setRunFeedback?.(
            event.gateCode
              ? t(
                'Tạm dừng sau bước thử lại ({gateCode}): hãy kiểm tra ảnh trên canvas rồi bấm Chạy để tiếp tục.',
                'Paused after retry ({gateCode}): review the image on the canvas, then click Run to continue.',
                { gateCode: event.gateCode },
              )
              : t(
                'Đã chạy xong bước thử lại. Kiểm tra kết quả trên canvas rồi bấm Chạy để tiếp tục các bước tiếp theo.',
                'Retry finished. Review the result on the canvas, then click Run to continue downstream steps.',
              ),
          );
        }
      }
    };
    try {
      await getRuntime(runtimeRef).retryNode(nodeId, specs, edges, sharedRunOptions, handleEvent);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/No run session to retry|has no retryable failure|Workflow graph or config changed|Workflow validation failed|Execution was cancelled|Cannot retry in a different project/.test(message)) {
        // A reloaded Studio, non-auto-retryable provider failure, or edited graph has no
        // reusable in-memory retry session. Re-run only this failed node and its upstream
        // dependencies, never the entire graph: unrelated incomplete I2V/video nodes must
        // not block T2I retry.
        const scope = retryNodeScope(nodes, edges, nodeId);
        const projectId = projectIdAtStart;
        const report = validateWorkflowGraph(scope.nodes, scope.edges, projectId);
        if (!report.valid) {
          setValidationIssues?.(report.errors.map((issue) => `${issue.code}: ${issue.message}`));
          const firstError = report.errors[0];
          const failingNode = firstError?.nodeIds?.[0] ? scope.nodes.find((n) => n.id === firstError.nodeIds![0]) : undefined;
          const label = failingNode?.data?.title || failingNode?.data?.kind || 'Node';
          reportRetryFailure(
            firstError?.code || 'VALIDATION_FAILED',
            firstError
              ? t(
                'Không thể thử lại node vì thiếu điều kiện đầu vào: [{label}] {message}',
                'Cannot retry node due to missing input requirements: [{label}] {message}',
                { label, message: firstError.message },
              )
              : t(
                'Không thể thử lại node vì đồ thị đầu vào còn lỗi kết nối.',
                'Cannot retry node because the upstream graph has connection errors.',
              ),
            false,
          );
          return;
        }
        const verifiedLocalArtifactIds = await verifyReceiptLocalArtifacts(scope.nodes, projectId);
        const plan = buildRunModePlan('continue', scope.nodes, scope.edges, projectId, {
          verifiedLocalArtifactIds,
          qualityMode: effectiveQualityMode,
        });
        // Do not re-create paid upstream media merely because its saved receipt
        // was lost. Zero-credit upstream nodes (prompt, imageInput, videoInput,
        // uploadImage, local watermark removal, imageSelect, etc.) can safely re-run.
        const unavailable = scope.nodes.filter((node) => node.id !== nodeId
          && node.data.status === 'success'
          && isPaidProviderNodeKind(node.data.kind)
          && !plan.reuse.includes(node.id));
        if (plan.blocked.length || unavailable.length) {
          reportRetryFailure(
            'UPSTREAM_RECEIPT_MISSING',
            t(
              'Không thể thử lại riêng node này vì bước phía trước thiếu biên nhận kết quả hợp lệ. Hãy chạy lại từ bước trước hoặc dùng Chạy lại từ đầu.',
              'Cannot retry this node alone because an upstream step lacks a valid run receipt. Re-run from the upstream step or use Restart from beginning.',
            ),
            false,
          );
          return;
        }
        const required = scope.nodes.filter((node) => plan.run.includes(node.id));
        if (!required.some((node) => node.id === nodeId)) {
          reportRetryFailure(
            'RETRY_NOT_REQUIRED',
            t(
              'Node này hiện đã có kết quả hợp lệ hoặc không nằm trong phạm vi cần chạy lại.',
              'This node already has a valid result or does not need to be re-run.',
            ),
            false,
          );
          return;
        }
        for (const reqNode of required) {
          const capabilityBlock = checkDocumentedNodeCapability({ kind: reqNode.data.kind, config: reqNode.data.config });
          if (capabilityBlock) {
            setValidationIssues?.([`${capabilityBlock.code}: ${capabilityBlock.message}`]);
            reportRetryFailure(capabilityBlock.code, capabilityBlock.message, false);
            return;
          }
        }
        usedScopedFallback = true;
        runGenerationRef.current = { runId: PENDING_RUN_ID, projectId };
        setRunStatus('running');
        try {
          await getRuntime(runtimeRef).run(buildSpecs(scope.nodes, scope.edges), scope.edges, {
            ...sharedRunOptions,
            initialOutputs: plan.initialOutputs,
            initialCompleted: plan.initialCompleted,
            bypassCacheNodeIds: new Set([...plan.bypassCacheNodeIds, nodeId]),
          }, handleEvent);
        } catch (fallbackError) {
          const runtimeErr = fallbackError instanceof RuntimeError
            ? fallbackError
            : new RuntimeError('PROVIDER_ERROR', fallbackError instanceof Error ? fallbackError.message : String(fallbackError));
          reportRetryFailure(runtimeErr.code, runtimeErr.message, runtimeErr.retryable);
        }
        return;
      }
      if (isLiveRun(epochAtStart, runEpochRef.current, runGenerationRef.current, projectIdAtStart)) {
        const runtimeErr = error instanceof RuntimeError
          ? error
          : new RuntimeError('PROVIDER_ERROR', message);
        reportRetryFailure(runtimeErr.code, runtimeErr.message, runtimeErr.retryable);
      }
    }
  } finally {
    if (ctx.runStartingRef) ctx.runStartingRef.current = false;
  }
}
