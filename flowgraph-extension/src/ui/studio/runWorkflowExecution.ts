// runWorkflowExecution.ts — Studio run/stop/retry orchestration (extracted from main.tsx).
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { FlowGraphSettings } from './SettingsModal';
import type { FlowEdge, FlowNode, RunStatus } from './model';
import { capabilityFor } from './capabilities';
import { syncValuesForNode } from './studioHelpers';
import type { StudioConnection } from './useStudioConnection';
import { computeRunBlockReason } from './useStudioConnection';
import {
  buildRunModePlan,
  collectKeyframeNodeIds,
  createRunReceipt,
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
import { reconcileRuntimeNodeEvent } from './nodeMediaReconciliation';
import { WorkflowRuntime, type RuntimeEvent } from '../../runtime/WorkflowRuntime';
import { RuntimeError } from '../../runtime/RuntimeError';
import { supportedKinds } from '../../runtime/executors';
import { runPreflightCheck, type ProviderSnapshot } from '../../engine/WorkflowPreflightEngine';
import { workflowRetrySnapshot } from '../../runtime/workflowSnapshot';
import type { FlowSyncController } from '../../shared/sync/FlowSyncController';
import type { SyncNodeKind } from '../../shared/sync/SyncCapabilityRegistry';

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
  setCreditsAfter: Dispatch<SetStateAction<number | undefined>>;
  setLiveEvents: Dispatch<SetStateAction<Array<RuntimeEvent & { timestamp: number; kind: string; projectId: string; workflowId: string }>>>;
  setConfirmRerun: Dispatch<SetStateAction<string[]>>;
  setExperimentalGate: Dispatch<SetStateAction<{ open: boolean; failureMode: boolean }>>;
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
): Promise<{ unlocked: boolean; block: ReturnType<typeof computeRunBlockReason> }> {
  let unlocked = connection.isCanvasUnlocked;
  let block = connection.runBlockReason;
  if (!unlocked) {
    try {
      console.log('[runWorkflow] Gate locked. Attempting bounded live health reconciliation...');
      await Promise.all([connection.refreshAccount(), connection.refreshFlow()]);
      const freshAccountRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('flowgraph.accountStatus') : null;
      const freshFlowRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('flowgraph.flowStatus') : null;
      const freshAccount = freshAccountRaw ? JSON.parse(freshAccountRaw) : connection.account;
      const freshFlow = freshFlowRaw ? JSON.parse(freshFlowRaw) : connection.flow;
      block = computeRunBlockReason(freshAccount, freshFlow, connection.activeProject, runStatusForGate);
      unlocked = block === null;
    } catch (err) {
      console.warn('[runWorkflow] Reconciliation failed, proceeding with displayed gate:', err);
    }
  }
  return { unlocked, block };
}

