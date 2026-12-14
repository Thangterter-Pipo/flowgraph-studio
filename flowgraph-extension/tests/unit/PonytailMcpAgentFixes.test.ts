import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { CompletionGate } from '../../src/agent/CompletionGate';
import { FlowGraphAgent } from '../../src/agent/FlowGraphAgent';
import { FlowGraphAgentToolRunner, type ToolExecutionContext } from '../../src/agent/FlowGraphAgentTools';
import { MAX_GATEWAY_IMAGE_BYTES, generateGatewayImage } from '../../src/agent/gatewayImageClient';
import * as mediaStorage from '../../src/ui/studio/mediaStorage';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import {
  MAX_MCP_IMAGE_BYTES,
  connectSimulatedStudioSocket,
  isPrivateOrBlockedIp,
  prepareMediaPayloadForStudio,
  startTestHttpMcpServer,
} from '../../mcp-server/dist/testExports.js';

const ONE_PIXEL_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

function sendRawHttpRequest(options: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ statusCode: number; headers: Record<string, string | string[] | undefined>; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: options.port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

describe('Ponytail Slice C — MCP & Agent Security, Lifecycle, and Graph Integrity Fixes', () => {
  const cleanups: Array<() => Promise<void>> = [];

  beforeEach(() => {
    vi.stubGlobal('localStorage', new MemoryStorage());
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('Finding #10: blocks DNS-rebinding Host headers and disallowed browser Origins on HTTP /mcp and WebSocket /fge-mcp', async () => {
    const srv = await startTestHttpMcpServer({
      authEnabled: false,
      allowedOrigins: ['https://trusted.studio.internal'],
    });
    cleanups.push(() => srv.close());

    const initBody = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'host-origin-test', version: '1.0.0' },
      },
    });

    // 1. Mismatched Host header -> 403 Forbidden (blocks DNS rebinding)
    const badHostResp = await sendRawHttpRequest({
      port: srv.port,
      method: 'POST',
      path: '/mcp',
      headers: {
        Host: `attacker.dns-rebind.invalid:${srv.port}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: initBody,
    });
    expect(badHostResp.statusCode).toBe(403);
    expect(badHostResp.headers['access-control-allow-origin']).toBeUndefined();

    // 2. Disallowed browser Origin & Origin: null (OPTIONS preflight + POST) -> 403 without CORS/PNA headers
    for (const evilOrigin of ['https://evil.attacker.example', 'http://localhost:3000', 'null']) {
      const preflight = await sendRawHttpRequest({
        port: srv.port,
        method: 'OPTIONS',
        path: '/mcp',
        headers: {
          Host: `127.0.0.1:${srv.port}`,
          Origin: evilOrigin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Private-Network': 'true',
        },
      });
      expect(preflight.statusCode).toBe(403);
      expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
      expect(preflight.headers['access-control-allow-private-network']).toBeUndefined();

      const post = await sendRawHttpRequest({
        port: srv.port,
        method: 'POST',
        path: '/mcp',
        headers: {
          Host: `127.0.0.1:${srv.port}`,
          Origin: evilOrigin,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: initBody,
      });
      expect(post.statusCode).toBe(403);
      expect(post.headers['access-control-allow-origin']).toBeUndefined();
    }

    // 3. Chrome extension Origin & explicit allowedOrigins succeed
    const extOrigin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
    const extPreflight = await sendRawHttpRequest({
      port: srv.port,
      method: 'OPTIONS',
      path: '/mcp',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: extOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Private-Network': 'true',
      },
    });
    expect(extPreflight.statusCode).toBe(204);
    expect(extPreflight.headers['access-control-allow-origin']).toBe(extOrigin);
    expect(extPreflight.headers['access-control-allow-private-network']).toBe('true');

    // 4. WebSocket /fge-mcp rejects mismatched Host or evil Origin with 403, allows chrome-extension:// and non-browser loopback
    const expectWsRejected403 = (headers: Record<string, string>) =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(srv.bridgeUrl, { headers });
        ws.once('unexpected-response', (_req, res) => {
          expect(res.statusCode).toBe(403);
          ws.close();
          resolve();
        });
        ws.once('open', () => {
          ws.close();
          reject(new Error('Expected WebSocket upgrade to be rejected with 403'));
        });
        ws.once('error', () => {
          // Handled via unexpected-response or socket close
        });
      });

    await expectWsRejected403({ Host: `rebind.evil.invalid:${srv.port}` });
    await expectWsRejected403({ Origin: 'https://evil.attacker.example' });
    await expectWsRejected403({ Origin: 'null' });

    const allowedWs = new WebSocket(srv.bridgeUrl, { headers: { Origin: extOrigin } });
    await new Promise<void>((resolve, reject) => {
      allowedWs.once('open', () => resolve());
      allowedWs.once('error', reject);
    });
    allowedWs.close();
  });

  it('Finding #11: blocks expanded/hex IPv4-mapped IPv6 & CGNAT, pins DNS against TTL=0 rebinding, aborts oversized streams, and sandboxes HTTP filePath', async () => {
    // 1. Expanded IPv4-mapped IPv6 + hex mapped + CGNAT 100.64.0.0/10
    expect(isPrivateOrBlockedIp('0:0:0:0:0:ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrBlockedIp('0000:0000:0000:0000:0000:ffff:7f00:0001')).toBe(true);
    expect(isPrivateOrBlockedIp('::ffff:7f00:1')).toBe(true);
    expect(isPrivateOrBlockedIp('::ffff:a9fe:a9fe')).toBe(true);
    expect(isPrivateOrBlockedIp('100.64.0.1')).toBe(true);
    expect(isPrivateOrBlockedIp('100.100.100.100')).toBe(true);
    expect(isPrivateOrBlockedIp('100.127.255.254')).toBe(true);
    expect(isPrivateOrBlockedIp('0:0:0:0:0:ffff:100.64.0.1')).toBe(true);
    expect(isPrivateOrBlockedIp('::ffff:6440:1')).toBe(true);
    expect(isPrivateOrBlockedIp('100.63.255.255')).toBe(false);
    expect(isPrivateOrBlockedIp('100.128.0.1')).toBe(false);
    expect(isPrivateOrBlockedIp('93.184.216.34')).toBe(false);

    await expect(
      prepareMediaPayloadForStudio({ url: 'http://[0:0:0:0:0:ffff:127.0.0.1]/secret.png' }),
    ).rejects.toMatchObject({ errorCode: 'BLOCKED_PRIVATE_MEDIA_URL' });
    await expect(
      prepareMediaPayloadForStudio({ url: 'http://[::ffff:6440:1]/tailscale.png' }),
    ).rejects.toMatchObject({ errorCode: 'BLOCKED_PRIVATE_MEDIA_URL' });

    // 2. TTL=0 DNS-rebinding protection + streaming byte-cap abort
    let streamBytesWritten = 0;
    const mediaHttp = createHttpServer((req, res) => {
      if (req.url === '/ok.png') {
        const png = Buffer.from(ONE_PIXEL_PNG_B64, 'base64');
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': String(png.length),
          Connection: 'close',
        });
        res.end(png);
        return;
      }
      // Stream 24 MiB without Content-Length to prove mid-stream byte-cap abort at 20 MiB
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Transfer-Encoding': 'chunked',
        Connection: 'close',
      });
      const chunk = Buffer.alloc(512 * 1024, 0x41);
      chunk[0] = 0x89;
      chunk[1] = 0x50;
      chunk[2] = 0x4e;
      chunk[3] = 0x47;
      let sent = 0;
      const maxToSend = 64 * 1024 * 1024;
      const pump = () => {
        if (sent >= maxToSend || res.destroyed || req.destroyed) {
          if (!res.destroyed && sent >= maxToSend) res.end();
          return;
        }
        const ok = res.write(chunk);
        sent += chunk.length;
        streamBytesWritten = sent;
        if (!ok) {
          res.once('drain', pump);
        } else {
          setImmediate(pump);
        }
      };
      req.once('close', () => res.destroy());
      res.once('close', () => res.destroy());
      pump();
    });
    await new Promise<void>((resolve) => mediaHttp.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          mediaHttp.closeAllConnections?.();
          mediaHttp.close(() => resolve());
        }),
    );
    const mediaPort = (mediaHttp.address() as { port: number }).port;

    let dnsCalls = 0;
    const rebindingDns = vi.fn(async () => {
      dnsCalls += 1;
      // 1st lookup returns public IP; a 2nd unpinned lookup would return 127.0.0.1!
      return dnsCalls === 1
        ? [{ address: '93.184.216.34', family: 4 }]
        : [{ address: '127.0.0.1', family: 4 }];
    });

    const observedPinnedIps: string[] = [];
    const onPinnedLookupForTest = (pinnedAddress: string) => {
      observedPinnedIps.push(pinnedAddress);
      return '127.0.0.1';
    };

    const okMedia = await prepareMediaPayloadForStudio(
      { url: `http://rebind.media.example:${mediaPort}/ok.png` },
      { dnsLookupFn: rebindingDns, onPinnedLookupForTest },
    );
    expect(okMedia.mimeType).toBe('image/png');
    expect(rebindingDns).toHaveBeenCalledTimes(1);
    expect(observedPinnedIps).toEqual(['93.184.216.34']);

    await expect(
      prepareMediaPayloadForStudio(
        { url: `http://cdn.media.example:${mediaPort}/oversized.png` },
        {
          dnsLookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
          onPinnedLookupForTest,
        },
      ),
    ).rejects.toMatchObject({ errorCode: 'MEDIA_SIZE_LIMIT_EXCEEDED' });
    expect(streamBytesWritten).toBeLessThan(24 * 1024 * 1024);
    expect(MAX_MCP_IMAGE_BYTES).toBe(20 * 1024 * 1024);

    // 3. HTTP transport filePath restriction unless inside MCP_ALLOWED_MEDIA_DIR
    const sandboxRoot = mkdtempSync(join(tmpdir(), 'fg-allowed-media-'));
    const outsideRoot = mkdtempSync(join(tmpdir(), 'fg-outside-media-'));
    cleanups.push(async () => {
      rmSync(sandboxRoot, { recursive: true, force: true });
      rmSync(outsideRoot, { recursive: true, force: true });
    });
    const allowedFile = join(sandboxRoot, 'allowed.png');
    const outsideFile = join(outsideRoot, 'secret.png');
    writeFileSync(allowedFile, Buffer.from(ONE_PIXEL_PNG_B64, 'base64'));
    writeFileSync(outsideFile, Buffer.from(ONE_PIXEL_PNG_B64, 'base64'));

    // HTTP server WITHOUT allowedMediaDir rejects filePath
    const noDirSrv = await startTestHttpMcpServer({ authEnabled: false });
    cleanups.push(() => noDirSrv.close());
    const initNoDir = await fetch(noDirSrv.mcpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'c1', version: '1.0' } },
      }),
    });
    const noDirSid = initNoDir.headers.get('mcp-session-id')!;
    const blockedUploadResp = await fetch(noDirSrv.mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Session-Id': noDirSid,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'upload_media_to_canvas', arguments: { filePath: allowedFile } },
      }),
    });
    const blockedJson = (await blockedUploadResp.json()) as {
      result?: { isError?: boolean; content?: Array<{ text?: string }> };
    };
    expect(blockedJson.result?.isError).toBe(true);
    expect(blockedJson.result?.content?.[0]?.text).toContain('FILEPATH_DISABLED_ON_HTTP');

    // HTTP server WITH allowedMediaDir permits inside file and rejects outside file
    const dirSrv = await startTestHttpMcpServer({ authEnabled: false, allowedMediaDir: sandboxRoot });
    cleanups.push(() => dirSrv.close());
    const studio = connectSimulatedStudioSocket(dirSrv.bridgeUrl, {
      controlMode: 'mcp',
      onTool: (toolName, args) => ({ success: true, toolName, fileName: args.fileName }),
    });
    cleanups.push(() => studio.close());
    await studio.waitUntilWelcome();

    const initDir = await fetch(dirSrv.mcpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'c2', version: '1.0' } },
      }),
    });
    const dirSid = initDir.headers.get('mcp-session-id')!;

    const outsideResp = await fetch(dirSrv.mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Session-Id': dirSid,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'upload_media_to_canvas', arguments: { filePath: outsideFile } },
      }),
    });
    const outsideJson = (await outsideResp.json()) as {
      result?: { isError?: boolean; content?: Array<{ text?: string }> };
    };
    expect(outsideJson.result?.isError).toBe(true);
    expect(outsideJson.result?.content?.[0]?.text).toContain('FILEPATH_OUTSIDE_ALLOWED_DIR');

    const insideResp = await fetch(dirSrv.mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Session-Id': dirSid,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'upload_media_to_canvas', arguments: { filePath: allowedFile } },
      }),
    });
    const insideJson = (await insideResp.json()) as {
      result?: { isError?: boolean; content?: Array<{ text?: string }> };
    };
    expect(insideJson.result?.isError).not.toBe(true);
    expect(JSON.parse(insideJson.result?.content?.[0]?.text ?? '{}')).toMatchObject({
      success: true,
      fileName: 'allowed.png',
    });
  });

  it('Finding #15: evicts oldest HTTP session at MAX_HTTP_SESSIONS and reaps idle sessions via periodic sweep', async () => {
    const srv = await startTestHttpMcpServer({
      authEnabled: false,
      maxHttpSessions: 2,
      sessionIdleTtlMs: 900,
      sessionSweepIntervalMs: 60,
    });
    cleanups.push(() => srv.close());

    const createSession = async (name: string): Promise<string> => {
      const resp = await fetch(srv.mcpUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name, version: '1.0' } },
        }),
      });
      expect(resp.status).toBe(200);
      return resp.headers.get('mcp-session-id')!;
    };

    const pingSession = (sid: string) =>
      fetch(srv.mcpUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Mcp-Session-Id': sid,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      });

    const s1 = await createSession('s1');
    await new Promise((r) => setTimeout(r, 15));
    const s2 = await createSession('s2');
    expect(srv.getActiveSessionCount()).toBe(2);

    // Touch s1 so s2 becomes the oldest lastSeenAt
    await new Promise((r) => setTimeout(r, 15));
    expect((await pingSession(s1)).status).toBe(200);

    // Creating s3 must evict s2 (oldest) while keeping s1
    const s3 = await createSession('s3');
    expect(srv.getActiveSessionCount()).toBe(2);
    expect((await pingSession(s2)).status).toBe(404);
    expect((await pingSession(s1)).status).toBe(200);
    expect((await pingSession(s3)).status).toBe(200);

    // Wait past sessionIdleTtlMs so background sweep closes & deletes both idle sessions
    await new Promise((r) => setTimeout(r, 1150));
    expect(srv.getActiveSessionCount()).toBe(0);
    expect((await pingSession(s1)).status).toBe(404);
    expect((await pingSession(s3)).status).toBe(404);
  });

  it('Finding #13: gatewayImageClient validates safe endpoints, redacts upstream errors, and enforces HTTPS + image/* + byte cap on returned URLs', async () => {
    // 1. Unsafe baseUrl rejected before network call
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await expect(
      generateGatewayImage({
        baseUrl: 'http://169.254.169.254/v1',
        model: 'openai/gpt-image-1',
        prompt: 'test',
      }),
    ).rejects.toThrow('AI_GATEWAY_ENDPOINT_INVALID');
    await expect(
      generateGatewayImage({
        baseUrl: 'https://user:secret@gateway.example/v1',
        model: 'openai/gpt-image-1',
        prompt: 'test',
      }),
    ).rejects.toThrow('AI_GATEWAY_ENDPOINT_INVALID');
    expect(fetchSpy).not.toHaveBeenCalled();

    // 2. Upstream error redacts Bearer tokens & API keys
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response('Upstream failed for Bearer top_secret_bearer_token_999 and sk-live-abcdef1234567890', {
          status: 502,
        }),
      ),
    );
    await expect(
      generateGatewayImage({
        baseUrl: 'https://gateway.example/v1',
        apiKey: 'top_secret_bearer_token_999',
        model: 'openai/gpt-image-1',
        prompt: 'A lighthouse',
      }),
    ).rejects.toSatisfy((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      return (
        msg.includes('GATEWAY_IMAGE_HTTP_502')
        && !msg.includes('top_secret_bearer_token_999')
        && !msg.includes('sk-live-abcdef1234567890')
        && msg.includes('[REDACTED')
      );
    });

    // 3. Unsafe first.url (http://) rejected
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ url: 'http://internal.corp/img.png' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    await expect(
      generateGatewayImage({
        baseUrl: 'https://gateway.example/v1',
        model: 'openai/gpt-image-1',
        prompt: 'A lighthouse',
      }),
    ).rejects.toThrow('GATEWAY_IMAGE_URL_UNSAFE');

    // 4. Non-image Content-Type on first.url rejected, and redirect:'error' + credentials:'omit' enforced
    const urlFetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ url: 'https://cdn.example/not-an-image' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('<html>not an image</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      );
    vi.stubGlobal('fetch', urlFetchSpy);
    await expect(
      generateGatewayImage({
        baseUrl: 'https://gateway.example/v1',
        model: 'openai/gpt-image-1',
        prompt: 'A lighthouse',
      }),
    ).rejects.toThrow('GATEWAY_IMAGE_INVALID_CONTENT_TYPE');
    expect(urlFetchSpy).toHaveBeenNthCalledWith(
      2,
      'https://cdn.example/not-an-image',
      expect.objectContaining({ method: 'GET', redirect: 'error', credentials: 'omit' }),
    );

    // 5. Streaming byte cap (> 25 MiB) aborts immediately
    let chunksPulled = 0;
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        if (chunksPulled > 30) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(1024 * 1024)); // 1 MiB per pull
      },
    });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ data: [{ url: 'https://cdn.example/huge.png' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(hugeStream, {
            status: 200,
            headers: { 'content-type': 'image/png' },
          }),
        ),
    );
    await expect(
      generateGatewayImage({
        baseUrl: 'https://gateway.example/v1',
        model: 'openai/gpt-image-1',
        prompt: 'A lighthouse',
      }),
    ).rejects.toThrow('GATEWAY_IMAGE_SIZE_LIMIT_EXCEEDED');
    expect(MAX_GATEWAY_IMAGE_BYTES).toBe(25 * 1024 * 1024);
    expect(chunksPulled).toBeLessThanOrEqual(27);
  });

  it.each([undefined, 'google_flow'] as const)('builds pending Flow reference anchors for source %s', async (source) => {
    localStorage.setItem('flowgraph.settings.v1', JSON.stringify({
      aiRefImageSource: source, defaultImageModel: 'IMAGE_MODEL_NANO_BANANA_2', defaultAspectRatio: '9:16',
    }));
    let nodes = [node('10', 't2i', 900, 200)];
    let edges: FlowEdge[] = [];
    const onBeforeGraphMutation = vi.fn();
    const onRequestApproval = vi.fn().mockResolvedValue(false);
    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => nodes, setNodes: u => { nodes = u(nodes); },
      getEdges: () => edges, setEdges: u => { edges = u(edges); },
      getActiveProject: () => ({ projectId: 'ref-test' }),
      getEffectiveServiceTier: () => 'SERVICE_TIER_ADVANCED',
      onBeforeGraphMutation, onRequestApproval,
    });
    const result = await runner.executeTool('generate_reference_image', { prompt: 'A cat', targetNodeId: '10' });
    expect(result).toMatchObject({ success: true, provider: 'google_flow', kind: 't2i', requiresRender: true });
    expect(nodes.find(n => n.id === result.promptNodeId)?.data.config.prompt).toBe('A cat');
    expect(nodes.find(n => n.id === result.nodeId)?.data.config).toMatchObject({
      model: '🍌 Nano Banana 2', aspectRatio: '9:16', serviceTier: 'SERVICE_TIER_ADVANCED',
    });
    expect(edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: result.promptNodeId, target: result.nodeId, sourceHandle: 'prompt', targetHandle: 'prompt' }),
      expect.objectContaining({ source: result.nodeId, target: '10', sourceHandle: 'image', targetHandle: 'references' }),
    ]));
    expect(onBeforeGraphMutation).toHaveBeenCalledWith('generate_reference_image');
    expect(onRequestApproval).not.toHaveBeenCalled();
  });

  it('imports a mocked ai_gateway reference image without requesting Flow render', async () => {
    localStorage.setItem('flowgraph.settings.v1', JSON.stringify({
      aiRefImageSource: 'ai_gateway', aiGatewayUrl: 'https://gateway.example/v1',
      aiImageModel: 'openai/gpt-image-1', autoImportRefImages: true,
    }));
    const dataUrl = `data:image/png;base64,${ONE_PIXEL_PNG_B64}`;
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: ONE_PIXEL_PNG_B64 }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }));
    vi.stubGlobal('chrome', undefined);
    vi.stubGlobal('fetch', fetchMock);
    const store = vi.spyOn(mediaStorage, 'setMediaBlob').mockResolvedValue();
    let nodes: FlowNode[] = [];
    let edges: FlowEdge[] = [];
    const onRequestApproval = vi.fn();
    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => nodes, setNodes: u => { nodes = u(nodes); },
      getEdges: () => edges, setEdges: u => { edges = u(edges); },
      getActiveProject: () => ({ projectId: 'ref-test' }), onRequestApproval,
    });
    const result = await runner.executeTool('generate_reference_image', { prompt: 'A cat' });
    expect(result).toMatchObject({ success: true, importedToCanvas: true, kind: 'uploadImage' });
    expect(fetchMock).toHaveBeenCalledWith('https://gateway.example/v1/images/generations', expect.objectContaining({ method: 'POST' }));
    expect(store).toHaveBeenCalledWith(result.mediaId, dataUrl);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].data.result).toMatchObject({ mediaId: result.mediaId, previewUrl: dataUrl });
    expect(onRequestApproval).not.toHaveBeenCalled();
  });

  it('rejects invalid Flow reference target ports without mutating the canvas', async () => {
    localStorage.setItem('flowgraph.settings.v1', JSON.stringify({ aiRefImageSource: 'google_flow', defaultImageModel: '' }));
    const nodes = [node('10', 't2i', 900, 200)];
    const setNodes = vi.fn(), setEdges = vi.fn(), onBeforeGraphMutation = vi.fn();
    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => nodes, setNodes, getEdges: () => [], setEdges,
      getActiveProject: () => ({ projectId: 'ref-test' }), onBeforeGraphMutation, onRequestApproval: vi.fn(),
    });
    const result = await runner.executeTool('generate_reference_image', { prompt: 'A cat', targetNodeId: '10', targetHandle: 'missing' });
    expect(result).toMatchObject({ success: false, error: expect.any(String), message: expect.any(String) });
    expect(setNodes).not.toHaveBeenCalled();
    expect(setEdges).not.toHaveBeenCalled();
    expect(onBeforeGraphMutation).not.toHaveBeenCalled();
  });

  it('keeps the configured gateway path and reports missing gateway model without adding nodes', async () => {
    localStorage.setItem('flowgraph.settings.v1', JSON.stringify({ aiRefImageSource: 'ai_gateway', aiImageModel: '' }));
    const setNodes = vi.fn();
    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => [], setNodes, getEdges: () => [], setEdges: vi.fn(),
      getActiveProject: () => ({ projectId: 'ref-test' }), onRequestApproval: vi.fn(),
    });
    expect(await runner.executeTool('generate_reference_image', { prompt: 'A cat' }))
      .toMatchObject({ success: false, error: 'GATEWAY_IMAGE_NOT_CONFIGURED' });
    expect(setNodes).not.toHaveBeenCalled();
  });

  it('Finding #16 & #17: resets long-lived MCP state, enforces runnable kinds & active project, and invalidates downstream runtime state on graph/image mutations', async () => {
    let nodes: FlowNode[] = [];
    let edges: FlowEdge[] = [];
    let activeProject: { projectId: string } | null = { projectId: 'proj-ponytail' };

    const ctx: ToolExecutionContext = {
      getNodes: () => nodes,
      setNodes: (u) => {
        nodes = u(nodes);
      },
      getEdges: () => edges,
      setEdges: (u) => {
        edges = u(edges);
      },
      getActiveProject: () => activeProject,
      onRequestApproval: vi.fn().mockResolvedValue(true),
    };
    const runner = new FlowGraphAgentToolRunner(ctx);

    // 1. toolAddNode rejects non-runnable kinds (delay, condition, likenessCheck)
    for (const nonRunnable of ['delay', 'condition', 'likenessCheck']) {
      const res = await runner.executeTool('add_node', { kind: nonRunnable });
      expect(res).toMatchObject({ success: false, error: 'UNSUPPORTED_NODE_KIND' });
    }
    expect(nodes).toHaveLength(0);

    // 2. toolValidateGraph enforces activeProject (no fake preview-project) and supportedKinds
    nodes = [
      node('1', 'prompt', 0, 0, { config: { prompt: 'A cat on a roof' } }),
      node('2', 'delay', 200, 0),
    ];
    const unsupportedReport = await runner.executeTool('validate_graph', {});
    expect(unsupportedReport.valid).toBe(false);
    expect(unsupportedReport.errors.some((e: { code: string }) => e.code === 'UNSUPPORTED_NODE')).toBe(true);

    nodes = [node('1', 'prompt', 0, 0, { config: { prompt: 'A cat on a roof' } })];
    activeProject = null;
    const noProjectReport = await runner.executeTool('validate_graph', {});
    expect(noProjectReport.valid).toBe(false);
    expect(noProjectReport.errors.some((e: { code: string }) => e.code === 'PROJECT_REQUIRED')).toBe(true);
    activeProject = { projectId: 'proj-ponytail' };

    // 3. prepareForMcpCall resets appliedPlan, directorSkills/directorSkillChars budget, and qcRequested
    // First verify failed plan_video_workflow keeps direct edits blocked while permitting pre-plan media staging recovery
    runner.prepareForMcpCall('plan_video_workflow');
    const failedPlan = await runner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'short',
        durationSeconds: 8,
        aspectRatio: '16:9',
        entities: [
          { id: 'e1', description: 'Hero 1', consistency: 'strict', anchorMode: 'single_hero' },
          { id: 'e2', description: 'Hero 2', consistency: 'strict', anchorMode: 'single_hero' },
          { id: 'e3', description: 'Prop 3', consistency: 'strict', anchorMode: 'single_hero' },
          { id: 'e4', description: 'Bg 4', consistency: 'strict', anchorMode: 'single_hero' },
        ],
        shots: [{ id: 's1', action: 'Four anchors on one shot', durationSeconds: 8, entityIds: ['e1', 'e2', 'e3', 'e4'], boundary: 'initial', strategy: 'reference' }],
      },
    });
    expect(failedPlan).toMatchObject({ success: false, error: 'REFERENCE_LIMIT_UNVERIFIED' });
    expect(await runner.executeTool('add_node', { kind: 'prompt' })).toMatchObject({ success: false, error: 'ATOMIC_PLAN_EDIT_BLOCKED' });
    expect(await runner.executeTool('connect_nodes', {})).toMatchObject({ success: false, error: 'ATOMIC_PLAN_EDIT_BLOCKED' });
    const stagedAfterFailedPlan = await runner.executeTool('upload_media_to_canvas', {
      dataUrl: `data:image/png;base64,${ONE_PIXEL_PNG_B64}`,
      fileName: 'recovery-ref.png',
    });
    expect(stagedAfterFailedPlan).toMatchObject({ success: true });
    nodes = [];

    runner.prepareForMcpCall('plan_video_workflow');
    const planRes = await runner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'short',
        durationSeconds: 8,
        aspectRatio: '16:9',
        entities: [],
        shots: [{ id: 's1', action: 'Waves crashing on rocks at sunrise', durationSeconds: 8, entityIds: [], boundary: 'initial', strategy: 't2v' }],
      },
    });
    expect(planRes.success).toBe(true);

    // While planAttempted is true in the SAME turn, import_chat_image / generate_reference_image / upload_media_to_canvas are blocked by ATOMIC_PLAN_EDIT_BLOCKED
    for (const mediaTool of ['import_chat_image', 'generate_reference_image', 'upload_media_to_canvas']) {
      const blocked = await runner.executeTool(mediaTool, {});
      expect(blocked).toMatchObject({ success: false, error: 'ATOMIC_PLAN_EDIT_BLOCKED' });
    }

    runner.prepareForMcpCall('build_planned_video');
    const builtPlan = await runner.executeTool('build_planned_video', { planId: planRes.planId, mode: 'replace' });
    expect(builtPlan.success).toBe(true);

    // Subsequent MCP build_workflow must NOT be locked out by sticky appliedPlan!
    runner.prepareForMcpCall('build_workflow');
    const manualBuild = await runner.executeTool('build_workflow', {
      mode: 'replace',
      nodes: [
        { alias: 'p1', kind: 'prompt', config: { prompt: 'Sunrise over mountains' } },
        { alias: 'v1', kind: 't2v', config: { model: 'Omni 1.2 Flash', duration: '8 seconds', aspectRatio: '16:9' } },
      ],
      edges: [{ source: 'p1', sourceHandle: 'prompt', target: 'v1', targetHandle: 'prompt' }],
    });
    expect(manualBuild.success).toBe(true);

    // Repeated MCP load_director_skills calls reload cleanly without depleting budget
    runner.prepareForMcpCall('load_director_skills');
    const skills1 = await runner.executeTool('load_director_skills', { skillIds: ['cinematography'] });
    expect(skills1.loaded).toEqual(['cinematography']);
    runner.prepareForMcpCall('load_director_skills');
    const skills2 = await runner.executeTool('load_director_skills', { skillIds: ['cinematography'] });
    expect(skills2.loaded).toEqual(['cinematography']);

    (runner as unknown as { qcState: { qcRequested: number } }).qcState.qcRequested = 24;
    runner.prepareForMcpCall('run_autonomous_qc');
    expect((runner as unknown as { qcState: { qcRequested: number } }).qcState.qcRequested).toBe(0);

    // 4. Downstream runtime invalidation on stageImageDataUrlToCanvas, connect_nodes, disconnect_edge, remove_node
    const markRendered = (n: FlowNode, mediaId: string, type: 'image' | 'video'): FlowNode => ({
      ...n,
      data: {
        ...n.data,
        status: 'success',
        result: { type, mediaId, projectId: 'proj-ponytail', previewUrl: `data:${type}/png;base64,AA==` },
        runReceipt: { runId: 'run-1', nodeId: n.id, mediaId, completedAt: 1000 } as unknown as FlowNode['data']['runReceipt'],
      },
    });

    nodes = [
      markRendered(node('u1', 'uploadImage', 0, 0), 'img-old', 'image'),
      node('p1', 'prompt', 0, 120, { config: { prompt: 'Hero walking forward' } }),
      markRendered(node('v1', 'i2v', 250, 0), 'vid-1', 'video'),
      markRendered(node('c1', 'videoConcat', 500, 0), 'stitch-1', 'video'),
      markRendered(node('d1', 'download', 750, 0), 'dl-1', 'video'),
    ];
    edges = [
      { id: 'e_u1_v1', source: 'u1', sourceHandle: 'image', target: 'v1', targetHandle: 'image' },
      { id: 'e_p1_v1', source: 'p1', sourceHandle: 'prompt', target: 'v1', targetHandle: 'prompt' },
      { id: 'e_v1_c1', source: 'v1', sourceHandle: 'video', target: 'c1', targetHandle: 'videos' },
      { id: 'e_c1_d1', source: 'c1', sourceHandle: 'video', target: 'd1', targetHandle: 'media' },
    ];

    // 4a. upload_media_to_canvas updating existing uploadImage ('u1') keeps u1's new image result, clears u1's stale runReceipt, and resets v1 -> c1 -> d1
    const uploadRes = await runner.executeTool('upload_media_to_canvas', {
      dataUrl: `data:image/png;base64,${ONE_PIXEL_PNG_B64}`,
      targetNodeId: 'u1',
      fileName: 'new-hero.png',
    });
    expect(uploadRes.success).toBe(true);
    const u1AfterUpload = nodes.find((n) => n.id === 'u1')!;
    expect(u1AfterUpload.data.result?.mediaId).toMatch(/^local-mcp-/);
    expect(u1AfterUpload.data.runReceipt).toBeUndefined();
    for (const id of ['v1', 'c1', 'd1']) {
      const ds = nodes.find((n) => n.id === id)!;
      expect(ds.data.status).toBe('idle');
      expect(ds.data.result).toBeUndefined();
      expect(ds.data.runReceipt).toBeUndefined();
    }

    // 4b. disconnect_edge invalidates target + downstream while preserving upstream source
    nodes = nodes.map((n) =>
      n.id === 'u1'
        ? markRendered(n, 'img-live', 'image')
        : ['v1', 'c1', 'd1'].includes(n.id)
          ? markRendered(n, `media-${n.id}`, 'video')
          : n,
    );
    await runner.executeTool('disconnect_edge', { edgeId: 'e_u1_v1' });
    expect(nodes.find((n) => n.id === 'u1')!.data.status).toBe('success');
    for (const id of ['v1', 'c1', 'd1']) {
      expect(nodes.find((n) => n.id === id)!.data.status).toBe('idle');
      expect(nodes.find((n) => n.id === id)!.data.result).toBeUndefined();
    }

    // 4c. connect_nodes invalidates target + downstream while preserving upstream source
    nodes = nodes.map((n) => (['v1', 'c1', 'd1'].includes(n.id) ? markRendered(n, `media-${n.id}`, 'video') : n));
    await runner.executeTool('connect_nodes', {
      sourceNodeId: 'u1',
      sourceHandle: 'image',
      targetNodeId: 'v1',
      targetHandle: 'image',
    });
    expect(nodes.find((n) => n.id === 'u1')!.data.status).toBe('success');
    for (const id of ['v1', 'c1', 'd1']) {
      expect(nodes.find((n) => n.id === id)!.data.status).toBe('idle');
      expect(nodes.find((n) => n.id === id)!.data.result).toBeUndefined();
    }

    // 4d. remove_node collects downstream BEFORE removing node & edges, resetting c1 -> d1 while preserving u1
    nodes = nodes.map((n) => (['v1', 'c1', 'd1'].includes(n.id) ? markRendered(n, `media-${n.id}`, 'video') : n));
    await runner.executeTool('remove_node', { nodeId: 'v1' });
    expect(nodes.some((n) => n.id === 'v1')).toBe(false);
    expect(nodes.find((n) => n.id === 'u1')!.data.status).toBe('success');
    for (const id of ['c1', 'd1']) {
      expect(nodes.find((n) => n.id === id)!.data.status).toBe('idle');
      expect(nodes.find((n) => n.id === id)!.data.result).toBeUndefined();
    }

    // 5. CompletionGate & FlowGraphAgent recognize import_chat_image / generate_reference_image / upload_media_to_canvas as graph mutations
    for (const mediaTool of ['import_chat_image', 'generate_reference_image', 'upload_media_to_canvas']) {
      const gate = new CompletionGate('Kiểm tra chất lượng toàn bộ scene và xuất bản master hoàn chỉnh');
      gate.observe('get_quality_action_plan', {
        success: true,
        totalShots: 1,
        currentReviews: 1,
        sampleGate: 'SAMPLED_ACCEPTABLE',
        shots: [{ briefIncomplete: false, evidence: 'CURRENT' }],
      });
      gate.observe('prepare_master', { success: true, downloadReady: true, masterId: 'm-1' });
      expect(gate.masterId).toBe('m-1');
      gate.observe(mediaTool, { success: true });
      expect(gate.quality).toBeUndefined();
      expect(gate.masterId).toBeUndefined();
    }

    // FlowGraphAgent requires validate_graph after upload_media_to_canvas image mutation
    const agent = new FlowGraphAgent(ctx, { maxTurns: 4 });
    vi.spyOn((agent as unknown as { client: { chat: (...a: unknown[]) => unknown } }).client, 'chat')
      .mockResolvedValueOnce({
        message: {
          role: 'assistant',
          tool_calls: [
            {
              id: 'up-1',
              type: 'function',
              function: {
                name: 'upload_media_to_canvas',
                arguments: JSON.stringify({ dataUrl: `data:image/png;base64,${ONE_PIXEL_PNG_B64}` }),
              },
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'Uploaded image without validating.' },
      });
    const unvalidatedRun = await agent.runPrompt('Đưa ảnh tham chiếu lên canvas');
    expect(unvalidatedRun.success).toBe(false);
    expect(unvalidatedRun.error).toContain('validate_graph');
  });
});
