import { WebSocket } from 'ws';
import { z } from 'zod';
import { loadConfig } from './config.js';
import {
  MAX_MCP_AUDIO_BYTES,
  MAX_MCP_IMAGE_BYTES,
  isPrivateOrBlockedIp,
  parseIpv6Hextets,
  prepareMediaPayloadForStudio,
} from './adapter/mediaLoader.js';
import { ALL_MCP_TOOL_DEFINITIONS, STUDIO_TOOL_DEFINITIONS } from './mcp/toolSchemas.js';
import { STUDIO_RESOURCE_DEFS } from './mcp/registerResources.js';
import { startHttpMcpServer } from './transport/httpTransport.js';

export {
  MAX_MCP_AUDIO_BYTES,
  MAX_MCP_IMAGE_BYTES,
  isPrivateOrBlockedIp,
  parseIpv6Hextets,
  prepareMediaPayloadForStudio,
};

export interface CatalogToolMeta {
  name: string;
  category: string;
  description: string;
  inputKeys: string[];
}

export interface TestHttpServerHandle {
  port: number;
  host: string;
  mcpUrl: string;
  bridgeUrl: string;
  healthUrl: string;
  getActiveSessionCount: () => number;
  close: () => Promise<void>;
}

export interface SimulatedStudioHandle {
  waitUntilWelcome: () => Promise<void>;
  getReceivedTools: () => Array<{ toolName: string; args: Record<string, unknown>; clientName?: string }>;
  close: () => Promise<void>;
}

export function getCatalogToolMetadata(): CatalogToolMeta[] {
  return ALL_MCP_TOOL_DEFINITIONS.map((def) => ({
    name: def.name,
    category: def.category,
    description: def.description,
    inputKeys: Object.keys(def.inputSchema),
  }));
}

export function getStudioToolNames(): string[] {
  return STUDIO_TOOL_DEFINITIONS.map((def) => def.name);
}

export function validateMcpToolInput(
  toolName: string,
  args: unknown,
): { success: boolean; errors?: string[] } {
  const def = ALL_MCP_TOOL_DEFINITIONS.find((d) => d.name === toolName);
  if (!def) {
    return { success: false, errors: [`UNKNOWN_MCP_TOOL:${toolName}`] };
  }
  const parsed = z.object(def.inputSchema).strict().safeParse(args);
  if (parsed.success) {
    return { success: true };
  }
  return {
    success: false,
    errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
  };
}

export function getCatalogResourceUris(): string[] {
  return STUDIO_RESOURCE_DEFS.map((r) => r.uri);
}

export async function startTestHttpMcpServer(options?: {
  authEnabled?: boolean;
  authToken?: string;
  httpPort?: number;
  httpHost?: string;
  allowedOrigins?: string[];
  allowedMediaDir?: string;
  sessionIdleTtlMs?: number;
  sessionSweepIntervalMs?: number;
  maxHttpSessions?: number;
}): Promise<TestHttpServerHandle> {
  const config = loadConfig({
    argv: [],
    skipDotEnv: true,
    env: {
      MCP_TRANSPORT: 'http',
      MCP_HTTP_HOST: options?.httpHost ?? '127.0.0.1',
      MCP_HTTP_PORT: String(options?.httpPort ?? 3899),
      MCP_HTTP_PATH: '/mcp',
      MCP_BRIDGE_PATH: '/fge-mcp',
      MCP_AUTH_ENABLED: String(Boolean(options?.authEnabled)),
      MCP_AUTH_TOKEN: options?.authToken ?? '',
      MCP_ALLOWED_ORIGINS: (options?.allowedOrigins ?? []).join(','),
      MCP_ALLOWED_MEDIA_DIR: options?.allowedMediaDir ?? '',
      MCP_AUDIT_LOG_PATH: 'memory',
      LOG_LEVEL: 'error',
    },
  });

  // Allow OS ephemeral port allocation when caller leaves httpPort omitted or passes 0
  if (options?.httpPort === undefined || options.httpPort === 0) {
    config.httpPort = 0;
  }

  const handle = await startHttpMcpServer(config, {
    sessionIdleTtlMs: options?.sessionIdleTtlMs,
    sessionSweepIntervalMs: options?.sessionSweepIntervalMs,
    maxHttpSessions: options?.maxHttpSessions,
  });
  return {
    port: handle.port,
    host: handle.host,
    mcpUrl: `http://${handle.host}:${handle.port}${handle.mcpPath}`,
    bridgeUrl: `ws://${handle.host}:${handle.port}${handle.bridgePath}`,
    healthUrl: `http://${handle.host}:${handle.port}/health`,
    getActiveSessionCount: handle.getActiveSessionCount,
    close: handle.close,
  };
}