export async function executeRunWorkflow(
  ctx: RunWorkflowExecutionContext,
  failureMode = false,
  allowExperimental = false,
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
    setExperimentalGate,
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
    const runPlan = buildRunModePlan(mode, nodes, edges, activeProjectId, { verifiedLocalArtifactIds });
    if (mode === 'restart') {
      runPlan.run = nodes.map((n) => n.id);
      runPlan.bypassCacheNodeIds = new Set(runPlan.run);
      runPlan.blocked = [];
      runPlan.blockReason = undefined;
    }

    const { unlocked: currentUnlocked, block: currentBlock } = await reconcileLockedGateBeforeRun(connection, runStatus);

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
      const block = currentBlock || { code: 'GATE_LOCKED', message: 'Canvas đang bị khóa' };
      console.warn('[runWorkflow] Blocked after reconciliation check:', block);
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

    const report = validateWorkflowGraph(nodes, edges, connection.activeProject?.projectId);
    console.log('[runWorkflow] Validation report:', report);
    (window as unknown as { __lastValidationReport?: unknown }).__lastValidationReport = report;
    setValidationIssues(report.errors.map((issue) => `${issue.code}: ${issue.message}`));
    if (!report.valid) {
      console.warn('[runWorkflow] Validation failed:', report.errors);
      const firstError = report.errors[0];
      const nodeObj = firstError?.nodeIds?.[0] ? nodes.find((n) => n.id === firstError.nodeIds![0]) : null;
      const nodeName = nodeObj?.data?.title || nodeObj?.data?.kind || 'Node';
      const specificMessage = firstError
        ? `[${nodeName}] ${firstError.message}`
        : 'Quy trình còn lỗi kết nối, vui lòng kiểm tra các cổng bắt buộc.';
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
          ? 'Tất cả ảnh Keyframe đã sẵn sàng. Hãy kiểm tra trên canvas rồi bấm Chạy để render video Veo 3.1.'
          : 'Không có công việc cần chạy. Các đầu ra hiện tại vẫn hợp lệ.',
      );
      return;
    }
    if (!allowExperimental && !settings.skipExperimentalPrompt && nodes.some((node) => runPlan.run.includes(node.id) && capabilityFor(node.data.kind).experimental)) {
      pendingRunModeRef.current = mode;
      setExperimentalGate({ open: true, failureMode });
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
      provider: { accountState: connection.account.state, flowState: connection.flow.state, projectId: connection.flow.projectId, credits: connection.credits?.credits, serviceTier: connection.credits?.serviceTier },
      probeProvider: ctx.preflightProbe, completedNodeIds: runPlan.initialCompleted,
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
        console.warn('[runWorkflow] Non-blocking preflight exception:', err);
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
    setCreditsAfter(connection.credits?.credits);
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

    const specs = buildSpecs(nodes, edges);
    const runEvents: RuntimeEvent[] = [];
    setLiveEvents([]);
    const { transport, stickyFlowUi } = resolveRunTransport(forceTransport, localStorage);
    if (stickyFlowUi) setRunFeedback('Google Flow vừa từ chối đường gửi batch, lần chạy này tự dùng giao diện Flow (Flow UI).');
    let batchRefusalNoted = false;
    const noteBatchRefusal = (error: { code?: string; reason?: string; message?: string } | undefined) => {
      if (batchRefusalNoted || transport === 'FLOW_UI' || !isBatchRefusal(error)) return;
      batchRefusalNoted = true;
      markBatchRefused(localStorage);
      setRunFeedback('Lần chạy tiếp theo sẽ tự dùng giao diện Flow (Flow UI). Node lỗi không được gửi lại tự động.');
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
          console.warn('[FlowGraph] Media reconciliation blocked invalid success', {
            nodeId: event.nodeId, runId: event.runId, code: mapping.code,
          });
        }
        if (event.error) {
          lastForwardedNodeError = event.error;
          noteBatchRefusal(event.error);
        }
        if (event.creditsUsed !== undefined) {
          setCreditsAfter((value) => (value ?? creditsBefore ?? 0) - event.creditsUsed!);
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
        if (event.state === 'failed') setRunStatus('error');
        if (event.state === 'cancelled') setRunStatus('ready');
        if (event.state === 'paused') {
          setNodes((current) => current.map((n) => (
            n.data.status === 'queued' ? { ...n, data: { ...n.data, status: 'idle' } } : n
          )));
          setRunStatus('ready');
          setRunFeedback('Đã tạo xong ảnh Keyframe (0 credit video). Kiểm tra ảnh trên canvas rồi bấm Chạy để render Veo 3.1.');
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
    const startedAt = new Date().toISOString();
    try {
      await getRuntime(runtimeRef).run(
        specs,
        edges,
        {
          workflowId: activeWorkflowId,
          activeProject: connection.activeProject!,
          account: connection.account,
          flow: connection.flow,
          bypassCacheNodeIds,
          initialOutputs,
          initialCompleted,
          concurrency: qualityMode === 'DRAFT' ? 4 : 1,
          flowUiPipeline: settings.flowUiPipeline === true,
          pauseAfterImageStage: settings.pauseAfterImageStage === true,
          stopAfterImageStage: mode === 'keyframes',
          transportPreference: transport,
          qualityMode,
        },
        emit,
      );
    } catch (error) {
      if (isLiveRun(epochAtStart, runEpochRef.current, runGenerationRef.current, projectIdAtStart)) {
        const runtimeError = error instanceof RuntimeError
          ? error
          : new RuntimeError('PROVIDER_ERROR', error instanceof Error ? error.message : String(error));
        noteBatchRefusal(runtimeError);
        const isUnusual = runtimeError.reason === 'PUBLIC_ERROR_UNUSUAL_ACTIVITY'
          || runtimeError.message.includes('PUBLIC_ERROR_UNUSUAL_ACTIVITY');
        const displayMessage = isUnusual
          ? 'Google Flow từ chối yêu cầu do phát hiện hoạt động bất thường (UNUSUAL_ACTIVITY). Hãy bấm mũi tên ở nút Chạy và chọn "Chạy qua Giao diện Flow (Flow UI)" để tiếp tục.'
          : runtimeError.message;
        setRunError({
          code: runtimeError.code,
          message: displayMessage,
          retryable: runtimeError.retryable,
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
    const {
      nodes,
      edges,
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
      setRunError?.({ code, message, retryable });
      setRunFeedback?.(message);
      setRunStatus('error');
    };

    const { unlocked: retryUnlocked, block: retryBlock } = await reconcileLockedGateBeforeRun(connection, ctx.runStatus);
    if (!retryUnlocked) {
      const block = retryBlock ?? {
        code: 'GATE_LOCKED',
        message: 'Canvas đang bị khóa. Hãy kết nối Google Flow và chọn đúng dự án trước khi thử lại node.',
      };
      reportRetryFailure(block.code, block.message, true);
      return;
    }

    const projectIdAtStart = connection.activeProject?.projectId;
    if (!projectIdAtStart) {
      reportRetryFailure('PROJECT_REQUIRED', 'Chưa chọn dự án Google Flow nên chưa thể thử lại node này.', true);
      return;
    }

    const effectiveQualityMode = qualityMode ?? 'MASTER';
    const flowUiPipeline = settings?.flowUiPipeline === true;
    const storage = typeof localStorage !== 'undefined' ? localStorage : undefined;
    const { transport: transportPreference } = storage
      ? resolveRunTransport(undefined, storage)
      : { transport: undefined };
    const sharedRunOptions = {
      workflowId: activeWorkflowId,
      activeProject: connection.activeProject!,
      account: connection.account,
      flow: connection.flow,
      concurrency: effectiveQualityMode === 'DRAFT' ? 4 : 1,
      flowUiPipeline,
      transportPreference,
      qualityMode: effectiveQualityMode,
    };

    setRunError?.(undefined);
    setRunFeedback?.('');
    const signatures = runNodeSignatures(nodes, edges, projectIdAtStart);
    const epochAtStart = ++runEpochRef.current;
    runGenerationRef.current = { runId: PENDING_RUN_ID, projectId: projectIdAtStart };
    setRunStatus('running');
    const specs = buildSpecs(nodes, edges);
    let reconciliationFailed = false;
    const handleEvent = (event: RuntimeEvent) => {
      if (!acceptRuntimeEvent(event, projectIdAtStart, runGenerationRef.current, epochAtStart, runEpochRef.current)) return;
      if (runGenerationRef.current?.runId === PENDING_RUN_ID && event.runId) {
        runGenerationRef.current = { runId: event.runId, projectId: projectIdAtStart };
      }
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
        if (event.state === 'success' && !reconciliationFailed) setRunStatus('success');
        if (event.state === 'failed') setRunStatus('error');
      }
    };
    try {
      await getRuntime(runtimeRef).retryNode(nodeId, specs, edges, sharedRunOptions, handleEvent);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/No run session to retry|has no retryable failure|Workflow graph or config changed/.test(message)) {
        // A reloaded Studio has no in-memory retry session. Re-run only this
        // failed node and its upstream dependencies, never the entire graph:
        // unrelated incomplete I2V/video nodes must not block T2I retry.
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
              ? `Không thể thử lại node vì thiếu điều kiện đầu vào: [${label}] ${firstError.message}`
              : 'Không thể thử lại node vì đồ thị đầu vào còn lỗi kết nối.',
            false,
          );
          return;
        }
        const verifiedLocalArtifactIds = await verifyReceiptLocalArtifacts(scope.nodes, projectId);
        const plan = buildRunModePlan('continue', scope.nodes, scope.edges, projectId, { verifiedLocalArtifactIds });
        // Do not re-create paid upstream media merely because its saved receipt
        // was lost. Such a case requires an explicit broader run confirmation.
        const unavailable = scope.nodes.filter((node) => node.id !== nodeId
          && node.data.status === 'success'
          && node.data.kind !== 'prompt'
          && !plan.reuse.includes(node.id));
        if (plan.blocked.length || unavailable.length) {
          reportRetryFailure(
            'UPSTREAM_RECEIPT_MISSING',
            'Không thể thử lại riêng node này vì bước phía trước thiếu biên nhận kết quả hợp lệ. Hãy chạy lại từ bước trước hoặc dùng Chạy lại từ đầu.',
            false,
          );
          return;
        }
        const required = scope.nodes.filter((node) => plan.run.includes(node.id));
        if (!required.some((node) => node.id === nodeId)) {
          reportRetryFailure(
            'RETRY_NOT_REQUIRED',
            'Node này hiện đã có kết quả hợp lệ hoặc không nằm trong phạm vi cần chạy lại.',
            false,
          );
          return;
        }
        runGenerationRef.current = { runId: PENDING_RUN_ID, projectId };
        setRunStatus('running');
        try {
          await getRuntime(runtimeRef).run(buildSpecs(scope.nodes, scope.edges), scope.edges, {
            ...sharedRunOptions,
            initialOutputs: plan.initialOutputs,
            initialCompleted: plan.initialCompleted,
            bypassCacheNodeIds: new Set([nodeId]),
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
