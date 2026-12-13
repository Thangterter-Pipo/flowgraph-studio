import { describe, expect, it } from 'vitest';
import { planGraph, readyNodes, downstreamOf, sortConcatVideoEdges } from '../../src/runtime/GraphPlanner';
import { buildVnRealityDrama12Scene } from '../../src/ui/studio/builtinTemplates/dramaSeriesWorkflowTemplates';
import { buildValidationSpecs } from '../../src/ui/studio/studioGraphValidation';
import { WorkflowRuntime, type RuntimeEvent } from '../../src/runtime/WorkflowRuntime';
import { mediaValue } from '../../src/runtime/RuntimeValue';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';

describe('GraphPlanner', () => {
  const nodes = [
    { id: 'a', kind: 'prompt' },
    { id: 'b', kind: 't2i' },
    { id: 'c', kind: 'i2v' },
    { id: 'd', kind: 'download' },
  ];

  it('plans a linear chain in topological order', () => {
    const edges = [
      { id: 'e1', source: 'a', sourceHandle: 'prompt', target: 'b', targetHandle: 'prompt' },
      { id: 'e2', source: 'b', sourceHandle: 'image', target: 'c', targetHandle: 'image' },
      { id: 'e3', source: 'c', sourceHandle: 'video', target: 'd', targetHandle: 'media' },
    ];
    const plan = planGraph(nodes, edges);
    expect(plan.cycles).toEqual([]);
    expect(plan.order).toEqual(['a', 'b', 'c', 'd']);
  });

  it('detects cycles', () => {
    const edges = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'a' },
    ];
    const plan = planGraph(nodes.slice(0, 2), edges);
    expect(plan.cycles.length).toBeGreaterThan(0);
    expect(plan.order.length).toBeLessThan(nodes.slice(0, 2).length);
  });

  it('keeps independent branches when there is no download/preview sink', () => {
    const branchNodes = [
      { id: 'a', kind: 'prompt' },
      { id: 'b', kind: 't2i' },
      { id: 'x', kind: 'prompt' },
      { id: 'y', kind: 't2i' },
    ];
    const edges = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e3', source: 'x', target: 'y' },
    ];
    const plan = planGraph(branchNodes, edges);
    expect(plan.cycles).toEqual([]);
    expect(plan.disconnected).toEqual([]);
    expect(plan.order.length).toBe(branchNodes.length);
    expect(plan.order.indexOf('b')).toBeGreaterThan(plan.order.indexOf('a'));
    expect(plan.order.indexOf('y')).toBeGreaterThan(plan.order.indexOf('x'));
  });

  it('keeps every active branch (including videoUpscale and videoLastFrame) in scope alongside download', () => {
    const graph = [
      { id: 'p', kind: 'prompt' },
      { id: 't2v', kind: 't2v' },
      { id: 'lf', kind: 'videoLastFrame' },
      { id: 'up', kind: 'videoUpscale' },
      { id: 'dl', kind: 'download' },
    ];
    const edges = [
      { id: 'e1', source: 'p', target: 't2v' },
      { id: 'e2', source: 't2v', target: 'lf' },
      { id: 'e3', source: 'lf', target: 'dl' },
      { id: 'e4', source: 't2v', target: 'up' },
    ];
    const plan = planGraph(graph, edges);
    expect(plan.cycles).toEqual([]);
    expect(plan.disconnected).toEqual([]);
    expect(plan.order).toContain('up');
    expect(plan.order).toContain('dl');
    expect(plan.order.indexOf('up')).toBeGreaterThan(plan.order.indexOf('t2v'));
  });

  it('drops unconnected passive leaf nodes (note, prompt, media inputs) when active branches exist', () => {
    const graph = [
      { id: 'a', kind: 'prompt' },
      { id: 'b', kind: 't2i' },
      { id: 'd', kind: 'download' },
      { id: 'stray-note', kind: 'note' },
      { id: 'stray-prompt', kind: 'prompt' },
      { id: 'stray-img', kind: 'imageInput' },
    ];
    const edges = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'd' },
    ];
    const plan = planGraph(graph, edges);
    expect(plan.cycles).toEqual([]);
    expect(plan.order).toEqual(['a', 'b', 'd']);
    expect(plan.disconnected.sort()).toEqual(['stray-img', 'stray-note', 'stray-prompt']);
  });

  it('readyNodes returns only nodes whose sources completed', () => {
    const edges = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
    ];
    const order = planGraph(nodes.slice(0, 3), edges).order;
    expect(readyNodes(order, edges, new Set(), new Set())).toEqual(['a']);
    expect(readyNodes(order, edges, new Set(['a']), new Set())).toEqual(['b']);
    expect(readyNodes(order, edges, new Set(['a', 'b']), new Set())).toEqual(['c']);
  });

  it('downstreamOf returns transitive dependents', () => {
    const edges = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
      { id: 'e3', source: 'c', target: 'd' },
    ];
    expect(downstreamOf('a', edges).sort()).toEqual(['b', 'c', 'd']);
    expect(downstreamOf('c', edges)).toEqual(['d']);
    expect(downstreamOf('d', edges)).toEqual([]);
  });

  it('executes the 12-scene Drama mixed graph (I2V + Ref + videoLastFrame) in strict S01 -> S12 chronological order', async () => {
    const drama = buildVnRealityDrama12Scene();
    const specs = buildValidationSpecs(drama.nodes, drama.edges);

    const adapter = {
      generate: async (payload: { kind: string; prompt?: string; projectId: string }) => ({
        provider: 'GOOGLE_FLOW',
        mediaId: `gen-${payload.kind}-${Math.random().toString(36).slice(2, 8)}`,
        type: payload.kind === 't2i' ? 'IMAGE' : 'VIDEO',
        projectId: payload.projectId,
        completedViaUi: true,
      }),
      cancel: async () => ({}),
      downloadMedia: async () => ({ ok: true, filename: 'out.mp4' }),
    } as unknown as GoogleFlowAdapter;

    let stitchedMediaIds: string[] = [];
    const runtime = new WorkflowRuntime(
      adapter,
      new Map([
        [
          'videoLastFrame',
          {
            kind: 'videoLastFrame',
            validate: () => ({ valid: true, errors: [] }),
            execute: async (ctx) => ({
              outputs: {
                image: mediaValue({
                  provider: 'GOOGLE_FLOW',
                  type: 'IMAGE',
                  mediaId: `lf-${ctx.nodeId}`,
                  projectId: 'proj-drama-order',
                }),
              },
              result: {
                type: 'image',
                mediaId: `lf-${ctx.nodeId}`,
                projectId: 'proj-drama-order',
                previewUrl: 'blob:lf',
              },
            }),
          },
        ],
        [
          'videoConcat',
          {
            kind: 'videoConcat',
            validate: () => ({ valid: true, errors: [] }),
            execute: async (ctx) => {
              const raw = Array.isArray(ctx.inputs.videos) ? ctx.inputs.videos : [ctx.inputs.videos];
              stitchedMediaIds = raw.map((item) => String((item?.value as { mediaId?: string })?.mediaId ?? ''));
              return {
                outputs: {
                  video: mediaValue({
                    provider: 'GOOGLE_FLOW',
                    type: 'VIDEO',
                    mediaId: 'stitch-idb:drama-96s',
                    projectId: 'proj-drama-order',
                  }),
                },
                result: {
                  type: 'video',
                  mediaId: 'stitch-idb:drama-96s',
                  projectId: 'proj-drama-order',
                  previewUrl: 'blob:stitch',
                },
              };
            },
          },
        ],
        [
          'download',
          {
            kind: 'download',
            validate: () => ({ valid: true, errors: [] }),
            execute: async () => ({
              outputs: { file: { type: 'file', value: 'drama.mp4' } },
            }),
          },
        ],
      ]),
    );

    // Scramble the S01 edge to the very end of concat edges to simulate user unplugging & reconnecting S01 last
    const s01ConcatIdx = drama.edges.findIndex((e) => e.source === 'vd12-s01-video' && e.target === 'vd12-concat');
    const scrambledEdges = [
      ...drama.edges.slice(0, s01ConcatIdx),
      ...drama.edges.slice(s01ConcatIdx + 1),
      drama.edges[s01ConcatIdx],
    ];

    const runningOrder: string[] = [];
    const mediaIdByNode = new Map<string, string>();
    await runtime.run(
      specs,
      scrambledEdges,
      {
        workflowId: 'wf-drama-order',
        activeProject: { projectId: 'proj-drama-order', projectName: 'Drama', selectedAt: '' },
        account: { state: 'CONNECTED' },
        flow: { state: 'READY', projectId: 'proj-drama-order' },
        concurrency: 4,
      },
      (event: RuntimeEvent) => {
        if (event.type === 'node' && event.state === 'running') {
          runningOrder.push(event.nodeId);
        }
        if (event.type === 'node' && event.state === 'success' && event.result?.mediaId) {
          mediaIdByNode.set(event.nodeId, event.result.mediaId);
        }
      },
    );

    const stage2AndPostOrder = runningOrder.filter(
      (id) =>
        id.endsWith('-video')
        || id === 'vd12-s11-lastframe'
        || id === 'vd12-concat'
        || id === 'vd12-download',
    );
    expect(stage2AndPostOrder).toEqual([
      'vd12-s01-video',
      'vd12-s02-video',
      'vd12-s03-video',
      'vd12-s04-video',
      'vd12-s05-video',
      'vd12-s06-video',
      'vd12-s07-video',
      'vd12-s08-video',
      'vd12-s09-video',
      'vd12-s10-video',
      'vd12-s11-lastframe',
      'vd12-s11-video',
      'vd12-s12-video',
      'vd12-concat',
      'vd12-download',
    ]);

    // Even though S01's wire into Stitch was moved to the end of scrambledEdges, Stitch still receives S01..S12 in order!
    const expectedSceneMediaIds = Array.from(
      { length: 12 },
      (_, idx) => mediaIdByNode.get(`vd12-s${String(idx + 1).padStart(2, '0')}-video`)!,
    );
    expect(stitchedMediaIds).toEqual(expectedSceneMediaIds);

    // Direct sortConcatVideoEdges unit check
    const metaById = new Map(specs.map((s) => [s.id, s]));
    const sortedConcatSources = sortConcatVideoEdges(scrambledEdges, metaById)
      .filter((e) => e.target === 'vd12-concat' && e.targetHandle === 'videos')
      .map((e) => e.source);
    expect(sortedConcatSources).toEqual(
      Array.from({ length: 12 }, (_, idx) => `vd12-s${String(idx + 1).padStart(2, '0')}-video`),
    );
  });
});
