import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hydrateNodeData, paletteSpecForKind, type FlowNode } from '../../src/ui/studio/model';
import { retryFailedNodeRun, type RunWorkflowExecutionContext } from '../../src/ui/studio/runWorkflowExecution';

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
});
