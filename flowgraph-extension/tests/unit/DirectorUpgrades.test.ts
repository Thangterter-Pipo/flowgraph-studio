import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseChatSSE } from '../../src/agent/directorStreaming';
import { selectToolsForRoute } from '../../src/agent/router/toolScoping';
import { AGENT_TOOLS, MASTER_TOOL_DEFS, BIBLE_TOOL_DEFS, QC_REPAIR_TOOL_DEFS, GRAPH_TOOL_DEFS, RENDER_TOOL_DEFS } from '../../src/agent/FlowGraphAgentTools';
import { composeDirectorContext, MAX_SKILL_CHARS } from '../../src/agent/context/ContextComposer';
import { ensureGatewayHostPermission } from '../../src/ui/studio/SettingsModal';

const enc = new TextEncoder();
const toStream = (s: string) => new ReadableStream<Uint8Array>({ start(c) { c.enqueue(enc.encode(s)); c.close(); } });
const sse = (obj: unknown) => 'data: ' + JSON.stringify(obj) + '\n\n';

describe('AI Director Upgrades', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('parseChatSSE accepts trailing usage and empty delta after finish_reason and normalizes end_turn', async () => {
    const payload = sse({ choices: [{ index: 0, delta: { role: 'assistant', content: 'Xin chào' }, finish_reason: null }] }) + sse({ choices: [{ index: 0, delta: {}, finish_reason: 'end_turn' }] }) + sse({ choices: [{ index: 0, delta: {}, finish_reason: null }], usage: { prompt_tokens: 12, completion_tokens: 5 } }) + 'data: [DONE]\n\n';
    const res = await parseChatSSE(toStream(payload));
    expect(res.message.content).toBe('Xin chào');
    expect(res.finishReason).toBe('stop');
    expect(res.usage).toEqual({ promptTokens: 12, completionTokens: 5, totalTokens: 17 });
  });
  it('parseChatSSE still rejects substantive content emitted after finish_reason', async () => {
    const payload = sse({ choices: [{ index: 0, delta: { content: 'Done' }, finish_reason: 'stop' }] }) + sse({ choices: [{ index: 0, delta: { content: 'Injected' }, finish_reason: null }] }) + 'data: [DONE]\n\n';
    await expect(parseChatSSE(toStream(payload))).rejects.toThrow('AFTER_FINISH');
  });
  it('selectToolsForRoute scopes chat to read-only tools and expands for QC/master intent', () => {
    const chatTools = selectToolsForRoute('chat', AGENT_TOOLS);
    expect(chatTools.length).toBeLessThan(10);
    expect(chatTools.some((t) => t.function.name === 'trigger_render')).toBe(false);
    expect(chatTools.some((t) => t.function.name === 'get_current_graph')).toBe(true);
    const masterTools = selectToolsForRoute('production', AGENT_TOOLS, { hasMasterIntent: true });
    expect(masterTools.some((t) => t.function.name === 'download_master')).toBe(true);
    expect(masterTools.some((t) => t.function.name === 'run_autonomous_qc')).toBe(true);
  });
  it('modularized AGENT_TOOLS preserves all 31 unique tools across 5 domain modules', () => {
    const combined = [...MASTER_TOOL_DEFS, ...QC_REPAIR_TOOL_DEFS, ...BIBLE_TOOL_DEFS, ...GRAPH_TOOL_DEFS, ...RENDER_TOOL_DEFS];
    expect(AGENT_TOOLS.length).toBe(31);
    expect(combined.length).toBe(31);
    expect(new Set(AGENT_TOOLS.map((t) => t.function.name)).size).toBe(31);
  });
  it('enriched core skills stay within MAX_SKILL_CHARS budget on production route', () => {
    const ctx = composeDirectorContext('Tạo video phim ngắn có nhân vật liên mạch với âm thanh');
    expect(ctx.route).toBe('production');
    expect(ctx.chars).toBeLessThanOrEqual(MAX_SKILL_CHARS);
    expect(ctx.loaded).toContain('prompt-engineering');
    expect(ctx.loaded).toContain('model-selection');
  });
  it('ensureGatewayHostPermission requests optional host permission for custom HTTPS gateways', async () => {
    const contains = vi.fn().mockResolvedValue(false);
    const request = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('chrome', { permissions: { contains, request } });
    const ok = await ensureGatewayHostPermission('https://gateway.example.com/v1');
    expect(ok).toEqual({ granted: true, originPattern: 'https://gateway.example.com/*' });
    expect(contains).toHaveBeenCalledWith({ origins: ['https://gateway.example.com/*'] });
    expect(request).toHaveBeenCalledWith({ origins: ['https://gateway.example.com/*'] });
    const bad = await ensureGatewayHostPermission('not-a-url');
    expect(bad.granted).toBe(false);
    expect(bad.reason).toBe('INVALID_URL');
  });
});
