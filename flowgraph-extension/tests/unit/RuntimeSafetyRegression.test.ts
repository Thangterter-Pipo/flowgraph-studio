import { describe, expect, it, vi } from 'vitest';
import { WorkflowRuntime, resolveEffectiveConcurrency, type RuntimeRunOptions, type RuntimeEvent } from '../../src/runtime/WorkflowRuntime';
import { resolveEffectiveConcurrencyForStage } from '../../src/runtime/executionPolicy';
import { RuntimeError } from '../../src/runtime/RuntimeError';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import type { NodeSpecForValidation } from '../../src/runtime/GraphValidator';
import type { NodeExecutor } from '../../src/engine/execution/NodeExecutor';
import { portsForKind } from '../../src/ui/studio/ports';

const options: RuntimeRunOptions = { workflowId: 'safety', activeProject: { projectId: 'p1', projectName: 'Test', selectedAt: '' }, account: { state: 'CONNECTED' }, flow: { state: 'READY', projectId: 'p1' }, bypassCache: true, concurrency: 4 };
function graph(kind = 't2v') {
  const nodes: NodeSpecForValidation[] = ['a', 'b'].flatMap((id): NodeSpecForValidation[] => [
    { id: `p-${id}`, kind: 'prompt', config: { prompt: id }, ...portsForKind('prompt') },
    { id, kind, config: { model: 'Veo 3.1 - Lite', usageKey: 'veo_3_1_t2v_lite' }, ...portsForKind(kind) },
  ]);
  const edges = ['a', 'b'].map((id) => ({ id, source: `p-${id}`, sourceHandle: 'prompt', target: id, targetHandle: 'prompt' }));
  return { nodes, edges };
}
function adapterWith(generate: GoogleFlowAdapter['generate']) {
  return { generate, cancel: vi.fn(async () => ({})) } as unknown as GoogleFlowAdapter;
}
function executorMap(runtime: WorkflowRuntime) {
  return (runtime as unknown as { executors: Map<string, NodeExecutor> }).executors;
}

