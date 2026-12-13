import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { executeRunWorkflow, validateWorkflowGraph, type RunWorkflowExecutionContext } from '../../src/ui/studio/runWorkflowExecution';
import { hydrateNodeData, paletteSpecForKind } from '../../src/ui/studio/model';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { deriveRegistryConfig } from '../../src/ui/studio/flowModelRegistry';
import { collectKeyframeNodeIds } from '../../src/ui/studio/workflowRunMode';

const studioSource = readFileSync(new URL('../../src/ui/studio/main.tsx', import.meta.url), 'utf8');

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  });
  vi.stubGlobal('window', {
    setInterval: (fn: () => void, ms?: number) => setInterval(fn, ms),
    clearInterval: (id: number) => clearInterval(id),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function node(id: string, status: 'success' | 'idle') {
  return {
    id,
    type: 'flowNode' as const,
    position: { x: 0, y: 0 },
    data: {
      ...hydrateNodeData(paletteSpecForKind('t2i')!),
      status,
      config: {
        prompt: 'boat',
        customPrompt: 'boat',
        promptSource: 'Custom',
        model: 'Nano Banana 2',
        aspectRatio: '16:9',
      },
    },
  };
}

function harness(connectionOverrides: Record<string, unknown> = {}) {
  const nodes = [node('legacy', 'success'), node('pending', 'idle')];
  const runtime = { run: vi.fn(async () => undefined) };
  const setRunError = vi.fn();
  const ctx = {
    nodes,
    edges: [],
    setNodes: vi.fn(),
    connection: {
      isCanvasUnlocked: true,
      runBlockReason: null,
      activeProject: { projectId: 'p', projectName: 'P', selectedAt: '2026-10-30T00:00:00.000Z' },
      account: { state: 'CONNECTED' },
      flow: { state: 'CONNECTED', url: 'https://flow.google.com/project/p', projectId: 'p' },
      refreshAccount: vi.fn(async () => undefined),
      refreshFlow: vi.fn(async () => undefined),
      ...connectionOverrides,
    },
    settings: { enableDebugLogs: false },
    qualityMode: 'DRAFT' as const,
    activeWorkflowId: 'w',
    workflowName: 'W',
    runStatus: 'ready' as const,
    setRunStatus: vi.fn(),
    setRunError,
    setValidationIssues: vi.fn(),
    setRunFeedback: vi.fn(),
    setRunMenuOpen: vi.fn(),
    setElapsed: vi.fn(),
    setCreditsBefore: vi.fn(),
    setCreditsAfter: vi.fn(),
    setLiveEvents: vi.fn(),
    setConfirmRerun: vi.fn(),
    creditsBefore: undefined,
    pendingRunModeRef: { current: 'continue' as const },
    runStartingRef: { current: false },
    cancelRef: { current: false },
    timerRef: { current: null },
    runtimeRef: { current: runtime as never },
    runGenerationRef: { current: undefined },
    runEpochRef: { current: 0 },
    cancelledRunEpochsRef: { current: new Set<number>() },
    syncControllerRef: { current: null },
    syncWriteQueueRef: { current: Promise.resolve() },
  } as unknown as RunWorkflowExecutionContext;
  const run = (
    failureMode = false,
    allowExperimental = false,
    restartConfirmed = false,
    mode: 'continue' | 'restart' = 'continue',
  ) => executeRunWorkflow(ctx, failureMode, allowExperimental, restartConfirmed, mode);
  return { ...ctx, setRunError, runtime, nodes, run };
}

describe('main run-mode gate guard', () => {
  it('Continue with receipt-less nodes now asks for credit confirmation instead of silently re-running', async () => {
    const h = harness();
    const before = JSON.stringify(h.nodes);
    await h.run();
    expect(h.setConfirmRerun).toHaveBeenCalledOnce();
    expect(h.runtime.run).not.toHaveBeenCalled();
    expect(h.setRunError).not.toHaveBeenCalled();
    expect(h.setRunStatus).not.toHaveBeenCalledWith('error');
    expect(h.connection.refreshAccount).not.toHaveBeenCalled();
    expect(h.connection.refreshFlow).not.toHaveBeenCalled();
    expect(h.runStartingRef.current).toBe(false);
    expect(JSON.stringify(h.nodes)).toBe(before);
  });

  it('Continue proceeds once the credit confirmation is given (restartConfirmed=true)', async () => {
    const h = harness();
    await h.run(false, true, true, 'continue');
    expect(h.setConfirmRerun).not.toHaveBeenCalled();
    expect(h.runtime.run).toHaveBeenCalledOnce();
    expect(h.runStartingRef.current).toBe(false);
  });

  it('blocks a stale locked gate before provider/runtime work when live reconciliation confirms the block', async () => {
    const h = harness({ isCanvasUnlocked: false, flow: { state: 'DISCONNECTED', url: '', projectId: null } });
    const before = JSON.stringify(h.nodes);
    await h.run();
    expect(h.connection.refreshAccount).toHaveBeenCalledOnce();
    expect(h.connection.refreshFlow).toHaveBeenCalledOnce();
    expect(h.setRunError).toHaveBeenCalledWith(expect.objectContaining({ code: 'NO_FLOW_TAB', retryable: true }));
    expect(h.setRunStatus).toHaveBeenCalledWith('error');
    expect(h.runtime.run).not.toHaveBeenCalled();
    expect(h.setConfirmRerun).not.toHaveBeenCalled();
    expect(h.runStartingRef.current).toBe(false);
    expect(JSON.stringify(h.nodes)).toBe(before);
  });

  it('self-heals a stale locked gate when live reconciliation reports a healthy connection', async () => {
    const h = harness({ isCanvasUnlocked: false });
    await h.run(false, true, true, 'continue');
    // One account refresh re-checks the locked gate; a second refresh obtains
    // the final balance after the successful run. Flow state needs one check.
    expect(h.connection.refreshAccount).toHaveBeenCalledTimes(2);
    expect(h.connection.refreshFlow).toHaveBeenCalledOnce();
    expect(h.setRunError.mock.calls.filter((call) => call[0])).toEqual([]);
    expect(h.runtime.run).toHaveBeenCalledOnce();
    expect(h.runStartingRef.current).toBe(false);
  });

  it('blocks the real run entry point when fresh provider health is offline', async () => {
    const h = harness();
    const ctx = { ...h, preflightProbe: vi.fn(async () => ({accountState:'CONNECTED',flowState:'DISCONNECTED',projectId:'p'})) };
    await executeRunWorkflow(ctx, false, true, true, 'continue');
    expect(ctx.preflightProbe).toHaveBeenCalledOnce();
    expect(h.setRunError).toHaveBeenCalledWith(expect.objectContaining({code:'PROVIDER_OFFLINE'}));
    expect(h.runtime.run).not.toHaveBeenCalled();
  });

  it('blocks a stale candidate when the canvas changes during async preflight', async () => {
    const h=harness();
    const ctx={...h,preflightProbe:vi.fn(async()=>({accountState:'CONNECTED',flowState:'READY',projectId:'p',credits:100})),currentGraph:()=>({nodes:h.nodes.slice(1),edges:h.edges,projectId:'p'})};
    await executeRunWorkflow(ctx,false,true,true,'continue');
    expect(h.setRunError).toHaveBeenCalledWith(expect.objectContaining({code:'STALE_PREFLIGHT'}));
    expect(h.runtime.run).not.toHaveBeenCalled();
  });

  it('does not dispatch when Stop changes the run epoch during the provider probe',async()=>{
    const h=harness();
    const ctx={...h,preflightProbe:vi.fn(async()=>{h.runEpochRef.current++;return {accountState:'CONNECTED',flowState:'READY',projectId:'p',credits:100};})};
    await executeRunWorkflow(ctx,false,true,true,'continue');
    expect(h.runtime.run).not.toHaveBeenCalled();
    expect(h.runStartingRef.current).toBe(false);
  });

  it('allows Restart only after the existing credit confirmation', async () => {
    const h = harness();
    await h.run(false, true, false, 'restart');
    expect(h.setConfirmRerun).toHaveBeenCalledWith(['legacy', 'pending']);
    expect(h.runtime.run).not.toHaveBeenCalled();
    await h.run(false, true, true, 'restart');
    expect(h.runtime.run).toHaveBeenCalledOnce();
    expect(studioSource).toContain('CẢNH BÁO CREDIT');
    expect(studioSource).toContain('runWorkflow(false, true, true, pendingRunModeRef.current)');
  });

  it('logs readable validation summary via console.info without triggering chrome://extensions console.warn [object Object]', async () => {
    const h = harness();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const broken = {
        ...node('broken-t2i', 'idle'),
        data: {
          ...node('broken-t2i', 'idle').data,
          config: { model: 'Nano Banana 2', aspectRatio: '16:9', promptSource: 'Input' },
        },
      };
      const ctx = { ...h, nodes: [broken], edges: [] } as unknown as RunWorkflowExecutionContext;
      await executeRunWorkflow(ctx, false, true, true, 'continue');
      expect(h.setRunStatus).toHaveBeenCalledWith('error');
      expect(h.setRunError).toHaveBeenCalledWith(expect.objectContaining({ code: 'MISSING_REQUIRED_INPUT' }));
      expect(warnSpy).not.toHaveBeenCalled();
      const validationLog = infoSpy.mock.calls.find((call) => call[0] === '[runWorkflow] Validation failed:');
      expect(validationLog).toBeDefined();
      expect(String(validationLog?.[1])).toContain('MISSING_REQUIRED_INPUT[broken-t2i]');
      expect(String(validationLog?.[1])).not.toContain('[object Object]');
    } finally {
      warnSpy.mockRestore();
      infoSpy.mockRestore();
    }
  });

  it('does not report false EMPTY_GRAPH in keyframes mode when a video-only graph uses Custom prompt', async () => {
    const h = harness();
    const t2vNode = {
      id: 'v1',
      type: 'flowNode' as const,
      position: { x: 0, y: 0 },
      data: {
        ...hydrateNodeData(paletteSpecForKind('t2v')!),
        status: 'idle' as const,
        config: deriveRegistryConfig('t2v', {
          model: 'Omni 1.2 Flash',
          duration: '8 seconds',
          aspectRatio: '16:9 (Landscape)',
          promptSource: 'Custom',
          customPrompt: 'A calm morning lake.',
        }),
      },
    };
    const ctx = { ...h, nodes: [t2vNode], edges: [] } as unknown as RunWorkflowExecutionContext;
    await executeRunWorkflow(ctx, false, true, true, 'keyframes');
    expect(h.setRunStatus).not.toHaveBeenCalledWith('error');
    expect(h.setRunError).not.toHaveBeenCalledWith(expect.objectContaining({ code: 'EMPTY_GRAPH' }));
  });

  it('validates all built-in templates across keyframes scope and INTERMEDIATE/ADVANCED tiers', () => {
    const TIER_KINDS = new Set(['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend', 'imageUpscale', 'videoUpscale']);
    for (const tpl of BUILTIN_TEMPLATES) {
      for (const tier of ['SERVICE_TIER_INTERMEDIATE', 'SERVICE_TIER_ADVANCED'] as const) {
        const synced = tpl.nodes.map((n) => (
          TIER_KINDS.has(n.data.kind)
            ? { ...n, data: { ...n.data, config: deriveRegistryConfig(n.data.kind, { ...n.data.config, serviceTier: tier }) } }
            : n
        ));
        const full = validateWorkflowGraph(synced, tpl.edges, 'proj-test');
        expect(full.errors, `${tpl.id}@${tier}: ${JSON.stringify(full.errors)}`).toHaveLength(0);
        const kfIds = collectKeyframeNodeIds(synced.map((n) => ({ id: n.id, kind: n.data.kind })), tpl.edges);
        const kfNodes = kfIds.size > 0 ? synced.filter((n) => kfIds.has(n.id)) : synced;
        const kfEdges = kfIds.size > 0 ? tpl.edges.filter((e) => kfIds.has(e.source) && kfIds.has(e.target)) : tpl.edges;
        const kf = validateWorkflowGraph(kfNodes, kfEdges, 'proj-test');
        expect(kf.errors, `${tpl.id}@${tier}[keyframes]: ${JSON.stringify(kf.errors)}`).toHaveLength(0);
      }
    }
  });
});
