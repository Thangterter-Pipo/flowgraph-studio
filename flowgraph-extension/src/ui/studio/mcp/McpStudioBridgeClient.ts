import {
  MCP_BRIDGE_PROTOCOL_VERSION,
  type BridgeResourceUri,
  type DirectorControlMode,
  type McpChatLogEntry,
  type McpConnectionState,
  type ServerToStudioMessage,
  type StudioToServerMessage,
  summarizeMcpPayload,
} from './mcpBridgeProtocol';

export interface McpStudioBridgeOptions {
  toolCount: number;
  getBridgeUrl: () => string;
  getAuthConfig: () => { enabled: boolean; token: string };
  getControlMode: () => DirectorControlMode;
  getProjectInfo: () => {
    projectId: string;
    projectName?: string;
    nodeCount: number;
    edgeCount: number;
    runStatus: string;
  };
  executeTool: (toolName: string, args: Record<string, unknown>, clientName?: string) => Promise<unknown>;
  readResource: (uri: BridgeResourceUri) => Promise<{ mimeType: string; text: string }>;
  onConnectionStateChange: (state: McpConnectionState, detail?: string) => void;
  onLog: (entry: McpChatLogEntry) => void;
  webSocketFactory?: (url: string) => WebSocket;
  executionTimeoutMs?: number;
}

const RECONNECT_DELAYS_MS = [1500, 3000, 5000, 8000] as const;
const DEFAULT_STUDIO_TOOL_TIMEOUT_MS = 110_000;

function nextId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isBridgeResourceUri(uri: string): uri is BridgeResourceUri {
  return (
    uri === 'flowgraph://studio/status'
    || uri === 'flowgraph://studio/graph'
    || uri === 'flowgraph://studio/nodes/catalog'
    || uri === 'flowgraph://studio/project/bible'
    || uri === 'flowgraph://studio/skills-and-templates'
    || uri === 'flowgraph://studio/mcp-logs'
  );
}

export class McpStudioBridgeClient {
  private readonly opts: McpStudioBridgeOptions;
  private ws: WebSocket | null = null;
  private active = false;
  private authBlocked = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private executionChain: Promise<void> = Promise.resolve();
  private state: McpConnectionState = 'disconnected';

  constructor(opts: McpStudioBridgeOptions) {
    this.opts = opts;
  }

  public getState(): McpConnectionState {
    return this.state;
  }

  public start(): void {
    this.active = true;
    this.authBlocked = false;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    this.connectNow();
  }

  public reconnect(): void {
    this.authBlocked = false;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    this.closeSocket('Reconnecting MCP bridge');
    if (this.opts.getControlMode() !== 'mcp') {
      this.active = false;
      this.setState('disconnected');
      return;
    }
    this.active = true;
    this.connectNow();
  }

  public stop(reason = 'MCP mode disabled'): void {
    this.active = false;
    this.authBlocked = false;
    this.clearReconnectTimer();
    this.closeSocket(reason);
    this.setState('disconnected');
  }

  public sendStatusSnapshot(): void {
    if (this.opts.getControlMode() !== 'mcp') return;
    if (!this.ws || this.ws.readyState !== 1) return;
    const info = this.opts.getProjectInfo();
    this.sendMessage({
      type: 'bridge:status',
      controlMode: 'mcp',
      projectId: info.projectId,
      projectName: info.projectName,
      nodeCount: info.nodeCount,
      edgeCount: info.edgeCount,
      runStatus: info.runStatus,
    });
  }

