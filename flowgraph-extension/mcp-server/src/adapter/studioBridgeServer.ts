import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import {
  isAllowedHostHeader,
  isAllowedOriginHeader,
  isAuthorizedBearerHeader,
  isAuthorizedBridgeToken,
} from '../auth.js';
import type { McpServerConfig } from '../config.js';
import { logger } from '../logger.js';
import { CoopAuditBus } from './coopAuditBus.js';
import {
  BridgeInvocationError,
  type BridgeControlMode,
  type BridgeLogRecord,
  type BridgeStatusSnapshot,
  type StudioBridgeBackend,
} from './studioBridgeTypes.js';

interface StudioHelloMessage {
  type: 'bridge:hello';
  protocolVersion?: number;
  projectId?: string;
  projectName?: string;
  toolCount?: number;
  authToken?: string;
  capabilities?: {
    controlMode?: BridgeControlMode;
  };
}

interface StudioStatusMessage {
  type: 'bridge:status';
  controlMode?: BridgeControlMode;
  projectId?: string;
  projectName?: string;
  nodeCount?: number;
  edgeCount?: number;
  runStatus?: string;
}

interface StudioResultMessage {
  type: 'bridge:result';
  requestId: string;
  ok: boolean;
  result?: unknown;
  errorCode?: string;
  message?: string;
  hint?: string;
}

interface StudioResourceResultMessage {
  type: 'bridge:resource_result';
  requestId: string;
  ok: boolean;
  mimeType?: string;
  text?: string;
  errorCode?: string;
  message?: string;
}

type StudioIncomingMessage =
  | StudioHelloMessage
  | { type: 'bridge:pong'; ts?: number }
  | StudioResultMessage
  | StudioResourceResultMessage
  | StudioStatusMessage;

