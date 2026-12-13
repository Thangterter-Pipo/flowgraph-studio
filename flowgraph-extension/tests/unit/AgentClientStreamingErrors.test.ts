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
  vi.useRealTimers();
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

describe('AgentClient gateway overload retry', () => {
  it('retries an HTTP 503 "servers overloaded" response and then succeeds without surfacing the error', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('chrome', undefined);
    const ok = JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Xin chào' }, finish_reason: 'stop' }] });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, statusText: 'Service Unavailable', text: async () => 'Our servers are currently overloaded. Please try again later.' })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => ok });
    vi.stubGlobal('fetch', fetchMock);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const client = new AgentClient({ token: 'test-secret' });
    const pending = client.chat([{ role: 'user', content: 'Chào' }], []);
    await vi.advanceTimersByTimeAsync(2_100);
    await expect(pending).resolves.toMatchObject({ message: { content: 'Xin chào' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('does not retry auth/quota rejections (HTTP 401)', async () => {
    vi.stubGlobal('chrome', undefined);
    const fetchMock = vi.fn(async () => ({ ok: false, status: 401, statusText: 'Unauthorized', text: async () => 'invalid api key' }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new AgentClient({ token: 'test-secret' });
    await expect(client.chat([{ role: 'user', content: 'Chào' }], [])).rejects.toThrow(/HTTP 401/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails fast with clear Vietnamese auth guidance when gateway wraps upstream 401 token_revoked as HTTP 503', async () => {
    vi.stubGlobal('chrome', undefined);
    const body = JSON.stringify({
      error: {
        message: '[codex/gpt-6.2-astra] [401]: {"error":{"message":"Encountered invalidated oauth token for user","code":"token_revoked"}}',
      },
    });
    const fetchMock = vi.fn(async () => ({ ok: false, status: 503, statusText: 'Service Unavailable', text: async () => body }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new AgentClient({ token: 'test-secret' });
    await expect(client.chat([{ role: 'user', content: 'Chào' }], [])).rejects.toThrow(/xác thực tài khoản upstream|token_revoked/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries an HTTP 200 empty completion with finish_reason="failed" and succeeds once upstream recovers', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('chrome', undefined);
    const failedEmpty = JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: '' }, finish_reason: 'failed' }] });
    const ok = JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'Đã xong' }, finish_reason: 'stop' }] });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => failedEmpty })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => ok });
    vi.stubGlobal('fetch', fetchMock);
    const client = new AgentClient({ token: 'test-secret' });
    const pending = client.chat([{ role: 'user', content: 'Chào' }], []);
    await vi.advanceTimersByTimeAsync(2_100);
    await expect(pending).resolves.toMatchObject({ message: { content: 'Đã xong' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe('patient overload recovery', () => {
  const message = 'Our servers are currently overloaded. Please try again later.';
  const ok = JSON.stringify({ choices: [{ message: { content: 'Xong' }, finish_reason: 'stop' }] });
  it.each(['http', 'json', 'sse', 'event'])('recovers after five failures: %s', async mode => {
    vi.useFakeTimers();
    vi.stubGlobal('chrome', undefined);
    const frame = (value: unknown) => 'data: ' + JSON.stringify(value) + '\n\n';
    const failure = () => mode === 'http' ? new Response(message, { status: 503 }) :
      mode === 'json' ? new Response(JSON.stringify({ choices: [{ message: { content: '[Error] ' + message } }] })) :
      new Response(mode === 'event' ? frame({ error: { message } }) :
        frame({ choices: [{ delta: { content: '[Er' } }] }) +
        frame({ choices: [{ delta: { content: 'ror] ' + message }, finish_reason: 'stop' }] }),
        { headers: { 'Content-Type': 'text/event-stream' } });
    let count = 0;
    const fetchMock = vi.fn(async () => ++count <= 5 ? failure() : new Response(ok, { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const onStream = vi.fn();
    const pending = new AgentClient({ token: 'test-secret' }).chat([{ role: 'user', content: 'Chào' }], [], undefined, mode === 'sse' || mode === 'event' ? onStream : undefined);
    const assertion = expect(pending).resolves.toMatchObject({ message: { content: 'Xong' } });
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(onStream.mock.calls.every(([snapshot]) => !snapshot.text.includes('[Er'))).toBe(true);
  });

  it('aborts during Retry-After backoff', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('chrome', undefined);
    const fetchMock = vi.fn(async () => new Response(message, { status: 503, headers: { 'Retry-After': '20' } }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const pending = new AgentClient({ token: 'test-secret' }).chat([{ role: 'user', content: 'Chào' }], [], controller.signal);
    const assertion = expect(pending).rejects.toThrow('Aborted');
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    controller.abort();
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('localizes exhausted retries', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('chrome', undefined);
    const fetchMock = vi.fn(async () => new Response(message, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    const pending = new AgentClient({ token: 'test-secret' }).chat([{ role: 'user', content: 'Chào' }], []);
    const assertion = expect(pending).rejects.toThrow('AI Gateway đang quá tải');
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(9);
  });
});

describe('AgentClient gateway-wrapped upstream errors', () => {
  it('retries an HTTP 200 completion whose only content is "[Error] ... overloaded" and then succeeds', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('chrome', undefined);
    const wrapped = JSON.stringify({ choices: [{ message: { role: 'assistant', content: '[Error] Our servers are currently overloaded. Please try again later.' }, finish_reason: 'stop' }] });
    const ok = JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Xong' }, finish_reason: 'stop' }] });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => wrapped })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => ok });
    vi.stubGlobal('fetch', fetchMock);
    const client = new AgentClient({ token: 'test-secret' });
    const pending = client.chat([{ role: 'user', content: 'Chào' }], []);
    await vi.advanceTimersByTimeAsync(2_100);
    await expect(pending).resolves.toMatchObject({ message: { content: 'Xong' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('retries an SSE stream error with "upstream connection lost" and then succeeds', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('chrome', undefined);
    const enc = new TextEncoder();
    const sseResp = (chunks: string[]) => new Response(new ReadableStream({
      start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(sseResp(['data: {"error":{"message":"upstream connection lost"}}\n\n']))
      .mockResolvedValueOnce(sseResp([
        'data: {"choices":[{"index":0,"delta":{"role":"assistant","content":"Ổn rồi"},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ]));
    vi.stubGlobal('fetch', fetchMock);
    const client = new AgentClient({ token: 'test-secret' });
    const pending = client.chat([{ role: 'user', content: 'Chào' }], [], undefined, () => {});
    await vi.advanceTimersByTimeAsync(2_100);
    await expect(pending).resolves.toMatchObject({ message: { content: 'Ổn rồi' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});