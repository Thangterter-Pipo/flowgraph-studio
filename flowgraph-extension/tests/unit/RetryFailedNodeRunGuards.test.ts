import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hydrateNodeData, paletteSpecForKind, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { retryFailedNodeRun, type RunWorkflowExecutionContext } from '../../src/ui/studio/runWorkflowExecution';
import { buildRunModePlan, createRunReceipt, runNodeSignatures } from '../../src/ui/studio/workflowRunMode';
import { workflowRetrySnapshot } from '../../src/runtime/workflowSnapshot';
import { friendlyError } from '../../src/ui/studio/errorCopy';

describe('retryFailedNodeRun concurrency & reconciliation guards', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      setInterval: (fn: () => void, ms?: number) => setInterval(fn, ms),
      clearInterval: (id: number) => clearInterval(id),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('ignores concurrent retry click when runStartingRef.current is true or runStatus is running', async () => {
    const nodes: FlowNode[] = [{
      id: '0',
      type: 'flowNode',
      position: { x: 0, y: 0 },
      data: { ...hydrateNodeData(paletteSpecForKind('t2i')!), kind: 't2i', status: 'failed', config: { prompt: 'sky' } },
    }];
    const retryNode = vi.fn();
    const runStartingRef = { current: true };
    const ctxLockedByRef = {
      nodes,
      edges: [],
      setNodes: vi.fn(),
      connection: { isCanvasUnlocked: true, activeProject: { projectId: 'p1' } },
      activeWorkflowId: 'w1',
      runStatus: 'error',
      setRunStatus: vi.fn(),
      setRunError: vi.fn(),
      setRunFeedback: vi.fn(),
      runStartingRef,
      runtimeRef: { current: { retryNode } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext;

    await retryFailedNodeRun(ctxLockedByRef, '0');
    expect(retryNode).not.toHaveBeenCalled();

    runStartingRef.current = false;
    await retryFailedNodeRun({ ...ctxLockedByRef, runStatus: 'running' }, '0');
    expect(retryNode).not.toHaveBeenCalled();
  });

  it('resets runStartingRef.current in finally even when gate check or runtime fails', async () => {
    const nodes: FlowNode[] = [{
      id: '0',
      type: 'flowNode',
      position: { x: 0, y: 0 },
      data: { ...hydrateNodeData(paletteSpecForKind('t2i')!), kind: 't2i', status: 'failed', config: { prompt: 'sky' } },
    }];
    const runStartingRef = { current: false };
    const setRunStatus = vi.fn();
    const retryNode = vi.fn().mockRejectedValue(new Error('Network dropped'));
    const ctx = {
      nodes,
      edges: [],
      setNodes: vi.fn(),
      connection: { isCanvasUnlocked: true, activeProject: { projectId: 'p1' } },
      activeWorkflowId: 'w1',
      runStatus: 'error',
      setRunStatus,
      setRunError: vi.fn(),
      setRunFeedback: vi.fn(),
      runStartingRef,
      runtimeRef: { current: { retryNode } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext;

    await retryFailedNodeRun(ctx, '0');
    expect(runStartingRef.current).toBe(false);
    expect(retryNode).toHaveBeenCalledTimes(1);
    expect(setRunStatus).toHaveBeenLastCalledWith('error');
  });

  it('sets runError and error status on mismatched media reconciliation and prevents trailing success', async () => {
    let nodes: FlowNode[] = [{
      id: '0',
      type: 'flowNode',
      position: { x: 0, y: 0 },
      data: { ...hydrateNodeData(paletteSpecForKind('t2i')!), kind: 't2i', status: 'failed', config: { prompt: 'sky' } },
    }];
    const setRunStatus = vi.fn();
    const setRunError = vi.fn();
    const runStartingRef = { current: false };
    const retryNode = vi.fn(async (_id, _specs, _edges, _opts, emit) => {
      emit({
        type: 'node',
        nodeId: '0',
        state: 'success',
        runId: 'retry-1',
        projectId: 'p1',
        result: { type: 'image', mediaId: 'bad-id', projectId: 'other-project', previewUrl: '' },
      });
      emit({ type: 'run', state: 'success', runId: 'retry-1', projectId: 'p1' });
    });

    const ctx = {
      nodes,
      edges: [],
      setNodes: (updater: (prev: FlowNode[]) => FlowNode[]) => {
        nodes = updater(nodes);
      },
      connection: { isCanvasUnlocked: true, activeProject: { projectId: 'p1' } },
      activeWorkflowId: 'w1',
      runStatus: 'error',
      setRunStatus,
      setRunError,
      setRunFeedback: vi.fn(),
      runStartingRef,
      runtimeRef: { current: { retryNode } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext;

    await retryFailedNodeRun(ctx, '0');
    expect(runStartingRef.current).toBe(false);
    expect(setRunError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'MEDIA_MAPPING_PROJECT_MISMATCH', retryable: false }),
    );
    expect(setRunStatus).toHaveBeenCalledWith('error');
    expect(setRunStatus).not.toHaveBeenCalledWith('success');
  });

  it('allows scoped retry when zero-credit upstream (imageInput without receipt or unchanged watermark) precedes failed node, while still blocking unreceipted paid upstream', async () => {
    const imgIn: FlowNode = {
      id: 'img-in',
      type: 'flowNode',
      position: { x: 0, y: 0 },
      data: {
        ...hydrateNodeData(paletteSpecForKind('imageInput')!),
        kind: 'imageInput',
        status: 'success', // Dropped image upload sets status='success' without runReceipt
        config: { mediaId: 'flow-img-1', mediaType: 'IMAGE', projectId: 'p1' },
      },
    };
    const wm: FlowNode = {
      id: 'wm',
      type: 'flowNode',
      position: { x: 200, y: 0 },
      data: {
        ...hydrateNodeData(paletteSpecForKind('imageWatermarkRemove')!),
        kind: 'imageWatermarkRemove',
        status: 'success',
        config: {},
      },
    };
    const dl: FlowNode = {
      id: 'dl',
      type: 'flowNode',
      position: { x: 400, y: 0 },
      data: {
        ...hydrateNodeData(paletteSpecForKind('download')!),
        kind: 'download',
        status: 'failed',
        errorCode: 'MEDIA_FAILED',
        errorMessage: 'Download interrupted',
        config: {},
      },
    };
    const edges: FlowEdge[] = [
      { id: 'e1', source: 'img-in', sourceHandle: 'image', target: 'wm', targetHandle: 'image' },
      { id: 'e2', source: 'wm', sourceHandle: 'image', target: 'dl', targetHandle: 'media' },
    ];
    const sigs = runNodeSignatures([imgIn, wm, dl], edges, 'p1');
    wm.data.runReceipt = createRunReceipt(sigs.get('wm')!, {
      image: {
        type: 'image',
        value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'flow-img-1', projectId: 'p1', watermarkStatus: 'unchanged' },
      },
    });

    const plan = buildRunModePlan('continue', [imgIn, wm, dl], edges, 'p1');
    expect(plan.blocked).toEqual([]);
    expect(plan.run).toEqual(['img-in', 'wm', 'dl']);

    const retryNode = vi.fn().mockRejectedValueOnce(new Error('Node dl has no retryable failure.'));
    const run = vi.fn().mockResolvedValue(undefined);
    const setRunError = vi.fn();
    await retryFailedNodeRun({
      nodes: [imgIn, wm, dl],
      edges,
      setNodes: vi.fn(),
      connection: { isCanvasUnlocked: true, activeProject: { projectId: 'p1' }, account: { state: 'CONNECTED' }, flow: { state: 'READY', projectId: 'p1' } },
      activeWorkflowId: 'w1',
      qualityMode: 'MASTER',
      runStatus: 'error',
      setRunStatus: vi.fn(),
      setRunError,
      setRunFeedback: vi.fn(),
      setValidationIssues: vi.fn(),
      runStartingRef: { current: false },
      runtimeRef: { current: { retryNode, run } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext, 'dl');

    expect(run).toHaveBeenCalledTimes(1);
    expect(setRunError).not.toHaveBeenCalledWith(expect.objectContaining({ code: 'UPSTREAM_RECEIPT_MISSING' }));

    // Contrast: paid upstream t2i with status='success' and missing receipt MUST remain fail-closed
    const t2iBase = hydrateNodeData(paletteSpecForKind('t2i')!);
    const promptForPaid: FlowNode = {
      id: 'p-paid',
      type: 'flowNode',
      position: { x: -200, y: 0 },
      data: {
        ...hydrateNodeData(paletteSpecForKind('prompt')!),
        kind: 'prompt',
        status: 'success',
        config: { prompt: 'A cat' },
      },
    };
    const paidT2i: FlowNode = {
      id: 't2i-1',
      type: 'flowNode',
      position: { x: 0, y: 0 },
      data: {
        ...t2iBase,
        kind: 't2i',
        status: 'success',
        runReceipt: undefined,
        config: { ...t2iBase.config, promptSource: 'Input' },
      },
    };
    const dlPaid: FlowNode = { ...dl, id: 'dl-paid' };
    const paidEdges: FlowEdge[] = [
      { id: 'ep0', source: 'p-paid', sourceHandle: 'prompt', target: 't2i-1', targetHandle: 'prompt' },
      { id: 'ep1', source: 't2i-1', sourceHandle: 'image', target: 'dl-paid', targetHandle: 'media' },
    ];
    const setRunErrorPaid = vi.fn();
    const runPaid = vi.fn();
    await retryFailedNodeRun({
      nodes: [promptForPaid, paidT2i, dlPaid],
      edges: paidEdges,
      setNodes: vi.fn(),
      connection: { isCanvasUnlocked: true, activeProject: { projectId: 'p1' }, account: { state: 'CONNECTED' }, flow: { state: 'READY', projectId: 'p1' } },
      activeWorkflowId: 'w1',
      qualityMode: 'MASTER',
      runStatus: 'error',
      setRunStatus: vi.fn(),
      setRunError: setRunErrorPaid,
      setRunFeedback: vi.fn(),
      setValidationIssues: vi.fn(),
      runStartingRef: { current: false },
      runtimeRef: { current: { retryNode: vi.fn().mockRejectedValueOnce(new Error('No run session to retry.')), run: runPaid } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext, 'dl-paid');

    expect(runPaid).not.toHaveBeenCalled();
    expect(setRunErrorPaid).toHaveBeenCalledWith(expect.objectContaining({ code: 'UPSTREAM_RECEIPT_MISSING' }));
  });

  it('falls back to scoped retry when runtime.retryNode rejects due to unrelated branch validation or prior cancel, and resets skipped downstream + paused/cancelled runStatus', async () => {
    const promptOk: FlowNode = {
      id: 'p1',
      type: 'flowNode',
      position: { x: 0, y: 0 },
      data: { ...hydrateNodeData(paletteSpecForKind('prompt')!), kind: 'prompt', status: 'success', config: { prompt: 'cinematic forest' } },
    };
    const t2iFailBase = hydrateNodeData(paletteSpecForKind('t2i')!);
    const t2iFail: FlowNode = {
      id: 't1',
      type: 'flowNode',
      position: { x: 200, y: 0 },
      data: { ...t2iFailBase, kind: 't2i', status: 'failed', config: { ...t2iFailBase.config, promptSource: 'Input' } },
    };
    const dlSkipped: FlowNode = {
      id: 'd1',
      type: 'flowNode',
      position: { x: 400, y: 0 },
      data: { ...hydrateNodeData(paletteSpecForKind('download')!), kind: 'download', status: 'skipped', config: {} },
    };
    const unrelatedBroken: FlowNode = {
      id: 'u1',
      type: 'flowNode',
      position: { x: 0, y: 300 },
      data: { ...hydrateNodeData(paletteSpecForKind('i2v')!), kind: 'i2v', status: 'idle', config: {} },
    };
    let canvasNodes: FlowNode[] = [promptOk, t2iFail, dlSkipped, unrelatedBroken];
    const edges: FlowEdge[] = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 't1', targetHandle: 'prompt' },
      { id: 'e2', source: 't1', sourceHandle: 'image', target: 'd1', targetHandle: 'media' },
    ];
    const retryNode = vi.fn().mockRejectedValueOnce(new Error('Workflow validation failed — see the pre-run report.'));
    const run = vi.fn(async (_specs, _edges, _opts, emit) => {
      emit({
        type: 'node',
        nodeId: 't1',
        state: 'success',
        runId: 'retry-scoped-1',
        outputs: { image: { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'img-ok', projectId: 'p1' } } },
        result: { type: 'image', mediaId: 'img-ok', projectId: 'p1', previewUrl: '' },
      });
      emit({ type: 'run', state: 'success', runId: 'retry-scoped-1' });
    });
    const setRunStatus = vi.fn();

    await retryFailedNodeRun({
      nodes: canvasNodes,
      edges,
      setNodes: (updater: (prev: FlowNode[]) => FlowNode[]) => {
        canvasNodes = updater(canvasNodes);
      },
      connection: { isCanvasUnlocked: true, activeProject: { projectId: 'p1' }, account: { state: 'CONNECTED' }, flow: { state: 'READY', projectId: 'p1' } },
      activeWorkflowId: 'w1',
      qualityMode: 'MASTER',
      runStatus: 'error',
      setRunStatus,
      setRunError: vi.fn(),
      setRunFeedback: vi.fn(),
      setValidationIssues: vi.fn(),
      runStartingRef: { current: false },
      runtimeRef: { current: { retryNode, run } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext, 't1');

    expect(run).toHaveBeenCalledTimes(1);
    expect(setRunStatus).toHaveBeenLastCalledWith('success');
    expect(canvasNodes.find((n) => n.id === 'd1')?.data.status).toBe('idle');

    // Verify paused event never leaves runStatus stuck at 'running'
    const setRunStatusPaused = vi.fn();
    const retryPaused = vi.fn(async (_id, _specs, _edges, _opts, emit) => {
      emit({ type: 'run', state: 'paused', runId: 'retry-pause-1', pausedStage: 1 });
    });
    await retryFailedNodeRun({
      nodes: [promptOk, t2iFail],
      edges: [edges[0]],
      setNodes: vi.fn(),
      connection: { isCanvasUnlocked: true, activeProject: { projectId: 'p1' }, account: { state: 'CONNECTED' }, flow: { state: 'READY', projectId: 'p1' } },
      activeWorkflowId: 'w1',
      qualityMode: 'MASTER',
      runStatus: 'error',
      setRunStatus: setRunStatusPaused,
      setRunError: vi.fn(),
      setRunFeedback: vi.fn(),
      runStartingRef: { current: false },
      runtimeRef: { current: { retryNode: retryPaused } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext, 't1');

    expect(setRunStatusPaused).toHaveBeenLastCalledWith('ready');
  });

  it('uses fresh reconciled account/flow after locked gate recovery, ignores transient UI keys in retrySnapshot, and offers secondary RETRY on AUTH_EXPIRED / NO_FLOW_TAB', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    });

    const pNode: FlowNode = {
      id: 'p1',
      type: 'flowNode',
      position: { x: 0, y: 0 },
      data: { ...hydrateNodeData(paletteSpecForKind('prompt')!), kind: 'prompt', status: 'failed', config: { prompt: 'hello' } },
    };
    const retryNode = vi.fn().mockResolvedValue(undefined);
    await retryFailedNodeRun({
      nodes: [pNode],
      edges: [],
      setNodes: vi.fn(),
      connection: {
        isCanvasUnlocked: false,
        runBlockReason: { code: 'AUTH_EXPIRED', message: 'Expired' },
        activeProject: { projectId: 'p1', projectName: 'P1', selectedAt: '2026-12-11T00:00:00Z' },
        account: { state: 'SESSION_EXPIRED' },
        flow: { state: 'DISCONNECTED' },
        refreshAccount: vi.fn(async () => {
          store.set('flowgraph.accountStatus', JSON.stringify({ state: 'CONNECTED' }));
        }),
        refreshFlow: vi.fn(async () => {
          store.set('flowgraph.flowStatus', JSON.stringify({ state: 'READY', url: 'https://labs.google/fx/tools/flow/project/p1', projectId: 'p1' }));
        }),
      },
      activeWorkflowId: 'w1',
      qualityMode: 'MASTER',
      runStatus: 'error',
      setRunStatus: vi.fn(),
      setRunError: vi.fn(),
      setRunFeedback: vi.fn(),
      runStartingRef: { current: false },
      runtimeRef: { current: { retryNode } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext, 'p1');

    expect(retryNode).toHaveBeenCalledWith(
      'p1',
      expect.any(Array),
      [],
      expect.objectContaining({
        account: { state: 'CONNECTED' },
        flow: expect.objectContaining({ state: 'READY', projectId: 'p1' }),
      }),
      expect.any(Function),
    );

    // workflowRetrySnapshot ignores transient UI keys
    const snapA = workflowRetrySnapshot([{ id: '1', kind: 't2i', config: { prompt: 'sky', signedPreviewUrl: 'https://a' }, inputs: [], outputs: [] }], []);
    const snapB = workflowRetrySnapshot([{ id: '1', kind: 't2i', config: { prompt: 'sky', signedPreviewUrl: 'https://b', flowMode: 'IMAGE' }, inputs: [], outputs: [] }], []);
    expect(snapA).toBe(snapB);

    // AUTH_EXPIRED & NO_FLOW_TAB keep primary tab action and add secondary RETRY
    expect(friendlyError('', 'AUTH_EXPIRED').secondaryAction?.kind).toBe('RETRY');
    expect(friendlyError('', 'NO_FLOW_TAB').secondaryAction?.kind).toBe('RETRY');
  });
});
