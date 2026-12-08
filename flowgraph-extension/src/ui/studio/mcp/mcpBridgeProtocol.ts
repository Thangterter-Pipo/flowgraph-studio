export const MCP_BRIDGE_PROTOCOL_VERSION = 1 as const;
export const DEFAULT_MCP_BRIDGE_URL = 'ws://127.0.0.1:3846/fge-mcp';
export const CONTROL_MODE_STORAGE_KEY = 'flowgraph.directorControlMode.v1';

export type DirectorControlMode = 'chat' | 'mcp';

export type McpConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'auth_failed'
  | 'error';

export type McpLogStatus = 'running' | 'success' | 'error' | 'info' | 'approval';

export interface McpChatLogEntry {
  id: string;
  timestamp: number;
  kind: 'tool_call' | 'tool_result' | 'resource_read' | 'connection' | 'error';
  name: string;
  requestId?: string;
  clientName?: string;
  status: McpLogStatus;
  summary: string;
  details?: string;
  durationMs?: number;
  toolArgsSummary?: string;
  toolResultSummary?: string;
}

export type BridgeResourceUri =
  | 'flowgraph://studio/status'
  | 'flowgraph://studio/graph'
  | 'flowgraph://studio/nodes/catalog'
  | 'flowgraph://studio/project/bible'
  | 'flowgraph://studio/skills-and-templates'
  | 'flowgraph://studio/mcp-logs';

export type StudioToServerMessage =
  | {
      type: 'bridge:hello';
      protocolVersion: typeof MCP_BRIDGE_PROTOCOL_VERSION;
      projectId: string;
      projectName?: string;
      toolCount: number;
      authToken?: string;
      capabilities: {
        controlMode: DirectorControlMode;
      };
    }
  | {
      type: 'bridge:pong';
      ts: number;
    }
  | {
      type: 'bridge:result';
      requestId: string;
      ok: true;
      result: unknown;
    }
  | {
      type: 'bridge:result';
      requestId: string;
      ok: false;
      errorCode: string;
      message: string;
      hint?: string;
    }
  | {
      type: 'bridge:resource_result';
      requestId: string;
      ok: true;
      mimeType: string;
      text: string;
    }
  | {
      type: 'bridge:resource_result';
      requestId: string;
      ok: false;
      errorCode: string;
      message: string;
    }
  | {
      type: 'bridge:status';
      controlMode: DirectorControlMode;
      projectId: string;
      projectName?: string;
      nodeCount: number;
      edgeCount: number;
      runStatus: string;
    };

export type ServerToStudioMessage =
  | {
      type: 'bridge:welcome';
      ok: true;
      serverVersion: string;
      authRequired: boolean;
    }
  | {
      type: 'bridge:auth_error';
      errorCode: 'MCP_AUTH_FAILED';
      message: string;
    }
  | {
      type: 'bridge:ping';
      ts: number;
    }
  | {
      type: 'bridge:invoke_tool';
      requestId: string;
      toolName: string;
      args: Record<string, unknown>;
      clientName?: string;
    }
  | {
      type: 'bridge:read_resource';
      requestId: string;
      uri: string;
      clientName?: string;
    };

const SENSITIVE_KEY_RE =
  /^(?:.*?(?:token|secret|password|apikey|api_key|authorization|cookie|recaptcha|bearer|credential|signed_?url|access_?key)).*$/i;

function sanitizeString(input: string): string {
  const b64Idx = input.indexOf(';base64,');
  if (input.startsWith('data:') && b64Idx > 5) {
    return `[${input.slice(5, b64Idx)} base64 (${input.length} chars)]`;
  }
  return input
    .replace(/data:[^;]+;base64,[A-Za-z0-9+/=]+/gi, '[base64 redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:token|key|apiKey|signature|GoogleAccessId|Expires|X-Goog-[^=]+)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeMcpLogValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    const clean = sanitizeString(value);
    return clean.length > 260 ? `${clean.slice(0, 259)}…` : clean;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 3) return '[…]';
  if (Array.isArray(value)) {
    const head = value.slice(0, 6).map((item) => sanitizeMcpLogValue(item, depth + 1));
    if (value.length > 6) head.push(`(+${value.length - 6} more)`);
    return head;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const entries = Object.entries(record).slice(0, 14);
    for (const [key, val] of entries) {
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeMcpLogValue(val, depth + 1);
      }
    }
    if (Object.keys(record).length > 14) {
      out._moreKeys = Object.keys(record).length - 14;
    }
    return out;
  }
  return String(value);
}

export function summarizeMcpPayload(value: unknown, maxLength = 220): string {
  if (value === undefined) return '';
  try {
    const sanitized = sanitizeMcpLogValue(value);
    const text = typeof sanitized === 'string' ? sanitized : JSON.stringify(sanitized);
    if (!text) return '';
    return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
  } catch {
    return '[unserializable payload]';
  }
}
