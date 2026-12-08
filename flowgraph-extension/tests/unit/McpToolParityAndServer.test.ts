import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AGENT_TOOLS } from '../../src/agent/FlowGraphAgentTools';
import {
  connectSimulatedStudioSocket,
  getCatalogResourceUris,
  getCatalogToolMetadata,
  getStudioToolNames,
  startTestHttpMcpServer,
} from '../../mcp-server/dist/testExports.js';

async function getFreeTcpPort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
  });
}

class StdioJsonRpcClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private buffer = '';
  private nextId = 1;
  private pending = new Map<number, { resolve: (msg: Record<string, unknown>) => void; reject: (err: Error) => void }>();
  public readonly invalidStdoutLines: string[] = [];
  public readonly stderrChunks: string[] = [];

  constructor(child: ChildProcessWithoutNullStreams) {
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      this.stderrChunks.push(chunk);
    });
    child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk;
      let nl = this.buffer.indexOf('\n');
      while (nl >= 0) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        if (line) {
          try {
            const parsed = JSON.parse(line) as Record<string, unknown>;
            if (parsed.jsonrpc !== '2.0') {
              this.invalidStdoutLines.push(line);
            }
            if (typeof parsed.id === 'number') {
              const waiter = this.pending.get(parsed.id);
              if (waiter) {
                this.pending.delete(parsed.id);
                waiter.resolve(parsed);
              }
            }
          } catch {
            this.invalidStdoutLines.push(line);
          }
        }
        nl = this.buffer.indexOf('\n');
      }
    });
    child.on('exit', (code) => {
      for (const [id, waiter] of this.pending.entries()) {
        this.pending.delete(id);
        waiter.reject(new Error(`stdio child exited with code ${code} before responding to #${id}`));
      }
    });
  }

  public request(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolveReq, rejectReq) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectReq(new Error(`Timed out waiting for stdio JSON-RPC response to ${method}`));
      }, 15000);
      this.pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolveReq(msg);
        },
        reject: (err) => {
          clearTimeout(timer);
          rejectReq(err);
        },
      });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  public notify(method: string, params: Record<string, unknown> = {}): void {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  public async close(): Promise<void> {
    this.child.stdin.end();
    await new Promise<void>((resolveExit) => {
      if (this.child.exitCode !== null) {
        resolveExit();
        return;
      }
      const killTimer = setTimeout(() => {
        this.child.kill();
        resolveExit();
      }, 2000);
      this.child.once('exit', () => {
        clearTimeout(killTimer);
        resolveExit();
      });
    });
  }
}

