import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeminiEnhanceExecutor } from '../../src/runtime/executors/GeminiEnhanceExecutor';
import { GatewayGeminiAdapter } from '../../src/adapters/gemini/GatewayGeminiAdapter';

// E2E 2026-10-30: the Gemini node showed model "a/ag/claude-opus-4-6-thinking" but the
// gateway request used the global settings model and failed with HTTP 403
// ("Model gemini-3.8-flash-high is not permitted for this API key").
describe('Gemini Enhance honours the node model selection', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('executor forwards config.model to the adapter', async () => {
    const adapter = { enhancePrompt: vi.fn().mockResolvedValue('enhanced') };
    const executor = new GeminiEnhanceExecutor({ adapter: adapter as any });
    await executor.execute({
      runId: 'r', nodeId: 'n', inputs: { prompt: { type: 'text', value: 'boat' } }, config: { model: 'a/ag/node-model' },
      context: { throwIfAborted: () => {} },
    } as any);
    expect(adapter.enhancePrompt).toHaveBeenCalledWith('boat', expect.objectContaining({ model: 'a/ag/node-model' }));
  });

  it('ignores legacy display labels such as the palette default "Gemini 2.5 Pro"', async () => {
    const adapter = { enhancePrompt: vi.fn().mockResolvedValue('enhanced') };
    const executor = new GeminiEnhanceExecutor({ adapter: adapter as any });
    await executor.execute({
      runId: 'r', nodeId: 'n', inputs: { prompt: { type: 'text', value: 'boat' } }, config: { model: 'Gemini 2.5 Pro' },
      context: { throwIfAborted: () => {} },
    } as any);
    expect(adapter.enhancePrompt).toHaveBeenCalledWith('boat', expect.objectContaining({ model: undefined }));
  });

  it('adapter sends the per-call model instead of the default model', async () => {
    let sent: any;
    vi.stubGlobal('chrome', { runtime: { sendMessage: (msg: any, cb: (r: unknown) => void) => {
      sent = JSON.parse(msg.payload.body);
      cb({ data: { ok: true, status: 200, text: JSON.stringify({ choices: [{ message: { content: 'enhanced' } }] }) } });
    } } });
    const adapter = new GatewayGeminiAdapter({ baseUrl: 'https://gw.example/v1', apiKey: 'k', defaultModel: 'settings-model' });
    await adapter.enhancePrompt('boat', { model: 'a/ag/node-model' } as any);
    expect(sent.model).toBe('a/ag/node-model');
    await adapter.enhancePrompt('boat');
    expect(sent.model).toBe('settings-model');
  });
});