describe('runtime provider safety', () => {
  it.each(['imageInput', 'uploadImage', 'download', 'prompt', 'preview'])('only parallelizes provider-independent %s operations', async (kind) => {
    const runtime = new WorkflowRuntime(adapterWith(vi.fn()));
    // Instrument scheduling independently of upload storage and browser download.
    vi.spyOn(runtime, 'validate').mockReturnValue({ valid: true, errors: [], warnings: [] });
    let active = 0; let peak = 0; let calls = 0;
    executorMap(runtime).set(kind, { kind, validate: () => ({ valid: true, errors: [] }), execute: async () => {
      calls++; active++; peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 10)); active--;
      return { outputs: {} };
    } });
    const nodes = ['a', 'b'].map((id) => ({ id, kind, config: {}, inputs: [], outputs: [] }));
    await runtime.run(nodes, [], options, () => {});
    expect(calls).toBe(2);
    expect(peak).toBe(kind === 'prompt' || kind === 'preview' ? 2 : 1);
  });

  it.each(['retryNode', 'retryFailed'] as const)('preserves graph/project/cancel guards at %s', async (entry) => {
    const generate = vi.fn<GoogleFlowAdapter['generate']>(async () => { throw new RuntimeError('AUTH_EXPIRED', 'pre-submit'); });
    const runtime = new WorkflowRuntime(adapterWith(generate)); const { nodes, edges } = graph();
    await expect(runtime.run(nodes, edges, options, () => {})).rejects.toThrow();
    const retry = (nextNodes = nodes, nextOptions = options) => entry === 'retryNode'
      ? runtime.retryNode('a', nextNodes, edges, nextOptions, () => {})
      : runtime.retryFailed(nextNodes, edges, nextOptions, () => {});
    await expect(retry(nodes.map((n) => n.id === 'p-a' ? { ...n, config: { prompt: 'changed' } } : n))).rejects.toThrow('changed');
    await expect(retry(nodes, { ...options, activeProject: { ...options.activeProject, projectId: 'other' } })).rejects.toThrow('project');
    await runtime.cancel();
    await expect(retry()).rejects.toThrow();
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('fails closed on timeout even when an older provider executor allows it', async () => {
    const runtime = new WorkflowRuntime(adapterWith(vi.fn())); const { nodes, edges } = graph();
    const executor = executorMap(runtime).get('t2v')!;
    executor.retryable = vi.fn(() => true);
    const execute = vi.spyOn(executor, 'execute').mockRejectedValue(new RuntimeError('TIMEOUT', 'unknown acceptance'));
    await expect(runtime.run(nodes, edges, options, () => {})).rejects.toThrow();
    await expect(runtime.retryFailed(nodes, edges, options, () => {})).rejects.toThrow('retryable');
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it.each([
    {}, { qualityMode: 'DRAFT' as const }, { transportPreference: 'BATCH_RPC' as const },
  ])('serializes independent real T2V executors when flowUiPipeline is disabled: %j', async (mode) => {
    let active = 0; let peak = 0;
    const generate = vi.fn<GoogleFlowAdapter['generate']>(async (payload) => {
      active++; peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active--;
      return { mediaId: `video-${payload.prompt}`, type: 'VIDEO', projectId: payload.projectId, completedViaUi: true };
    });
    const runtime = new WorkflowRuntime(adapterWith(generate));
    const { nodes, edges } = graph(); const events: RuntimeEvent[] = [];
    await runtime.run(nodes, edges, { ...options, ...mode }, (event) => events.push(event));
    expect(generate).toHaveBeenCalledTimes(2);
    expect(peak).toBe(1);
    for (const id of ['a', 'b']) expect(events).toContainEqual(expect.objectContaining({ type: 'node', nodeId: id, state: 'success', result: expect.objectContaining({ mediaId: `video-${id}`, projectId: 'p1' }) }));
  });

  it.each(['t2v', 'reference', 'i2v'] as const)('pipelines up to 2 independent %s executors with flowUiPipeline enabled and attributes outputs', async (kind) => {
    let active = 0; let peak = 0;
    const generate = vi.fn<GoogleFlowAdapter['generate']>(async (payload) => {
      expect(payload.flowUiPipeline).toBe(true);
      active++; peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      active--;
      return { mediaId: `video-${payload.prompt}`, type: 'VIDEO', projectId: payload.projectId, completedViaUi: true };
    });
    const runtime = new WorkflowRuntime(adapterWith(generate));
    const ids = ['a', 'b', 'c'];
    const usageKey = kind === 'reference' ? 'abra_r2v_5s' : kind === 'i2v' ? 'abra_i2v_5s' : 'veo_omni_flash_5s';
    const nodes: NodeSpecForValidation[] = [
      ...(kind === 't2v' ? [] : [{ id: 'img', kind: 'imageInput', config: { mediaId: 'seed-img-1', mediaType: 'IMAGE', projectId: 'p1' }, ...portsForKind('imageInput') }]),
      ...ids.flatMap((id): NodeSpecForValidation[] => [
        { id: `p-${id}`, kind: 'prompt', config: { prompt: id }, ...portsForKind('prompt') },
        { id, kind, config: { model: 'Omni 1.2 Flash', usageKey, duration: '5 seconds', aspectRatio: '9:16 (Portrait)' }, ...portsForKind(kind) },
      ]),
    ];
    const edges = [
      ...ids.map((id) => ({ id: `pe-${id}`, source: `p-${id}`, sourceHandle: 'prompt', target: id, targetHandle: 'prompt' })),
      ...(kind === 'reference'
        ? ids.map((id) => ({ id: `re-${id}`, source: 'img', sourceHandle: 'image', target: id, targetHandle: 'references' }))
        : kind === 'i2v'
          ? ids.map((id) => ({ id: `ie-${id}`, source: 'img', sourceHandle: 'image', target: id, targetHandle: 'image' }))
          : []),
    ];
    const events: RuntimeEvent[] = [];
    await runtime.run(nodes, edges, { ...options, flowUiPipeline: true, concurrency: 4 }, (event) => events.push(event));
    expect(generate).toHaveBeenCalledTimes(3);
    expect(peak).toBe(2);
    for (const id of ids) {
      expect(events).toContainEqual(expect.objectContaining({
        type: 'node',
        nodeId: id,
        state: 'success',
        result: expect.objectContaining({ mediaId: `video-${id}`, projectId: 'p1' }),
      }));
    }
  });

  it('pauses cleanly after Stage 1 image anchor when pauseAfterImageStage is true and resumes Stage 2 on continue', async () => {
    const generate = vi.fn<GoogleFlowAdapter['generate']>(async (payload) => {
      if (payload.kind === 't2i') return { mediaId: 'anchor-img-1', type: 'IMAGE', projectId: 'p1', completedViaUi: true };
      return { mediaId: `video-${payload.prompt}`, type: 'VIDEO', projectId: 'p1', completedViaUi: true };
    });
    const runtime = new WorkflowRuntime(adapterWith(generate));
    const nodes: NodeSpecForValidation[] = [
      { id: 'pa', kind: 'prompt', config: { prompt: 'anchor' }, ...portsForKind('prompt') },
      { id: 'anc', kind: 't2i', config: { model: '🍌 Nano Banana 2', aspectRatio: '9:16 (Portrait)' }, ...portsForKind('t2i') },
      { id: 'pv', kind: 'prompt', config: { prompt: 'shot1' }, ...portsForKind('prompt') },
      { id: 'vid', kind: 'reference', config: { model: 'Omni 1.2 Flash', usageKey: 'abra_r2v_5s', duration: '5 seconds', aspectRatio: '9:16 (Portrait)' }, ...portsForKind('reference') },
    ];
    const edges = [
      { id: 'e1', source: 'pa', sourceHandle: 'prompt', target: 'anc', targetHandle: 'prompt' },
      { id: 'e2', source: 'pv', sourceHandle: 'prompt', target: 'vid', targetHandle: 'prompt' },
      { id: 'e3', source: 'anc', sourceHandle: 'image', target: 'vid', targetHandle: 'references' },
    ];
    const firstEvents: RuntimeEvent[] = [];
    await runtime.run(nodes, edges, { ...options, pauseAfterImageStage: true }, (event) => firstEvents.push(event));
    expect(generate).toHaveBeenCalledTimes(1);
    expect(firstEvents).toContainEqual(expect.objectContaining({ type: 'run', state: 'paused', pausedStage: 1 }));
    expect(firstEvents.some((e) => e.type === 'node' && e.nodeId === 'vid')).toBe(false);

    const anchorOut = firstEvents.find((e) => e.type === 'node' && e.nodeId === 'anc' && e.state === 'success') as Extract<RuntimeEvent, { type: 'node' }>;
    const secondEvents: RuntimeEvent[] = [];
    await runtime.run(nodes, edges, {
      ...options,
      pauseAfterImageStage: true,
      initialCompleted: new Set(['pa', 'anc', 'pv']),
      initialOutputs: new Map([
        ['pa', { prompt: { type: 'text', value: 'anchor' } }],
        ['anc', anchorOut.outputs!],
        ['pv', { prompt: { type: 'text', value: 'shot1' } }],
      ]),
    }, (event) => secondEvents.push(event));
    expect(generate).toHaveBeenCalledTimes(2);
    expect(secondEvents).toContainEqual(expect.objectContaining({ type: 'node', nodeId: 'vid', state: 'success' }));
    expect(secondEvents).toContainEqual(expect.objectContaining({ type: 'run', state: 'success' }));
  });

  it.each([NaN, Infinity, -Infinity, 0.5, -1, 2.9])('normalizes worker request %s to safe integers', (requested) => {
    expect(resolveEffectiveConcurrency(requested)).toBe(1);
    for (const stage of [0, 1, 2, 3, 4, 99]) {
      const count = resolveEffectiveConcurrencyForStage(stage, requested, { allowBurst: true, maxBurst: Infinity });
      expect(Number.isInteger(count)).toBe(true); expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBeLessThanOrEqual(stage === 0 ? 8 : stage === 4 ? 4 : 1);
    }
  });

  it.each(['retryNode', 'retryFailed'] as const)('blocks accepted-then-timeout through %s', async (entry) => {
    let submissions = 0;
    const generate = vi.fn<GoogleFlowAdapter['generate']>(async () => {
      submissions++;
      throw new RuntimeError('TIMEOUT', 'Accepted but attribution timed out');
    });
    const runtime = new WorkflowRuntime(adapterWith(generate));
    const { nodes, edges } = graph(); const events: RuntimeEvent[] = [];
    await expect(runtime.run(nodes, edges, options, (e) => events.push(e))).rejects.toThrow();
    expect(events.filter((e) => e.type === 'node' && e.state === 'failed')).toEqual([
      expect.objectContaining({ error: expect.objectContaining({ retryable: false }) }),
      expect.objectContaining({ error: expect.objectContaining({ retryable: false }) }),
    ]);
    if (entry === 'retryNode') await expect(runtime.retryNode('a', nodes, edges, options, () => {})).rejects.toThrow('retryable');
    else await expect(runtime.retryFailed(nodes, edges, options, () => {})).rejects.toThrow('retryable');
    expect(submissions).toBe(2);
  });

  it.each(['retryNode', 'retryFailed'] as const)('allows rejected pre-submit auth through %s without rerunning upstream', async (entry) => {
    let blocked = true; let submissions = 0;
    const generate = vi.fn<GoogleFlowAdapter['generate']>(async (payload) => {
      if (blocked) throw new RuntimeError('AUTH_EXPIRED', 'Rejected before submit');
      submissions++;
      return { mediaId: `video-${payload.prompt}`, type: 'VIDEO', projectId: payload.projectId, completedViaUi: true };
    });
    const runtime = new WorkflowRuntime(adapterWith(generate)); const { nodes, edges } = graph();
    await expect(runtime.run(nodes, edges, options, () => {})).rejects.toThrow();
    blocked = false; const events: RuntimeEvent[] = [];
    if (entry === 'retryNode') {
      await expect(runtime.retryNode('a', nodes, edges, options, (e) => events.push(e))).rejects.toThrow();
      expect(submissions).toBe(1);
    } else {
      await runtime.retryFailed(nodes, edges, options, (e) => events.push(e));
      expect(submissions).toBe(2);
    }
    expect(events.some((e) => e.type === 'node' && e.nodeId.startsWith('p-') && e.state === 'running')).toBe(false);
  });

  it('rechecks executor veto at retry entry and never retries an already successful node', async () => {
    const generate = vi.fn<GoogleFlowAdapter['generate']>(async (payload) => ({ mediaId: payload.prompt!, projectId: 'p1', type: 'VIDEO', completedViaUi: true }));
    const runtime = new WorkflowRuntime(adapterWith(generate)); const { nodes, edges } = graph();
    const executor = executorMap(runtime).get('t2v')!;
    const execute = vi.spyOn(executor, 'execute').mockRejectedValueOnce(new RuntimeError('AUTH_EXPIRED', 'pre-submit'));
    await expect(runtime.run(nodes, edges, options, () => {})).rejects.toThrow();
    executor.retryable = vi.fn(() => false);
    await expect(runtime.retryNode('a', nodes, edges, options, () => {})).rejects.toThrow('retryable');
    await expect(runtime.retryFailed(nodes, edges, options, () => {})).rejects.toThrow('retryable');
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('rejects ambiguous generic generation errors instead of treating them as pre-submit evidence', async () => {
    const generate = vi.fn<GoogleFlowAdapter['generate']>(async () => { throw new Error('transient'); });
    const runtime = new WorkflowRuntime(adapterWith(generate)); const { nodes, edges } = graph();
    await expect(runtime.run(nodes, edges, options, () => {})).rejects.toThrow();
    await expect(runtime.retryNode('a', nodes, edges, options, () => {})).rejects.toThrow('retryable');
    await expect(runtime.retryFailed(nodes, edges, options, () => {})).rejects.toThrow('retryable');
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('does not reopen a completed node with a stale failure after successful retry', async () => {
    let blocked = true;
    const generate = vi.fn<GoogleFlowAdapter['generate']>(async (payload) => {
      if (blocked) throw new RuntimeError('AUTH_EXPIRED', 'pre-submit');
      return { mediaId: payload.prompt!, type: 'VIDEO', projectId: 'p1', completedViaUi: true };
    });
    const runtime = new WorkflowRuntime(adapterWith(generate)); const { nodes, edges } = graph();
    await expect(runtime.run(nodes, edges, options, () => {})).rejects.toThrow();
    blocked = false;
    await runtime.retryFailed(nodes, edges, options, () => {});
    await expect(runtime.retryNode('a', nodes, edges, options, () => {})).rejects.toThrow('retryable');
    await expect(runtime.retryFailed(nodes, edges, options, () => {})).rejects.toThrow('retryable');
    expect(generate).toHaveBeenCalledTimes(4);
  });
});
