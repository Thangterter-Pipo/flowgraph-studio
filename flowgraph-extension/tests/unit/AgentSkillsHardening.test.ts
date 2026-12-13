// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentClient } from '../../src/agent/AgentClient';
import { CompletionGate } from '../../src/agent/CompletionGate';
import { DirectorMasterTools } from '../../src/agent/DirectorMasterTools';
import {
  validateCompiledDag,
  validateWorkflowDefinitions,
} from '../../src/agent/DirectorWorkflowArchitect';
import { FlowGraphAgent } from '../../src/agent/FlowGraphAgent';
import { FlowGraphAgentToolRunner, type ToolExecutionContext } from '../../src/agent/FlowGraphAgentTools';
import { hasCompleteReviewEvidence, masterQualityAuthorized } from '../../src/agent/MasterSignoff';
import { parseChatSSE } from '../../src/agent/directorStreaming';
import { blankFilmBible, readFilmBible } from '../../src/agent/filmBible';
import { FrameCaptureError, captureVisualFrames } from '../../src/agent/qcFrameCapture';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { createRunReceipt, runNodeSignatures } from '../../src/ui/studio/workflowRunMode';

const enc = new TextEncoder();
const toStream = (text: string) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(enc.encode(text));
      controller.close();
    },
  });

function createRunnerHarness(initialNodes: FlowNode[] = [], initialEdges: FlowEdge[] = []) {
  let nodes = initialNodes;
  let edges = initialEdges;
  const onBeforeGraphMutation = vi.fn();
  const onRequestApproval = vi.fn().mockResolvedValue(false);
  const ctx: ToolExecutionContext = {
    getNodes: () => nodes,
    setNodes: (updater) => {
      nodes = updater(nodes);
    },
    getEdges: () => edges,
    setEdges: (updater) => {
      edges = updater(edges);
    },
    getActiveProject: () => ({ projectId: 'hardening-project' }),
    onBeforeGraphMutation,
    onRequestApproval,
  };
  return {
    runner: new FlowGraphAgentToolRunner(ctx),
    ctx,
    onBeforeGraphMutation,
    onRequestApproval,
    get nodes() {
      return nodes;
    },
    get edges() {
      return edges;
    },
  };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('src/agent/*.ts edge-case hardening', () => {
  it('FlowGraphAgent rejects non-object JSON tool arguments without calling tools', async () => {
    const harness = createRunnerHarness([node('1', 'prompt', 0, 0, { config: { prompt: 'initial' } })]);
    const agent = new FlowGraphAgent(harness.ctx, { maxTurns: 3 });
    const client = (agent as unknown as { client: { chat: (...args: unknown[]) => Promise<unknown> } }).client;
    const chatSpy = vi
      .spyOn(client, 'chat')
      .mockResolvedValueOnce({
        message: {
          role: 'assistant',
          tool_calls: [
            { id: 'bad-null', type: 'function', function: { name: 'add_node', arguments: 'null' } },
          ],
        },
      })
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'Done.' },
      });

    const result = await agent.runPrompt('Thêm node mới lên canvas');
    expect(result.success).toBe(false);
    expect(result.error).toContain('tham số JSON không hợp lệ');
    expect(harness.nodes).toHaveLength(1);
    expect(harness.onBeforeGraphMutation).not.toHaveBeenCalled();
    expect(chatSpy).toHaveBeenCalledTimes(2);
  });

  it('FlowGraphAgentTools rejects malformed or nested config values in update_node_config and add_node without mutating state', async () => {
    const promptNode = node('1', 'prompt', 0, 0, { config: { prompt: 'Keep me intact' } });
    const harness = createRunnerHarness([promptNode]);

    const stringConfigRes = await harness.runner.executeTool('update_node_config', {
      nodeId: '1',
      config: 'corrupted-string',
    });
    expect(stringConfigRes).toMatchObject({ success: false, error: 'INVALID_TOOL_ARGUMENT_TYPE' });
    expect(harness.nodes[0].data.config).toEqual({ prompt: 'Keep me intact' });
    expect(harness.onBeforeGraphMutation).not.toHaveBeenCalled();

    const nestedConfigRes = await harness.runner.executeTool('update_node_config', {
      nodeId: '1',
      config: { prompt: { nested: true } },
    });
    expect(nestedConfigRes).toMatchObject({ success: false, error: 'INVALID_CONFIG_VALUE' });
    expect(harness.nodes[0].data.config.prompt).toBe('Keep me intact');

    const badAddRes = await harness.runner.executeTool('add_node', {
      kind: 'prompt',
      config: ['array-is-invalid'],
    });
    expect(badAddRes).toMatchObject({ success: false, error: 'INVALID_TOOL_ARGUMENT_TYPE' });
    expect(harness.nodes).toHaveLength(1);
    expect(harness.nodes[0].data.config).toEqual({ prompt: 'Keep me intact' });
    expect(harness.edges).toEqual([]);
    expect(harness.onBeforeGraphMutation).not.toHaveBeenCalled();

    // Numeric/boolean config values are still coerced cleanly to strings, matching build_workflow.
    const t2iRes = await harness.runner.executeTool('add_node', {
      kind: 't2i',
      x: Number.NaN,
      y: Number.POSITIVE_INFINITY,
      config: { batchCount: 2 },
    });
    expect(t2iRes.success).toBe(true);
    expect(t2iRes.node.config.batchCount).toBe('2');
    expect(Number.isFinite(t2iRes.node.position.x)).toBe(true);
    expect(Number.isFinite(t2iRes.node.position.y)).toBe(true);
  });

  it('FlowGraphAgentTools rejects duplicate connections between already-connected ports across edge ID formats', async () => {
    const harness = createRunnerHarness();
    const built = await harness.runner.executeTool('build_workflow', {
      nodes: [
        { alias: 'p1', kind: 'prompt', config: { prompt: 'Ocean waves at dawn' } },
        { alias: 'v1', kind: 't2v', config: { model: 'Omni 1.2 Flash', duration: '5 seconds', aspectRatio: '16:9' } },
        { alias: 'join', kind: 'videoConcat' },
      ],
      edges: [
        { source: 'p1', sourceHandle: 'prompt', target: 'v1', targetHandle: 'prompt' },
        { source: 'v1', sourceHandle: 'video', target: 'join', targetHandle: 'videos' },
      ],
    });
    expect(built.success).toBe(true);
    expect(harness.edges).toHaveLength(2);

    await expect(
      harness.runner.executeTool('connect_nodes', {
        sourceNodeId: built.aliases.v1,
        sourceHandle: 'video',
        targetNodeId: built.aliases.join,
        targetHandle: 'videos',
      }),
    ).rejects.toThrow(/đã tồn tại/);
    expect(harness.edges).toHaveLength(2);
  });

  it('DirectorMasterTools returns MASTER_INVALID_STEM when stems contains null or non-object entries', async () => {
    const projectId = 'project-a';
    const p1 = node('1', 'prompt', 0, 0, { config: { prompt: 'Sunrise' } });
    const v1 = node('2', 't2v', 200, 0);
    const stitch = node('9', 'videoConcat', 400, 0);
    const nodes: FlowNode[] = [p1, v1, stitch];
    const edges: FlowEdge[] = [
      { id: 'e1', source: '1', sourceHandle: 'prompt', target: '2', targetHandle: 'prompt' },
      { id: 'e2', source: '2', sourceHandle: 'video', target: '9', targetHandle: 'videos' },
    ];
    const signatures = runNodeSignatures(nodes, edges, projectId);
    p1.data.status = 'success';
    p1.data.runReceipt = createRunReceipt(signatures.get('1')!, {
      prompt: { type: 'text', value: 'Sunrise' },
    });
    v1.data.status = 'success';
    v1.data.result = { mediaId: 'flow-vid-1', projectId, type: 'video', previewUrl: '' };
    v1.data.runReceipt = createRunReceipt(signatures.get('2')!, {
      video: { type: 'video', value: { provider: 'GOOGLE_FLOW', mediaId: 'flow-vid-1', projectId, type: 'VIDEO' } },
    });
    stitch.data.status = 'success';
    stitch.data.result = {
      mediaId: 'stitch-idb:source',
      projectId,
      type: 'video',
      previewUrl: '',
    };
    stitch.data.runReceipt = createRunReceipt(signatures.get('9')!, {
      video: {
        type: 'video',
        value: { mediaId: 'stitch-idb:source', projectId, mimeType: 'video/webm' },
      },
    });
    const tools = new DirectorMasterTools(
      () => ({ projectId, nodes, edges }),
      () => [{ id: 'att-1', file: new File([new Uint8Array(8)], 'bgm.mp3', { type: 'audio/mpeg' }) }],
    );

    const res = await tools.execute('prepare_master', { stems: [null] });
    expect(res).toEqual({ success: false, error: 'MASTER_INVALID_STEM' });
  });

  it('MasterSignoff returns false safely when shots or finals contain null or primitive entries', () => {
    const validItem = {
      evidence: 'CURRENT',
      mediaId: 'clip-1',
      briefIncomplete: false,
      missingRefs: false,
    };
    const malformedQuality = {
      success: true,
      totalShots: 1,
      currentReviews: 1,
      shots: [null],
      finals: [validItem],
      sampleGate: 'SAMPLED_ACCEPTABLE',
      renderSafety: { allowed: true },
    };

    expect(hasCompleteReviewEvidence(malformedQuality)).toBe(false);
    expect(masterQualityAuthorized(malformedQuality, true)).toBe(false);
    expect(hasCompleteReviewEvidence(null)).toBe(false);
  });

  it('CompletionGate.permits handles undefined args safely without throwing', () => {
    const gate = new CompletionGate('Kiểm tra chất lượng toàn bộ các scene và xuất bản master hoàn chỉnh');
    gate.observe('get_quality_action_plan', {
      success: true,
      totalShots: 1,
      currentReviews: 1,
      shots: [{ evidence: 'CURRENT', briefIncomplete: false }],
      sampleGate: 'SAMPLED_ACCEPTABLE',
    });
    gate.observe('prepare_master', { success: true, downloadReady: true, masterId: 'master-1' });

    expect(gate.permits('verify_master', undefined as unknown as Record<string, unknown>)).toBe(false);
    expect(gate.permits('download_master', undefined as unknown as Record<string, unknown>)).toBe(false);
    expect(gate.permits('verify_master', { masterId: 'master-1' })).toBe(true);
  });

  it('parseChatSSE fails closed with typed errors on null choice or null tool_call entries', async () => {
    await expect(
      parseChatSSE(toStream('data: {"choices":[null]}\n\ndata: [DONE]\n\n')),
    ).rejects.toThrow('EVAL_SSE_UNSUPPORTED_CHOICE');

    await expect(
      parseChatSSE(toStream('data: {"choices":[{"index":0,"delta":{"tool_calls":[null]}}]}\n\ndata: [DONE]\n\n')),
    ).rejects.toThrow('EVAL_SSE_TOOL_INDEX');
  });

  it('qcFrameCapture rejects uppercase DATA: URLs passed as video type', async () => {
    await expect(captureVisualFrames('DATA:image/png;base64,AA==', 'video')).rejects.toBeInstanceOf(
      FrameCaptureError,
    );
    await expect(captureVisualFrames('DATA:image/png;base64,AA==', 'video')).rejects.toMatchObject({
      code: 'UNSUPPORTED_VIDEO_URL',
    });
  });

  it('readFilmBible resets cleanly to blank when stored project or style is an array', () => {
    const projectId = 'bible-corrupt-1';
    localStorage.setItem(
      `flowgraph.filmBible.v1.${projectId}`,
      JSON.stringify({
        version: 1,
        projectId,
        revision: 3,
        project: ['not-an-object'],
        style: ['not-an-object'],
        characters: [],
        locations: [],
        shots: [],
        decisions: [],
      }),
    );

    const bible = readFilmBible(projectId);
    expect(bible).toEqual(blankFilmBible(projectId));
  });

  it('DirectorWorkflowArchitect validates T2I batch handles, 2x2 storyboard handles, reference limits, and prototype keys', () => {
    const protoConfig = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>;
    const defIssues = validateWorkflowDefinitions(
      [{ alias: 'n1', kind: 'prompt', config: protoConfig }],
      [],
    );
    expect(defIssues.some((i) => i.code === 'INVALID_CONFIG_VALUE')).toBe(true);

    const batchMismatch = validateCompiledDag(
      [
        { alias: 'p', kind: 'prompt', config: { prompt: 'Cat' } },
        { alias: 'img', kind: 't2i', config: { batchCount: '2' } },
        { alias: 'vid', kind: 'i2v', config: { prompt: 'Cat walks', model: 'Omni 1.2 Flash', duration: '5 seconds' } },
      ],
      [
        { source: 'p', sourceHandle: 'prompt', target: 'img', targetHandle: 'prompt' },
        { source: 'img', sourceHandle: 'image', target: 'vid', targetHandle: 'image' },
      ],
      [],
    );
    expect(batchMismatch.some((i) => i.code === 'BATCH_OUTPUT_PORT_MISMATCH')).toBe(true);

    const gridMismatch = validateCompiledDag(
      [
        { alias: 'grid', kind: 'storyboardSplit', config: { gridFormat: '2x2' } },
        { alias: 'imgIn', kind: 'imageInput', config: { mediaId: 'm1' } },
        { alias: 'vid', kind: 'i2v', config: { prompt: 'Move', model: 'Omni 1.2 Flash', duration: '5 seconds' } },
      ],
      [
        { source: 'imgIn', sourceHandle: 'image', target: 'grid', targetHandle: 'image' },
        { source: 'grid', sourceHandle: 'shot5', target: 'vid', targetHandle: 'image' },
      ],
      [],
    );
    expect(gridMismatch.some((i) => i.code === 'INVALID_COMPILED_EDGE')).toBe(true);

    const tooManyRefs = validateCompiledDag(
      [
        { alias: 'p1', kind: 'prompt', config: { prompt: 'A' } },
        { alias: 'p2', kind: 'prompt', config: { prompt: 'B' } },
        { alias: 'p3', kind: 'prompt', config: { prompt: 'C' } },
        { alias: 'p4', kind: 'prompt', config: { prompt: 'D' } },
        { alias: 'a1', kind: 't2i', config: { batchCount: '1' } },
        { alias: 'a2', kind: 't2i', config: { batchCount: '1' } },
        { alias: 'a3', kind: 't2i', config: { batchCount: '1' } },
        { alias: 'a4', kind: 't2i', config: { batchCount: '1' } },
        { alias: 'ref', kind: 'reference', config: { prompt: 'All four', model: 'Omni 1.2 Flash', duration: '5 seconds' } },
      ],
      [
        { source: 'p1', sourceHandle: 'prompt', target: 'a1', targetHandle: 'prompt' },
        { source: 'p2', sourceHandle: 'prompt', target: 'a2', targetHandle: 'prompt' },
        { source: 'p3', sourceHandle: 'prompt', target: 'a3', targetHandle: 'prompt' },
        { source: 'p4', sourceHandle: 'prompt', target: 'a4', targetHandle: 'prompt' },
        { source: 'a1', sourceHandle: 'image', target: 'ref', targetHandle: 'references' },
        { source: 'a2', sourceHandle: 'image', target: 'ref', targetHandle: 'references' },
        { source: 'a3', sourceHandle: 'image', target: 'ref', targetHandle: 'references' },
        { source: 'a4', sourceHandle: 'image', target: 'ref', targetHandle: 'references' },
      ],
      [],
    );
    expect(tooManyRefs.some((i) => i.code === 'REFERENCE_LIMIT_EXCEEDED')).toBe(true);
  });

  it('AgentClient blocks non-local plaintext HTTP / credentialed endpoints and redacts secrets in HTTP error text', async () => {
    vi.stubGlobal('chrome', undefined);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const insecure = new AgentClient({ baseUrl: 'http://remote-gateway.example/v1', token: 'test-token', model: 'm' });
    await expect(insecure.chat([{ role: 'user', content: 'Hi' }], [])).rejects.toThrow('AI_GATEWAY_ENDPOINT_INVALID');
    expect(fetchSpy).not.toHaveBeenCalled();

    const withCreds = new AgentClient({ baseUrl: 'https://user:pass@gateway.example/v1', token: 'test-token', model: 'm' });
    await expect(withCreds.chat([{ role: 'user', content: 'Hi' }], [])).rejects.toThrow('AI_GATEWAY_ENDPOINT_INVALID');
    expect(fetchSpy).not.toHaveBeenCalled();

    const leakyFetch = vi.fn(async () => ({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      text: async () => 'upstream failed with Bearer secret-token-123456 and sk-live-secret9876543210',
    }));
    vi.stubGlobal('fetch', leakyFetch);
    const valid = new AgentClient({ baseUrl: 'https://gateway.example/v1', token: 'test-token', model: 'm' });
    await expect(valid.chat([{ role: 'user', content: 'Hi' }], [])).rejects.toSatisfy((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      return (
        message.includes('400') &&
        !message.includes('secret-token-123456') &&
        !message.includes('sk-live-secret9876543210') &&
        message.includes('[REDACTED')
      );
    });
  });
});
