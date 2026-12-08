import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkflowRuntime, type RuntimeEvent } from '../../src/runtime/WorkflowRuntime';
import { VideoLastFrameExecutor } from '../../src/runtime/executors/VideoLastFrameExecutor';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import type { NodeSpecForValidation } from '../../src/runtime/GraphValidator';
import type { NodeExecutor } from '../../src/engine/execution/NodeExecutor';
import { reconcileRuntimeNodeEvent } from '../../src/ui/studio/nodeMediaReconciliation';
import { createRunReceipt, runNodeSignatures } from '../../src/ui/studio/workflowRunMode';
import { node as makeCanvasNode, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { buildValidationSpecs } from '../../src/ui/studio/studioGraphValidation';
import {
  buildStudioQualityGateHooks,
  executeRunWorkflow,
  type RunWorkflowExecutionContext,
} from '../../src/ui/studio/runWorkflowExecution';
import { AgentClient } from '../../src/agent/AgentClient';
import {
  QUALITY_GATE_RECEIPTS_PREFIX,
  START_FRAME_CHECKLIST_KEYS,
  clearProjectQualityGateConfig,
  clearQualityGateReceipts,
  findQualityGateReceipt,
  getBlockingQualityGateReceipts,
  inspectTechnicalImagePayload,
  qualityGateStorageKey,
  readQualityGateReceipts,
  saveProjectQualityGateConfig,
  saveQualityGateReceipt,
} from '../../src/agent/evaluation/GateVerdictTypes';
import { evaluateStartFrameQcGate } from '../../src/agent/evaluation/StartFrameQcGate';
import { evaluateEndStateGate } from '../../src/agent/evaluation/EndStateGate';

const PROJECT = {
  projectId: 'proj-gates-11-16',
  projectName: 'Gates Verification Project',
  selectedAt: '2026-12-08T14:00:00.000Z',
};
const ACCOUNT = { state: 'CONNECTED' as const, email: 'chef@example.com' };
const FLOW = { state: 'READY' as const, projectId: PROJECT.projectId };

function buildGraph(
  defs: Array<{ kind: string; id: string; config?: Record<string, string> }>,
  edges: FlowEdge[],
): { canvasNodes: FlowNode[]; specs: NodeSpecForValidation[]; edges: FlowEdge[] } {
  const canvasNodes = defs.map((d) => makeCanvasNode(d.id, d.kind, 0, 0, { config: d.config ?? {} }));
  const specs = buildValidationSpecs(canvasNodes, edges);
  return { canvasNodes, specs, edges };
}

/** Build a valid minimal 24-bit uncompressed BMP dataUrl with uniform RGB color for deterministic pixel tests. */
function makeSolidBmpDataUrl(r: number, g: number, b: number, width = 4, height = 4): string {
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowStride * height;
  const totalSize = 54 + pixelBytes;
  const buf = new Uint8Array(totalSize);
  // BMP Header ('BM')
  buf[0] = 0x42;
  buf[1] = 0x4d;
  buf[2] = totalSize & 0xff;
  buf[3] = (totalSize >> 8) & 0xff;
  buf[10] = 54; // pixel array offset
  // DIB Header (BITMAPINFOHEADER = 40 bytes)
  buf[14] = 40;
  buf[18] = width & 0xff;
  buf[22] = height & 0xff;
  buf[26] = 1; // planes
  buf[28] = 24; // 24 bpp
  buf[34] = pixelBytes & 0xff;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = 54 + y * rowStride + x * 3;
      buf[idx] = b & 0xff;
      buf[idx + 1] = g & 0xff;
      buf[idx + 2] = r & 0xff;
    }
  }
  const base64 = Buffer.from(buf).toString('base64');
  return `data:image/bmp;base64,${base64}`;
}

/** Build a syntactically valid minimal JPEG (SOI + APP0 + SOF0 16x16 + SOS + scan + EOI). */
function makeValidJpegDataUrl(): string {
  const bytes = new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, // APP0
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, // SOF0 16x16
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, // SOS
    0x7f, 0xa5, 0x33, 0x91, 0x4c, 0x2e, // non-empty entropy scan
    0xff, 0xd9, // EOI
  ]);
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    storage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
    },
  };
}

function makeMockAdapter(overrides: Partial<GoogleFlowAdapter> = {}) {
  const generatedPayloads: Array<{ kind: string; prompt?: string; startImage?: { mediaId?: string } }> = [];
  let seq = 0;
  const adapter: GoogleFlowAdapter = {
    healthCheck: vi.fn(async () => ({ account: ACCOUNT, flow: FLOW })),
    listProjects: vi.fn(async () => ({ projects: [], source: 'runtime' as const })),
    createProject: vi.fn(async (title: string) => ({ projectId: 'new-p', projectTitle: title })),
    selectProject: vi.fn(async (projectId: string) => ({ projectId, selectedAt: new Date().toISOString() })),
    uploadImage: vi.fn(async (req) => {
      seq += 1;
      return {
        mediaId: `uploaded-last-frame-${seq}`,
        type: 'IMAGE' as const,
        projectId: req.projectId,
        previewUrl: 'https://cdn.example/last-frame.jpg',
      };
    }),
    generate: vi.fn(async (payload) => {
      seq += 1;
      generatedPayloads.push({
        kind: payload.kind,
        prompt: payload.prompt,
        startImage: payload.startImage,
      });
      return {
        mediaId: `${payload.kind}-media-${seq}`,
        type: payload.kind === 't2i' ? ('IMAGE' as const) : ('VIDEO' as const),
        projectId: payload.projectId,
        previewUrl:
          payload.kind === 't2i'
            ? `https://cdn.example/img-${seq}.jpg`
            : `https://cdn.example/vid-${seq}.mp4`,
        completedViaUi: true,
      };
    }),
    waitForMedia: vi.fn(async (req) => ({
      status: 'SUCCESSFUL' as const,
      media: {
        mediaId: req.mediaId,
        type: (req.mediaType ?? 'VIDEO') as 'IMAGE' | 'VIDEO',
        projectId: req.projectId,
        previewUrl: `https://cdn.example/${req.mediaId}.mp4`,
      },
    })),
    resolvePreviewUrl: vi.fn(async () => undefined),
    downloadMedia: vi.fn(async () => ({ ok: true, downloadId: 7, filename: 'out.mp4' })),
    cancel: vi.fn(async () => ({})),
    ...overrides,
  };
  return { adapter, generatedPayloads };
}

