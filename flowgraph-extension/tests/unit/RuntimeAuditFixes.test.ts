import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { GatewayGeminiAdapter } from '../../src/adapters/gemini/GatewayGeminiAdapter';
import { AgentClient } from '../../src/agent/AgentClient';
import { hydrateSecrets, setAiApiKey } from '../../src/shared/secretStore';
import { flowModelOptionMatchesRequested } from '../../src/shared/generationPreflight';
import { FLOW_FRAME_BINDING_SRC } from '../../src/background/flowFrameBinding';

describe('Runtime audit P0/P1 regression fixes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('GatewayGeminiAdapter reads key after hydrateSecrets and parses SSE fallback cleanly', async () => {
    setAiApiKey('');
    const store: Record<string, unknown> = { 'flowgraph.secrets.v1': { aiApiKey: 'sk-late-hydrated' } };
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async (k: string) => ({ [k]: store[k] }),
          set: async () => {},
        },
      },
      runtime: {
        sendMessage: (msg: any, cb: (res: unknown) => void) => {
          expect(JSON.parse(msg.payload.body).stream).toBe(false);
          const sse = [
            'data: {"choices":[{"delta":{"role":"assistant"}}]}',
            '',
            'data: {"choices":[{"delta":{"content":"Warm golden "}}]}',
            '',
            'data: {"choices":[{"delta":{"content":"bamboo grove"}}]}',
            '',
            'data: [DONE]',
          ].join('\n');
          cb({ data: { ok: true, status: 200, text: sse } });
        },
      },
    });
    const adapter = new GatewayGeminiAdapter({ baseUrl: 'https://gateway.example/v1', defaultModel: 'ag/gemini' });
    await hydrateSecrets();
    const out = await adapter.enhancePrompt('bamboo scene');
    expect(out).toBe('Warm golden bamboo grove');
  });

  it('AgentClient non-stream sends stream:false and reconstructs multi-event SSE responses', async () => {
    setAiApiKey('sk-agent-test');
    let sentBody: Record<string, unknown> = {};
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: (msg: any, cb: (res: unknown) => void) => {
          sentBody = JSON.parse(msg.payload.body);
          const sse = [
            'data: {"choices":[{"delta":{"content":"OK"}}]}',
            'data: {"choices":[{"delta":{"content":"!"},"finish_reason":"stop"}]}',
            'data: [DONE]',
          ].join('\n');
          cb({ data: { ok: true, status: 200, text: sse } });
        },
      },
    });
    const client = new AgentClient({ baseUrl: 'https://gateway.example/v1', model: 'ag/gemini' });
    const res = await client.chat([{ role: 'user', content: 'Say OK' }], []);
    expect(sentBody.stream).toBe(false);
    expect(res.message.content).toBe('OK!');
    expect(res.finishReason).toBe('stop');
  });

  it('accountAndProjects credits RPC preserves /u/<slot>/ prefix', () => {
    const src = readFileSync(resolve(__dirname, '../../src/background/handlers/accountAndProjects.ts'), 'utf8');
    expect(src).toContain('const accountPrefix = /^\\/u\\/\\d+(?=\\/|$)/.exec(location.pathname)?.[0] ?? \'\';');
    expect(src).toContain('${accountPrefix}/_/AiSandboxAngularFrontend/data/batchexecute?rpcids=nzlxg');
  });

  it('matches updated Nano Banana 2.1 and Omni 1.2 Flash labels while staying variant-exclusive', () => {
    expect(flowModelOptionMatchesRequested('🍌 Nano Banana 2.1', 'Nano Banana 2')).toBe(true);
    expect(flowModelOptionMatchesRequested('Nano Banana Pro', 'Nano Banana 2')).toBe(false);
    expect(flowModelOptionMatchesRequested('Omni 1.2 Flash', 'Omni 1.1 Flash')).toBe(true);
    expect(flowModelOptionMatchesRequested('Veo 3.1 - Fast Sẽ ngừng hoạt động vào ngày 5 thg 12', 'Veo 3.1 - Fast')).toBe(true);
  });

  it('flowFrameBinding matches redirected lh3.googleusercontent.com/asb/ slot img against flow.google.com/asb/ grid tile', () => {
    const proj = 'proj-u1';
    const mediaId = '937e4e52-8339-48ae-b77d-2d33b04d73f2';
    const asbToken = 'ANqvLOYmsFy0fdw7euNF39u';
    const slotImg = {
      tagName: 'IMG',
      currentSrc: `https://lh3.googleusercontent.com/asb/${asbToken}=s1600-rw`,
      src: `https://lh3.googleusercontent.com/asb/${asbToken}=s1600-rw`,
      getAttribute: () => null,
    };
    const startRoot = { querySelectorAll: () => [slotImg] };
    const swapBtn = {
      previousElementSibling: startRoot,
      nextElementSibling: null,
      querySelectorAll: () => [{ textContent: 'swap_horiz' }],
    };
    const gridImg = {
      tagName: 'IMG',
      currentSrc: `https://flow.google.com/asb/${asbToken}`,
      src: `https://flow.google.com/asb/${asbToken}`,
      getAttribute: () => null,
    };
    const tileEl = {
      tagName: 'IMG',
      getAttribute: (k: string) => (k === 'data-media-id' ? mediaId : null),
      currentSrc: gridImg.currentSrc,
      src: gridImg.src,
      querySelectorAll: () => [],
    };
    const promptBox = {
      querySelectorAll: () => [swapBtn],
      contains: () => false,
    };
    const fn = runInNewContext(`(${FLOW_FRAME_BINDING_SRC})`, {
      location: { href: `https://flow.google.com/u/1/project/${proj}`, pathname: `/u/1/project/${proj}` },
      document: {
        querySelectorAll: (sel: string) => (sel === 'flow-prompt-box' ? [promptBox] : sel === '[data-media-id]' ? [tileEl] : []),
      },
      URL,
    }) as (id: string, expectedProjectId: string, slot?: string) => { ok: boolean; reason?: string };

    expect(fn(mediaId, proj, 'start')).toEqual({ ok: true });
  });
});
