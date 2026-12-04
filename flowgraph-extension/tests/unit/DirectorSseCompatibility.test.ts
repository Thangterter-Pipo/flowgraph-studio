import { describe, expect, it } from 'vitest';
import { parseChatSSE } from '../../src/agent/directorStreaming';
import { parseVideoIntent } from '../../src/agent/planner/workflowIntentParser';
import { FlowGraphAgentToolRunner, type ToolExecutionContext } from '../../src/agent/FlowGraphAgentTools';
import type { FlowEdge, FlowNode } from '../../src/ui/studio/model';

const enc = new TextEncoder();
const toStream = (s: string) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode(s));
      c.close();
    },
  });
const sse = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;

describe('parseChatSSE — Gemini & OpenAI-compatible proxy tool_calls compatibility', () => {
  it('accepts tool_calls when index is omitted, null, or -1 (Gemini OpenAI-compat stream)', async () => {
    const payload =
      sse({
        choices: [
          {
            index: 0,
            delta: {
              role: 'assistant',
              tool_calls: [
                { id: 'call_g1', type: 'function', function: { name: 'get_current_graph', arguments: '{}' } },
                { index: null, id: 'call_g2', type: 'function', function: { name: 'get_film_bible', arguments: '' } },
                { index: -1, id: 'call_g3', type: '', function: { name: 'validate_graph', arguments: {} } },
              ],
            },
            finish_reason: '',
          },
        ],
      }) +
      sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
      'data: [DONE]\n\n';

    const res = await parseChatSSE(toStream(payload));
    expect(res.finishReason).toBe('tool_calls');
    expect(res.message.tool_calls).toEqual([
      { id: 'call_g1', type: 'function', function: { name: 'get_current_graph', arguments: '{}' } },
      { id: 'call_g2', type: 'function', function: { name: 'get_film_bible', arguments: '{}' } },
      { id: 'call_g3', type: 'function', function: { name: 'validate_graph', arguments: '{}' } },
    ]);
  });

  it('handles parallel Gemini tool calls reusing index 0 with distinct IDs, null optional delta fields, and repeated ID/name chunks', async () => {
    const payload =
      sse({
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                { index: 0, id: 'call:a0', type: 'function', function: { name: 'get_quality_action_plan', arguments: '{' } },
              ],
            },
            finish_reason: null,
          },
        ],
      }) +
      sse({
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                { index: 0, id: 'call:a0', type: null, function: { name: 'get_quality_action_plan', arguments: '}' } },
              ],
            },
            finish_reason: null,
          },
        ],
      }) +
      sse({
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                { index: 0, id: 'call:b0', type: 'function', function: { name: 'get_visual_qc_report', arguments: null } },
              ],
            },
            finish_reason: null,
          },
        ],
      }) +
      sse({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }) +
      'data: [DONE]\n\n';

    const res = await parseChatSSE(toStream(payload));
    expect(res.finishReason).toBe('tool_calls');
    expect(res.message.tool_calls).toEqual([
      { id: 'call:a0', type: 'function', function: { name: 'get_quality_action_plan', arguments: '{}' } },
      { id: 'call:b0', type: 'function', function: { name: 'get_visual_qc_report', arguments: '{}' } },
    ]);
  });

  it('handles sparse content-block tool indices (starting at 1 after thinking/text block) and omitted tool call IDs', async () => {
    const payload =
      sse({ choices: [{ index: 0, delta: { role: 'assistant', content: 'Kiểm tra ngay.' }, finish_reason: null }] }) +
      sse({
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                { index: 1, type: 'function', function: { name: 'get_current_graph', arguments: '{}' } },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      }) +
      'data: [DONE]\n\n';

    const res = await parseChatSSE(toStream(payload));
    expect(res.message.content).toBe('Kiểm tra ngay.');
    expect(res.message.tool_calls).toHaveLength(1);
    expect(res.message.tool_calls?.[0].function.name).toBe('get_current_graph');
    expect(res.message.tool_calls?.[0].id).toBe('call_0');
  });

  it('still fails closed on malformed tool_call entries, invalid types, invalid negative indices, and broken JSON arguments', async () => {
    await expect(
      parseChatSSE(toStream(sse({ choices: [{ index: 0, delta: { tool_calls: [null] } }] }) + 'data: [DONE]\n\n')),
    ).rejects.toThrow('EVAL_SSE_TOOL_INDEX');

    await expect(
      parseChatSSE(
        toStream(
          sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: -2, id: 'x', function: { name: 'get_current_graph', arguments: '{}' } }] } }] }) +
            'data: [DONE]\n\n',
        ),
      ),
    ).rejects.toThrow('EVAL_SSE_TOOL_INDEX');

    await expect(
      parseChatSSE(
        toStream(
          sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'x', type: 'unsupported', function: { name: 'get_current_graph', arguments: '{}' } }] } }] }) +
            'data: [DONE]\n\n',
        ),
      ),
    ).rejects.toThrow('EVAL_SSE_TOOL_INDEX');

    await expect(
      parseChatSSE(
        toStream(
          sse({ choices: [{ index: 0, delta: { tool_calls: [{ id: 'x', function: { name: 'add_node', arguments: '{"kind":' } }] }, finish_reason: 'tool_calls' }] }) +
            'data: [DONE]\n\n',
        ),
      ),
    ).rejects.toThrow('EVAL_SSE_TOOL_ARGUMENTS');
  });
});

