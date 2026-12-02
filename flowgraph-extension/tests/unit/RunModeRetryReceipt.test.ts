import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as runMode from '../../src/ui/studio/workflowRunMode';
import { hydrateNodeData, paletteSpecForKind, type FlowNode } from '../../src/ui/studio/model';
import { persistWorkflow, restoreWorkflow } from '../../src/ui/studio/workflowPersistence';
import { retryFailedNodeRun, type RunWorkflowExecutionContext } from '../../src/ui/studio/runWorkflowExecution';

describe('main retry receipt integration', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      setInterval: (fn: () => void, ms?: number) => setInterval(fn, ms),
      clearInterval: (id: number) => clearInterval(id),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists exact retry and resumed outputs with start signatures, then Continue reuses both', async () => {
    let nodes: FlowNode[] = ['t2i', 'download'].map((kind, i) => ({
      id: String(i), type: 'flowNode', position: { x: 0, y: 0 },
      data: { ...hydrateNodeData(paletteSpecForKind(kind)!), kind, status: 'failed', config: { prompt: 'boat' } },
    }));
    const edges = [{ id: 'e', source: '0', sourceHandle: 'image', target: '1', targetHandle: 'media' }];
    const signatures = runMode.runNodeSignatures(nodes, edges, 'p');
    const media = { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'exact-provider-id', projectId: 'p', previewUrl: 'https://transient.invalid', uri: 'blob:gone' };
    const outputs = [{ image: { type: 'image', value: media } }, { file: { type: 'file', value: 'boat.png' } }];
    const generate = vi.fn();
    const retryNode = vi.fn(async (_id, _specs, _edges, _opts, emit) => {
      generate();
      outputs.forEach((out, i) => emit({ type: 'node', nodeId: String(i), state: 'success', runId: 'retry-1', projectId: 'p', outputs: out,
        ...(i === 0 ? { result: { type: 'image', mediaId: 'lossy-ui-result', previewUrl: '' } } : {}) }));
      emit({ type: 'run', state: 'success', runId: 'retry-1', projectId: 'p' });
    });
    const ctx = {
      nodes,
      edges,
      setNodes: (update: (current: FlowNode[]) => FlowNode[]) => { nodes = update(nodes); },
      connection: { isCanvasUnlocked: true, activeProject: { projectId: 'p' } },
      activeWorkflowId: 'w',
      setRunStatus: vi.fn(),
      setElapsed: vi.fn(),
      timerRef: { current: null },
      runtimeRef: { current: { retryNode } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext;
    await retryFailedNodeRun(ctx, '0');
    expect(retryNode).toHaveBeenCalledOnce();
    nodes.forEach((n, i) => expect(n.data.runReceipt).toEqual({ signature: signatures.get(n.id), outputs:
      i === 0
        ? { image: { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'exact-provider-id', projectId: 'p' } } }
        : { file: { type: 'file', value: 'boat.png' } },
    }));
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    persistWorkflow(nodes, edges, 'w', 'Retry', { projectId: 'p', projectName: 'P' }, storage);
    const restored = restoreWorkflow('p', 'w', storage);
    const plan = runMode.buildRunModePlan('continue', restored.nodes, restored.edges, 'p');
    expect(plan.blocked).toEqual([]);
    expect(plan.run).toEqual([]);
    expect(plan.reuse).toEqual(['0', '1']);
    expect(generate).toHaveBeenCalledOnce();
    expect(JSON.stringify([...values.values()])).not.toMatch(/transient.invalid|blob:gone/);
  });
});
