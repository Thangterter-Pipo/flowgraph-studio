import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkflowRuntime, type RuntimeEvent } from '../../src/runtime/WorkflowRuntime';
import { GatewayGeminiAdapter } from '../../src/adapters/gemini/GatewayGeminiAdapter';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import { portsForKind } from '../../src/ui/studio/ports';
import type { NodeSpecForValidation } from '../../src/runtime/GraphValidator';

const promptText = 'A futuristic sports car driving on a wet neon-lit street at night, cinematic, ultra realistic.';
const enhanced = 'Cinematic futuristic sports car, reflective wet neon street, atmospheric lighting, 35mm lens, realistic.';
const project = { projectId: 'flow-test', projectName: 'Test project', selectedAt: new Date().toISOString() };
const options = {
  workflowId: 'prompt-gemini-t2i',
  activeProject: project,
  account: { state: 'CONNECTED' as const, email: 'fixture@example.test' },
  flow: { state: 'READY' as const, projectId: project.projectId },
};
function nodes(): NodeSpecForValidation[] {
  return [
    { id: 'prompt', kind: 'prompt', config: { prompt: promptText }, ...portsForKind('prompt') },
    { id: 'gemini', kind: 'gemini', config: { model: 'ag/gemini-3.8-flash-high', style: 'AUTO' }, ...portsForKind('gemini') },
    { id: 't2i', kind: 't2i', config: { model: '🍌 Nano Banana 2', batchCount: '1', aspectRatio: '16:9' }, ...portsForKind('t2i') },
  ];
}
const edges = [
  { id: 'p-to-g', source: 'prompt', sourceHandle: 'prompt', target: 'gemini', targetHandle: 'prompt' },
  { id: 'g-to-i', source: 'gemini', sourceHandle: 'enhancedPrompt', target: 't2i', targetHandle: 'prompt' },
];
function imageAdapter() {
  const generate = vi.fn(async (payload: { prompt?: string; projectId: string }) => ({
    mediaId: 'fixture-image', type: 'IMAGE' as const,
    projectId: payload.projectId, previewUrl: 'https://fixture.example.test/image.jpg',
  }));
  return { generate, adapter: { generate } as unknown as GoogleFlowAdapter };
}
afterEach(() => vi.restoreAllMocks());

describe('Prompt → Gemini Enhance → Text to Image integration (no paid requests)', () => {
  it('propagates enhanced output to T2I with typed port handles and exactly one image generation', async () => {
    const enhance = vi.spyOn(GatewayGeminiAdapter.prototype, 'enhancePrompt').mockResolvedValue(enhanced);
    const { adapter, generate } = imageAdapter();
    const runtime = new WorkflowRuntime(adapter);
    const events: RuntimeEvent[] = [];
    const validation = runtime.validate(nodes(), edges, project);
    expect(validation.valid, JSON.stringify(validation.errors)).toBe(true);
    await runtime.run(nodes(), edges, options, e => events.push(e));
    expect(enhance).toHaveBeenCalledOnce();
    expect(enhance).toHaveBeenCalledWith(promptText, expect.objectContaining({
      style: 'AUTO', model: 'ag/gemini-3.8-flash-high',
    }));
    expect(generate).toHaveBeenCalledOnce();
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({
      kind: 't2i', projectId: 'flow-test', prompt: enhanced, batchCount: 1,
    }), expect.anything());
    for (const id of ['prompt', 'gemini', 't2i']) {
      expect(events).toContainEqual(expect.objectContaining({ type: 'node', nodeId: id, state: 'success' }));
    }
    expect(events).toContainEqual(expect.objectContaining({ type: 'run', state: 'success' }));
  });

  it('HTTP 524 fails Gemini, skips downstream image generation, and never leaks HTML', async () => {
    const enhance = vi.spyOn(GatewayGeminiAdapter.prototype, 'enhancePrompt').mockRejectedValue(
      Error('AI Gateway HTTP 524: máy chủ gốc phản hồi quá hạn (Cloudflare).'),
    );
    const { adapter, generate } = imageAdapter();
    const runtime = new WorkflowRuntime(adapter);
    const events: RuntimeEvent[] = [];
    await expect(runtime.run(nodes(), edges, options, e => events.push(e)))
      .rejects.toMatchObject({ code: 'TIMEOUT', retryable: false });
    expect(enhance).toHaveBeenCalledOnce();
    expect(generate).not.toHaveBeenCalled();
    expect(events).toContainEqual(expect.objectContaining({
      type: 'node', nodeId: 'gemini', state: 'failed',
      error: expect.objectContaining({ code: 'TIMEOUT', retryable: false }),
    }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'node', nodeId: 't2i', state: 'skipped' }));
    expect(JSON.stringify(events)).not.toContain('<html');
  });

  it('Cloudflare 524 proxy response is converted to short error without raw HTML', async () => {
    const html = '<!DOCTYPE html><html><head><title>524 timeout</title></head><body>'
      + 'PRIVATE_UPSTREAM_ERROR_BODY'.repeat(50) + '</body></html>';
    const sent = vi.fn((_: unknown, callback: (response: unknown) => void) => callback({
      data: { ok: false, status: 524, text: html },
    }));
    vi.stubGlobal('chrome', { runtime: { sendMessage: sent } });
    try {
      const client = new GatewayGeminiAdapter({
        apiKey: 'fixture-placeholder', baseUrl: 'https://gateway.example.test/v1',
        defaultModel: 'fixture-model',
      });
      const error = await client.enhancePrompt(promptText).then(() => { throw new Error('Expected provider failure'); }, e => e as Error);
      expect(error.message).toContain('HTTP 524');
      expect(error.message).toContain('Không tự gửi lại');
      expect(error.message).not.toContain('<html');
      expect(error.message).not.toContain('PRIVATE_UPSTREAM_ERROR_BODY');
      expect(sent).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