describe('plan_video_workflow — Gemini null optional fields & actionable diagnostics', () => {
  it('accepts null optional intent/shot fields and returns exact error code + field-level repair hint on invalid intents', async () => {
    const parsed = parseVideoIntent({
      genre: '3D Pixar animation',
      durationSeconds: 15,
      aspectRatio: '16:9',
      serviceTier: null,
      qualityTarget: null,
      entities: [{ id: 'bimo', description: 'Round orange cat with red scarf', consistency: 'strict', referenceNodeId: null }],
      shots: [
        { id: 'S1', action: 'Bimo enters glowing forest', durationSeconds: 5, entityIds: ['bimo'], boundary: 'initial', strategy: null },
        { id: 'S2', action: 'Bimo picks up glowing acorn', durationSeconds: 5, entityIds: ['bimo'], boundary: 'hard_cut', strategy: null },
        { id: 'S3', action: 'Bimo smiles at camera', durationSeconds: 5, entityIds: ['bimo'], boundary: 'hard_cut', strategy: 'auto' },
      ],
    });
    expect(parsed.shots).toHaveLength(3);
    expect(parsed.serviceTier).toBeUndefined();
    expect(parsed.qualityTarget).toBeUndefined();

    let nodes: FlowNode[] = [];
    let edges: FlowEdge[] = [];
    const ctx: ToolExecutionContext = {
      getNodes: () => nodes,
      setNodes: (u) => { nodes = u(nodes); },
      getEdges: () => edges,
      setEdges: (u) => { edges = u(edges); },
      getActiveProject: () => ({ projectId: 'diag-proj' }),
      onRequestApproval: async () => false,
    };
    const runner = new FlowGraphAgentToolRunner(ctx);

    const bad = await runner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'animation',
        durationSeconds: 10,
        aspectRatio: '16:9',
        title: 'Unexpected extra key',
        entities: [],
        shots: [{ id: 'S1', action: 'Cat walks', durationSeconds: 10, entityIds: [], boundary: 'initial' }],
      },
    });
    expect(bad.success).toBe(false);
    expect(bad.error).toBe('UNKNOWN_INTENT_FIELD');
    expect(bad.message).toContain('title');

    const badSum = await runner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'animation',
        durationSeconds: 20,
        aspectRatio: '16:9',
        entities: [],
        shots: [{ id: 'S1', action: 'Cat walks', durationSeconds: 8, entityIds: [], boundary: 'initial' }],
      },
    });
    expect(badSum.success).toBe(false);
    expect(badSum.error).toBe('TIMELINE_DURATION_MISMATCH');
    expect(badSum.message).toContain('8s');
    expect(badSum.message).toContain('20s');
  });
});

