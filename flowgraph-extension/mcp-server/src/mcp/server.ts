import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { MediaLoadOptions } from '../adapter/mediaLoader.js';
import type { StudioBridgeBackend } from '../adapter/studioBridgeTypes.js';
import { registerStudioPrompts } from './registerPrompts.js';
import { registerStudioResources } from './registerResources.js';
import { registerStudioTools } from './registerTools.js';

export const MCP_SERVER_NAME = 'flowgraph-studio-mcp';
export const MCP_SERVER_VERSION = '1.0.0';

export function createFlowGraphMcpServer(
  bridge: StudioBridgeBackend,
  mediaOptions?: Pick<MediaLoadOptions, 'transport' | 'allowedMediaDir'>,
): McpServer {
  const server = new McpServer(
    {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
      },
      instructions:
        'FlowGraph Studio MCP Server exposes all 44 AI Director tools plus live studio connection status, read-only resources, and production prompts. Ensure the [Chat AI | MCP] toggle in FlowGraph Studio is switched to MCP mode before invoking Studio tools.',
    },
  );

  registerStudioTools(server, bridge, mediaOptions);
  registerStudioResources(server, bridge);
  registerStudioPrompts(server);

  return server;
}
