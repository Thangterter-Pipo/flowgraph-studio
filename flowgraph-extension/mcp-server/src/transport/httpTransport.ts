import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { isAuthorizedBearerHeader } from '../auth.js';
import { StudioBridgeServer } from '../adapter/studioBridgeServer.js';
import type { McpServerConfig } from '../config.js';
import { logger } from '../logger.js';
import { createFlowGraphMcpServer } from '../mcp/server.js';

interface HttpSessionEntry {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
}

export interface RunningHttpMcpHandle {
  server: Server;
  bridge: StudioBridgeServer;
  port: number;
  host: string;
  mcpPath: string;
  bridgePath: string;
  close: () => Promise<void>;
}

function readJsonRequestBody(req: IncomingMessage, maxBytes = 64 * 1024 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload exceeds 64 MB limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Malformed JSON request body.'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function writeJsonResponse(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders?: Record<string, string>,
): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(body));
}

function isInitializeMessage(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  if (Array.isArray(body)) {
    return body.some((item) => isInitializeMessage(item));
  }
  return (body as { method?: unknown }).method === 'initialize';
}

function applyCorsHeaders(
  req: IncomingMessage,
  res: ServerResponse,
  allowedOrigins: readonly string[],
): boolean {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (allowedOrigins.length > 0) {
    if (origin && !allowedOrigins.includes(origin)) {
      return false;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  } else {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    if (origin) res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, Authorization, Mcp-Session-Id, Last-Event-ID, Access-Control-Request-Private-Network',
  );
  if (req.headers['access-control-request-private-network'] === 'true') {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  return true;
}

export async function startHttpMcpServer(config: McpServerConfig): Promise<RunningHttpMcpHandle> {
  const bridge = new StudioBridgeServer(config, 'shared-http');
  const sessions = new Map<string, HttpSessionEntry>();

  const httpServer = createServer(async (req, res) => {
    const pathname = (() => {
      try {
        return new URL(req.url ?? '/', 'http://localhost').pathname;
      } catch {
        return req.url ?? '/';
      }
    })();

    if (!applyCorsHeaders(req, res, config.allowedOrigins)) {
      writeJsonResponse(res, 403, {
        error: 'Origin not allowed by MCP_ALLOWED_ORIGINS policy.',
      });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (await bridge.handleRelayHttpRequest(req, res)) {
      return;
    }

    if (pathname !== config.httpPath) {
      writeJsonResponse(res, 404, {
        error: 'NOT_FOUND',
        message: `Use ${config.httpPath} for Streamable HTTP MCP or ${config.bridgePath} for Studio WebSocket bridge.`,
      });
      return;
    }

    if (!isAuthorizedBearerHeader(req.headers.authorization, config.authEnabled, config.authToken)) {
      writeJsonResponse(
        res,
        401,
        {
          jsonrpc: '2.0',
          error: {
            code: -32001,
            message: 'Unauthorized: valid Authorization Bearer token required when MCP_AUTH_ENABLED=true.',
          },
          id: null,
        },
        { 'WWW-Authenticate': 'Bearer realm="flowgraph-studio-mcp"' },
      );
      return;
    }

    try {
      const sessionId =
        typeof req.headers['mcp-session-id'] === 'string'
          ? req.headers['mcp-session-id'].trim()
          : '';

      if (req.method === 'POST') {
        const body = await readJsonRequestBody(req);

        if (sessionId) {
          const existing = sessions.get(sessionId);
          if (!existing) {
            writeJsonResponse(res, 404, {
              jsonrpc: '2.0',
              error: { code: -32001, message: 'MCP session not found or expired.' },
              id: null,
            });
            return;
          }
          await existing.transport.handleRequest(req, res, body);
          return;
        }

        if (!isInitializeMessage(body)) {
          writeJsonResponse(res, 400, {
            jsonrpc: '2.0',
            error: {
              code: -32600,
              message: 'Bad Request: Missing Mcp-Session-Id header on non-initialize request.',
            },
            id: null,
          });
          return;
        }

        const sessionServer = createFlowGraphMcpServer(bridge);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          enableJsonResponse: true,
          onsessioninitialized: (sid) => {
            sessions.set(sid, { server: sessionServer, transport });
          },
          onsessionclosed: (sid) => {
            sessions.delete(sid);
          },
        });
        transport.onclose = () => {
          const sid = transport.sessionId;
          if (sid) sessions.delete(sid);
          void sessionServer.close().catch(() => undefined);
        };

        await sessionServer.connect(transport);
        await transport.handleRequest(req, res, body);
        return;
      }

      if (req.method === 'GET' || req.method === 'DELETE') {
        if (!sessionId) {
          writeJsonResponse(res, 400, {
            jsonrpc: '2.0',
            error: { code: -32600, message: 'Bad Request: Missing Mcp-Session-Id header.' },
            id: null,
          });
          return;
        }
        const existing = sessions.get(sessionId);
        if (!existing) {
          writeJsonResponse(res, 404, {
            jsonrpc: '2.0',
            error: { code: -32001, message: 'MCP session not found or expired.' },
            id: null,
          });
          return;
        }
        await existing.transport.handleRequest(req, res);
        if (req.method === 'DELETE') {
          sessions.delete(sessionId);
        }
        return;
      }

      writeJsonResponse(res, 405, {
        jsonrpc: '2.0',
        error: { code: -32601, message: `Method ${req.method} not allowed on MCP endpoint.` },
        id: null,
      });
    } catch (error) {
      logger.error('Error handling Streamable HTTP MCP request', {
        message: error instanceof Error ? error.message : String(error),
      });
      if (!res.headersSent) {
        writeJsonResponse(res, 400, {
          jsonrpc: '2.0',
          error: {
            code: -32700,
            message: error instanceof Error ? error.message : 'Invalid MCP HTTP request.',
          },
          id: null,
        });
      }
    }
  });

  bridge.attachToHttpServer(httpServer);

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      httpServer.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolve();
    };
    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(config.httpPort, config.httpHost);
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : config.httpPort;

  const close = async () => {
    for (const entry of sessions.values()) {
      await Promise.allSettled([entry.transport.close(), entry.server.close()]);
    }
    sessions.clear();
    await bridge.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  };

  return {
    server: httpServer,
    bridge,
    port: actualPort,
    host: config.httpHost,
    mcpPath: config.httpPath,
    bridgePath: config.bridgePath,
    close,
  };
}

export async function runHttpTransport(config: McpServerConfig): Promise<void> {
  const handle = await startHttpMcpServer(config);
  logger.info('FlowGraph Studio MCP Server listening on Streamable HTTP + WebSocket Bridge', {
    mcpUrl: `http://${handle.host}:${handle.port}${handle.mcpPath}`,
    bridgeUrl: `ws://${handle.host}:${handle.port}${handle.bridgePath}`,
    healthUrl: `http://${handle.host}:${handle.port}/health`,
    authEnabled: config.authEnabled,
  });

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info('Shutting down Streamable HTTP MCP server', { signal });
    await handle.close();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}
