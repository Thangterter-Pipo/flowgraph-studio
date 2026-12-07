import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import type { AgentApprovalRequest } from '../../src/agent/types';
import { estimateCreditConsumption } from '../../src/engine/WorkflowPreflightEngine';
import { APPROVAL_TTL_MS } from '../../src/runtime/approval/ApprovalGate';
import { deriveRegistryConfig } from '../../src/ui/studio/flowModelRegistry';
import { node } from '../../src/ui/studio/model';
import { nodePortCatalog } from '../../src/ui/studio/ports';

describe('Director render approval server-computed credits & TTL', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ignores LLM-supplied estimatedCredits and computes credits from the graph', async () => {
    const promptNode = node('1', 'prompt', 0, 0, { config: { prompt: 'Neon skyline at dusk' } });
    const t2vConfig = deriveRegistryConfig('t2v', {
      model: 'Veo 3.1 - Lite',
      duration: '8 seconds',
      aspectRatio: '16:9 (Landscape)',
      batchCount: 'x1',
    });
    const t2vNode = node('2', 't2v', 240, 0, { config: t2vConfig });
    const nodes = [promptNode, t2vNode];

    const expected = estimateCreditConsumption(nodes.map((n) => {
      const portSpec = nodePortCatalog[n.data.kind] || { inputs: [], outputs: [] };
      return {
        id: n.id,
        kind: n.data.kind,
        inputs: portSpec.inputs,
        outputs: portSpec.outputs,
        config: deriveRegistryConfig(n.data.kind, n.data.config || {}),
      };
    }));
    expect(expected.estimatedCredits).not.toBeNull();
    expect(expected.estimatedCredits).toBeGreaterThan(0);

    const onRequestApproval = vi.fn(async (_request: AgentApprovalRequest) => true);
    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => nodes,
      setNodes: vi.fn(),
      getEdges: () => [],
      setEdges: vi.fn(),
      getActiveProject: () => ({ projectId: 'project-1' }),
      onRequestApproval,
      onRunWorkflow: vi.fn(),
      getRunStatus: () => 'idle',
    });

    await runner.executeTool('request_render_approval', {
      title: 'Test render',
      summary: 'Two-node workflow',
      scenes: [],
      estimatedCredits: '1 credit',
    });

    expect(onRequestApproval).toHaveBeenCalledTimes(1);
    const req = onRequestApproval.mock.calls[0]?.[0];
    expect(req).toBeDefined();
    expect(req!.estimatedCredits).toBe(`${expected.estimatedCredits} credits`);
    expect(req!.estimatedCredits).not.toBe('1 credit');
  });

  it('returns Chưa xác định for 0-gen-node graphs even when LLM supplies estimatedCredits', async () => {
    const nodes = [node('1', 'prompt', 0, 0, { config: { prompt: 'Just a prompt node' } })];
    const onRequestApproval = vi.fn(async (_request: AgentApprovalRequest) => true);
    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => nodes,
      setNodes: vi.fn(),
      getEdges: () => [],
      setEdges: vi.fn(),
      getActiveProject: () => ({ projectId: 'project-1' }),
      onRequestApproval,
      onRunWorkflow: vi.fn(),
      getRunStatus: () => 'idle',
    });

    await runner.executeTool('request_render_approval', {
      title: 'Prompt only',
      summary: 'No gen nodes',
      scenes: [],
      estimatedCredits: '999 credits',
    });

    expect(onRequestApproval.mock.calls[0]?.[0]?.estimatedCredits).toBe('Chưa xác định');
  });

  it('rejects expired approval grants in trigger_render after APPROVAL_TTL_MS', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));

    const nodes = [node('1', 'prompt', 0, 0, { config: { prompt: 'Timed render' } })];
    const onRunWorkflow = vi.fn();
    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => nodes,
      setNodes: vi.fn(),
      getEdges: () => [],
      setEdges: vi.fn(),
      getActiveProject: () => ({ projectId: 'project-1' }),
      onRequestApproval: vi.fn(async () => true),
      onRunWorkflow,
      getRunStatus: () => 'idle',
    });

    const approved = await runner.executeTool('request_render_approval', {
      title: 'Timed test',
      summary: 'TTL check',
      scenes: [],
    });
    expect(approved.approved).toBe(true);

    vi.advanceTimersByTime(APPROVAL_TTL_MS + 1);

    const triggered = await runner.executeTool('trigger_render', {});
    expect(triggered).toMatchObject({
      success: false,
      requiresApproval: true,
    });
    expect(onRunWorkflow).not.toHaveBeenCalled();

    // Ensure cleared approval remains rejected even if queried again without re-approval
    const secondTry = await runner.executeTool('trigger_render', {});
    expect(secondTry).toMatchObject({
      success: false,
      requiresApproval: true,
    });
  });
});
