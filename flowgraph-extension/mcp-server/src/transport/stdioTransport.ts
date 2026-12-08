import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StudioBridgeRelayClient } from '../adapter/studioBridgeClient.js';
import { StudioBridgeServer } from '../adapter/studioBridgeServer.js';
import type { StudioBridgeBackend } from '../adapter/studioBridgeTypes.js';
import type { McpServerConfig } from '../config.js';
import { installStdioConsoleGuard, logger } from '../logger.js';
import { createFlowGraphMcpServer } from '../mcp/server.js';

function isExplicitRemoteRelay(config: McpServerConfig): boolean {
  return Boolean(config.bridgeUrl && config.bridgeUrl.trim().length > 0);
}

export async function runStdioTransport(config: McpServerConfig): Promise<void> {
  installStdioConsoleGuard();

  let backend: StudioBridgeBackend;
  if (isExplicitRemoteRelay(config)) {
    logger.info('Configured external MCP bridge URL; using relay backend', {
      bridgeUrl: config.bridgeUrl,
    });
    backend = new StudioBridgeRelayClient(config);
  } else {
    const standalone = new StudioBridgeServer(config, 'standalone');
    try {
      await standalone.listenStandalone();
      backend = standalone;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      await standalone.close().catch(() => undefined);
      if (code === 'EADDRINUSE') {
        logger.info('Primary MCP Studio bridge port already in use; switching stdio instance to relay client', {
          port: config.httpPort,
        });
        backend = new StudioBridgeRelayClient(config);
      } else {
        throw error;
      }
    }
  }

  const mcpServer = createFlowGraphMcpServer(backend, {
    transport: 'stdio',
    allowedMediaDir: config.allowedMediaDir,
  });
  const transport = new StdioServerTransport();

  let closing = false;
  const shutdown = async (signal?: string) => {
    if (closing) return;
    closing = true;
    logger.info('Shutting down FlowGraph stdio MCP server', signal ? { signal } : undefined);
    await Promise.allSettled([mcpServer.close(), backend.close()]);
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  transport.onclose = () => {
    void shutdown('stdin-close');
  };

  await mcpServer.connect(transport);
  logger.info('FlowGraph Studio MCP Server ready on stdio transport', {
    tools: 50,
    resources: 6,
    prompts: 3,
    authEnabled: config.authEnabled,
  });
}