describe('FlowGraph Studio MCP tool parity & server transports', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('exposes 100% of AGENT_TOOLS (44) plus bridge/media/audit MCP tools (50 total) with complete LLM docstrings', () => {
    const agentToolNames = AGENT_TOOLS.map((t) => t.function.name).sort();
    const mcpStudioNames = getStudioToolNames().sort();
    expect(agentToolNames).toHaveLength(44);
    expect(mcpStudioNames).toEqual(agentToolNames);

    const allCatalog = getCatalogToolMetadata();
    expect(allCatalog).toHaveLength(50);
    expect(allCatalog.some((t) => t.name === 'get_studio_connection_status')).toBe(true);
    expect(allCatalog.some((t) => t.name === 'upload_media_to_canvas')).toBe(true);
    expect(allCatalog.some((t) => t.name === 'audit_post_message')).toBe(true);
    expect(allCatalog.some((t) => t.name === 'audit_wait_message')).toBe(true);
    expect(allCatalog.some((t) => t.name === 'audit_read_board')).toBe(true);
    expect(allCatalog.some((t) => t.name === 'audit_log_finding')).toBe(true);

    for (const tool of allCatalog) {
      expect(tool.description).toContain('What it does:');
      expect(tool.description).toContain('When to call:');
      expect(tool.description).toContain('Parameters:');
      expect(tool.description).toContain('Returns:');
    }

    expect(getCatalogResourceUris()).toEqual([
      'flowgraph://studio/status',
      'flowgraph://studio/graph',
      'flowgraph://studio/nodes/catalog',
      'flowgraph://studio/project/bible',
      'flowgraph://studio/skills-and-templates',
      'flowgraph://studio/mcp-logs',
    ]);
  });

  it('runs clean stdio JSON-RPC (zero stray stdout), bridges tool calls, and returns structured Zod validation errors', async () => {
    const port = await getFreeTcpPort();
    const serverEntry = resolve(__dirname, '../../mcp-server/dist/index.js');
    const child = spawn(
      process.execPath,
      [serverEntry, '--transport', 'stdio', '--port', String(port)],
      {
        cwd: resolve(__dirname, '../../mcp-server'),
        env: {
          ...process.env,
          MCP_AUTH_ENABLED: 'false',
          MCP_AUTH_TOKEN: '',
          MCP_AUDIT_LOG_PATH: 'memory',
          LOG_LEVEL: 'info',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    const rpc = new StdioJsonRpcClient(child);
    cleanups.push(() => rpc.close());

    const initResp = await rpc.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'vitest-stdio-client', version: '1.0.0' },
    });
    expect(initResp.result).toBeDefined();
    rpc.notify('notifications/initialized');

    const toolsList = await rpc.request('tools/list');
    const listedTools = ((toolsList.result as { tools?: Array<{ name: string }> })?.tools ?? []).map(
      (t) => t.name,
    );
    expect(listedTools).toHaveLength(50);
    expect(listedTools).toContain('plan_video_workflow');
    expect(listedTools).toContain('get_studio_connection_status');
    expect(listedTools).toContain('upload_media_to_canvas');
    expect(listedTools).toContain('audit_post_message');
    expect(listedTools).toContain('audit_wait_message');
    expect(listedTools).toContain('audit_read_board');
    expect(listedTools).toContain('audit_log_finding');

    const resList = await rpc.request('resources/list');
    expect((resList.result as { resources?: unknown[] })?.resources).toHaveLength(6);

    const promptsList = await rpc.request('prompts/list');
    expect((promptsList.result as { prompts?: unknown[] })?.prompts).toHaveLength(3);

    // Connect simulated FlowGraph Studio extension over WebSocket bridge
    const studio = connectSimulatedStudioSocket(`ws://127.0.0.1:${port}/fge-mcp`, {
      controlMode: 'mcp',
      projectId: 'proj-stdio-1',
      onTool: (toolName, args) => ({
        success: true,
        bridgedTool: toolName,
        kind: args.kind ?? null,
        mimeType: args.mimeType ?? null,
        hasDataUrl: typeof args.dataUrl === 'string' && args.dataUrl.startsWith('data:'),
      }),
    });
    cleanups.push(() => studio.close());
    await studio.waitUntilWelcome();

    const statusCall = await rpc.request('tools/call', {
      name: 'get_studio_connection_status',
      arguments: {},
    });
    const statusText = ((statusCall.result as { content?: Array<{ text?: string }> })?.content?.[0]?.text ?? '');
    expect(JSON.parse(statusText)).toMatchObject({
      success: true,
      bridgeConnected: true,
      controlMode: 'mcp',
      projectId: 'proj-stdio-1',
    });

    const addNodeCall = await rpc.request('tools/call', {
      name: 'add_node',
      arguments: { kind: 't2v', title: 'Scene 1' },
    });
    expect((addNodeCall.result as { isError?: boolean })?.isError).not.toBe(true);
    const addNodeText = ((addNodeCall.result as { content?: Array<{ text?: string }> })?.content?.[0]?.text ?? '');
    expect(JSON.parse(addNodeText)).toMatchObject({
      success: true,
      bridgedTool: 'add_node',
      kind: 't2v',
    });
    expect(studio.getReceivedTools().some((entry) => entry.toolName === 'add_node')).toBe(true);

    // Push a real PNG file from disk via upload_media_to_canvas
    const tempDir = mkdtempSync(join(tmpdir(), 'fg-mcp-media-'));
    cleanups.push(async () => rmSync(tempDir, { recursive: true, force: true }));
    const tmpPngPath = join(tempDir, 'hero.png');
    writeFileSync(
      tmpPngPath,
      Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
    );
    const uploadPngCall = await rpc.request('tools/call', {
      name: 'upload_media_to_canvas',
      arguments: { filePath: tmpPngPath, title: 'Local PNG Hero', targetNodeId: '2' },
    });
    expect((uploadPngCall.result as { isError?: boolean })?.isError).not.toBe(true);
    const uploadPngText = ((uploadPngCall.result as { content?: Array<{ text?: string }> })?.content?.[0]?.text ?? '');
    expect(JSON.parse(uploadPngText)).toMatchObject({
      success: true,
      bridgedTool: 'upload_media_to_canvas',
      mimeType: 'image/png',
      hasDataUrl: true,
    });

    // Reject unsupported local video file gracefully before crossing bridge
    const tmpMp4Path = join(tempDir, 'clip.mp4');
    writeFileSync(tmpMp4Path, Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]));
    const uploadMp4Call = await rpc.request('tools/call', {
      name: 'upload_media_to_canvas',
      arguments: { filePath: tmpMp4Path },
    });
    expect((uploadMp4Call.result as { isError?: boolean })?.isError).toBe(true);
    const uploadMp4Text = ((uploadMp4Call.result as { content?: Array<{ text?: string }> })?.content?.[0]?.text ?? '');
    expect(uploadMp4Text).toContain('LOCAL_VIDEO_UPLOAD_UNSUPPORTED');

    // Invalid Zod argument must fail gracefully inside MCP protocol without killing server or emitting bad stdout
    const invalidCall = await rpc.request('tools/call', {
      name: 'add_node',
      arguments: {},
    });
    expect((invalidCall.result as { isError?: boolean })?.isError).toBe(true);
    expect(rpc.invalidStdoutLines).toEqual([]);
    expect(rpc.stderrChunks.join('')).toContain('[flowgraph-mcp]');
  }, 25000);

  it('enforces toggleable Bearer authentication on Streamable HTTP /mcp and Studio WebSocket bridge', async () => {
    const secret = 'fgmcp_test_token_123456';
    const srv = await startTestHttpMcpServer({
      authEnabled: true,
      authToken: secret,
    });
    cleanups.push(() => srv.close());

    // /health returns safe metadata only
    const healthResp = await fetch(srv.healthUrl);
    expect(healthResp.status).toBe(200);
    const healthText = await healthResp.text();
    expect(healthText).not.toContain(secret);

    // Unauthenticated POST /mcp returns 401
    const unauthResp = await fetch(srv.mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'unauth-client', version: '1.0.0' },
        },
      }),
    });
    expect(unauthResp.status).toBe(401);

    // Wrong token returns 401
    const wrongAuthResp = await fetch(srv.mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer wrong_secret',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'wrong-auth-client', version: '1.0.0' },
        },
      }),
    });
    expect(wrongAuthResp.status).toBe(401);

    // Studio WS bridge rejects wrong auth token
    const badStudio = connectSimulatedStudioSocket(srv.bridgeUrl, {
      authToken: 'wrong_ws_token',
      controlMode: 'mcp',
    });
    cleanups.push(() => badStudio.close());
    await expect(badStudio.waitUntilWelcome()).rejects.toThrow();

    // Studio WS bridge accepts matching token
    const goodStudio = connectSimulatedStudioSocket(srv.bridgeUrl, {
      authToken: secret,
      controlMode: 'mcp',
      projectId: 'proj-http-auth',
      onTool: (toolName) => ({ success: true, nodes: [], edges: [], called: toolName }),
    });
    cleanups.push(() => goodStudio.close());
    await goodStudio.waitUntilWelcome();

    // Authorized Streamable HTTP initialize + tools/call succeeds
    const initResp = await fetch(srv.mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 10,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'http-auth-client', version: '1.0.0' },
        },
      }),
    });
    expect(initResp.status).toBe(200);
    const sessionId = initResp.headers.get('mcp-session-id');
    expect(sessionId).toBeTruthy();

    await fetch(srv.mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${secret}`,
        'Mcp-Session-Id': sessionId!,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
        params: {},
      }),
    });

    const callResp = await fetch(srv.mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${secret}`,
        'Mcp-Session-Id': sessionId!,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'get_current_graph',
          arguments: {},
        },
      }),
    });
    expect(callResp.status).toBe(200);
    const callJson = (await callResp.json()) as {
      result?: { content?: Array<{ text?: string }>; isError?: boolean };
    };
    expect(callJson.result?.isError).not.toBe(true);
    expect(JSON.parse(callJson.result?.content?.[0]?.text ?? '{}')).toMatchObject({
      success: true,
      called: 'get_current_graph',
    });

    // When auth is disabled in settings/env, unauthenticated Streamable HTTP initialize succeeds
    const openSrv = await startTestHttpMcpServer({ authEnabled: false });
    cleanups.push(() => openSrv.close());
    const openInit = await fetch(openSrv.mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'open-client', version: '1.0.0' },
        },
      }),
    });
    expect(openInit.status).toBe(200);
  });

  it('coordinates real-time two-agent (Antigravity <-> Web Muse AI) audit messaging, long-polling wakeup, finding ledger, and secret redaction over Streamable HTTP', async () => {
    const secret = 'fgmcp_coop_test_999';
    const srv = await startTestHttpMcpServer({
      authEnabled: true,
      authToken: secret,
    });
    cleanups.push(() => srv.close());

    const openHttpSession = async (clientName: string) => {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${secret}`,
      };
      const initResp = await fetch(srv.mcpUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: clientName, version: '1.0.0' },
          },
        }),
      });
      expect(initResp.status).toBe(200);
      const sessionId = initResp.headers.get('mcp-session-id');
      expect(sessionId).toBeTruthy();

      const sessHeaders = { ...headers, 'Mcp-Session-Id': sessionId! };
      await fetch(srv.mcpUrl, {
        method: 'POST',
        headers: sessHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }),
      });

      let nextReqId = 10;
      const callTool = async (name: string, args: Record<string, unknown>) => {
        const resp = await fetch(srv.mcpUrl, {
          method: 'POST',
          headers: sessHeaders,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: nextReqId++,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        });
        expect(resp.status).toBe(200);
        const body = (await resp.json()) as {
          result?: { content?: Array<{ text?: string }>; isError?: boolean };
        };
        expect(body.result?.isError).not.toBe(true);
        return JSON.parse(body.result?.content?.[0]?.text ?? '{}') as Record<string, unknown>;
      };

      return { callTool };
    };

    const antigravity = await openHttpSession('antigravity');
    const museAi = await openHttpSession('muse-ai');

    // Start Muse AI long-poll waiter first, then post mission from Antigravity
    const waitPromise = museAi.callTool('audit_wait_message', {
      afterSeq: 0,
      excludeSender: 'muse-ai',
      timeoutMs: 5000,
    });
    await new Promise((r) => setTimeout(r, 60));

    const postResult = await antigravity.callTool('audit_post_message', {
      sender: 'antigravity',
      recipient: 'muse-ai',
      kind: 'mission',
      phase: 'phase-1',
      message: `Audit mission with secret ${secret} and Bearer tok_12345`,
    });
    expect(postResult.success).toBe(true);

    const woken = await waitPromise;
    expect(woken).toMatchObject({
      success: true,
      timedOut: false,
      latestSeq: 1,
    });
    const wokenMsgs = (woken.messages as Array<{ seq: number; message: string; sender: string }>) ?? [];
    expect(wokenMsgs).toHaveLength(1);
    expect(wokenMsgs[0]!.seq).toBe(1);
    expect(wokenMsgs[0]!.sender).toBe('antigravity');
    expect(wokenMsgs[0]!.message).not.toContain(secret);
    expect(wokenMsgs[0]!.message).not.toContain('tok_12345');
    expect(wokenMsgs[0]!.message).toContain('fgmcp_[REDACTED]');
    expect(wokenMsgs[0]!.message).toContain('Bearer [REDACTED]');

    // Muse AI logs a structured audit finding and broadcasts it back
    const logged = await museAi.callTool('audit_log_finding', {
      reporter: 'muse-ai',
      area: 'auth',
      testCase: 'Bearer guard',
      verdict: 'PASS',
      severity: 'info',
      details: 'Bearer check enforced properly.',
    });
    expect(logged.success).toBe(true);

    // Antigravity reads shared board & findings ledger
    const board = await antigravity.callTool('audit_read_board', {
      sinceSeq: 0,
      includeFindings: true,
    });
    expect(board.success).toBe(true);
    expect(board.findingsSummary).toMatchObject({
      total: 1,
      pass: 1,
      fail: 0,
      warn: 0,
      blocked: 0,
    });
    const findings = (board.findings as Array<{ findingId: string; testCase: string }>) ?? [];
    expect(findings).toHaveLength(1);
    expect(findings[0]!.findingId).toBe('F-001');
    expect(findings[0]!.testCase).toBe('Bearer guard');
  });
});
