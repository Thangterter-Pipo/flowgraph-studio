import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/ui/studio/SettingsModal', () => ({
  loadSettings: () => ({
    aiApiKey: 'test-secret',
    aiGatewayUrl: 'https://gateway.test/v1',
    aiModel: 'test-model',
  }),
}));

import { AgentClient } from '../../src/agent/AgentClient';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AgentClient SSE error handling', () => {
  it('propagates an SSE error event instead of swallowing it as malformed JSON', async () => {
    vi.stubGlobal('chrome', undefined);
    const sseBody = [
      'data: {"error":{"message":"Upstream quota exceeded"}}\n\n',
      'data: [DONE]\n\n',
    ].join('');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      text: async () => sseBody,
    })));

    const client = new AgentClient({ token: 'test-secret' });
    await expect(client.chat([{ role: 'user', content: 'Chào' }], [])).rejects.toThrow(
      /AI Gateway SSE error: Upstream quota exceeded/,
    );
  });

  it('propagates a mid-stream SSE error event after earlier text deltas and skips malformed frames', async () => {
    vi.stubGlobal('chrome', undefined);
    const sseBody = [
      'data: {malformed-json\n\n',
      'data: {"choices":[{"delta":{"content":"Partial output"}}]}\n\n',
      'data: {"error":{"message":"Stream interrupted by upstream"}}\n\n',
      'data: [DONE]\n\n',
    ].join('');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      text: async () => sseBody,
    })));

    const client = new AgentClient({ token: 'test-secret' });
    await expect(client.chat([{ role: 'user', content: 'Tạo video' }], [])).rejects.toThrow(
      /AI Gateway SSE error: Stream interrupted by upstream/,
    );
  });

  it('still ignores genuinely malformed SSE frames when valid deltas follow', async () => {
    vi.stubGlobal('chrome', undefined);
    const sseBody = [
      'data: {not-valid-json\n\n',
      'data: {"choices":[{"delta":{"content":"Xin chào "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"bạn"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ].join('');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      text: async () => sseBody,
    })));

    const client = new AgentClient({ token: 'test-secret' });
    const res = await client.chat([{ role: 'user', content: 'Chào' }], []);
    expect(res.message.content).toBe('Xin chào bạn');
    expect(res.finishReason).toBe('stop');
  });
});
