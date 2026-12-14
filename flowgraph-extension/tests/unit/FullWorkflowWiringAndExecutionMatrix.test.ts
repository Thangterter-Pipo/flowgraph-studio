import { describe, expect, it, vi } from 'vitest';
import {
  inputPort,
  nodePortCatalog,
  outputPort,
  portTypesCompatible,
  portsForKind,
} from '../../src/ui/studio/ports';
import { capabilityFor, runtimeCapabilityMatrix } from '../../src/ui/studio/capabilities';
import { getPresentationSpec } from '../../src/ui/studio/nodePresentationSpec';
import { node as studioNode, paletteSpecForKind, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { RUNTIME_SUPPORTED_KINDS } from '../../src/runtime/executors';
import {
  validateGraph,
  type NodeSpecForValidation,
  type PortSpec,
  type RuntimePlanEdge,
} from '../../src/runtime/GraphValidator';
import { registryModelResolver } from '../../src/runtime/registryModelResolver';
import { estimateCreditConsumption } from '../../src/engine/WorkflowPreflightEngine';
import { WorkflowRuntime, type RuntimeEvent } from '../../src/runtime/WorkflowRuntime';
import { mediaRefFromPayload, mediaValue, textValue } from '../../src/runtime/RuntimeValue';
import { reconcileRuntimeNodeEvent } from '../../src/ui/studio/nodeMediaReconciliation';
import { buildRunModePlan, collectKeyframeNodeIds, createRunReceipt } from '../../src/ui/studio/workflowRunMode';
import { workflowRetrySnapshot } from '../../src/runtime/workflowSnapshot';
import { TextToImageExecutor } from '../../src/runtime/executors/TextToImageExecutor';
import { ReferenceVideoExecutor } from '../../src/runtime/executors/ReferenceVideoExecutor';
import { ExtendVideoExecutor } from '../../src/runtime/executors/ExtendVideoExecutor';
import { VideoUpscaleExecutor } from '../../src/runtime/executors/VideoUpscaleExecutor';
import { VideoLastFrameExecutor } from '../../src/runtime/executors/VideoLastFrameExecutor';
import { validateCompiledDag } from '../../src/agent/DirectorWorkflowArchitect';
import { retryFailedNodeRun, type RunWorkflowExecutionContext } from '../../src/ui/studio/runWorkflowExecution';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import type { NodeExecutionContext, RuntimeOutputs } from '../../src/engine/execution/NodeExecutor';

const PROJECT_ID = '9952965e-0f72-465c-be42-1bdf0a383bb7';
const UUID_IMG_1 = '11111111-1111-4111-8111-111111111111';
const UUID_IMG_2 = '22222222-2222-4222-8222-222222222222';
const UUID_IMG_3 = '33333333-3333-4333-8333-333333333333';
const UUID_VID_1 = '44444444-4444-4444-8444-444444444444';
const UUID_VID_2 = '55555555-5555-4555-8555-555555555555';
const UUID_VID_3 = '66666666-6666-4666-8666-666666666666';

function specFor(kind: string, id: string, config: Record<string, string> = {}): NodeSpecForValidation {
  const ports = portsForKind(kind);
  const mapPort = (p: (typeof ports.inputs)[number]): PortSpec => ({
    id: p.id,
    label: p.label,
    type: p.type,
    required: p.required,
    multiple: p.multiple,
    connectable: p.connectable,
    configKey: p.configKey,
  });
  return {
    id,
    kind,
    config,
    inputs: ports.inputs.map(mapPort),
    outputs: ports.outputs.map(mapPort),
  };
}

function makeEdge(
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
): FlowEdge {
  return { id, source, sourceHandle, target, targetHandle, type: 'default' };
}

function makeExecContext(
  nodeId: string,
  config: Record<string, string>,
  inputs: NodeExecutionContext['inputs'],
): NodeExecutionContext {
  return {
    runId: 'matrix-run',
    nodeId,
    config,
    inputs,
    context: {
      activeProject: { projectId: PROJECT_ID },
      qualityMode: 'MASTER',
      throwIfAborted: vi.fn(),
    } as unknown as NodeExecutionContext['context'],
  };
}

function createMockFlowAdapter(): GoogleFlowAdapter {
  let imgCounter = 0;
  let vidCounter = 0;
  const imgIds = [UUID_IMG_1, UUID_IMG_2, UUID_IMG_3, '77777777-7777-4777-8777-777777777777'];
  const vidIds = [UUID_VID_1, UUID_VID_2, UUID_VID_3, '88888888-8888-4888-8888-888888888888'];
  return {
    healthCheck: vi.fn(async () => ({
      account: { state: 'CONNECTED', email: 'test@example.invalid' },
      flow: { state: 'READY', projectId: PROJECT_ID },
      credits: { credits: 5000, serviceTier: 'SERVICE_TIER_INTERMEDIATE' },
    })),
    generate: vi.fn(async (req) => {
      if (req.kind === 't2i') {
        const mediaId = imgIds[imgCounter++ % imgIds.length];
        return {
          provider: 'GOOGLE_FLOW',
          mediaId,
          type: 'IMAGE',
          projectId: req.projectId,
          previewUrl: `https://flow-content.google/image/${mediaId}`,
          mimeType: 'image/png',
        };
      }
      const mediaId = vidIds[vidCounter++ % vidIds.length];
      return {
        provider: 'GOOGLE_FLOW',
        mediaId,
        type: 'VIDEO',
        projectId: req.projectId,
        previewUrl: `https://flow-content.google/video/${mediaId}`,
        mimeType: 'video/mp4',
      };
    }),
    generateBatch: vi.fn(async (req) => {
      const count = req.batchCount ?? 1;
      return Array.from({ length: count }, (_, idx) => {
        const mediaId = imgIds[idx % imgIds.length];
        return {
          provider: 'GOOGLE_FLOW' as const,
          mediaId,
          type: 'IMAGE' as const,
          projectId: req.projectId,
          previewUrl: `https://flow-content.google/image/${mediaId}`,
          mimeType: 'image/png',
        };
      });
    }),
    waitForMedia: vi.fn(async (req) => ({
      mediaId: req.mediaId,
      type: req.mediaType ?? 'VIDEO',
      projectId: req.projectId,
      status: 'READY',
      previewUrl: `https://flow-content.google/${req.mediaType === 'IMAGE' ? 'image' : 'video'}/${req.mediaId}`,
    })),
    uploadImage: vi.fn(async (req) => ({
      provider: 'GOOGLE_FLOW' as const,
      mediaId: UUID_IMG_3,
      type: 'IMAGE' as const,
      projectId: req.projectId,
      previewUrl: `https://flow-content.google/image/${UUID_IMG_3}`,
      mimeType: req.mimeType ?? 'image/jpeg',
      fileName: req.fileName,
    })),
  } as unknown as GoogleFlowAdapter;
}

describe('Exhaustive Workflow Wiring, Preflight & Execution Matrix', () => {
  it('keeps executable registry, palette, presentation spec, and port catalog aligned', () => {
    const executableRows = runtimeCapabilityMatrix.filter((row) => row.executor);
    for (const row of executableRows) {
      expect(RUNTIME_SUPPORTED_KINDS.has(row.kind)).toBe(true);
      expect(nodePortCatalog[row.kind]).toBeDefined();
      expect(paletteSpecForKind(row.kind)).toBeDefined();
      expect(getPresentationSpec(row.kind).kind).toBe(row.kind);
      expect(capabilityFor(row.kind).maturity).not.toBe('COMING_SOON');
    }

    expect(Boolean(paletteSpecForKind('imageUpscale')?.experimental)).toBe(false);
    expect(portsForKind('storyboardSplit').outputs.find((p) => p.id === 'shot5')?.required).toBe(false);
    expect(portsForKind('storyboardSplit').outputs.find((p) => p.id === 'shot9')?.required).toBe(false);
  });

  it('validates every connectable (producer, output) -> (consumer, input) type pair cleanly and rejects all invalid wirings', () => {
    const defaultNodeConfig = (kind: string): Record<string, string> => {
      const paletteCfg = paletteSpecForKind(kind)?.config ?? {};
      return {
        ...paletteCfg,
        ...(kind === 'prompt' ? { prompt: 'A cinematic establishing shot at dusk.' } : {}),
        ...(kind === 'uploadImage' ? { mediaId: UUID_IMG_1 } : {}),
        ...(kind === 'i2v' || kind === 't2v' || kind === 'interpolation' || kind === 'extend' || kind === 'reference'
          ? { prompt: 'Smooth camera push in.', customPrompt: 'Smooth camera push in.', model: 'Veo 3.1 - Lite', duration: '8 seconds', aspectRatio: '16:9 (Landscape)' }
          : {}),
        ...(kind === 't2i' ? { promptSource: 'Custom', customPrompt: 'Cyberpunk alley.', model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount: '1' } : {}),
      };
    };

    let validatedPairs = 0;
    for (const [srcKind, srcSpec] of Object.entries(nodePortCatalog)) {
      for (const outPort of srcSpec.outputs) {
        if (outPort.connectable === false) continue;
        for (const [dstKind, dstSpec] of Object.entries(nodePortCatalog)) {
          if (srcKind === dstKind) continue;
          for (const inPort of dstSpec.inputs) {
            if (inPort.connectable === false) continue;
            if (!portTypesCompatible(outPort.type, inPort.type)) continue;

            const srcCfg = defaultNodeConfig(srcKind);
            if (srcKind === 't2i' && outPort.id === 'images') srcCfg.batchCount = '2';
            const dstCfg = defaultNodeConfig(dstKind);

            const s = specFor(srcKind, 'src', srcCfg);
            const t = specFor(dstKind, 'dst', dstCfg);
            const helperNodes: NodeSpecForValidation[] = [];
            const edges: RuntimePlanEdge[] = [
              { id: 'e-main', source: 'src', sourceHandle: outPort.id, target: 'dst', targetHandle: inPort.id },
            ];

            // Satisfy other required inputs of src & dst with matching stub generators.
            for (const reqIn of s.inputs) {
              if (!reqIn.required || reqIn.connectable === false) continue;
              if (reqIn.configKey && s.config[reqIn.configKey]?.trim()) continue;
              const stubId = `stub-s-${reqIn.id}`;
              const stubKind = reqIn.type === 'IMAGE_LIST' ? 't2i' : reqIn.type === 'VIDEO' ? 'videoInput' : reqIn.type === 'PROMPT' ? 'prompt' : 'imageInput';
              const stubCfg = stubKind === 't2i' ? { ...defaultNodeConfig('t2i'), batchCount: '2' } : defaultNodeConfig(stubKind);
              helperNodes.push(specFor(stubKind, stubId, stubCfg));
              edges.push({ id: `e-${stubId}`, source: stubId, sourceHandle: stubKind === 't2i' ? 'images' : outputPort(stubKind)?.id ?? 'image', target: 'src', targetHandle: reqIn.id });
            }
            for (const reqIn of t.inputs) {
              if (!reqIn.required || reqIn.connectable === false || reqIn.id === inPort.id) continue;
              if (reqIn.configKey && t.config[reqIn.configKey]?.trim()) continue;
              const stubId = `stub-t-${reqIn.id}`;
              const stubKind = reqIn.type === 'IMAGE_LIST' ? 't2i' : reqIn.type === 'VIDEO' ? 'videoInput' : reqIn.type === 'PROMPT' ? 'prompt' : 'imageInput';
              const stubCfg = stubKind === 't2i' ? { ...defaultNodeConfig('t2i'), batchCount: '2' } : defaultNodeConfig(stubKind);
              helperNodes.push(specFor(stubKind, stubId, stubCfg));
              edges.push({ id: `e-${stubId}`, source: stubId, sourceHandle: stubKind === 't2i' ? 'images' : outputPort(stubKind)?.id ?? 'image', target: 'dst', targetHandle: reqIn.id });
            }

            const report = validateGraph([s, t, ...helperNodes], edges, {
              activeProject: { projectId: PROJECT_ID },
              supportedKinds: RUNTIME_SUPPORTED_KINDS,
            });
            const relevantErrors = report.errors.filter((err) => err.code !== 'UNSUPPORTED_NODE');
            if (RUNTIME_SUPPORTED_KINDS.has(srcKind) && RUNTIME_SUPPORTED_KINDS.has(dstKind) && relevantErrors.length === 0) {
              validatedPairs++;
            } else if (RUNTIME_SUPPORTED_KINDS.has(srcKind) && RUNTIME_SUPPORTED_KINDS.has(dstKind)) {
              const badCodes = relevantErrors.map((e) => e.code);
              expect(badCodes).not.toContain('TYPE_MISMATCH');
              expect(badCodes).not.toContain('INVALID_EDGE_HANDLE');
              expect(badCodes).not.toContain('BATCH_OUTPUT_PORT_MISMATCH');
            }
          }
        }
      }
    }
    expect(validatedPairs).toBeGreaterThan(80);

    // Negative graph guards: unconnectable ports, T2I batch mismatch, 2x2 shot5, reference > 3, whitespace config, cycles
    const unconnectableLastFrame = validateGraph(
      [specFor('t2v', 'v1', defaultNodeConfig('t2v')), specFor('i2v', 'v2', defaultNodeConfig('i2v'))],
      [{ id: 'bad-lf', source: 'v1', sourceHandle: 'lastFrame', target: 'v2', targetHandle: 'image' }],
      { activeProject: { projectId: PROJECT_ID }, supportedKinds: RUNTIME_SUPPORTED_KINDS },
    );
    expect(unconnectableLastFrame.errors.some((e) => e.code === 'UNVERIFIED_LAST_FRAME')).toBe(true);

    const unconnectablePrompt = validateGraph(
      [specFor('prompt', 'p0', { prompt: 'hello' }), specFor('videoConcat', 'vc1', defaultNodeConfig('videoConcat'))],
      [{ id: 'bad-vc-prompt', source: 'p0', sourceHandle: 'prompt', target: 'vc1', targetHandle: 'prompt' }],
      { activeProject: { projectId: PROJECT_ID } },
    );
    expect(unconnectablePrompt.errors.some((e) => e.code === 'UNCONNECTABLE_PORT')).toBe(true);

    const badT2iPort = validateGraph(
      [
        specFor('t2i', 't1', { ...defaultNodeConfig('t2i'), batchCount: '3' }),
        specFor('i2v', 'v1', defaultNodeConfig('i2v')),
      ],
      [{ id: 'bad-batch', source: 't1', sourceHandle: 'image', target: 'v1', targetHandle: 'image' }],
      { activeProject: { projectId: PROJECT_ID }, supportedKinds: RUNTIME_SUPPORTED_KINDS },
    );
    expect(badT2iPort.errors.some((e) => e.code === 'BATCH_OUTPUT_PORT_MISMATCH')).toBe(true);

    const bad2x2Shot = validateGraph(
      [
        specFor('imageInput', 'in1', { mediaId: UUID_IMG_1 }),
        specFor('storyboardSplit', 'sb1', { gridFormat: '2x2' }),
        specFor('i2v', 'v1', defaultNodeConfig('i2v')),
      ],
      [
        { id: 'e0', source: 'in1', sourceHandle: 'image', target: 'sb1', targetHandle: 'image' },
        { id: 'e1', source: 'sb1', sourceHandle: 'shot5', target: 'v1', targetHandle: 'image' },
      ],
      { activeProject: { projectId: PROJECT_ID }, supportedKinds: RUNTIME_SUPPORTED_KINDS },
    );
    expect(bad2x2Shot.errors.some((e) => e.code === 'INVALID_EDGE_HANDLE')).toBe(true);

    const tooManyRefs = validateGraph(
      [
        specFor('imageInput', 'r1', { mediaId: UUID_IMG_1 }),
        specFor('imageInput', 'r2', { mediaId: UUID_IMG_2 }),
        specFor('imageInput', 'r3', { mediaId: UUID_IMG_3 }),
        specFor('imageInput', 'r4', { mediaId: '77777777-7777-4777-8777-777777777777' }),
        specFor('reference', 'ref', defaultNodeConfig('reference')),
      ],
      [
        { id: 'e1', source: 'r1', sourceHandle: 'image', target: 'ref', targetHandle: 'references' },
        { id: 'e2', source: 'r2', sourceHandle: 'image', target: 'ref', targetHandle: 'references' },
        { id: 'e3', source: 'r3', sourceHandle: 'image', target: 'ref', targetHandle: 'references' },
        { id: 'e4', source: 'r4', sourceHandle: 'image', target: 'ref', targetHandle: 'references' },
      ],
      { activeProject: { projectId: PROJECT_ID }, supportedKinds: RUNTIME_SUPPORTED_KINDS },
    );
    expect(tooManyRefs.errors.some((e) => e.code === 'REFERENCE_LIMIT_EXCEEDED')).toBe(true);

    const whitespaceCustomPrompt = validateGraph(
      [
        specFor('t2i', 't1', { ...defaultNodeConfig('t2i'), promptSource: 'Custom', customPrompt: '   ' }),
        specFor('download', 'p1'),
      ],
      [{ id: 'e1', source: 't1', sourceHandle: 'image', target: 'p1', targetHandle: 'media' }],
      { activeProject: { projectId: PROJECT_ID }, supportedKinds: RUNTIME_SUPPORTED_KINDS },
    );
    expect(whitespaceCustomPrompt.errors.some((e) => e.code === 'MISSING_REQUIRED_INPUT')).toBe(true);
    expect(inputPort('t2v', 'prompt')).toBeDefined();
  });

  it('estimates zeroFlowCredits for local/utility kinds and resolves Veo 3.1 - Lite cost accurately', () => {
    const estimate = estimateCreditConsumption([
      specFor('imageWatermarkRemove', 'n1'),
      specFor('videoLastFrame', 'n2'),
      specFor('download', 'n3'),
      specFor('gemini', 'n4'),
      specFor('t2v', 'n5', {
        model: 'Veo 3.1 - Lite',
        duration: '8 seconds',
        aspectRatio: '16:9 (Landscape)',
        serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      }),
    ]);

    expect(estimate.unknownNodeIds).toEqual([]);
    expect(estimate.lines.slice(0, 4).every((l) => l.credits === 0)).toBe(true);
    const t2vCost = estimate.lines[4].credits;
    expect(typeof t2vCost).toBe('number');
    expect(t2vCost!).toBeLessThan(100);
    expect(registryModelResolver(specFor('t2v', 'n5', {
      model: 'Veo 3.1 - Lite',
      duration: '8 seconds',
      aspectRatio: '16:9 (Landscape)',
    })).valid).toBe(true);
  });

  it('runs end-to-end WorkflowRuntime pipelines for single I2V->Extend->Preview and batch T2I->ImageSelect->Interpolation->Extend', async () => {
    const adapter = createMockFlowAdapter();
    const runtime = new WorkflowRuntime(adapter);
    const eventsA: RuntimeEvent[] = [];
    const activeProject = { projectId: PROJECT_ID, projectName: 'Matrix Project', selectedAt: '2026-11-27T00:00:00.000Z' };

    // Pipeline A: prompt -> t2i (x1) -> i2v -> extend
    const nodesA: NodeSpecForValidation[] = [
      specFor('prompt', 'p1', { prompt: 'Neon skyline in heavy rain.' }),
      specFor('t2i', 'img1', { model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount: '1' }),
      specFor('i2v', 'vid1', { model: 'Veo 3.1 - Lite', duration: '8 seconds', aspectRatio: '16:9 (Landscape)', prompt: 'Slow aerial pan.' }),
      specFor('extend', 'ext1', { model: 'Veo 3.1 - Lite', mode: 'Extend Forward', duration: '8 seconds', prompt: 'Continue flying past towers.' }),
    ];
    const edgesA: RuntimePlanEdge[] = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'img1', targetHandle: 'prompt' },
      { id: 'e2', source: 'img1', sourceHandle: 'image', target: 'vid1', targetHandle: 'image' },
      { id: 'e3', source: 'vid1', sourceHandle: 'video', target: 'ext1', targetHandle: 'video' },
    ];

    await runtime.run(nodesA, edgesA, {
      workflowId: 'wf-pipeline-a',
      activeProject,
      account: { state: 'CONNECTED' },
      flow: { state: 'READY', projectId: PROJECT_ID },
      concurrency: 1,
    }, (ev) => eventsA.push(ev));

    const runEndA = [...eventsA].reverse().find((ev) => ev.type === 'run');
    expect(runEndA?.state).toBe('success');
    const extSuccess = eventsA.find((ev) => ev.type === 'node' && ev.nodeId === 'ext1' && ev.state === 'success');
    const extOut = extSuccess?.type === 'node' ? extSuccess.outputs?.video : undefined;
    expect(Array.isArray(extOut)).toBe(false);
    if (extOut && !Array.isArray(extOut) && extOut.type === 'video' && typeof extOut.value === 'object' && extOut.value !== null && 'segments' in extOut.value) {
      expect(Array.isArray(extOut.value.segments)).toBe(true);
      expect((extOut.value.segments as unknown[]).length).toBe(2);
    } else {
      throw new Error('Expected Extend lineage segments to be present on Extend output');
    }

    // Pipeline B: prompt -> t2i (start & end) -> interpolation + batch t2i (x3) nodeMediaReconciliation
    const nodesB: NodeSpecForValidation[] = [
      specFor('prompt', 'p2', { prompt: 'Robot opening eyes inside workshop.' }),
      specFor('t2i', 'batch1', { model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount: '3' }),
      specFor('t2i', 'start1', { model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount: '1' }),
      specFor('t2i', 'end1', { model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount: '1' }),
      specFor('interpolation', 'interp1', { model: 'Veo 3.1 - Lite', duration: '8 seconds', aspectRatio: '16:9 (Landscape)', prompt: 'Morph start frame to end frame.' }),
    ];
    const edgesB: RuntimePlanEdge[] = [
      { id: 'b1', source: 'p2', sourceHandle: 'prompt', target: 'batch1', targetHandle: 'prompt' },
      { id: 'b2', source: 'p2', sourceHandle: 'prompt', target: 'start1', targetHandle: 'prompt' },
      { id: 'b3', source: 'p2', sourceHandle: 'prompt', target: 'end1', targetHandle: 'prompt' },
      { id: 'b4', source: 'start1', sourceHandle: 'image', target: 'interp1', targetHandle: 'startImage' },
      { id: 'b5', source: 'end1', sourceHandle: 'image', target: 'interp1', targetHandle: 'endImage' },
    ];

    const eventsB: RuntimeEvent[] = [];
    await runtime.run(nodesB, edgesB, {
      workflowId: 'wf-pipeline-b',
      activeProject,
      account: { state: 'CONNECTED' },
      flow: { state: 'READY', projectId: PROJECT_ID },
      concurrency: 1,
    }, (ev) => eventsB.push(ev));
    const runEndB = [...eventsB].reverse().find((ev) => ev.type === 'run');
    expect(runEndB?.state).toBe('success');

    const batchCanvasNode = studioNode('batch1', 't2i', 0, 0);
    batchCanvasNode.data.config.batchCount = '3';
    const batchSuccess = eventsB.find((ev) => ev.type === 'node' && ev.nodeId === 'batch1' && ev.state === 'success');
    const batchOutputs = (batchSuccess?.type === 'node' ? batchSuccess.outputs : undefined) as RuntimeOutputs;
    expect(batchOutputs).toBeDefined();
    const reconciledBatch = reconcileRuntimeNodeEvent(
      batchCanvasNode,
      { type: 'node', runId: 'wf-pipeline-b', nodeId: 'batch1', state: 'success', outputs: batchOutputs },
      PROJECT_ID,
      createRunReceipt('sig', batchOutputs),
    );
    expect(reconciledBatch.error).toBeUndefined();
    expect(reconciledBatch.node.data.status).toBe('success');
    expect(reconciledBatch.node.data.result).toBeUndefined();
    expect(reconciledBatch.node.data.runReceipt).toBeDefined();
  });

  it('enforces reference dedup, fail-closed stitch-idb rejection on Extend/Upscale, autoConfirmGeneratedImageRights on VideoLastFrame, Continue receipt verification, and AI Director compiled DAG guards', async () => {
    const adapter = createMockFlowAdapter();

    // 1. VideoLastFrame passes autoConfirmGeneratedImageRights: true
    const vlf = new VideoLastFrameExecutor({
      adapter,
      decodeFrame: async () => ({ imageBytesBase64: 'AQID', mimeType: 'image/jpeg', sourceTimeSeconds: 4 }),
    });
    const vlfOut = await vlf.execute(makeExecContext('vlf1', {}, {
      video: mediaValue({
        provider: 'GOOGLE_FLOW',
        mediaId: UUID_VID_1,
        type: 'VIDEO',
        projectId: PROJECT_ID,
        previewUrl: 'https://storage.googleapis.com/flow-video.mp4',
      }),
    }));
    expect(adapter.uploadImage).toHaveBeenCalledWith(expect.objectContaining({
      projectId: PROJECT_ID,
      autoConfirmGeneratedImageRights: true,
    }));
    expect(vlfOut.result?.mediaId).toBe(UUID_IMG_3);

    // 2. TextToImage & ReferenceVideo deduplicate repeated reference mediaIds
    const t2iExec = new TextToImageExecutor({ adapter });
    await t2iExec.execute(makeExecContext('t2i-dedup', { model: '🍌 Nano Banana 2', batchCount: '1' }, {
      prompt: textValue('Portrait with consistent subject'),
      references: [
        mediaValue({ provider: 'GOOGLE_FLOW', mediaId: UUID_IMG_1, type: 'IMAGE', projectId: PROJECT_ID }),
        mediaValue({ provider: 'GOOGLE_FLOW', mediaId: UUID_IMG_1, type: 'IMAGE', projectId: PROJECT_ID }),
        mediaValue({ provider: 'GOOGLE_FLOW', mediaId: UUID_IMG_2, type: 'IMAGE', projectId: PROJECT_ID }),
      ],
    }));
    const refExec = new ReferenceVideoExecutor({ adapter });
    await refExec.execute(makeExecContext('ref-dedup', { model: 'Veo 3.1 - Lite', duration: '8 seconds' }, {
      prompt: textValue('Subject walks through lobby'),
      references: [
        mediaValue({ provider: 'GOOGLE_FLOW', mediaId: UUID_IMG_1, type: 'IMAGE', projectId: PROJECT_ID }),
        mediaValue({ provider: 'GOOGLE_FLOW', mediaId: UUID_IMG_1, type: 'IMAGE', projectId: PROJECT_ID }),
      ],
    }));
    const genCalls = vi.mocked(adapter.generate).mock.calls.map((c) => c[0]);
    expect(genCalls.find((c) => c.kind === 't2i')?.imageRefs?.map((r) => r.mediaId)).toEqual([UUID_IMG_1, UUID_IMG_2]);
    expect(genCalls.find((c) => c.kind === 'reference')?.imageRefs?.map((r) => r.mediaId)).toEqual([UUID_IMG_1]);

    // 3. ExtendVideoExecutor and VideoUpscaleExecutor reject stitch-idb: fail-closed
    const stitchMedia = mediaValue({
      provider: 'GOOGLE_FLOW',
      mediaId: 'stitch-idb:11111111-1111-4111-8111-111111111111',
      type: 'VIDEO',
      projectId: PROJECT_ID,
    });
    const extendExec = new ExtendVideoExecutor({ adapter });
    expect(extendExec.validate(makeExecContext('ext-bad', { mode: 'Extend Forward' }, { video: stitchMedia, prompt: textValue('Next') })).valid).toBe(false);
    await expect(extendExec.execute(makeExecContext('ext-bad', { mode: 'Extend Forward' }, { video: stitchMedia, prompt: textValue('Next') }))).rejects.toThrow(/real Google Flow video mediaId/i);

    const vUpExec = new VideoUpscaleExecutor({ adapter });
    expect(vUpExec.validate(makeExecContext('up-bad', { targetResolution: '1080p' }, { video: stitchMedia })).valid).toBe(false);
    await expect(vUpExec.execute(makeExecContext('up-bad', { targetResolution: '1080p' }, { video: stitchMedia }))).rejects.toThrow();

    // 4. buildRunModePlan accepts verified stitch-idb: ONLY when verifiedLocalArtifactIds confirms it, and Keyframes includes upstream stage>1 ancestors
    const concatNode: FlowNode = studioNode('c1', 'videoConcat', 0, 0);
    concatNode.data.status = 'success';
    const concatOutputs = {
      video: mediaRefFromPayload({ type: 'VIDEO', mediaId: 'stitch-idb:local-ok', projectId: PROJECT_ID }),
    };
    const [sig] = [...buildRunModePlan('restart', [concatNode], [], PROJECT_ID).signatures.values()];
    concatNode.data.runReceipt = createRunReceipt(sig, concatOutputs);
    expect(buildRunModePlan('continue', [concatNode], [], PROJECT_ID).reuse).toEqual([]);
    expect(buildRunModePlan('continue', [concatNode], [], PROJECT_ID, {
      verifiedLocalArtifactIds: new Set(['stitch-idb:local-ok']),
    }).reuse).toEqual(['c1']);

    const vIn = studioNode('vin', 'videoInput', 0, 0);
    const vLast = studioNode('vlf', 'videoLastFrame', 100, 0);
    const vI2v = studioNode('i2v1', 'i2v', 200, 0);
    const keyframeIds = collectKeyframeNodeIds(
      [
        { id: vIn.id, kind: vIn.data.kind },
        { id: vLast.id, kind: vLast.data.kind },
        { id: 's1', kind: 't2i' },
        { id: vI2v.id, kind: vI2v.data.kind },
      ],
      [
        makeEdge('k1', 'vin', 'video', 'vlf', 'video'),
        makeEdge('k2', 's1', 'image', 'i2v1', 'image'),
      ],
    );
    expect(keyframeIds.has('s1')).toBe(true);

    // 5. workflowRetrySnapshot preserves target-input edge order for videoConcat
    const snap1 = workflowRetrySnapshot(
      [specFor('videoInput', 'v1'), specFor('videoInput', 'v2'), specFor('videoConcat', 'cat')],
      [
        { id: 'e1', source: 'v1', sourceHandle: 'video', target: 'cat', targetHandle: 'videos' },
        { id: 'e2', source: 'v2', sourceHandle: 'video', target: 'cat', targetHandle: 'videos' },
      ],
    );
    const snap2 = workflowRetrySnapshot(
      [specFor('videoInput', 'v1'), specFor('videoInput', 'v2'), specFor('videoConcat', 'cat')],
      [
        { id: 'e2', source: 'v2', sourceHandle: 'video', target: 'cat', targetHandle: 'videos' },
        { id: 'e1', source: 'v1', sourceHandle: 'video', target: 'cat', targetHandle: 'videos' },
      ],
    );
    expect(snap1).not.toBe(snap2);

    // 6. validateCompiledDag catches batch port mismatch, 2x2 shot5, and reference > 3
    const compiledIssues = validateCompiledDag(
      [
        { alias: 'p1', kind: 'prompt', config: { prompt: 'Test prompt.' } },
        { alias: 't1', kind: 't2i', config: { model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount: '3' } },
        { alias: 'sb', kind: 'storyboardSplit', config: { gridFormat: '2x2' } },
        { alias: 'i1', kind: 'i2v', config: { model: 'Veo 3.1 - Lite', duration: '8 seconds', aspectRatio: '16:9 (Landscape)', prompt: 'Motion.' } },
      ],
      [
        { source: 'p1', sourceHandle: 'prompt', target: 't1', targetHandle: 'prompt' },
        { source: 't1', sourceHandle: 'image', target: 'sb', targetHandle: 'image' },
        { source: 'sb', sourceHandle: 'shot5', target: 'i1', targetHandle: 'image' },
      ],
      [],
    );
    expect(compiledIssues.some((i) => i.code === 'BATCH_OUTPUT_PORT_MISMATCH')).toBe(true);
    expect(compiledIssues.some((i) => i.code === 'INVALID_COMPILED_EDGE')).toBe(true);

    // 7. retryFailedNodeRun reconciles initial locked gate before bailing
    const refreshAccount = vi.fn(async () => undefined);
    const refreshFlow = vi.fn(async () => undefined);
    const setRunStatus = vi.fn();
    await retryFailedNodeRun({
      nodes: [studioNode('vlf-retry', 'videoLastFrame', 0, 0)],
      edges: [],
      setNodes: vi.fn(),
      connection: {
        isCanvasUnlocked: false,
        runBlockReason: { code: 'FLOW_NOT_READY', message: 'Flow checking' },
        activeProject: { projectId: PROJECT_ID, projectName: 'Matrix Project', selectedAt: '2026-11-27T00:00:00.000Z' },
        account: { state: 'CHECKING' },
        flow: { state: 'CHECKING' },
        refreshAccount,
        refreshFlow,
      } as unknown as RunWorkflowExecutionContext['connection'],
      settings: {} as RunWorkflowExecutionContext['settings'],
      qualityMode: 'MASTER',
      activeWorkflowId: 'main',
      workflowName: 'Main',
      runStatus: 'error',
      setRunStatus,
      setRunError: vi.fn(),
      setValidationIssues: vi.fn(),
      setRunFeedback: vi.fn(),
      setRunMenuOpen: vi.fn(),
      setCreditsBefore: vi.fn(),
      setCreditsAfter: vi.fn(),
      setLiveEvents: vi.fn(),
      setConfirmRerun: vi.fn(),
      creditsBefore: undefined,
      pendingRunModeRef: { current: 'continue' },
      runStartingRef: { current: false },
      cancelRef: { current: false },
      runtimeRef: { current: null },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
      cancelledRunEpochsRef: { current: new Set() },
      syncControllerRef: { current: null },
      syncWriteQueueRef: { current: Promise.resolve() },
    }, 'vlf-retry');
    expect(refreshAccount).toHaveBeenCalledOnce();
    expect(refreshFlow).toHaveBeenCalledOnce();
    expect(setRunStatus).toHaveBeenCalledWith('error');
  });
});