  private setState(next: McpConnectionState, detail?: string): void {
    this.state = next;
    this.opts.onConnectionStateChange(next, detail);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSocket(reason: string): void {
    const socket = this.ws;
    this.ws = null;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    try {
      if (socket.readyState === 0 || socket.readyState === 1) {
        socket.close(1000, reason);
      }
    } catch {
      // Ignore WebSocket close cleanup errors in tests/unloaded frames.
    }
  }

  private connectNow(): void {
    if (!this.active || this.opts.getControlMode() !== 'mcp' || this.authBlocked) return;
    this.closeSocket('Replacing previous socket');

    const url = this.opts.getBridgeUrl().trim();
    if (!url || !/^wss?:\/\//i.test(url)) {
      const msg = 'URL MCP Bridge không hợp lệ (cần bắt đầu bằng ws:// hoặc wss://).';
      this.setState('error', msg);
      this.emitLog({
        id: nextId('mcp-conn'),
        timestamp: Date.now(),
        kind: 'error',
        name: 'bridge_url',
        status: 'error',
        summary: msg,
      });
      return;
    }

    const auth = this.opts.getAuthConfig();
    if (auth.enabled && !auth.token.trim()) {
      const msg = 'Đã bật xác thực MCP Token nhưng chưa cấu hình MCP Auth Token trong Cài đặt.';
      this.authBlocked = true;
      this.setState('auth_failed', msg);
      this.emitLog({
        id: nextId('mcp-auth'),
        timestamp: Date.now(),
        kind: 'error',
        name: 'bridge_auth',
        status: 'error',
        summary: msg,
      });
      return;
    }

    this.setState('connecting');
    let socket: WebSocket;
    try {
      socket = this.opts.webSocketFactory ? this.opts.webSocketFactory(url) : new WebSocket(url);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Không thể khởi tạo kết nối WebSocket MCP.';
      this.setState('error', msg);
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || !this.active || this.opts.getControlMode() !== 'mcp') {
        this.closeSocket('Stale connection');
        return;
      }
      const info = this.opts.getProjectInfo();
      const currentAuth = this.opts.getAuthConfig();
      const trimmedToken = currentAuth.token.trim();
      this.sendMessage({
        type: 'bridge:hello',
        protocolVersion: MCP_BRIDGE_PROTOCOL_VERSION,
        projectId: info.projectId,
        projectName: info.projectName,
        toolCount: this.opts.toolCount,
        ...(trimmedToken.length > 0 ? { authToken: trimmedToken } : {}),
        capabilities: {
          controlMode: 'mcp',
        },
      });
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket) return;
      this.handleRawMessage(event.data);
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      if (this.state !== 'auth_failed') {
        this.setState('error', `Không kết nối được tới MCP Server (${url}).`);
      }
    };