interface PendingToolCall {
  kind: 'tool';
  toolName: string;
  startedAt: number;
  timer: ReturnType<typeof setTimeout>;
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

interface PendingResourceCall {
  kind: 'resource';
  uri: string;
  startedAt: number;
  timer: ReturnType<typeof setTimeout>;
  resolve: (value: { mimeType: string; text: string }) => void;
  reject: (reason: Error) => void;
}

type PendingCall = PendingToolCall | PendingResourceCall;

const MAX_RECENT_LOGS = 50;

function readJsonBody(req: IncomingMessage, maxBytes = 64 * 1024 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new BridgeInvocationError('PAYLOAD_TOO_LARGE', 'Bridge relay body exceeds 64 MB limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new BridgeInvocationError('INVALID_JSON', 'Request body is not valid JSON.'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

export class StudioBridgeServer implements StudioBridgeBackend {
  private readonly config: McpServerConfig;
  private readonly serverMode: 'standalone' | 'shared-http';
  private readonly wss: WebSocketServer;
  private ownedHttpServer: Server | null = null;
  private attachedHttpServer: Server | null = null;
  private activeSocket: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pending = new Map<string, PendingCall>();
  private recentLogs: BridgeLogRecord[] = [];
  private readonly auditBus: CoopAuditBus;
  private studioState: {
    connected: boolean;
    controlMode: BridgeControlMode | 'unknown';
    projectId: string | null;
    projectName?: string;
    nodeCount: number;
    edgeCount: number;
    runStatus: string;
    toolCount: number;
    connectedAt?: number;
    lastActivityAt?: number;
  };

  constructor(config: McpServerConfig, serverMode: 'standalone' | 'shared-http' = 'standalone') {
    this.config = config;
    this.serverMode = serverMode;
    this.wss = new WebSocketServer({ noServer: true });
    this.auditBus = new CoopAuditBus({
      persistFilePath:
        config.auditLogPath === 'memory'
          ? null
          : config.auditLogPath || undefined,
    });
    this.studioState = {
      connected: false,
      controlMode: 'unknown',
      projectId: null,
      nodeCount: 0,
      edgeCount: 0,
      runStatus: 'unknown',
      toolCount: 44,
    };
  }

  public getWebSocketUpgradeHandler() {
    return (req: IncomingMessage, socket: Duplex, head: Buffer): boolean => {
      const pathname = this.extractPathname(req);
      if (pathname !== this.config.bridgePath) {
        return false;
      }
      if (
        !isAllowedHostHeader(req.headers.host, this.config.httpHost)
        || !isAllowedOriginHeader(req.headers.origin, this.config.allowedOrigins)
      ) {
        try {
          socket.write(
            'HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\nContent-Length: 9\r\n\r\nForbidden',
          );
        } catch {
          // Ignore write failures on rejected upgrade socket
        }
        socket.destroy();
        return true;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.handleStudioWebSocket(ws);
      });
      return true;
    };
  }

  public async handleRelayHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const pathname = this.extractPathname(req);

    if (req.method === 'GET' && pathname === '/health') {
      const snap = await this.getStatus();
      sendJson(res, 200, {
        ok: true,
        service: 'flowgraph-studio-mcp',
        ...snap,
      });
      return true;
    }

    if (!pathname.startsWith('/internal/')) {
      return false;
    }

    if (!isAuthorizedBearerHeader(req.headers.authorization, this.config.authEnabled, this.config.authToken)) {
      sendJson(res, 401, {
        ok: false,
        errorCode: 'MCP_AUTH_FAILED',
        message: 'Unauthorized bridge relay request. Provide valid Authorization: Bearer <MCP_AUTH_TOKEN>.',
      });
      return true;
    }

    try {
      if (req.method === 'GET' && pathname === '/internal/status') {
        sendJson(res, 200, await this.getStatus());
        return true;
      }

      if (req.method === 'GET' && pathname === '/internal/logs') {
        sendJson(res, 200, { logs: await this.getRecentLogs() });
        return true;
      }

      if (req.method === 'POST' && pathname === '/internal/invoke') {
        const body = (await readJsonBody(req)) as {
          toolName?: unknown;
          args?: unknown;
          clientName?: unknown;
        };
        if (typeof body.toolName !== 'string' || !body.toolName.trim()) {
          sendJson(res, 400, {
            ok: false,
            errorCode: 'INVALID_PARAMS',
            message: 'Missing required string field: toolName',
          });
          return true;
        }
        const args =
          body.args && typeof body.args === 'object' && !Array.isArray(body.args)
            ? (body.args as Record<string, unknown>)
            : {};
        const clientName = typeof body.clientName === 'string' ? body.clientName : undefined;
        const result = await this.invokeTool(body.toolName.trim(), args, clientName);
        sendJson(res, 200, { ok: true, result });
        return true;
      }

      if (req.method === 'POST' && pathname === '/internal/resource') {
        const body = (await readJsonBody(req)) as {
          uri?: unknown;
          clientName?: unknown;
        };
        if (typeof body.uri !== 'string' || !body.uri.trim()) {
          sendJson(res, 400, {
            ok: false,
            errorCode: 'INVALID_PARAMS',
            message: 'Missing required string field: uri',
          });
          return true;
        }
        const clientName = typeof body.clientName === 'string' ? body.clientName : undefined;
        const resource = await this.readResource(body.uri.trim(), clientName);
        sendJson(res, 200, { ok: true, ...resource });
        return true;
      }

      sendJson(res, 404, { ok: false, errorCode: 'NOT_FOUND', message: `Unknown internal route: ${pathname}` });
      return true;
    } catch (error) {
      if (error instanceof BridgeInvocationError) {
        sendJson(res, 409, {
          ok: false,
          errorCode: error.errorCode,
          message: error.message,
          hint: error.hint,
        });
        return true;
      }
      const message = error instanceof Error ? error.message : 'Internal bridge error';
      sendJson(res, 500, { ok: false, errorCode: 'INTERNAL_ERROR', message });
      return true;
    }
  }

  public attachToHttpServer(httpServer: Server): void {
    this.attachedHttpServer = httpServer;
    const upgradeHandler = this.getWebSocketUpgradeHandler();
    httpServer.on('upgrade', (req, socket, head) => {
      if (!upgradeHandler(req, socket, head)) {
        socket.destroy();
      }
    });
  }

  public async listenStandalone(): Promise<void> {
    if (this.ownedHttpServer) return;
    const httpServer = createServer(async (req, res) => {
      if (
        !isAllowedHostHeader(req.headers.host, this.config.httpHost)
        || !isAllowedOriginHeader(req.headers.origin, this.config.allowedOrigins)
      ) {
        sendJson(res, 403, {
          ok: false,
          errorCode: 'FORBIDDEN_REQUEST',
          message: 'Host or Origin header rejected by MCP Studio Bridge policy.',
        });
        return;
      }
      const handled = await this.handleRelayHttpRequest(req, res);
      if (!handled) {
        sendJson(res, 404, {
          ok: false,
          errorCode: 'NOT_FOUND',
          message: 'Standalone FlowGraph MCP Studio Bridge only serves WebSocket upgrades and /health.',
        });
      }
    });
    this.attachToHttpServer(httpServer);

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
      httpServer.listen(this.config.httpPort, this.config.httpHost);
    });