describe('Sections 11 & 16 — Start Frame QC Gate, End State Gate & 6-Tier Verification Model', () => {
  let mem: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem.storage);
    vi.stubGlobal('window', {
      setInterval: (fn: () => void, ms?: number) => setInterval(fn, ms),
      clearInterval: (id: number) => clearInterval(id),
      dispatchEvent: () => true,
    });
    clearQualityGateReceipts();
  });

  afterEach(() => {
    clearProjectQualityGateConfig(PROJECT.projectId);
    clearQualityGateReceipts(PROJECT.projectId);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('1. Bad keyframe (chicken outside bowl) triggers START_FRAME_QC_BLOCKED -> Stage-1 image stays success on canvas, dependent Shot 12 & Shot 15 execute 0 times (0 video credits), and independent branches still complete', async () => {
    const { adapter, generatedPayloads } = makeMockAdapter();
    const brightKeyframeBmp = makeSolidBmpDataUrl(210, 165, 110);

    // Graph with TWO branches:
    // Branch A (Cooking branch with bad keyframe_10 -> Shot 12 (i2v) -> Shot 15 (extend)):
    //   p10 -> keyframe_10 (t2i) -> shot_12 (i2v) -> shot_15 (extend)
    // Branch B (Independent branch with valid keyframe_B -> shot_B (i2v) -> dl_B (download)):
    //   pB  -> keyframe_B (t2i)  -> shot_B (i2v)  -> dl_B (download)
    const edges: FlowEdge[] = [
      { id: 'e-p10-kf10', source: 'p10', sourceHandle: 'prompt', target: 'keyframe_10', targetHandle: 'prompt' },
      { id: 'e-kf10-s12', source: 'keyframe_10', sourceHandle: 'image', target: 'shot_12', targetHandle: 'image' },
      { id: 'e-p12-s12', source: 'p12', sourceHandle: 'prompt', target: 'shot_12', targetHandle: 'prompt' },
      { id: 'e-s12-s15', source: 'shot_12', sourceHandle: 'video', target: 'shot_15', targetHandle: 'video' },
      { id: 'e-p15-s15', source: 'p15', sourceHandle: 'prompt', target: 'shot_15', targetHandle: 'prompt' },

      { id: 'e-pB-kfB', source: 'pB', sourceHandle: 'prompt', target: 'keyframe_B', targetHandle: 'prompt' },
      { id: 'e-kfB-sB', source: 'keyframe_B', sourceHandle: 'image', target: 'shot_B', targetHandle: 'image' },
      { id: 'e-pB-sB', source: 'pB', sourceHandle: 'prompt', target: 'shot_B', targetHandle: 'prompt' },
      { id: 'e-sB-dlB', source: 'shot_B', sourceHandle: 'video', target: 'dl_B', targetHandle: 'media' },
    ];

    const built = buildGraph(
      [
        { kind: 'prompt', id: 'p10', config: { prompt: '3D anime orange cat chef in green apron; raw cut chicken inside clear glass bowl' } },
        { kind: 't2i', id: 'keyframe_10', config: { model: '🍌 Nano Banana 2' } },
        { kind: 'prompt', id: 'p12', config: { prompt: 'Cat pours liquid seasoning from clear cup into glass bowl of chicken' } },
        { kind: 'i2v', id: 'shot_12', config: { model: 'Omni 1.2 Flash', duration: '6 seconds', resolution: '720p' } },
        { kind: 'prompt', id: 'p15', config: { prompt: 'Cat stirs seasoned chicken smoothly inside clear glass bowl' } },
        { kind: 'extend', id: 'shot_15', config: { model: 'Veo 3.1 - Lite', mode: 'Extend Forward', duration: '8 seconds' } },

        { kind: 'prompt', id: 'pB', config: { prompt: '3D anime kitchen establishing shot with simmering broth pot' } },
        { kind: 't2i', id: 'keyframe_B', config: { model: '🍌 Nano Banana 2' } },
        { kind: 'i2v', id: 'shot_B', config: { model: 'Omni 1.2 Flash', duration: '6 seconds', resolution: '720p' } },
        { kind: 'download', id: 'dl_B', config: { fileName: 'branch-b', autoDownload: 'true' } },
      ],
      edges,
    );

    // Mirror Studio canvas reconciliation to prove keyframe_10 stays 'success' on canvas!
    let canvasNodes = built.canvasNodes;
    const nodes = built.specs;
    const signatures = runNodeSignatures(canvasNodes, edges, PROJECT.projectId);
    const events: RuntimeEvent[] = [];

    const runtime = new WorkflowRuntime(adapter);
    await runtime.run(
      nodes,
      edges,
      {
        workflowId: 'wf-start-frame-block',
        activeProject: PROJECT,
        account: ACCOUNT,
        flow: FLOW,
        onAfterStartFrameNode: async (ctx) => {
          if (ctx.nodeId === 'keyframe_10') {
            return evaluateStartFrameQcGate({
              projectId: ctx.projectId,
              nodeId: ctx.nodeId,
              mediaId: ctx.result!.mediaId,
              mediaProjectId: ctx.result?.projectId,
              dataUrl: brightKeyframeBmp,
              downstreamNodeIds: ctx.dependentVideoNodeIds,
              expectedStartState: {
                character: '3D anime orange tabby cat chef',
                wardrobeLocks: { apron: 'green' },
                spatialContainment: 'Every raw cut chicken piece is inside the clear glass mixing bowl; cutting board is empty',
                containerMaterialAssertions: ['clear glass mixing bowl'],
                negativeConstraints: ['human hands'],
                forbiddenPrematureCompletion: ['cooked golden chicken'],
              },
              inspectVisual: async () => ({
                verdict: 'BLOCKED',
                checkedItems: {
                  character: 'PASS',
                  wardrobe: 'PASS',
                  container: 'FAIL',
                  spatialPlacement: 'FAIL',
                },
                findings: [
                  {
                    category: 'container',
                    severity: 'high',
                    expected: 'All raw cut chicken pieces inside clear glass mixing bowl',
                    observed: 'Raw chicken pieces are scattered outside the bowl on the wooden cutting board',
                    suggestion:
                      'State affirmatively: Every raw diced chicken piece sits inside the clear glass mixing bowl, and the wooden cutting board is completely empty.',
                    blocking: true,
                  },
                ],
                summary: 'Chicken is outside the clear glass bowl on the cutting board.',
              }),
            });
          }

          return evaluateStartFrameQcGate({
            projectId: ctx.projectId,
            nodeId: ctx.nodeId,
            mediaId: ctx.result!.mediaId,
            mediaProjectId: ctx.result?.projectId,
            dataUrl: brightKeyframeBmp,
            downstreamNodeIds: ctx.dependentVideoNodeIds,
            expectedStartState: { setting: '3D anime kitchen counter with broth pot' },
            inspectVisual: async () => ({
              verdict: 'PASS',
              summary: 'Branch B keyframe matches all 12 criteria.',
            }),
          });
        },
      },
      (event) => {
        events.push(event);
        if (event.type === 'node') {
          const sig = signatures.get(event.nodeId);
          const receipt = event.state === 'success' && event.outputs && sig
            ? createRunReceipt(sig, event.outputs)
            : undefined;
          canvasNodes = canvasNodes.map((cn) =>
            cn.id === event.nodeId ? reconcileRuntimeNodeEvent(cn, event, PROJECT.projectId, receipt).node : cn,
          );
        }
      },
    );

    // 1) Stage-1 bad keyframe_10 remains 'success' on canvas with valid result & receipt for inspection/repair!
    const kf10Canvas = canvasNodes.find((n) => n.id === 'keyframe_10')!;
    expect(kf10Canvas.data.status).toBe('success');
    expect(kf10Canvas.data.result?.mediaId).toBeTruthy();
    expect(kf10Canvas.data.runReceipt).toBeDefined();

    // 2) Dependent Shot 12 & Shot 15 executed 0 times (0 video credits spent on blocked branch!)
    const videoPromptsSubmitted = generatedPayloads
      .filter((p) => p.kind !== 't2i')
      .map((p) => p.prompt);
    expect(videoPromptsSubmitted).toEqual(['3D anime kitchen establishing shot with simmering broth pot']);
    expect(generatedPayloads.filter((p) => p.kind === 'extend')).toHaveLength(0);

    const shot12Event = events.find(
      (e): e is Extract<RuntimeEvent, { type: 'node' }> => e.type === 'node' && e.nodeId === 'shot_12',
    );
    const shot15Event = events.find(
      (e): e is Extract<RuntimeEvent, { type: 'node' }> => e.type === 'node' && e.nodeId === 'shot_15',
    );
    expect(shot12Event).toMatchObject({
      state: 'skipped',
      gateBlocked: true,
      error: { code: 'START_FRAME_QC_BLOCKED', reason: 'START_FRAME_QC_BLOCKED', retryable: false },
    });
    expect(shot15Event).toMatchObject({
      state: 'skipped',
      gateBlocked: true,
      error: { code: 'START_FRAME_QC_BLOCKED', reason: 'START_FRAME_QC_BLOCKED', retryable: false },
    });

    const shot12Canvas = canvasNodes.find((n) => n.id === 'shot_12')!;
    const shot15Canvas = canvasNodes.find((n) => n.id === 'shot_15')!;
    expect(shot12Canvas.data.status).toBe('skipped');
    expect(shot12Canvas.data.errorCode).toBe('START_FRAME_QC_BLOCKED');
    expect(shot15Canvas.data.status).toBe('skipped');
    expect(shot15Canvas.data.errorCode).toBe('START_FRAME_QC_BLOCKED');

    // 3) Independent Branch B completed end-to-end!
    expect(canvasNodes.find((n) => n.id === 'keyframe_B')?.data.status).toBe('success');
    expect(canvasNodes.find((n) => n.id === 'shot_B')?.data.status).toBe('success');
    expect(canvasNodes.find((n) => n.id === 'dl_B')?.data.status).toBe('success');
    expect(adapter.downloadMedia).toHaveBeenCalledOnce();

    // 4) 6-tier receipt persisted in localStorage with renderSuccess=PASS vs content=FAIL
    const storedKf10Receipt = findQualityGateReceipt(PROJECT.projectId, 'keyframe_10', { gateType: 'start_frame' });
    expect(storedKf10Receipt).toBeDefined();
    expect(storedKf10Receipt?.verdict).toBe('BLOCKED');
    expect(storedKf10Receipt?.code).toBe('START_FRAME_QC_BLOCKED');
    expect(storedKf10Receipt?.tiers).toEqual({
      renderSuccess: 'PASS',
      technical: 'PASS',
      content: 'FAIL',
      stateTransition: 'PASS',
      continuity: 'PASS',
      productionAcceptance: 'NOT_CLEARED',
    });
    expect(storedKf10Receipt?.checkedItems.container).toBe('FAIL');
    expect(storedKf10Receipt?.checkedItems.spatialPlacement).toBe('FAIL');
    expect(storedKf10Receipt?.suggestedRepair).toContain('clear glass mixing bowl');
  });

  it('2. Missing vision model returns REVIEW_REQUIRED (VISION_MODEL_NOT_CONFIGURED) and pauses before Stage-2 dispatch with 0 video credits spent', async () => {
    const { adapter, generatedPayloads } = makeMockAdapter();
    const unconfiguredClient = new AgentClient({
      baseUrl: 'http://localhost:20128/v1',
      token: '', // No AI Gateway token configured!
      model: 'cx/gpt-5.6-luna',
    });
    const keyframeBmp = makeSolidBmpDataUrl(120, 180, 140);

    const edges: FlowEdge[] = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'kf1', targetHandle: 'prompt' },
      { id: 'e2', source: 'kf1', sourceHandle: 'image', target: 'vid1', targetHandle: 'image' },
      { id: 'e3', source: 'p1', sourceHandle: 'prompt', target: 'vid1', targetHandle: 'prompt' },
    ];
    const { specs: nodes } = buildGraph(
      [
        { kind: 'prompt', id: 'p1', config: { prompt: 'Cat chef with green apron and raw chicken inside glass bowl' } },
        { kind: 't2i', id: 'kf1', config: { model: '🍌 Nano Banana 2' } },
        { kind: 'i2v', id: 'vid1', config: { model: 'Omni 1.2 Flash', duration: '6 seconds' } },
      ],
      edges,
    );

    const events: RuntimeEvent[] = [];
    const runtime = new WorkflowRuntime(adapter);
    await runtime.run(
      nodes,
      edges,
      {
        workflowId: 'wf-no-vision-pause',
        activeProject: PROJECT,
        account: ACCOUNT,
        flow: FLOW,
        onAfterStartFrameNode: async (ctx) =>
          evaluateStartFrameQcGate({
            projectId: ctx.projectId,
            nodeId: ctx.nodeId,
            mediaId: ctx.result!.mediaId,
            mediaProjectId: ctx.result?.projectId,
            dataUrl: keyframeBmp,
            client: unconfiguredClient,
            expectedStartState: {
              character: 'orange cat',
              wardrobeLocks: ['green apron'],
            },
          }),
      },
      (e) => events.push(e),
    );

    // Stage-1 T2I ran once, Stage-2 I2V ran ZERO times!
    expect(generatedPayloads.map((p) => p.kind)).toEqual(['t2i']);
    expect(events.some((e) => e.type === 'node' && e.nodeId === 'kf1' && e.state === 'success')).toBe(true);
    expect(events.some((e) => e.type === 'node' && e.nodeId === 'vid1')).toBe(false);

    // Runtime paused cleanly at Stage 1 with VISION_MODEL_NOT_CONFIGURED!
    const pauseEvent = events.find(
      (e): e is Extract<RuntimeEvent, { type: 'run' }> => e.type === 'run' && e.state === 'paused',
    );
    expect(pauseEvent).toMatchObject({
      type: 'run',
      state: 'paused',
      pausedStage: 1,
      gateCode: 'VISION_MODEL_NOT_CONFIGURED',
    });

    // Receipt preserves Tiers 1-2 = PASS while Tiers 3-5 = REVIEW_REQUIRED (NEVER silent PASS!)
    const receipt = findQualityGateReceipt(PROJECT.projectId, 'kf1', { gateType: 'start_frame' });
    expect(receipt).toBeDefined();
    expect(receipt?.verdict).toBe('REVIEW_REQUIRED');
    expect(receipt?.code).toBe('VISION_MODEL_NOT_CONFIGURED');
    expect(receipt?.tiers).toEqual({
      renderSuccess: 'PASS',
      technical: 'PASS',
      content: 'REVIEW_REQUIRED',
      stateTransition: 'REVIEW_REQUIRED',
      continuity: 'REVIEW_REQUIRED',
      productionAcceptance: 'NOT_CLEARED',
    });
    for (const key of START_FRAME_CHECKLIST_KEYS) {
      expect(receipt?.checkedItems[key]).toBe('REVIEW_REQUIRED');
    }
  });

  it('3. Bad Shot_k end state triggers END_STATE_GATE_BLOCKED -> Shot_k stays success (paid receipt protected), downstream Shot_{k+1} & Stitch execute 0 times', async () => {
    const { adapter, generatedPayloads } = makeMockAdapter();
    const validEndFrameBmp = makeSolidBmpDataUrl(180, 140, 95);
    const vlfExec = new VideoLastFrameExecutor({
      adapter,
      decodeFrame: async () => ({
        imageBytesBase64: makeValidJpegDataUrl().slice('data:image/jpeg;base64,'.length),
        mimeType: 'image/jpeg',
        sourceTimeSeconds: 5.95,
      }),
    });
    const overrides = new Map<string, NodeExecutor>([['videoLastFrame', vlfExec]]);

    // Pipeline: p1 -> kf1 (t2i) -> shot_1 (i2v) -> vlf_1 (videoLastFrame) -> p2 + shot_2 (i2v) -> stitch (videoConcat)
    const edges: FlowEdge[] = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'kf1', targetHandle: 'prompt' },
      { id: 'e2', source: 'kf1', sourceHandle: 'image', target: 'shot_1', targetHandle: 'image' },
      { id: 'e3', source: 'p1', sourceHandle: 'prompt', target: 'shot_1', targetHandle: 'prompt' },
      { id: 'e4', source: 'shot_1', sourceHandle: 'video', target: 'vlf_1', targetHandle: 'video' },
      { id: 'e5', source: 'vlf_1', sourceHandle: 'image', target: 'shot_2', targetHandle: 'image' },
      { id: 'e6', source: 'p2', sourceHandle: 'prompt', target: 'shot_2', targetHandle: 'prompt' },
      { id: 'e7', source: 'shot_1', sourceHandle: 'video', target: 'stitch_all', targetHandle: 'videos' },
      { id: 'e8', source: 'shot_2', sourceHandle: 'video', target: 'stitch_all', targetHandle: 'videos' },
    ];
    const built3 = buildGraph(
      [
        { kind: 'prompt', id: 'p1', config: { prompt: 'Shot 1: cat pours entire cup of fish-sauce seasoning into clear bowl of chicken' } },
        { kind: 't2i', id: 'kf1', config: { model: '🍌 Nano Banana 2' } },
        { kind: 'i2v', id: 'shot_1', config: { model: 'Omni 1.2 Flash', duration: '6 seconds' } },
        { kind: 'videoLastFrame', id: 'vlf_1' },
        { kind: 'prompt', id: 'p2', config: { prompt: 'Shot 2: cat transfers seasoned chicken from bowl into hot wok' } },
        { kind: 'i2v', id: 'shot_2', config: { model: 'Omni 1.2 Flash', duration: '6 seconds' } },
        { kind: 'videoConcat', id: 'stitch_all', config: { transition: 'cut', fps: '24' } },
      ],
      edges,
    );

    let canvasNodes = built3.canvasNodes;
    const nodes = built3.specs;
    const signatures = runNodeSignatures(canvasNodes, edges, PROJECT.projectId);
    const events: RuntimeEvent[] = [];

    const runtime = new WorkflowRuntime(adapter, overrides);
    await runtime.run(
      nodes,
      edges,
      {
        workflowId: 'wf-end-state-blocked',
        activeProject: PROJECT,
        account: ACCOUNT,
        flow: FLOW,
        onAfterStartFrameNode: async (ctx) =>
          evaluateStartFrameQcGate({
            projectId: ctx.projectId,
            nodeId: ctx.nodeId,
            mediaId: ctx.result!.mediaId,
            dataUrl: validEndFrameBmp,
            expectedStartState: { spatialContainment: 'chicken inside bowl, seasoning cup full' },
            inspectVisual: async () => ({ verdict: 'PASS', summary: 'Shot 1 start keyframe clean.' }),
          }),
        onAfterEndStateNode: async (ctx) => {
          // Defer until videoLastFrame decodes the actual final frame JPEG of Shot 1
          if (ctx.trigger === 'shot' && ctx.bridgeVideoLastFrameNodeIds.length > 0) {
            return { verdict: 'PASS', deferToVideoLastFrame: true };
          }
          return evaluateEndStateGate({
            projectId: ctx.projectId,
            nodeId: ctx.nodeId,
            sourceShotNodeId: ctx.sourceShotNode?.id,
            mediaId: ctx.result!.mediaId,
            dataUrl: validEndFrameBmp,
            downstreamNodeIds: ctx.dependentShotNodeIds,
            expectedEndState: {
              expectedEndState: 'All seasoning liquid poured into glass bowl; seasoning cup is now empty',
              requiredCompletedActions: ['pour_seasoning'],
            },
            nextShotPreconditions: {
              nextShotNodeId: 'shot_2',
              boundaryType: 'continuous',
              requiredPreconditions: ['chicken in bowl is coated in seasoning', 'seasoning cup is empty'],
            },
            inspectVisual: async () => ({
              verdict: 'BLOCKED',
              endStateAchieved: 'FAIL',
              preconditionsMet: 'FAIL',
              continuityPreserved: 'FAIL',
              findings: [
                {
                  category: 'state_transition',
                  severity: 'high',
                  expected: 'Seasoning cup empty and chicken coated in marinade',
                  observed: 'Cat froze holding the full seasoning cup mid-air; zero liquid transferred into the bowl',
                  suggestion: 'Extend or regenerate Shot 1 with 8s pouring duration so transfer completes before Shot 2.',
                  blocking: true,
                },
              ],
            }),
          });
        },
      },
      (event) => {
        events.push(event);
        if (event.type === 'node') {
          const sig = signatures.get(event.nodeId);
          const receipt = event.state === 'success' && event.outputs && sig
            ? createRunReceipt(sig, event.outputs)
            : undefined;
          canvasNodes = canvasNodes.map((cn) =>
            cn.id === event.nodeId ? reconcileRuntimeNodeEvent(cn, event, PROJECT.projectId, receipt).node : cn,
          );
        }
      },
    );

    // Shot 1 rendered and MUST stay 'success' with its paid runReceipt preserved!
    const shot1Canvas = canvasNodes.find((n) => n.id === 'shot_1')!;
    expect(shot1Canvas.data.status).toBe('success');
    expect(shot1Canvas.data.result?.mediaId).toMatch(/^i2v-media-/);
    expect(shot1Canvas.data.runReceipt).toBeDefined();

    // Downstream Shot 2 and Stitch executed ZERO times!
    expect(generatedPayloads.filter((p) => p.kind === 'i2v')).toHaveLength(1); // Only Shot 1 ran!
    const shot2Canvas = canvasNodes.find((n) => n.id === 'shot_2')!;
    const stitchCanvas = canvasNodes.find((n) => n.id === 'stitch_all')!;
    expect(shot2Canvas.data.status).toBe('skipped');
    expect(shot2Canvas.data.errorCode).toBe('END_STATE_GATE_BLOCKED');
    expect(stitchCanvas.data.status).toBe('skipped');
    expect(stitchCanvas.data.errorCode).toBe('END_STATE_GATE_BLOCKED');

    // End-state receipt separates renderSuccess=PASS from stateTransition=FAIL & continuity=FAIL
    const endReceipt = findQualityGateReceipt(PROJECT.projectId, 'vlf_1', { gateType: 'end_state' });
    expect(endReceipt).toBeDefined();
    expect(endReceipt?.verdict).toBe('BLOCKED');
    expect(endReceipt?.code).toBe('END_STATE_GATE_BLOCKED');
    expect(endReceipt?.sourceShotNodeId).toBe('shot_1');
    expect(endReceipt?.tiers).toEqual({
      renderSuccess: 'PASS',
      technical: 'PASS',
      content: 'PASS',
      stateTransition: 'FAIL',
      continuity: 'FAIL',
      productionAcceptance: 'NOT_CLEARED',
    });
    expect(getBlockingQualityGateReceipts(PROJECT.projectId).map((r) => r.code)).toContain('END_STATE_GATE_BLOCKED');
  });

  it('4. Passing Start Frame & End State gates proceed cleanly end-to-end and persist 6-tier receipts in localStorage', async () => {
    const { adapter, generatedPayloads } = makeMockAdapter();
    const validFrameBmp = makeSolidBmpDataUrl(150, 170, 200);
    const vlfExec = new VideoLastFrameExecutor({
      adapter,
      decodeFrame: async () => ({
        imageBytesBase64: makeValidJpegDataUrl().slice('data:image/jpeg;base64,'.length),
        mimeType: 'image/jpeg',
        sourceTimeSeconds: 5.98,
      }),
    });
    const overrides = new Map<string, NodeExecutor>([['videoLastFrame', vlfExec]]);

    const edges: FlowEdge[] = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'kf1', targetHandle: 'prompt' },
      { id: 'e2', source: 'kf1', sourceHandle: 'image', target: 'shot_1', targetHandle: 'image' },
      { id: 'e3', source: 'p1', sourceHandle: 'prompt', target: 'shot_1', targetHandle: 'prompt' },
      { id: 'e4', source: 'shot_1', sourceHandle: 'video', target: 'vlf_1', targetHandle: 'video' },
      { id: 'e5', source: 'vlf_1', sourceHandle: 'image', target: 'shot_2', targetHandle: 'image' },
      { id: 'e6', source: 'p2', sourceHandle: 'prompt', target: 'shot_2', targetHandle: 'prompt' },
      { id: 'e7', source: 'shot_2', sourceHandle: 'video', target: 'dl_2', targetHandle: 'media' },
    ];
    const { specs: nodes } = buildGraph(
      [
        { kind: 'prompt', id: 'p1', config: { prompt: 'Shot 1: cat seasons diced chicken inside clear glass bowl' } },
        { kind: 't2i', id: 'kf1', config: { model: '🍌 Nano Banana 2' } },
        { kind: 'i2v', id: 'shot_1', config: { model: 'Omni 1.2 Flash', duration: '6 seconds' } },
        { kind: 'videoLastFrame', id: 'vlf_1' },
        { kind: 'prompt', id: 'p2', config: { prompt: 'Shot 2: cat stirs seasoned chicken in clear glass bowl' } },
        { kind: 'i2v', id: 'shot_2', config: { model: 'Omni 1.2 Flash', duration: '6 seconds' } },
        { kind: 'download', id: 'dl_2', config: { fileName: 'shot2-final', autoDownload: 'true' } },
      ],
      edges,
    );

    const events: RuntimeEvent[] = [];
    const runtime = new WorkflowRuntime(adapter, overrides);
    await runtime.run(
      nodes,
      edges,
      {
        workflowId: 'wf-all-gates-pass',
        activeProject: PROJECT,
        account: ACCOUNT,
        flow: FLOW,
        onAfterStartFrameNode: async (ctx) =>
          evaluateStartFrameQcGate({
            projectId: ctx.projectId,
            nodeId: ctx.nodeId,
            mediaId: ctx.result!.mediaId,
            dataUrl: validFrameBmp,
            expectedStartState: {
              character: 'orange cat chef',
              wardrobeLocks: ['green apron'],
              spatialContainment: 'raw diced chicken inside clear glass bowl',
            },
            inspectVisual: async () => ({
              verdict: 'PASS',
              summary: 'All 12 start frame criteria verified.',
            }),
          }),
        onAfterEndStateNode: async (ctx) => {
          if (ctx.trigger === 'shot' && ctx.bridgeVideoLastFrameNodeIds.length > 0) {
            return { verdict: 'PASS', deferToVideoLastFrame: true };
          }
          return evaluateEndStateGate({
            projectId: ctx.projectId,
            nodeId: ctx.nodeId,
            sourceShotNodeId: ctx.sourceShotNode?.id,
            mediaId: ctx.result!.mediaId,
            dataUrl: validFrameBmp,
            expectedEndState: { expectedEndState: 'seasoning poured completely, cup empty' },
            nextShotPreconditions: { nextShotNodeId: 'shot_2', requiredPreconditions: ['seasoned chicken in bowl'] },
            inspectVisual: async () => ({
              verdict: 'PASS',
              endStateAchieved: 'PASS',
              preconditionsMet: 'PASS',
              continuityPreserved: 'PASS',
              summary: 'Shot 1 end state satisfies Shot 2 preconditions.',
            }),
          });
        },
      },
      (e) => events.push(e),
    );

    expect(generatedPayloads.map((p) => p.kind)).toEqual(['t2i', 'i2v', 'i2v']);
    expect(adapter.downloadMedia).toHaveBeenCalledOnce();
    expect(events.some((e) => e.type === 'run' && e.state === 'success')).toBe(true);

    // Both receipts persisted under flowgraph.qualityGateReceipts.v1.<projectId>
    const rawJson = mem.map.get(`${QUALITY_GATE_RECEIPTS_PREFIX}${PROJECT.projectId}`);
    expect(rawJson).toBeTruthy();
    expect(qualityGateStorageKey(PROJECT.projectId)).toBe(`flowgraph.qualityGateReceipts.v1.${PROJECT.projectId}`);

    const receipts = readQualityGateReceipts(PROJECT.projectId);
    expect(receipts).toHaveLength(2);
    const sf = receipts.find((r) => r.gateType === 'start_frame')!;
    const es = receipts.find((r) => r.gateType === 'end_state')!;
    expect(sf.verdict).toBe('PASS');
    expect(sf.tiers).toEqual({
      renderSuccess: 'PASS',
      technical: 'PASS',
      content: 'PASS',
      stateTransition: 'PASS',
      continuity: 'PASS',
      productionAcceptance: 'UNVERIFIED', // Honest: single frame pass does not claim full-film audio/motion signoff
    });
    expect(es.verdict).toBe('PASS');
    expect(es.tiers).toEqual({
      renderSuccess: 'PASS',
      technical: 'PASS',
      content: 'PASS',
      stateTransition: 'PASS',
      continuity: 'PASS',
      productionAcceptance: 'UNVERIFIED',
    });
    expect(getBlockingQualityGateReceipts(PROJECT.projectId)).toEqual([]);
  });

  it('5. Enforces wardrobe drift, premature completion, human-hand negative constraints, black-frame technical check, and storage fallback/redaction', async () => {
    // (a) Technical black frame rejection (0, 0, 0 BMP and all-zero RGBA buffer)
    const blackBmp = makeSolidBmpDataUrl(0, 0, 0);
    const blackTech = await inspectTechnicalImagePayload({ dataUrl: blackBmp });
    expect(blackTech.status).toBe('FAIL');
    expect(blackTech.code).toBe('TECHNICAL_BLACK_IMAGE');

    const blackRgbaGate = await evaluateStartFrameQcGate({
      projectId: PROJECT.projectId,
      nodeId: 'kf-black',
      mediaId: 'img-black-1',
      rgbaPixels: { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) },
      expectedStartState: { character: 'orange cat' },
      inspectVisual: async () => ({ verdict: 'PASS' }),
    });
    expect(blackRgbaGate.verdict).toBe('BLOCKED');
    expect(blackRgbaGate.tiers.renderSuccess).toBe('PASS');
    expect(blackRgbaGate.tiers.technical).toBe('FAIL');

    // (b) Wardrobe drift (blue apron vs green apron), premature cooked dish, and extra human hand
    const validBmp = makeSolidBmpDataUrl(200, 150, 120);
    const multiDefectReceipt = await evaluateStartFrameQcGate({
      projectId: PROJECT.projectId,
      nodeId: 'kf-defects',
      mediaId: 'img-defects-1',
      dataUrl: validBmp,
      expectedStartState: {
        character: 'orange tabby cat chef',
        wardrobeLocks: { apron: 'green' },
        negativeConstraints: ['no human hands'],
        forbiddenPrematureCompletion: ['already cooked stir-fry'],
      },
      inspectVisual: async () => ({
        findings: [
          {
            category: 'wardrobe',
            severity: 'high',
            expected: 'green apron',
            observed: 'Cat is wearing a blue apron',
            suggestion: 'Lock wardrobe affirmatively: bright emerald green chef apron.',
            blocking: true,
          },
          {
            category: 'noPrematureCompletion',
            severity: 'high',
            expected: 'raw diced chicken prior to cooking',
            observed: 'Chicken is already golden-brown cooked and garnished',
            suggestion: 'Describe raw pink diced chicken pieces before any heat is applied.',
            blocking: true,
          },
          {
            category: 'negativeConstraints',
            severity: 'high',
            expected: 'sole orange cat actor only',
            observed: 'Offscreen human hand holding spoon on right edge',
            suggestion: 'Specify orange cat paws holding utensils with empty background counter.',
            blocking: true,
          },
        ],
      }),
    });
    expect(multiDefectReceipt.verdict).toBe('BLOCKED');
    expect(multiDefectReceipt.code).toBe('START_FRAME_QC_BLOCKED');
    expect(multiDefectReceipt.tiers).toEqual({
      renderSuccess: 'PASS',
      technical: 'PASS',
      content: 'FAIL',
      stateTransition: 'FAIL',
      continuity: 'FAIL',
      productionAcceptance: 'NOT_CLEARED',
    });
    expect(multiDefectReceipt.checkedItems.wardrobe).toBe('FAIL');
    expect(multiDefectReceipt.checkedItems.noPrematureCompletion).toBe('FAIL');
    expect(multiDefectReceipt.checkedItems.negativeConstraints).toBe('FAIL');

    // (c) Graceful fallback when localStorage is unavailable + sensitive token/URL redaction
    vi.stubGlobal('localStorage', undefined);
    const savedInFallback = saveQualityGateReceipt({
      ...multiDefectReceipt,
      projectId: 'proj-no-localstorage',
      evidenceSummary: 'Checked https://storage.googleapis.com/signed-clip?token=secret123 with Bearer ya29.secret_token',
    });
    expect(savedInFallback.evidenceSummary).not.toContain('ya29.secret_token');
    expect(savedInFallback.evidenceSummary).not.toContain('storage.googleapis.com');
    const readBack = readQualityGateReceipts('proj-no-localstorage');
    expect(readBack).toHaveLength(1);
    expect(readBack[0].nodeId).toBe('kf-defects');
  });

  it('6. Studio runWorkflowExecution wires quality gate hooks only when gate metadata is active on project/nodes', async () => {
    const kfNode = makeCanvasNode('kf1', 't2i', 0, 0, {
      config: { prompt: 'cat', customPrompt: 'cat', promptSource: 'Custom', model: '🍌 Nano Banana 2', aspectRatio: '16:9' },
    });
    const vidNode = makeCanvasNode('vid1', 'i2v', 300, 0, {
      config: { prompt: 'stir', model: 'Omni 1.2 Flash', duration: '6 seconds', aspectRatio: '16:9', resolution: '720p' },
    });
    const edges = [{ id: 'e1', source: 'kf1', sourceHandle: 'image', target: 'vid1', targetHandle: 'image' }];

    // Inactive by default when no gate metadata exists on nodes or project
    expect(buildStudioQualityGateHooks([kfNode, vidNode], PROJECT.projectId)).toEqual({});

    // Active when project gate config is saved
    saveProjectQualityGateConfig(PROJECT.projectId, {
      startFrameGateEnabled: true,
      expectedStartStates: {
        kf1: { spatialContainment: 'raw chicken inside clear glass bowl' },
      },
    });

    const activeHooks = buildStudioQualityGateHooks([kfNode, vidNode], PROJECT.projectId, {
      startFrameInspector: async () => ({
        verdict: 'BLOCKED',
        findings: [{ category: 'container', severity: 'high', observed: 'Chicken outside bowl', blocking: true }],
      }),
    });
    expect(typeof activeHooks.onAfterStartFrameNode).toBe('function');

    // Verify executeRunWorkflow forwards active gate hooks into runtime.run()
    const runtimeSpy = { run: vi.fn(async () => undefined) };
    const ctx = {
      nodes: [kfNode, vidNode],
      edges,
      setNodes: vi.fn(),
      connection: {
        isCanvasUnlocked: true,
        runBlockReason: null,
        activeProject: PROJECT,
        account: ACCOUNT,
        flow: { state: 'READY', url: `https://flow.google.com/project/${PROJECT.projectId}`, projectId: PROJECT.projectId },
        refreshAccount: vi.fn(async () => undefined),
        refreshFlow: vi.fn(async () => undefined),
      },
      settings: { skipExperimentalPrompt: true, enableDebugLogs: false, flowUiPipeline: false },
      qualityMode: 'DRAFT' as const,
      activeWorkflowId: 'wf-studio-gates',
      workflowName: 'Studio Gates',
      runStatus: 'ready' as const,
      setRunStatus: vi.fn(),
      setRunError: vi.fn(),
      setValidationIssues: vi.fn(),
      setRunFeedback: vi.fn(),
      setRunMenuOpen: vi.fn(),
      setCreditsBefore: vi.fn(),
      setCreditsAfter: vi.fn(),
      setLiveEvents: vi.fn(),
      setConfirmRerun: vi.fn(),
      setExperimentalGate: vi.fn(),
      creditsBefore: undefined,
      pendingRunModeRef: { current: 'continue' as const },
      runStartingRef: { current: false },
      cancelRef: { current: false },
      runtimeRef: { current: runtimeSpy as never },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
      cancelledRunEpochsRef: { current: new Set<number>() },
      syncControllerRef: { current: null },
      syncWriteQueueRef: { current: Promise.resolve() },
      startFrameInspector: async () => ({ verdict: 'PASS' }),
    } as unknown as RunWorkflowExecutionContext;

    await executeRunWorkflow(ctx, false, true, true, 'continue');
    expect(runtimeSpy.run).toHaveBeenCalledOnce();
    const passedOptions = (runtimeSpy.run.mock.calls[0] as unknown[])[2] as Record<string, unknown>;
    expect(typeof passedOptions.onAfterStartFrameNode).toBe('function');
  });

  it('7. End State Gate REVIEW_REQUIRED (VISION_MODEL_NOT_CONFIGURED) on direct Shot_k -> Shot_{k+1} (extend) preserves Shot_k success and pauses before Shot_{k+1} dispatch', async () => {
    const { adapter, generatedPayloads } = makeMockAdapter();
    const unconfiguredClient = new AgentClient({ token: '', model: 'cx/gpt-5.6-luna' });
    const validEndFrameBmp = makeSolidBmpDataUrl(160, 140, 110);

    const edges: FlowEdge[] = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'shot_1', targetHandle: 'prompt' },
      { id: 'e2', source: 'shot_1', sourceHandle: 'video', target: 'shot_2', targetHandle: 'video' },
      { id: 'e3', source: 'p2', sourceHandle: 'prompt', target: 'shot_2', targetHandle: 'prompt' },
    ];
    const { specs: nodes } = buildGraph(
      [
        { kind: 'prompt', id: 'p1', config: { prompt: 'Shot 1: cat chops lemongrass into fine rings' } },
        { kind: 't2v', id: 'shot_1', config: { model: 'Veo 3.1 - Lite', duration: '8 seconds' } },
        { kind: 'prompt', id: 'p2', config: { prompt: 'Shot 2: cat sweeps chopped lemongrass into bowl' } },
        { kind: 'extend', id: 'shot_2', config: { model: 'Veo 3.1 - Lite', mode: 'Extend Forward', duration: '8 seconds' } },
      ],
      edges,
    );

    const events: RuntimeEvent[] = [];
    const runtime = new WorkflowRuntime(adapter);
    await runtime.run(
      nodes,
      edges,
      {
        workflowId: 'wf-end-state-no-vision',
        activeProject: PROJECT,
        account: ACCOUNT,
        flow: FLOW,
        onAfterEndStateNode: async (ctx) =>
          evaluateEndStateGate({
            projectId: ctx.projectId,
            nodeId: ctx.nodeId,
            sourceShotNodeId: ctx.sourceShotNode?.id,
            mediaId: ctx.result!.mediaId,
            dataUrl: validEndFrameBmp,
            client: unconfiguredClient,
            expectedEndState: { expectedEndState: 'lemongrass chopped into fine rings' },
            nextShotPreconditions: { nextShotNodeId: 'shot_2', requiredPreconditions: ['chopped lemongrass on board'] },
          }),
      },
      (e) => events.push(e),
    );

    // Shot 1 executed and succeeded; Shot 2 (extend) executed ZERO times!
    expect(generatedPayloads.map((p) => p.kind)).toEqual(['t2v']);
    expect(events.some((e) => e.type === 'node' && e.nodeId === 'shot_1' && e.state === 'success')).toBe(true);
    expect(events.some((e) => e.type === 'node' && e.nodeId === 'shot_2')).toBe(false);

    const pauseEvent = events.find(
      (e): e is Extract<RuntimeEvent, { type: 'run' }> => e.type === 'run' && e.state === 'paused',
    );
    expect(pauseEvent).toMatchObject({
      type: 'run',
      state: 'paused',
      pausedStage: 2,
      gateCode: 'VISION_MODEL_NOT_CONFIGURED',
    });

    const receipt = findQualityGateReceipt(PROJECT.projectId, 'shot_1', { gateType: 'end_state' });
    expect(receipt?.verdict).toBe('REVIEW_REQUIRED');
    expect(receipt?.code).toBe('VISION_MODEL_NOT_CONFIGURED');
    expect(receipt?.tiers.renderSuccess).toBe('PASS');
    expect(receipt?.tiers.stateTransition).toBe('REVIEW_REQUIRED');
    expect(receipt?.tiers.continuity).toBe('REVIEW_REQUIRED');
  });
});