    socket.onclose = (event) => {
      if (this.ws !== socket) return;
      this.ws = null;
      if (!this.active || this.opts.getControlMode() !== 'mcp') {
        this.setState('disconnected');
        return;
      }
      if (this.authBlocked || event.code === 4001) {
        this.authBlocked = true;
        this.setState('auth_failed', event.reason || 'Xác thực MCP Token thất bại.');
        return;
      }
      this.setState('error', `Mất kết nối MCP Bridge (mã ${event.code || 1006}). Đang thử kết nối lại…`);
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (!this.active || this.authBlocked || this.opts.getControlMode() !== 'mcp') return;
    this.clearReconnectTimer();
    const delay = RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectNow();
    }, delay);
  }

  private sendMessage(message: StudioToServerMessage): void {
    if (!this.ws || this.ws.readyState !== 1) return;
    try {
      this.ws.send(JSON.stringify(message));
    } catch {
      // Ignore transient send failure; onclose will handle recovery.
    }
  }

  private handleRawMessage(raw: unknown): void {
    if (typeof raw !== 'string') return;
    let parsed: ServerToStudioMessage;
    try {
      parsed = JSON.parse(raw) as ServerToStudioMessage;
    } catch {
      return;
    }
    if (!parsed || typeof parsed.type !== 'string') return;

    switch (parsed.type) {
      case 'bridge:welcome': {
        this.reconnectAttempt = 0;
        this.setState('connected');
        this.sendStatusSnapshot();
        this.emitLog({
          id: nextId('mcp-connected'),
          timestamp: Date.now(),
          kind: 'connection',
          name: 'studio_bridge',
          status: 'success',
          summary: `Đã kết nối MCP Bridge v${parsed.serverVersion}${parsed.authRequired ? ' (có xác thực Token)' : ''}. Chat AI đã tạm khóa.`,
        });
        break;
      }
      case 'bridge:auth_error': {
        this.authBlocked = true;
        this.clearReconnectTimer();
        this.setState('auth_failed', parsed.message);
        this.emitLog({
          id: nextId('mcp-auth-err'),
          timestamp: Date.now(),
          kind: 'error',
          name: 'bridge_auth',
          status: 'error',
          summary: parsed.message || 'MCP Auth Token không khớp với cấu hình MCP Server.',
        });
        break;
      }
      case 'bridge:ping': {
        this.sendMessage({ type: 'bridge:pong', ts: parsed.ts });
        break;
      }
      case 'bridge:invoke_tool': {
        this.executionChain = this.executionChain
          .then(() => this.handleInvokeTool(parsed))
          .catch(() => undefined);
        break;
      }
      case 'bridge:read_resource': {
        void this.handleReadResource(parsed);
        break;
      }
      default:
        break;
    }
  }

  private async handleInvokeTool(msg: Extract<ServerToStudioMessage, { type: 'bridge:invoke_tool' }>): Promise<void> {
    if (this.opts.getControlMode() !== 'mcp') {
      this.sendMessage({
        type: 'bridge:result',
        requestId: msg.requestId,
        ok: false,
        errorCode: 'MCP_MODE_DISABLED',
        message: 'FlowGraph Studio is currently in Chat AI mode.',
        hint: 'Switch the top toggle in AI Director from Chat AI to MCP mode in FlowGraph Studio, then retry.',
      });
      this.emitLog({
        id: `req-${msg.requestId}`,
        timestamp: Date.now(),
        kind: 'error',
        name: msg.toolName,
        requestId: msg.requestId,
        clientName: msg.clientName,
        status: 'error',
        summary: `Từ chối lệnh MCP "${msg.toolName}" vì Studio đang ở chế độ Chat AI.`,
      });
      return;
    }

    const startedAt = Date.now();
    const argsSummary = summarizeMcpPayload(msg.args, 200);
    const logId = `req-${msg.requestId}`;

    this.emitLog({
      id: logId,
      timestamp: startedAt,
      kind: 'tool_call',
      name: msg.toolName,
      requestId: msg.requestId,
      clientName: msg.clientName,
      status: 'running',
      summary: `MCP đang chạy: ${msg.toolName}`,
      toolArgsSummary: argsSummary || undefined,
    });

    const executionTimeoutMs = Math.max(1000, this.opts.executionTimeoutMs ?? DEFAULT_STUDIO_TOOL_TIMEOUT_MS);
    try {
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      const result = await Promise.race([
        this.opts.executeTool(msg.toolName, msg.args ?? {}, msg.clientName),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(
              new Error(
                `Studio tool "${msg.toolName}" timed out locally after ${executionTimeoutMs}ms.`,
              ),
            );
          }, executionTimeoutMs);
        }),
      ]).finally(() => {
        if (timeoutHandle !== null) {
          clearTimeout(timeoutHandle);
        }
      });
      const durationMs = Date.now() - startedAt;
      const resultRecord =
        result && typeof result === 'object' ? (result as Record<string, unknown>) : null;
      const explicitFailure = resultRecord?.success === false;
      const resultSummary = summarizeMcpPayload(result, 240);

      this.sendMessage({
        type: 'bridge:result',
        requestId: msg.requestId,
        ok: true,
        result,
      });

      this.emitLog({
        id: logId,
        timestamp: startedAt,
        kind: 'tool_result',
        name: msg.toolName,
        requestId: msg.requestId,
        clientName: msg.clientName,
        status: explicitFailure ? 'error' : 'success',
        durationMs,
        summary: explicitFailure
          ? `MCP báo lỗi ở "${msg.toolName}" (${durationMs}ms)`
          : `MCP hoàn tất: ${msg.toolName} (${durationMs}ms)`,
        details:
          typeof resultRecord?.message === 'string'
            ? summarizeMcpPayload(resultRecord.message, 220)
            : undefined,
        toolArgsSummary: argsSummary || undefined,
        toolResultSummary: resultSummary || undefined,
      });
      this.sendStatusSnapshot();
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const customCode =
        error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
          ? (error as { code: string }).code.trim()
          : '';
      const message = error instanceof Error ? error.message : 'Unknown error executing tool in FlowGraph Studio.';
      this.sendMessage({
        type: 'bridge:result',
        requestId: msg.requestId,
        ok: false,
        errorCode: customCode || 'STUDIO_TOOL_EXECUTION_ERROR',
        message,
        hint: 'Check tool arguments or inspect FlowGraph Studio state with get_current_graph / get_studio_connection_status and retry.',
      });
      this.emitLog({
        id: logId,
        timestamp: startedAt,
        kind: 'error',
        name: msg.toolName,
        requestId: msg.requestId,
        clientName: msg.clientName,
        status: 'error',
        durationMs,
        summary: `MCP lỗi thực thi "${msg.toolName}" (${durationMs}ms)`,
        details: summarizeMcpPayload(message, 220),
        toolArgsSummary: argsSummary || undefined,
      });
    }
  }

  private async handleReadResource(msg: Extract<ServerToStudioMessage, { type: 'bridge:read_resource' }>): Promise<void> {
    if (this.opts.getControlMode() !== 'mcp') {
      this.sendMessage({
        type: 'bridge:resource_result',
        requestId: msg.requestId,
        ok: false,
        errorCode: 'MCP_MODE_DISABLED',
        message: 'FlowGraph Studio is currently in Chat AI mode. Switch to MCP mode to read live Studio resources.',
      });
      return;
    }

    if (!isBridgeResourceUri(msg.uri)) {
      this.sendMessage({
        type: 'bridge:resource_result',
        requestId: msg.requestId,
        ok: false,
        errorCode: 'UNKNOWN_RESOURCE_URI',
        message: `Unsupported Studio resource URI: ${msg.uri}`,
      });
      return;
    }

    const startedAt = Date.now();
    try {
      const payload = await this.opts.readResource(msg.uri);
      const durationMs = Date.now() - startedAt;
      this.sendMessage({
        type: 'bridge:resource_result',
        requestId: msg.requestId,
        ok: true,
        mimeType: payload.mimeType,
        text: payload.text,
      });
      this.emitLog({
        id: `res-${msg.requestId}`,
        timestamp: startedAt,
        kind: 'resource_read',
        name: msg.uri,
        requestId: msg.requestId,
        clientName: msg.clientName,
        status: 'info',
        durationMs,
        summary: `MCP đọc resource: ${msg.uri} (${durationMs}ms)`,
      });
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const message = error instanceof Error ? error.message : 'Failed to read resource from Studio.';
      this.sendMessage({
        type: 'bridge:resource_result',
        requestId: msg.requestId,
        ok: false,
        errorCode: 'STUDIO_RESOURCE_ERROR',
        message,
      });
      this.emitLog({
        id: `res-${msg.requestId}`,
        timestamp: startedAt,
        kind: 'error',
        name: msg.uri,
        requestId: msg.requestId,
        clientName: msg.clientName,
        status: 'error',
        durationMs,
        summary: `Lỗi đọc resource "${msg.uri}" (${durationMs}ms)`,
        details: summarizeMcpPayload(message, 200),
      });
    }
  }

  private emitLog(entry: McpChatLogEntry): void {
    this.opts.onLog(entry);
  }
}