    this.ownedHttpServer = httpServer;
    logger.info('FlowGraph Studio WebSocket bridge listening', {
      url: `ws://${this.config.httpHost}:${this.config.httpPort}${this.config.bridgePath}`,
      authEnabled: this.config.authEnabled,
    });
  }

  public async getStatus(): Promise<BridgeStatusSnapshot> {
    return {
      bridgeConnected: this.studioState.connected && this.activeSocket?.readyState === WebSocket.OPEN,
      serverMode: this.serverMode,
      bridgeUrl: `ws://${this.config.httpHost}:${this.config.httpPort}${this.config.bridgePath}`,
      authEnabled: this.config.authEnabled,
      controlMode: this.studioState.controlMode,
      projectId: this.studioState.projectId,
      projectName: this.studioState.projectName,
      nodeCount: this.studioState.nodeCount,
      edgeCount: this.studioState.edgeCount,
      runStatus: this.studioState.runStatus,
      toolCount: this.studioState.toolCount,
      connectedAt: this.studioState.connectedAt,
      lastActivityAt: this.studioState.lastActivityAt,
    };
  }

  public async getRecentLogs(): Promise<BridgeLogRecord[]> {
    return [...this.recentLogs];
  }

  public async invokeTool(
    toolName: string,
    args: Record<string, unknown>,
    clientName = 'mcp-client',
  ): Promise<unknown> {
    if (this.auditBus.isAuditTool(toolName)) {
      return this.auditBus.handleTool(toolName, args, clientName);
    }
    const socket = this.ensureConnectedStudioSocket();
    const requestId = randomUUID();
    const startedAt = Date.now();
    this.studioState.lastActivityAt = startedAt;

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        this.pushLog({
          id: `srv-${requestId}`,
          timestamp: Date.now(),
          kind: 'error',
          name: toolName,
          clientName,
          status: 'error',
          durationMs: Date.now() - startedAt,
          summary: `Tool "${toolName}" timed out after ${this.config.requestTimeoutMs}ms.`,
        });
        reject(
          new BridgeInvocationError(
            'STUDIO_TOOL_TIMEOUT',
            `Tool "${toolName}" did not complete within ${this.config.requestTimeoutMs}ms.`,
            'If waiting for user approval in FlowGraph Studio, approve or cancel the card in Studio and retry.',
          ),
        );
      }, this.config.requestTimeoutMs);

      this.pending.set(requestId, {
        kind: 'tool',
        toolName,
        startedAt,
        timer,
        resolve,
        reject,
      });

      try {
        socket.send(
          JSON.stringify({
            type: 'bridge:invoke_tool',
            requestId,
            toolName,
            args,
            clientName,
          }),
        );
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(
          new BridgeInvocationError(
            'STUDIO_SEND_FAILED',
            error instanceof Error ? error.message : 'Failed to send tool request to FlowGraph Studio.',
          ),
        );
      }
    });
  }

  public async readResource(
    uri: string,
    clientName = 'mcp-client',
  ): Promise<{ mimeType: string; text: string }> {
    if (uri === 'flowgraph://studio/status') {
      const status = await this.getStatus();
      return {
        mimeType: 'application/json',
        text: JSON.stringify(status, null, 2),
      };
    }

    if (uri === 'flowgraph://studio/mcp-logs') {
      return {
        mimeType: 'application/json',
        text: JSON.stringify({ logs: this.recentLogs }, null, 2),
      };
    }

    const socket = this.ensureConnectedStudioSocket();
    const requestId = randomUUID();
    const startedAt = Date.now();
    this.studioState.lastActivityAt = startedAt;

    return new Promise<{ mimeType: string; text: string }>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(
          new BridgeInvocationError(
            'STUDIO_RESOURCE_TIMEOUT',
            `Reading resource "${uri}" timed out after ${this.config.requestTimeoutMs}ms.`,
          ),
        );
      }, Math.min(this.config.requestTimeoutMs, 30000));

      this.pending.set(requestId, {
        kind: 'resource',
        uri,
        startedAt,
        timer,
        resolve,
        reject,
      });

      try {
        socket.send(
          JSON.stringify({
            type: 'bridge:read_resource',
            requestId,
            uri,
            clientName,
          }),
        );
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(
          new BridgeInvocationError(
            'STUDIO_SEND_FAILED',
            error instanceof Error ? error.message : 'Failed to request resource from FlowGraph Studio.',
          ),
        );
      }
    });
  }

  public async close(): Promise<void> {
    this.stopPing();
    this.auditBus.close();
    this.rejectAllPending(
      new BridgeInvocationError('BRIDGE_SHUTTING_DOWN', 'FlowGraph Studio MCP Bridge is shutting down.'),
    );
    if (this.activeSocket) {
      try {
        this.activeSocket.close(1000, 'Server shutting down');
      } catch {
        // Ignore close error on teardown
      }
      this.activeSocket = null;
    }
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
    if (this.ownedHttpServer) {
      const srv = this.ownedHttpServer;
      this.ownedHttpServer = null;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    this.attachedHttpServer = null;
  }

  private extractPathname(req: IncomingMessage): string {
    try {
      const parsed = new URL(req.url ?? '/', 'http://localhost');
      return parsed.pathname;
    } catch {
      return req.url ?? '/';
    }
  }

  private ensureConnectedStudioSocket(): WebSocket {
    if (!this.activeSocket || this.activeSocket.readyState !== WebSocket.OPEN || !this.studioState.connected) {
      throw new BridgeInvocationError(
        'STUDIO_NOT_CONNECTED',
        'FlowGraph Studio Chrome extension is not connected to the MCP Bridge.',
        'Open Google Flow + FlowGraph Studio in Chrome, open AI Director, switch the top [Chat AI | MCP] toggle to MCP, and ensure Settings -> MCP Bridge URL matches this server.',
      );
    }
    if (this.studioState.controlMode === 'chat') {
      throw new BridgeInvocationError(
        'MCP_MODE_DISABLED',
        'FlowGraph Studio is currently in Chat AI mode.',
        'Switch the [Chat AI | MCP] toggle in FlowGraph Studio AI Director to MCP mode, then retry.',
      );
    }
    return this.activeSocket;
  }

  private handleStudioWebSocket(ws: WebSocket): void {
    let authenticated = false;

    const helloTimeout = setTimeout(() => {
      if (!authenticated) {
        logger.warn('Closing unauthenticated Studio WebSocket (bridge:hello timeout)');
        try {
          ws.close(4001, 'bridge:hello timeout');
        } catch {
          // ignore
        }
      }
    }, 10000);

    ws.on('message', (data) => {
      let msg: StudioIncomingMessage;
      try {
        msg = JSON.parse(data.toString('utf8')) as StudioIncomingMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'bridge:hello') {
        clearTimeout(helloTimeout);
        if (!isAuthorizedBridgeToken(msg.authToken, this.config.authEnabled, this.config.authToken)) {
          logger.warn('Rejected Studio WebSocket connection: invalid MCP auth token');
          try {
            ws.send(
              JSON.stringify({
                type: 'bridge:auth_error',
                errorCode: 'MCP_AUTH_FAILED',
                message: 'Token xác thực MCP không khớp với MCP_AUTH_TOKEN trên MCP Server.',
              }),
            );
            ws.close(4001, 'MCP_AUTH_FAILED');
          } catch {
            // ignore
          }
          return;
        }

        authenticated = true;
        if (this.activeSocket && this.activeSocket !== ws) {
          try {
            this.activeSocket.close(1000, 'Replaced by new Studio connection');
          } catch {
            // ignore
          }
        }
        this.activeSocket = ws;
        this.studioState = {
          connected: true,
          controlMode: msg.capabilities?.controlMode ?? 'mcp',
          projectId: msg.projectId || 'default',
          projectName: msg.projectName,
          nodeCount: this.studioState.nodeCount,
          edgeCount: this.studioState.edgeCount,
          runStatus: 'idle',
          toolCount: typeof msg.toolCount === 'number' ? msg.toolCount : 44,
          connectedAt: Date.now(),
          lastActivityAt: Date.now(),
        };
        this.startPing(ws);

        this.pushLog({
          id: `conn-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'connection',
          name: 'studio_bridge',
          status: 'success',
          summary: `FlowGraph Studio connected (project: ${this.studioState.projectId}, mode: ${this.studioState.controlMode}).`,
        });

        logger.info('FlowGraph Studio WebSocket authenticated & connected', {
          projectId: this.studioState.projectId,
          controlMode: this.studioState.controlMode,
        });

        ws.send(
          JSON.stringify({
            type: 'bridge:welcome',
            ok: true,
            serverVersion: '1.0.0',
            authRequired: this.config.authEnabled,
          }),
        );
        return;
      }

      if (!authenticated || ws !== this.activeSocket) {
        return;
      }

      this.studioState.lastActivityAt = Date.now();

      if (msg.type === 'bridge:pong') {
        return;
      }

      if (msg.type === 'bridge:status') {
        this.studioState = {
          ...this.studioState,
          controlMode: msg.controlMode ?? this.studioState.controlMode,
          projectId: msg.projectId ?? this.studioState.projectId,
          projectName: msg.projectName ?? this.studioState.projectName,
          nodeCount: typeof msg.nodeCount === 'number' ? msg.nodeCount : this.studioState.nodeCount,
          edgeCount: typeof msg.edgeCount === 'number' ? msg.edgeCount : this.studioState.edgeCount,
          runStatus: typeof msg.runStatus === 'string' ? msg.runStatus : this.studioState.runStatus,
        };
        return;
      }

      if (msg.type === 'bridge:result') {
        const entry = this.pending.get(msg.requestId);
        if (!entry || entry.kind !== 'tool') return;
        clearTimeout(entry.timer);
        this.pending.delete(msg.requestId);
        const durationMs = Date.now() - entry.startedAt;

        if (msg.ok) {
          this.pushLog({
            id: `tool-${msg.requestId}`,
            timestamp: Date.now(),
            kind: 'tool_result',
            name: entry.toolName,
            status: 'success',
            durationMs,
            summary: `Completed "${entry.toolName}" in ${durationMs}ms.`,
          });
          entry.resolve(msg.result);
        } else {
          this.pushLog({
            id: `tool-${msg.requestId}`,
            timestamp: Date.now(),
            kind: 'error',
            name: entry.toolName,
            status: 'error',
            durationMs,
            summary: msg.message || `Tool "${entry.toolName}" failed.`,
          });
          entry.reject(
            new BridgeInvocationError(
              msg.errorCode || 'STUDIO_TOOL_EXECUTION_ERROR',
              msg.message || `Tool "${entry.toolName}" failed inside FlowGraph Studio.`,
              msg.hint,
            ),
          );
        }
        return;
      }

      if (msg.type === 'bridge:resource_result') {
        const entry = this.pending.get(msg.requestId);
        if (!entry || entry.kind !== 'resource') return;
        clearTimeout(entry.timer);
        this.pending.delete(msg.requestId);
        const durationMs = Date.now() - entry.startedAt;

        if (msg.ok) {
          this.pushLog({
            id: `res-${msg.requestId}`,
            timestamp: Date.now(),
            kind: 'resource_read',
            name: entry.uri,
            status: 'info',
            durationMs,
            summary: `Read resource "${entry.uri}" in ${durationMs}ms.`,
          });
          entry.resolve({
            mimeType: msg.mimeType || 'application/json',
            text: msg.text ?? '',
          });
        } else {
          entry.reject(
            new BridgeInvocationError(
              msg.errorCode || 'STUDIO_RESOURCE_ERROR',
              msg.message || `Failed reading resource "${entry.uri}".`,
            ),
          );
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(helloTimeout);
      if (this.activeSocket === ws) {
        this.activeSocket = null;
        this.stopPing();
        this.studioState.connected = false;
        this.studioState.controlMode = 'unknown';
        this.rejectAllPending(
          new BridgeInvocationError(
            'STUDIO_DISCONNECTED',
            'FlowGraph Studio disconnected while the request was in flight.',
            'Ensure FlowGraph Studio stays open in MCP mode and retry the tool call.',
          ),
        );
        this.pushLog({
          id: `disc-${Date.now()}`,
          timestamp: Date.now(),
          kind: 'connection',
          name: 'studio_bridge',
          status: 'info',
          summary: 'FlowGraph Studio WebSocket disconnected.',
        });
        logger.info('FlowGraph Studio WebSocket disconnected');
      }
    });

    ws.on('error', (err) => {
      logger.warn('Studio WebSocket error', { message: err.message });
    });
  }

  private startPing(ws: WebSocket): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      try {
        ws.send(JSON.stringify({ type: 'bridge:ping', ts: Date.now() }));
      } catch {
        // Ignore transient ping failures
      }
    }, 20000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private rejectAllPending(err: Error): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  private pushLog(entry: BridgeLogRecord): void {
    this.recentLogs.push(entry);
    if (this.recentLogs.length > MAX_RECENT_LOGS) {
      this.recentLogs = this.recentLogs.slice(-MAX_RECENT_LOGS);
    }
  }
}
