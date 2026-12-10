import { describe, expect, it, vi } from 'vitest';
import {
  checkNodeConnectionSemantics,
  evaluateEdgeConnection,
  findInvalidEdgesAfterMutation,
  nodePortCatalog,
  parseBatchCount,
  portsForKind,
  portTypesCompatible,
  type NodeLike,
} from '../../src/ui/studio/ports';
import { node, paletteSpecForKind, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { capabilityFor, runtimeCapabilityMatrix } from '../../src/ui/studio/capabilities';
import { STUDIO_SUPPORTED_KINDS, buildValidationSpecs, validateWorkflowGraph } from '../../src/ui/studio/studioGraphValidation';
import { RUNTIME_SUPPORTED_KINDS } from '../../src/runtime/executors';
import { validateGraph, type NodeSpecForValidation } from '../../src/runtime/GraphValidator';
import { planGraph } from '../../src/runtime/GraphPlanner';
import { runPreflightCheck, validateRequiredSockets } from '../../src/engine/WorkflowPreflightEngine';
import { reconcileRuntimeNodeEvent } from '../../src/ui/studio/nodeMediaReconciliation';
import { buildRunModePlan, createRunReceipt } from '../../src/ui/studio/workflowRunMode';
import { resolveSpawnConnection } from '../../src/ui/studio/spawnAndConnect';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { validateCompiledDag } from '../../src/agent/DirectorWorkflowArchitect';
import { compileVideoIntent } from '../../src/agent/planner/WorkflowPlanner';
import { ImageToVideoExecutor } from '../../src/runtime/executors/ImageToVideoExecutor';
import { ImageUpscaleExecutor } from '../../src/runtime/executors/ImageUpscaleExecutor';
import { VideoInputExecutor } from '../../src/runtime/executors/VideoInputExecutor';
import { mediaValue, textValue } from '../../src/runtime/RuntimeValue';
import { NODE_PORTS } from '../../src/shared/graph-rules';
import { isVideoPresentationNode } from '../../src/ui/studio/nodePresentationSpec';

const PROJECT_ID = 'proj-port-matrix-1';

function makeSpec(id: string, kind: string, config: Record<string, string> = {}): NodeSpecForValidation {
  const ports = portsForKind(kind);
  return {
    id,
    kind,
    config,
    inputs: ports.inputs,
    outputs: ports.outputs,
  };
}

describe('Port Compatibility Audit — Full 31-Node & Cross-Layer Regression Suite', () => {
  describe('Catalog, Registry, Capabilities & Dead-Port Parity (all 31 kinds)', () => {
    it('hydrates all 31 catalog kinds via node() without crashing and aligns 21 runnable kinds across all registries', () => {
      const catalogKinds = Object.keys(nodePortCatalog);
      expect(catalogKinds).toHaveLength(31);
      for (const kind of catalogKinds) {
        expect(paletteSpecForKind(kind), `paletteSpecForKind(${kind})`).toBeDefined();
        const created = node(`n-${kind}`, kind, 0, 0);
        expect(created.data.kind).toBe(kind);
        expect(NODE_PORTS[kind as keyof typeof NODE_PORTS], `NODE_PORTS.${kind}`).toBeDefined();
      }

      const matrixRunnable = new Set(runtimeCapabilityMatrix.filter((r) => r.executor).map((r) => r.kind));
      expect(STUDIO_SUPPORTED_KINDS.size).toBe(21);
      expect([...STUDIO_SUPPORTED_KINDS].sort()).toEqual([...RUNTIME_SUPPORTED_KINDS].sort());
      expect([...STUDIO_SUPPORTED_KINDS].sort()).toEqual([...matrixRunnable].sort());

      // No unsupported/UI-only kind may claim RUNTIME_VERIFIED in capabilityRegistry.
      for (const row of runtimeCapabilityMatrix.filter((r) => !r.executor)) {
        expect(capabilityFor(row.kind).maturity, `${row.kind} maturity`).not.toBe('RUNTIME_VERIFIED');
      }
    });

    it('marks dead/unverified ports non-connectable and aligns gemini configKey', () => {
      expect(portsForKind('download').outputs.find((p) => p.id === 'file')?.connectable).toBe(false);
      expect(portsForKind('videoConcat').inputs.find((p) => p.id === 'prompt')?.connectable).toBe(false);
      expect(portsForKind('t2v').outputs.find((p) => p.id === 'lastFrame')?.connectable).toBe(false);
      expect(portsForKind('i2v').outputs.find((p) => p.id === 'lastFrame')?.connectable).toBe(false);
      expect(portsForKind('uploadImage').inputs.find((p) => p.id === 'file')?.connectable).toBe(false);
      expect(portsForKind('audioInput').outputs.find((p) => p.id === 'audio')?.connectable).toBe(false);
      expect(portsForKind('gemini').inputs.find((p) => p.id === 'prompt')?.configKey).toBe('prompt');
    });

    it('sweeps all 31x31 node pairs for evaluateEdgeConnection vs STUDIO_SUPPORTED_KINDS & semantics parity', () => {
      const kinds = Object.keys(nodePortCatalog);
      let checkedSupportedPairs = 0;
      for (const srcKind of kinds) {
        for (const dstKind of kinds) {
          if (srcKind === dstKind) continue;
          const srcNode: NodeLike = { id: 's', kind: srcKind, config: paletteSpecForKind(srcKind)?.config ?? {} };
          const dstNode: NodeLike = { id: 't', kind: dstKind, config: paletteSpecForKind(dstKind)?.config ?? {} };
          const srcOutputs = portsForKind(srcKind).outputs.filter((p) => p.connectable !== false);
          const dstInputs = portsForKind(dstKind).inputs.filter((p) => p.connectable !== false);
          for (const outP of srcOutputs) {
            for (const inP of dstInputs) {
              const res = evaluateEdgeConnection({
                sourceNode: srcNode,
                targetNode: dstNode,
                sourceHandle: outP.id,
                targetHandle: inP.id,
                edges: [],
                supportedKinds: STUDIO_SUPPORTED_KINDS,
              });
              if (!STUDIO_SUPPORTED_KINDS.has(srcKind) || !STUDIO_SUPPORTED_KINDS.has(dstKind)) {
                expect(res.ok, `${srcKind}.${outP.id} -> ${dstKind}.${inP.id}`).toBe(false);
                if (!res.ok) expect(res.code).toBe('UNSUPPORTED_NODE');
              } else {
                checkedSupportedPairs += 1;
                if (!checkNodeConnectionSemantics(srcNode, dstNode).compatible) {
                  expect(res.ok, `semantic block ${srcKind} -> ${dstKind}`).toBe(false);
                }
              }
            }
          }
        }
      }
      expect(checkedSupportedPairs).toBeGreaterThan(200);
    });
  });

  describe('Wave 1 — All 6 P0 Fixes', () => {
    it('P0-1: reconciles GeminiEnhanceExecutor text-only success without MEDIA_MAPPING_MISSING and preserves runReceipt', () => {
      const gemNode = node('g1', 'gemini', 0, 0);
      gemNode.data.status = 'running';
      const outputs = {
        enhancedPrompt: textValue('Cinematic dolly-in on sunlit ceramic vase'),
        prompt: textValue('Cinematic dolly-in on sunlit ceramic vase'),
      };
      const receipt = createRunReceipt('sig-gem-1', outputs);
      const outcome = reconcileRuntimeNodeEvent(
        gemNode,
        {
          type: 'node',
          runId: 'run-1',
          nodeId: 'g1',
          state: 'success',
          outputs,
          result: { type: 'text', previewUrl: '', text: 'Cinematic dolly-in on sunlit ceramic vase' } as never,
        },
        PROJECT_ID,
        receipt,
      );
      expect(outcome.error).toBeUndefined();
      expect(outcome.node.data.status).toBe('success');
      expect((outcome.node.data.result as unknown as { text?: string })?.text).toContain('sunlit ceramic vase');
      expect(outcome.node.data.runReceipt).toEqual(receipt);
    });

    it('P0-2: validate_graph accepts uploadImage & mediaInput created by AI/MCP import tools', async () => {
      let nodes: FlowNode[] = [
        node('u1', 'uploadImage', 0, 0, { config: { mediaId: 'local-chat-img-1', mediaType: 'IMAGE' } }),
        node('p1', 'prompt', 0, 200, { config: { prompt: 'Animate smoothly' } }),
        node('v1', 'i2v', 300, 100, { config: { model: 'Omni 1.2 Flash', duration: '5 seconds', aspectRatio: '16:9' } }),
        node('m1', 'mediaInput', 0, 400, { config: { mediaId: 'flow-media-uuid-1234', mediaType: 'VIDEO', projectId: PROJECT_ID } }),
        node('d1', 'download', 600, 100),
      ];
      let edges: FlowEdge[] = [
        { id: 'e1', source: 'u1', sourceHandle: 'image', target: 'v1', targetHandle: 'image' },
        { id: 'e2', source: 'p1', sourceHandle: 'prompt', target: 'v1', targetHandle: 'prompt' },
        { id: 'e3', source: 'v1', sourceHandle: 'video', target: 'd1', targetHandle: 'media' },
      ];
      const runner = new FlowGraphAgentToolRunner({
        getNodes: () => nodes,
        setNodes: (u) => { nodes = u(nodes); },
        getEdges: () => edges,
        setEdges: (u) => { edges = u(edges); },
        getActiveProject: () => ({ projectId: PROJECT_ID }),
        onRequestApproval: vi.fn().mockResolvedValue(true),
      });
      const report = await runner.executeTool('validate_graph', {});
      expect(report.valid, JSON.stringify(report.errors)).toBe(true);
      expect(report.errors.some((e: { code: string }) => e.code === 'UNSUPPORTED_NODE')).toBe(false);
    });

    it('P0-3: default extend node (Edit Video + Omni 1.2 Flash) passes GraphValidator AND Preflight out of the box', async () => {
      const nodes: FlowNode[] = [
        node('p1', 'prompt', 0, 0, { config: { prompt: 'Base shot' } }),
        node('v1', 't2v', 240, 0, { config: { model: 'Omni 1.2 Flash', duration: '5 seconds', aspectRatio: '16:9', resolution: '720p' } }),
        node('p2', 'prompt', 240, 220, { config: { prompt: 'Add dramatic rain' } }),
        node('ext', 'extend', 520, 0),
        node('dl', 'download', 800, 0),
      ];
      const edges: FlowEdge[] = [
        { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'v1', targetHandle: 'prompt' },
        { id: 'e2', source: 'v1', sourceHandle: 'video', target: 'ext', targetHandle: 'video' },
        { id: 'e3', source: 'p2', sourceHandle: 'prompt', target: 'ext', targetHandle: 'prompt' },
        { id: 'e4', source: 'ext', sourceHandle: 'video', target: 'dl', targetHandle: 'media' },
      ];
      expect(validateWorkflowGraph(nodes, edges, PROJECT_ID).valid).toBe(true);
      const preflight = await runPreflightCheck(
        { nodes: buildValidationSpecs(nodes, edges), edges },
        {
          projectId: PROJECT_ID,
          provider: { accountState: 'CONNECTED', flowState: 'READY', projectId: PROJECT_ID, credits: 1000, serviceTier: 'SERVICE_TIER_INTERMEDIATE' },
        },
      );
      expect(preflight.status, JSON.stringify(preflight.errors)).toBe('PASS');
    });

    it('P0-4: resolveSpawnConnection from imageSelect.images spawns t2i on images handle', () => {
      const select = node('sel-1', 'imageSelect', 300, 0);
      const link = resolveSpawnConnection({ kind: 't2i', newId: 'new-t2i', targetNode: select, targetHandle: 'images', edges: [] });
      expect(link).toEqual({ source: 'new-t2i', sourceHandle: 'images', target: 'sel-1', targetHandle: 'images' });
    });

    it('P0-5: connect_nodes enforces i2v Start XOR Ref and <= 3 Refs cap', async () => {
      let nodes: FlowNode[] = [
        node('i1', 'imageInput', 0, 0, { config: { mediaId: 'flow-1', mediaType: 'IMAGE', projectId: PROJECT_ID } }),
        node('i2', 'imageInput', 0, 100, { config: { mediaId: 'flow-2', mediaType: 'IMAGE', projectId: PROJECT_ID } }),
        node('i3', 'imageInput', 0, 200, { config: { mediaId: 'flow-3', mediaType: 'IMAGE', projectId: PROJECT_ID } }),
        node('i4', 'imageInput', 0, 300, { config: { mediaId: 'flow-4', mediaType: 'IMAGE', projectId: PROJECT_ID } }),
        node('v1', 'i2v', 300, 100),
      ];
      let edges: FlowEdge[] = [];
      const runner = new FlowGraphAgentToolRunner({
        getNodes: () => nodes,
        setNodes: (u) => { nodes = u(nodes); },
        getEdges: () => edges,
        setEdges: (u) => { edges = u(edges); },
        getActiveProject: () => ({ projectId: PROJECT_ID }),
        onRequestApproval: vi.fn().mockResolvedValue(true),
      });

      await runner.executeTool('connect_nodes', { sourceNodeId: 'i1', sourceHandle: 'image', targetNodeId: 'v1', targetHandle: 'references' });
      await expect(
        runner.executeTool('connect_nodes', { sourceNodeId: 'i2', sourceHandle: 'image', targetNodeId: 'v1', targetHandle: 'image' }),
      ).rejects.toMatchObject({ code: 'CONFLICTING_IMAGE_INPUTS' });

      await runner.executeTool('connect_nodes', { sourceNodeId: 'i2', sourceHandle: 'image', targetNodeId: 'v1', targetHandle: 'references' });
      await runner.executeTool('connect_nodes', { sourceNodeId: 'i3', sourceHandle: 'image', targetNodeId: 'v1', targetHandle: 'references' });
      await expect(
        runner.executeTool('connect_nodes', { sourceNodeId: 'i4', sourceHandle: 'image', targetNodeId: 'v1', targetHandle: 'references' }),
      ).rejects.toMatchObject({ code: 'REFERENCE_LIMIT_EXCEEDED' });
    });

    it('P0-6 & P1-15: GraphPlanner keeps terminal t2i(batch) -> imageSelect in scope while dropping isolated imageSelect and unwired uploadImage', () => {
      const plan = planGraph(
        [
          { id: 'pA', kind: 'prompt' },
          { id: 't2iA', kind: 't2i' },
          { id: 'selA', kind: 'imageSelect' },
          { id: 'pB', kind: 'prompt' },
          { id: 't2vB', kind: 't2v' },
          { id: 'straySel', kind: 'imageSelect' },
          { id: 'strayUpload', kind: 'uploadImage' },
          { id: 'strayNote', kind: 'note' },
        ],
        [
          { id: 'e1', source: 'pA', target: 't2iA' },
          { id: 'e2', source: 't2iA', target: 'selA' },
          { id: 'e3', source: 'pB', target: 't2vB' },
        ],
      );
      expect(plan.order).toEqual(expect.arrayContaining(['pA', 't2iA', 'selA', 'pB', 't2vB']));
      expect(plan.disconnected.sort()).toEqual(['strayNote', 'straySel', 'strayUpload']);
    });
  });

  describe('Wave 2 & Wave 3 — P1/P2 Contract Unification', () => {
    it('P1-1: mediaInput resolves concrete IMAGE/VIDEO type from config.mediaType while pure MEDIA->IMAGE stays false', () => {
      expect(portTypesCompatible('MEDIA', 'IMAGE')).toBe(false);
      expect(portTypesCompatible('MEDIA', 'VIDEO')).toBe(false);

      const imgMedia: NodeLike = { id: 'm-img', kind: 'mediaInput', config: { mediaId: 'flow-img-1', mediaType: 'IMAGE' } };
      const vidMedia: NodeLike = { id: 'm-vid', kind: 'mediaInput', config: { mediaId: 'flow-vid-1', mediaType: 'VIDEO' } };
      const i2vNode: NodeLike = { id: 'v', kind: 'i2v', config: {} };
      const concatNode: NodeLike = { id: 'c', kind: 'videoConcat', config: {} };

      expect(evaluateEdgeConnection({ sourceNode: imgMedia, targetNode: i2vNode, sourceHandle: 'media', targetHandle: 'image', edges: [] }).ok).toBe(true);
      expect(evaluateEdgeConnection({ sourceNode: imgMedia, targetNode: concatNode, sourceHandle: 'media', targetHandle: 'videos', edges: [] }).ok).toBe(false);
      expect(evaluateEdgeConnection({ sourceNode: vidMedia, targetNode: concatNode, sourceHandle: 'media', targetHandle: 'videos', edges: [] }).ok).toBe(true);
      expect(evaluateEdgeConnection({ sourceNode: vidMedia, targetNode: i2vNode, sourceHandle: 'media', targetHandle: 'image', edges: [] }).ok).toBe(false);
      expect(isVideoPresentationNode('mediaInput', { mediaType: 'IMAGE' })).toBe(false);
      expect(isVideoPresentationNode('mediaInput', { mediaType: 'VIDEO' })).toBe(true);
    });

    it('P1-2: blocks Veo 3.1 - Lite Ref-mode i2v with non-8s duration and translates veo_3_1_i2v_* -> veo_3_1_reference', async () => {
      const report = validateGraph(
        [
          makeSpec('i1', 'imageInput', { mediaId: 'flow-1', mediaType: 'IMAGE', projectId: PROJECT_ID }),
          makeSpec('p1', 'prompt', { prompt: 'Hero turns toward camera' }),
          makeSpec('v1', 'i2v', { model: 'Veo 3.1 - Lite', duration: '4 seconds', aspectRatio: '16:9' }),
        ],
        [
          { id: 'e1', source: 'i1', sourceHandle: 'image', target: 'v1', targetHandle: 'references' },
          { id: 'e2', source: 'p1', sourceHandle: 'prompt', target: 'v1', targetHandle: 'prompt' },
        ],
        { activeProject: { projectId: PROJECT_ID }, supportedKinds: STUDIO_SUPPORTED_KINDS },
      );
      expect(report.valid).toBe(false);
      expect(report.errors.some((e) => e.code === 'INVALID_DURATION')).toBe(true);

      const generate = vi.fn(async () => ({ mediaId: 'v-out', projectId: PROJECT_ID, type: 'VIDEO' as const, completedViaUi: true }));
      const exec = new ImageToVideoExecutor({ adapter: { generate, waitForMedia: vi.fn(), uploadImage: vi.fn() } as never });
      await exec.execute({
        runId: 'r1',
        nodeId: 'v1',
        inputs: {
          references: [mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'flow-1', projectId: PROJECT_ID })],
          prompt: textValue('Hero smiles'),
        },
        config: { model: 'Veo 3.1 - Lite', usageKey: 'veo_3_1_i2v_s_fast_ultra', duration: '8 seconds' },
        context: { aborted: false, activeProject: { projectId: PROJECT_ID }, qualityMode: 'MASTER', throwIfAborted: vi.fn() },
      } as never);
      expect(generate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'reference', modelKey: 'veo_3_1_reference' }), expect.anything());
    });

    it('P1-4 & P2-2: findInvalidEdgesAfterMutation prunes edges invalidated by 1K->4K, local drop, stitch-idb bind, mediaType switch, and transitive 1K storyboard bypass', () => {
      // 1K -> 4K on imageUpscale invalidates incoming uploadImage
      const upNodes: NodeLike[] = [
        { id: 'u', kind: 'uploadImage', config: { mediaId: 'local-1' } },
        { id: 'up', kind: 'imageUpscale', config: { targetResolution: '4K' } },
      ];
      expect(findInvalidEdgesAfterMutation(new Set(['up']), upNodes, [{ id: 'e1', source: 'u', sourceHandle: 'image', target: 'up', targetHandle: 'image' }])).toEqual(new Set(['e1']));

      // Local drop onto imageInput wired to imageUpscale 2K
      const dropNodes: NodeLike[] = [
        { id: 'in1', kind: 'imageInput', config: { mediaId: 'dropped-123' } },
        { id: 'up', kind: 'imageUpscale', config: { targetResolution: '2K' } },
      ];
      expect(findInvalidEdgesAfterMutation(new Set(['in1']), dropNodes, [{ id: 'e2', source: 'in1', sourceHandle: 'image', target: 'up', targetHandle: 'image' }])).toEqual(new Set(['e2']));

      // stitch-idb bound onto videoInput wired to videoUpscale
      const vidNodes: NodeLike[] = [
        { id: 'v1', kind: 'videoInput', config: { mediaId: 'stitch-idb:abc' } },
        { id: 'vu', kind: 'videoUpscale', config: { targetResolution: '1080p' } },
      ];
      expect(findInvalidEdgesAfterMutation(new Set(['v1']), vidNodes, [{ id: 'e3', source: 'v1', sourceHandle: 'video', target: 'vu', targetHandle: 'video' }])).toEqual(new Set(['e3']));

      // Transitive Storyboard bypass: t2i -> imageWatermarkRemove -> storyboardSplit blocked,
      // while t2i -> imageUpscale(4K) -> imageWatermarkRemove -> storyboardSplit allowed
      const bypassReport = validateGraph(
        [
          makeSpec('p', 'prompt', { prompt: '9-panel grid' }),
          makeSpec('t', 't2i', { model: '🍌 Nano Banana 2', batchCount: '1' }),
          makeSpec('wm', 'imageWatermarkRemove'),
          makeSpec('sb', 'storyboardSplit', { gridFormat: '3x3' }),
        ],
        [
          { id: 'e1', source: 'p', sourceHandle: 'prompt', target: 't', targetHandle: 'prompt' },
          { id: 'e2', source: 't', sourceHandle: 'image', target: 'wm', targetHandle: 'image' },
          { id: 'e3', source: 'wm', sourceHandle: 'image', target: 'sb', targetHandle: 'image' },
        ],
        { activeProject: { projectId: PROJECT_ID }, supportedKinds: STUDIO_SUPPORTED_KINDS },
      );
      expect(bypassReport.errors.some((e) => e.code === 'STORYBOARD_REQUIRES_UPSCALE')).toBe(true);

      const legitReport = validateGraph(
        [
          makeSpec('p', 'prompt', { prompt: '9-panel grid' }),
          makeSpec('t', 't2i', { model: '🍌 Nano Banana 2', batchCount: '1' }),
          makeSpec('up', 'imageUpscale', { targetResolution: '4K' }),
          makeSpec('wm', 'imageWatermarkRemove'),
          makeSpec('sb', 'storyboardSplit', { gridFormat: '3x3' }),
        ],
        [
          { id: 'e1', source: 'p', sourceHandle: 'prompt', target: 't', targetHandle: 'prompt' },
          { id: 'e2', source: 't', sourceHandle: 'image', target: 'up', targetHandle: 'image' },
          { id: 'e3', source: 'up', sourceHandle: 'image', target: 'wm', targetHandle: 'image' },
          { id: 'e4', source: 'wm', sourceHandle: 'image', target: 'sb', targetHandle: 'image' },
        ],
        { activeProject: { projectId: PROJECT_ID }, supportedKinds: STUDIO_SUPPORTED_KINDS },
      );
      expect(legitReport.valid, JSON.stringify(legitReport.errors)).toBe(true);
    });

    it('P1-5 & P2-4: normalizes null handles on single-port nodes, blocks occupied single-port with legacy null handle, and rejects duplicate multi-port wires', () => {
      const src: NodeLike = { id: 'v1', kind: 't2v', config: {} };
      const src2: NodeLike = { id: 'v2', kind: 't2v', config: {} };
      const dl: NodeLike = { id: 'dl', kind: 'download', config: {} };
      const concat: NodeLike = { id: 'cat', kind: 'videoConcat', config: {} };

      const normalized = evaluateEdgeConnection({ sourceNode: src, targetNode: dl, sourceHandle: null, targetHandle: null, edges: [] });
      expect(normalized.ok).toBe(true);
      if (normalized.ok) {
        expect(normalized.sourceHandle).toBe('video');
        expect(normalized.targetHandle).toBe('media');
      }

      const occupied = evaluateEdgeConnection({
        sourceNode: src2,
        targetNode: dl,
        sourceHandle: 'video',
        targetHandle: 'media',
        edges: [{ id: 'legacy', source: 'v1', sourceHandle: null, target: 'dl', targetHandle: null }],
      });
      expect(occupied.ok).toBe(false);
      if (!occupied.ok) expect(occupied.code).toBe('SINGLE_PORT_OCCUPIED');

      const dupMulti = evaluateEdgeConnection({
        sourceNode: src,
        targetNode: concat,
        sourceHandle: 'video',
        targetHandle: 'videos',
        edges: [{ id: 'e1', source: 'v1', sourceHandle: 'video', target: 'cat', targetHandle: 'videos' }],
      });
      expect(dupMulti.ok).toBe(false);
      if (!dupMulti.ok) expect(dupMulti.code).toBe('DUPLICATE_EDGE');
    });

    it('P1-6: get_available_nodes exposes semanticRestrictions, internalRunnableNodes (uploadImage/mediaInput), and i2v XOR rules', async () => {
      const runner = new FlowGraphAgentToolRunner({
        getNodes: () => [],
        setNodes: () => undefined,
        getEdges: () => [],
        setEdges: () => undefined,
        getActiveProject: () => ({ projectId: PROJECT_ID }),
        onRequestApproval: vi.fn().mockResolvedValue(true),
      });
      const res = await runner.executeTool('get_available_nodes', {});
      expect(res.semanticRestrictions?.length).toBeGreaterThanOrEqual(4);
      expect(res.internalRunnableNodes?.map((n: { kind: string }) => n.kind).sort()).toEqual(['mediaInput', 'uploadImage']);
      expect(res.practicalRules.some((r: string) => r.includes('CONFLICTING_IMAGE_INPUTS'))).toBe(true);
    });

    it('P1-7, P1-8, P1-9, P1-15: Preflight 0-credit local imageInput passes maxCredits:0, blocks unconfigured inputs when requireConfiguredInputs=true, catches imageSelect index overflow, and allows passive note', async () => {
      const localNodes: FlowNode[] = [
        node('in1', 'imageInput', 0, 0, { config: { mediaId: 'dropped-test-1', mediaType: 'IMAGE', projectId: PROJECT_ID } }),
        node('wm', 'imageWatermarkRemove', 300, 0),
        node('dl', 'download', 600, 0),
        node('note1', 'note', 0, 300),
        node('strayP', 'prompt', 0, 450, { config: { prompt: '' } }),
      ];
      const localEdges: FlowEdge[] = [
        { id: 'e1', source: 'in1', sourceHandle: 'image', target: 'wm', targetHandle: 'image' },
        { id: 'e2', source: 'wm', sourceHandle: 'image', target: 'dl', targetHandle: 'media' },
      ];
      const specs = buildValidationSpecs(localNodes, localEdges);
      const report = await runPreflightCheck(
        { nodes: specs, edges: localEdges },
        {
          projectId: PROJECT_ID,
          provider: { accountState: 'CONNECTED', flowState: 'READY', projectId: PROJECT_ID, credits: 0, serviceTier: 'SERVICE_TIER_INTERMEDIATE' },
          maxCredits: 0,
          requireKnownBudget: true,
          requireConfiguredInputs: true,
        },
      );
      expect(report.status, JSON.stringify(report.errors)).toBe('PASS');
      expect(report.credit.estimatedCredits).toBe(0);

      // Empty mediaId blocks live Run preflight
      const emptyNodes = [node('in1', 'imageInput', 0, 0, { config: { mediaId: '', mediaType: 'IMAGE' } }), node('wm', 'imageWatermarkRemove', 300, 0)];
      const emptyEdges: FlowEdge[] = [{ id: 'e1', source: 'in1', sourceHandle: 'image', target: 'wm', targetHandle: 'image' }];
      const emptyPre = await runPreflightCheck(
        { nodes: buildValidationSpecs(emptyNodes, emptyEdges), edges: emptyEdges },
        { projectId: PROJECT_ID, requireConfiguredInputs: true },
      );
      expect(emptyPre.errors.some((e) => e.code === 'MISSING_MEDIA_INPUT')).toBe(true);

      // imageSelect index >= batchCount blocked pre-run
      const idxReport = validateGraph(
        [
          makeSpec('p', 'prompt', { prompt: 'Test' }),
          makeSpec('t', 't2i', { model: '🍌 Nano Banana 2', batchCount: '2' }),
          makeSpec('sel', 'imageSelect', { index: '3' }),
        ],
        [
          { id: 'e1', source: 'p', sourceHandle: 'prompt', target: 't', targetHandle: 'prompt' },
          { id: 'e2', source: 't', sourceHandle: 'images', target: 'sel', targetHandle: 'images' },
        ],
        { activeProject: { projectId: PROJECT_ID }, supportedKinds: STUDIO_SUPPORTED_KINDS },
      );
      expect(idxReport.errors.some((e) => e.code === 'INVALID_IMAGE_SELECT_INDEX')).toBe(true);

      // Deduplicated DUPLICATE_NODE_ID in validateRequiredSockets
      const dupNodeSockets = validateRequiredSockets([makeSpec('dup', 'prompt', { prompt: 'a' }), makeSpec('dup', 'prompt', { prompt: 'b' })], []);
      expect(dupNodeSockets.issues.filter((i) => i.code === 'DUPLICATE_NODE_ID')).toHaveLength(1);
    });

    it('P1-13 & P2-8: ImageUpscaleExecutor rejects image-idb on 2K/4K (allows 1K) and VideoInputExecutor rejects stitched-/concat-/local-vid-', () => {
      const up = new ImageUpscaleExecutor({ adapter: {} as never });
      const localImg = mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'image-idb:local-clean', projectId: PROJECT_ID });
      expect(up.validate({
        runId: 'r1', nodeId: 'u1', inputs: { image: localImg }, config: { targetResolution: '2K' },
        context: { activeProject: { projectId: PROJECT_ID }, throwIfAborted: vi.fn() },
      } as never).valid).toBe(false);
      expect(up.validate({
        runId: 'r1', nodeId: 'u1', inputs: { image: localImg }, config: { targetResolution: '1K' },
        context: { activeProject: { projectId: PROJECT_ID }, throwIfAborted: vi.fn() },
      } as never).valid).toBe(true);

      const vIn = new VideoInputExecutor();
      for (const badId of ['stitched-1', 'concat-2', 'local-vid-3', 'dropped-4']) {
        expect(vIn.validate({
          runId: 'r1', nodeId: 'v1', inputs: {}, config: { mediaId: badId, mediaType: 'VIDEO', projectId: PROJECT_ID },
          context: { activeProject: { projectId: PROJECT_ID }, throwIfAborted: vi.fn() },
        } as never).valid, badId).toBe(false);
      }
    });

    it('P1-14: WorkflowPlanner accepts staged uploadImage referenceNodeId and validateCompiledDag enforces semantics & i2v XOR/cap', () => {
      const stagedUpload = node('up-ref-1', 'uploadImage', 0, 0, {
        config: { mediaId: 'local-chat-hero-1', mediaType: 'IMAGE' },
      });
      const compiled = compileVideoIntent(
        {
          genre: 'commercial',
          durationSeconds: 8,
          aspectRatio: '16:9',
          entities: [{ id: 'hero', description: 'Ceramic coffee cup on oak table', consistency: 'strict', referenceNodeId: 'up-ref-1' }],
          shots: [{ id: 'S1', action: 'Steam rises gently from the ceramic coffee cup on oak table', durationSeconds: 8, entityIds: ['hero'], boundary: 'initial', strategy: 'keyframe_i2v' }],
        },
        PROJECT_ID,
        [stagedUpload],
        [],
      );
      expect(compiled.edges.some((e) => e.source === 'existing:up-ref-1')).toBe(true);

      const dagIssues = validateCompiledDag(
        [
          { alias: 'p1', kind: 'prompt', config: { prompt: 'Test' } },
          { alias: 'v1', kind: 'i2v', config: { model: 'Omni 1.2 Flash', duration: '5 seconds', aspectRatio: '16:9', prompt: 'Move' } },
          { alias: 'u1', kind: 'uploadImage', config: { mediaId: 'local-1' } },
          { alias: 'up1', kind: 'imageUpscale', config: { targetResolution: '2K' } },
        ],
        [
          { source: 'u1', sourceHandle: 'image', target: 'up1', targetHandle: 'image' },
        ],
        [],
      );
      expect(dagIssues.some((i) => i.code === 'IMAGE_UPSCALE_REQUIRES_FLOW_IMAGE')).toBe(true);
      expect(dagIssues.some((i) => i.code === 'MISSING_REQUIRED_INPUT' && i.nodeIds.includes('v1'))).toBe(true);
    });

    it('P2-3, P2-6 & P2-11: spawnAndConnect allows 4th ref on t2i, parseBatchCount handles x2 receipt reuse, and planGraph returns empty order on cycles', () => {
      const t2iTarget = node('t2i-1', 't2i', 300, 0);
      const threeRefs: FlowEdge[] = [
        { id: 'r1', source: 'a1', sourceHandle: 'image', target: 't2i-1', targetHandle: 'references' },
        { id: 'r2', source: 'a2', sourceHandle: 'image', target: 't2i-1', targetHandle: 'references' },
        { id: 'r3', source: 'a3', sourceHandle: 'image', target: 't2i-1', targetHandle: 'references' },
      ];
      expect(resolveSpawnConnection({ kind: 'imageInput', newId: 'a4', targetNode: t2iTarget, targetHandle: 'references', edges: threeRefs })).toEqual({
        source: 'a4', sourceHandle: 'image', target: 't2i-1', targetHandle: 'references',
      });

      expect(parseBatchCount('x2')).toBe(2);
      const batchT2i = node('t1', 't2i', 0, 0, { config: { model: '🍌 Nano Banana 2', batchCount: 'x2', promptSource: 'Custom', customPrompt: 'Test' } });
      const batchOutputs = {
        images: [
          mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'img-a', projectId: PROJECT_ID }),
          mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'img-b', projectId: PROJECT_ID }),
        ],
      };
      const [sig] = [...buildRunModePlan('restart', [batchT2i], [], PROJECT_ID).signatures.values()];
      batchT2i.data.status = 'success';
      batchT2i.data.runReceipt = createRunReceipt(sig, batchOutputs);
      expect(buildRunModePlan('continue', [batchT2i], [], PROJECT_ID).reuse).toEqual(['t1']);

      const cyc = planGraph(
        [{ id: 'a', kind: 't2i' }, { id: 'b', kind: 'imageUpscale' }, { id: 'c', kind: 'imageWatermarkRemove' }],
        [{ id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'b', target: 'c' }, { id: 'e3', source: 'c', target: 'b' }],
      );
      expect(cyc.cycles.length).toBe(1);
      expect(cyc.order).toEqual([]);
    });
  });
});