export function connectSimulatedStudioSocket(
  bridgeUrl: string,
  options?: {
    authToken?: string;
    controlMode?: 'chat' | 'mcp';
    projectId?: string;
    onTool?: (toolName: string, args: Record<string, unknown>) => unknown;
    onResource?: (uri: string) => { mimeType: string; text: string };
  },
): SimulatedStudioHandle {
  const ws = new WebSocket(bridgeUrl);
  const receivedTools: Array<{ toolName: string; args: Record<string, unknown>; clientName?: string }> = [];

  let welcomeResolved = false;
  let resolveWelcome: (() => void) | null = null;
  let rejectWelcome: ((err: Error) => void) | null = null;
  const welcomePromise = new Promise<void>((resolve, reject) => {
    resolveWelcome = resolve;
    rejectWelcome = reject;
  });

  ws.on('open', () => {
    ws.send(
      JSON.stringify({
        type: 'bridge:hello',
        protocolVersion: 1,
        projectId: options?.projectId ?? 'test-project',
        projectName: 'Simulated Studio Project',
        toolCount: 44,
        ...(options?.authToken ? { authToken: options.authToken } : {}),
        capabilities: {
          controlMode: options?.controlMode ?? 'mcp',
        },
      }),
    );
  });

  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString('utf8')) as {
      type: string;
      requestId?: string;
      toolName?: string;
      args?: Record<string, unknown>;
      clientName?: string;
      uri?: string;
      message?: string;
    };

    if (msg.type === 'bridge:welcome') {
      welcomeResolved = true;
      resolveWelcome?.();
      return;
    }

    if (msg.type === 'bridge:auth_error') {
      if (!welcomeResolved) {
        rejectWelcome?.(new Error(msg.message || 'MCP_AUTH_FAILED'));
      }
      return;
    }

    if (msg.type === 'bridge:invoke_tool' && msg.requestId && msg.toolName) {
      const toolArgs = msg.args ?? {};
      receivedTools.push({
        toolName: msg.toolName,
        args: toolArgs,
        clientName: msg.clientName,
      });
      try {
        const result = options?.onTool
          ? options.onTool(msg.toolName, toolArgs)
          : { success: true, executed: msg.toolName, args: toolArgs };
        ws.send(
          JSON.stringify({
            type: 'bridge:result',
            requestId: msg.requestId,
            ok: true,
            result,
          }),
        );
      } catch (error) {
        ws.send(
          JSON.stringify({
            type: 'bridge:result',
            requestId: msg.requestId,
            ok: false,
            errorCode: 'SIMULATED_TOOL_ERROR',
            message: error instanceof Error ? error.message : String(error),
          }),
        );
      }
      return;
    }

    if (msg.type === 'bridge:read_resource' && msg.requestId && msg.uri) {
      const payload = options?.onResource
        ? options.onResource(msg.uri)
        : { mimeType: 'application/json', text: JSON.stringify({ uri: msg.uri, simulated: true }) };
      ws.send(
        JSON.stringify({
          type: 'bridge:resource_result',
          requestId: msg.requestId,
          ok: true,
          mimeType: payload.mimeType,
          text: payload.text,
        }),
      );
    }
  });

  ws.on('error', (err) => {
    if (!welcomeResolved) rejectWelcome?.(err);
  });

  return {
    waitUntilWelcome: () => welcomePromise,
    getReceivedTools: () => [...receivedTools],
    close: async () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        await new Promise<void>((resolve) => {
          ws.once('close', () => resolve());
          ws.close(1000, 'Test teardown');
        });
      }
    },
  };
}
