import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { StudioBridgeBackend } from '../adapter/studioBridgeTypes.js';

export const STUDIO_RESOURCE_DEFS = [
  {
    name: 'studio_status',
    uri: 'flowgraph://studio/status',
    title: 'FlowGraph Studio Connection & Control Mode Status',
    description:
      'Live WebSocket bridge state, active control mode (chat vs mcp), open project identity, node/edge counts, and render status.',
    mimeType: 'application/json',
  },
  {
    name: 'studio_graph',
    uri: 'flowgraph://studio/graph',
    title: 'Current Workflow Canvas Graph',
    description:
      'Read-only snapshot of all nodes, configs, connections, and status receipts on the active FlowGraph canvas.',
    mimeType: 'application/json',
  },
  {
    name: 'studio_nodes_catalog',
    uri: 'flowgraph://studio/nodes/catalog',
    title: 'FlowGraph Node Schema Catalog',
    description:
      'Complete catalog of the 31 supported FlowGraph Studio node types, handle names, and default configuration fields.',
    mimeType: 'application/json',
  },
  {
    name: 'studio_project_bible',
    uri: 'flowgraph://studio/project/bible',
    title: 'Project Film Bible & Character DNA',
    description:
      'Active project Film Bible containing project metadata, revision number, recurring characters, locations, style, and decisions.',
    mimeType: 'application/json',
  },
  {
    name: 'studio_skills_and_templates',
    uri: 'flowgraph://studio/skills-and-templates',
    title: 'FlowGraph Custom Skills & Workflow Templates',
    description:
      'Catalog of installed custom:* skills and built-in/custom reusable workflow templates in FlowGraph Studio.',
    mimeType: 'application/json',
  },
  {
    name: 'studio_mcp_logs',
    uri: 'flowgraph://studio/mcp-logs',
    title: 'Recent MCP Bridge Execution Logs',
    description:
      'Sanitized ring buffer of recent MCP bridge tool calls, resource reads, and connection events.',
    mimeType: 'application/json',
  },
] as const;

export function registerStudioResources(
  server: McpServer,
  bridge: StudioBridgeBackend,
): void {
  for (const res of STUDIO_RESOURCE_DEFS) {
    server.registerResource(
      res.name,
      res.uri,
      {
        title: res.title,
        description: res.description,
        mimeType: res.mimeType,
      },
      async (uri) => {
        try {
          const data = await bridge.readResource(res.uri, 'mcp-resource');
          return {
            contents: [
              {
                uri: uri.href,
                mimeType: data.mimeType || res.mimeType,
                text: data.text,
              },
            ],
          };
        } catch (error) {
          return {
            contents: [
              {
                uri: uri.href,
                mimeType: 'application/json',
                text: JSON.stringify(
                  {
                    ok: false,
                    uri: res.uri,
                    error:
                      error instanceof Error
                        ? error.message
                        : 'Studio resource unavailable.',
                    hint: 'Open FlowGraph Studio in Chrome and switch the top [Chat AI | MCP] toggle to MCP mode.',
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
      },
    );
  }
}
