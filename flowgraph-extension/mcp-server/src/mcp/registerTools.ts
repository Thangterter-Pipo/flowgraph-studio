import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { prepareMediaPayloadForStudio, type MediaLoadOptions } from '../adapter/mediaLoader.js';
import {
  BridgeInvocationError,
  type StudioBridgeBackend,
} from '../adapter/studioBridgeTypes.js';
import {
  ALL_MCP_TOOL_DEFINITIONS,
  CONNECTION_STATUS_TOOL,
  COOP_AUDIT_TOOLS,
  STUDIO_TOOL_DEFINITIONS,
  UPLOAD_MEDIA_TOOL,
} from './toolSchemas.js';

function jsonTextResult(payload: unknown, isError = false): CallToolResult {
  let serialized: string;
  try {
    serialized = JSON.stringify(payload, null, 2);
  } catch {
    serialized = String(payload);
  }
  return {
    ...(isError ? { isError: true } : {}),
    content: [{ type: 'text', text: serialized }],
  };
}

function getClientLabel(server: McpServer, sessionId?: string): string {
  const versionInfo = (
    server.server as unknown as {
      getClientVersion?: () => { name?: string; version?: string } | undefined;
    }
  ).getClientVersion?.();
  if (versionInfo?.name) return versionInfo.name;
  return sessionId ? `mcp:${sessionId.slice(0, 8)}` : 'mcp-client';
}

async function forwardStudioToolCall(
  bridge: StudioBridgeBackend,
  toolName: string,
  args: Record<string, unknown>,
  clientLabel: string,
): Promise<CallToolResult> {
  try {
    const result = await bridge.invokeTool(toolName, args, clientLabel);
    const resultObj =
      result && typeof result === 'object'
        ? (result as { success?: unknown })
        : null;
    const logicalFailure = resultObj?.success === false;
    return jsonTextResult(result, logicalFailure);
  } catch (error) {
    if (error instanceof BridgeInvocationError) {
      return jsonTextResult(
        {
          success: false,
          error: error.errorCode,
          message: error.message,
          recoveryHint:
            error.hint ??
            'Inspect FlowGraph Studio status with get_studio_connection_status or fix arguments and retry.',
        },
        true,
      );
    }
    return jsonTextResult(
      {
        success: false,
        error: 'MCP_TOOL_EXECUTION_ERROR',
        message: error instanceof Error ? error.message : String(error),
        recoveryHint: 'Verify tool arguments match the schema and check Studio connection.',
      },
      true,
    );
  }
}

export function registerStudioTools(
  server: McpServer,
  bridge: StudioBridgeBackend,
  mediaOptions?: Pick<MediaLoadOptions, 'transport' | 'allowedMediaDir'>,
): void {
  server.registerTool(
    CONNECTION_STATUS_TOOL.name,
    {
      title: CONNECTION_STATUS_TOOL.title,
      description: CONNECTION_STATUS_TOOL.description,
      inputSchema: CONNECTION_STATUS_TOOL.inputSchema,
      annotations: CONNECTION_STATUS_TOOL.annotations,
    },
    async () => {
      try {
        const status = await bridge.getStatus();
        return jsonTextResult({
          success: true,
          ...status,
          studioToolCount: status.toolCount,
          mcpToolCount: ALL_MCP_TOOL_DEFINITIONS.length,
        });
      } catch (error) {
        return jsonTextResult(
          {
            success: false,
            error: 'BRIDGE_STATUS_ERROR',
            message:
              error instanceof Error
                ? error.message
                : 'Failed to inspect MCP Studio bridge status.',
          },
          true,
        );
      }
    },
  );

  server.registerTool(
    UPLOAD_MEDIA_TOOL.name,
    {
      title: UPLOAD_MEDIA_TOOL.title,
      description: UPLOAD_MEDIA_TOOL.description,
      inputSchema: UPLOAD_MEDIA_TOOL.inputSchema,
      annotations: UPLOAD_MEDIA_TOOL.annotations,
    },
    async (args: Record<string, unknown>, extra) => {
      const safeArgs =
        args && typeof args === 'object' && !Array.isArray(args)
          ? args
          : {};
      const clientLabel = getClientLabel(server, extra?.sessionId);
      try {
        const prepared = await prepareMediaPayloadForStudio(safeArgs, mediaOptions);
        return await forwardStudioToolCall(
          bridge,
          UPLOAD_MEDIA_TOOL.name,
          {
            dataUrl: prepared.dataUrl,
            fileName: prepared.fileName,
            mimeType: prepared.mimeType,
            byteSize: prepared.byteSize,
            ...(typeof safeArgs.title === 'string' ? { title: safeArgs.title } : {}),
            ...(typeof safeArgs.targetNodeId === 'string' ? { targetNodeId: safeArgs.targetNodeId } : {}),
            ...(typeof safeArgs.targetHandle === 'string' ? { targetHandle: safeArgs.targetHandle } : {}),
            ...(typeof safeArgs.x === 'number' ? { x: safeArgs.x } : {}),
            ...(typeof safeArgs.y === 'number' ? { y: safeArgs.y } : {}),
            ...(typeof safeArgs.attachmentId === 'string' ? { attachmentId: safeArgs.attachmentId } : {}),
          },
          clientLabel,
        );
      } catch (error) {
        if (error instanceof BridgeInvocationError) {
          return jsonTextResult(
            {
              success: false,
              error: error.errorCode,
              message: error.message,
              recoveryHint:
                error.hint ??
                'Pass a valid local filePath, public https:// URL, or base64 dataUrl for PNG/JPEG/WEBP/GIF images or MP3/WAV/OGG/M4A audio stems.',
            },
            true,
          );
        }
        return jsonTextResult(
          {
            success: false,
            error: 'MEDIA_LOAD_ERROR',
            message: error instanceof Error ? error.message : String(error),
          },
          true,
        );
      }
    },
  );

  for (const def of [...COOP_AUDIT_TOOLS, ...STUDIO_TOOL_DEFINITIONS]) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.inputSchema,
        annotations: def.annotations,
      },
      async (args: Record<string, unknown>, extra) => {
        const safeArgs =
          args && typeof args === 'object' && !Array.isArray(args)
            ? args
            : {};
        const clientLabel = getClientLabel(server, extra?.sessionId);
        return forwardStudioToolCall(bridge, def.name, safeArgs, clientLabel);
      },
    );
  }
}
