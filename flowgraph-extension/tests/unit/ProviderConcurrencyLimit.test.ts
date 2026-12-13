import { describe, it, expect, vi } from 'vitest';
import {
  WorkflowRuntime,
  VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT,
  resolveEffectiveConcurrency,
  RuntimeEvent,
} from '../../src/runtime/WorkflowRuntime';
import { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import type { NodeSpecForValidation } from '../../src/runtime/GraphValidator';

describe('FG-1001 — Provider-specific Concurrency Limit', () => {
  it('enforces verified Google Flow provider cap correctly via resolveEffectiveConcurrency', () => {
    // 1. When undefined or null -> default 1
    expect(resolveEffectiveConcurrency(undefined)).toBe(1);
    expect(resolveEffectiveConcurrency(undefined)).toBeLessThanOrEqual(VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT);

    // 2. When requested 1 -> effective 1
    expect(resolveEffectiveConcurrency(1)).toBe(1);

    // 3. When caller requests 2, 3, 4, 10, or 99 -> hard capped at VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT (1)
    expect(resolveEffectiveConcurrency(2)).toBe(1);
    expect(resolveEffectiveConcurrency(3)).toBe(1);
    expect(resolveEffectiveConcurrency(4)).toBe(1);
    expect(resolveEffectiveConcurrency(10)).toBe(1);
    expect(resolveEffectiveConcurrency(99)).toBe(1);

    // 4. Invalid values (0 or negative) -> default 1
    expect(resolveEffectiveConcurrency(0)).toBe(1);
    expect(resolveEffectiveConcurrency(-5)).toBe(1);
  });

  it.each([false, true])('runs independent generation branches serially and stops on hard refusal=%s', async (hardRefusal) => {
    let maxConcurrentObserved = 0;
    let currentlyRunning = 0;

    const ACCOUNT = { state: 'CONNECTED' as const, email: 't@example.com' };
    const FLOW = { state: 'READY' as const, projectId: 'p-1' };
    const PROJECT = { projectId: 'p-1', projectName: 'Test Project', selectedAt: new Date().toISOString() };

    const mockAdapter = {
      healthCheck: vi.fn(async () => ({ account: ACCOUNT, flow: FLOW })),
      listProjects: vi.fn(async () => ({ projects: [], source: 'runtime' })),
      createProject: vi.fn(async (title: string) => ({ projectId: 'new-1', projectTitle: title })),
      selectProject: vi.fn(async (projectId: string) => ({ projectId, selectedAt: new Date().toISOString() })),
      uploadImage: vi.fn(),
      generate: vi.fn().mockImplementation(async (payload) => {
        if (hardRefusal) throw { code: 'PROVIDER_ERROR', message: 'PUBLIC_ERROR_UNUSUAL_ACTIVITY', retryable: true };
        currentlyRunning++;
        maxConcurrentObserved = Math.max(maxConcurrentObserved, currentlyRunning);
        await new Promise((r) => setTimeout(r, 40));
        currentlyRunning--;
        return {
          mediaId: `m-${Math.random().toString(36).slice(2)}`,
          type: 'IMAGE' as const,
          projectId: payload.projectId,
          previewUrl: 'https://cdn.example/img-1',
        };
      }),
      waitForMedia: vi.fn(async () => ({ status: 'SUCCESSFUL' as const, media: { mediaId: 'img-1', type: 'IMAGE' as const, projectId: 'p-1', previewUrl: 'https://cdn.example/img-1' } })),
      resolvePreviewUrl: vi.fn(async () => undefined),
      downloadMedia: vi.fn(async () => ({ ok: true, downloadId: 42, filename: 'C:/Downloads/img.jpg' })),
      cancel: vi.fn(async () => ({})),
    } as unknown as GoogleFlowAdapter;

    const runtime = new WorkflowRuntime(mockAdapter);

    // Graph with 2 independent prompt -> t2i branches
    const nodes: NodeSpecForValidation[] = [
      {
        id: 'p1',
        kind: 'prompt',
        inputs: [],
        outputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT' as const }],
        config: { prompt: 'A futuristic car' },
      },
      {
        id: 't2i_1',
        kind: 't2i',
        inputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT' as const, required: true }],
        outputs: [{ id: 'image', label: 'Image', type: 'IMAGE' as const }],
        config: { model: 'Nano Banana 2', usageKey: 'NARWHAL' },
      },
      {
        id: 'p2',
        kind: 'prompt',
        inputs: [],
        outputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT' as const }],
        config: { prompt: 'A neon city' },
      },
      {
        id: 't2i_2',
        kind: 't2i',
        inputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT' as const, required: true }],
        outputs: [{ id: 'image', label: 'Image', type: 'IMAGE' as const }],
        config: { model: 'Nano Banana 2', usageKey: 'NARWHAL' },
      },
    ];

    const edges = [
      { id: 'e1', source: 'p1', target: 't2i_1', sourceHandle: 'prompt', targetHandle: 'prompt' },
      { id: 'e2', source: 'p2', target: 't2i_2', sourceHandle: 'prompt', targetHandle: 'prompt' },
    ];

    const events: RuntimeEvent[] = [];
    const emit = (e: RuntimeEvent) => events.push(e);

    const run = runtime.run(
      nodes,
      edges,
      {
        workflowId: 'wf-concurrent-test',
        activeProject: PROJECT,
        account: ACCOUNT,
        flow: FLOW,
        concurrency: 50, // Request excessive concurrency; runtime must enforce cap = 1
      },
      emit,
    );

    if (hardRefusal) {
      await expect(run).rejects.toMatchObject({ retryable: false });
      expect(mockAdapter.generate).toHaveBeenCalledTimes(1);
      expect(events.some(e => e.type === 'node' && e.state === 'skipped' && e.nodeId.startsWith('t2i_'))).toBe(true);
      return;
    }
    await run;
    // Both independent branches completed successfully
    const completedNodes = events.filter((e) => e.type === 'node' && e.state === 'success');
    expect(completedNodes.length).toBe(4);

    // Concurrency observed must be at most VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT (1)
    expect(maxConcurrentObserved).toBeLessThanOrEqual(VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT);
  });

  it('strictly serializes every stage (including Stage 0 prompt/gemini and Stage 4 download) so the next node never starts before the previous finishes', async () => {
    const ACCOUNT = { state: 'CONNECTED' as const, email: 't@example.com' };
    const FLOW = { state: 'READY' as const, projectId: 'p-1' };
    const PROJECT = { projectId: 'p-1', projectName: 'Test Project', selectedAt: new Date().toISOString() };

    let activeAnyNode = 0;
    let maxActiveAnyNode = 0;
    const timeline: string[] = [];

    const mockAdapter = {
      healthCheck: vi.fn(async () => ({ account: ACCOUNT, flow: FLOW })),
      listProjects: vi.fn(async () => ({ projects: [], source: 'runtime' })),
      createProject: vi.fn(async (title: string) => ({ projectId: 'new-1', projectTitle: title })),
      selectProject: vi.fn(async (projectId: string) => ({ projectId, selectedAt: new Date().toISOString() })),
      uploadImage: vi.fn(),
      generate: vi.fn(async (payload) => {
        await new Promise((r) => setTimeout(r, 20));
        return {
          mediaId: `m-${Math.random().toString(36).slice(2)}`,
          type: 'IMAGE' as const,
          projectId: payload.projectId,
          previewUrl: 'https://cdn.example/img.png',
        };
      }),
      waitForMedia: vi.fn(),
      resolvePreviewUrl: vi.fn(async () => undefined),
      downloadMedia: vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 20));
        return { ok: true, downloadId: 1, filename: 'out.png' };
      }),
      cancel: vi.fn(async () => ({})),
    } as unknown as GoogleFlowAdapter;

    const runtime = new WorkflowRuntime(mockAdapter);
    const wrappedExecutors = new Map((runtime as unknown as { executors: Map<string, { kind: string; validate: (c: unknown) => { valid: boolean; errors: string[] }; execute: (c: { nodeId: string }, s: AbortSignal) => Promise<unknown> }> }).executors);
    for (const [kind, exec] of wrappedExecutors.entries()) {
      wrappedExecutors.set(kind, {
        ...exec,
        validate: (c: unknown) => exec.validate(c),
        execute: async (c: { nodeId: string }, s: AbortSignal) => {
          activeAnyNode += 1;
          maxActiveAnyNode = Math.max(maxActiveAnyNode, activeAnyNode);
          timeline.push(`start:${c.nodeId}`);
          await new Promise((r) => setTimeout(r, 15));
          try {
            return await exec.execute(c, s);
          } finally {
            timeline.push(`end:${c.nodeId}`);
            activeAnyNode -= 1;
          }
        },
      });
    }
    (runtime as unknown as { executors: Map<string, unknown> }).executors = wrappedExecutors;

    const nodes: NodeSpecForValidation[] = [
      { id: 'p1', kind: 'prompt', inputs: [], outputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT' }], config: { prompt: 'One' } },
      { id: 'p2', kind: 'prompt', inputs: [], outputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT' }], config: { prompt: 'Two' } },
      { id: 't2i_1', kind: 't2i', inputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT', required: true }], outputs: [{ id: 'image', label: 'Image', type: 'IMAGE' }], config: { model: 'Nano Banana 2', usageKey: 'NARWHAL' } },
      { id: 't2i_2', kind: 't2i', inputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT', required: true }], outputs: [{ id: 'image', label: 'Image', type: 'IMAGE' }], config: { model: 'Nano Banana 2', usageKey: 'NARWHAL' } },
      { id: 'dl_1', kind: 'download', inputs: [{ id: 'media', label: 'Media', type: 'MEDIA', required: true }], outputs: [{ id: 'file', label: 'File', type: 'FILE', connectable: false }], config: { fileName: 'one', autoDownload: 'true' } },
      { id: 'dl_2', kind: 'download', inputs: [{ id: 'media', label: 'Media', type: 'MEDIA', required: true }], outputs: [{ id: 'file', label: 'File', type: 'FILE', connectable: false }], config: { fileName: 'two', autoDownload: 'true' } },
    ];
    const edges = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 't2i_1', targetHandle: 'prompt' },
      { id: 'e2', source: 'p2', sourceHandle: 'prompt', target: 't2i_2', targetHandle: 'prompt' },
      { id: 'e3', source: 't2i_1', sourceHandle: 'image', target: 'dl_1', targetHandle: 'media' },
      { id: 'e4', source: 't2i_2', sourceHandle: 'image', target: 'dl_2', targetHandle: 'media' },
    ];

    const events: RuntimeEvent[] = [];
    await runtime.run(
      nodes,
      edges,
      { workflowId: 'wf-strict-seq', activeProject: PROJECT, account: ACCOUNT, flow: FLOW, concurrency: 8 },
      (e) => events.push(e),
    );

    expect(maxActiveAnyNode).toBe(1);
    // Every start:<id> must be immediately followed by end:<id> before any other node starts.
    expect(timeline.length).toBe(nodes.length * 2);
    for (let i = 0; i < timeline.length; i += 2) {
      const startedId = timeline[i].replace(/^start:/, '');
      expect(timeline[i]).toBe(`start:${startedId}`);
      expect(timeline[i + 1]).toBe(`end:${startedId}`);
    }
    // Event stream must never have two nodes concurrently in `running` state.
    const activeByEvents = new Set<string>();
    let peakEventRunning = 0;
    for (const ev of events) {
      if (ev.type !== 'node') continue;
      if (ev.state === 'running') {
        activeByEvents.add(ev.nodeId);
        peakEventRunning = Math.max(peakEventRunning, activeByEvents.size);
      } else if (ev.state === 'success' || ev.state === 'failed' || ev.state === 'skipped') {
        activeByEvents.delete(ev.nodeId);
      }
    }
    expect(peakEventRunning).toBe(1);
  });
});
