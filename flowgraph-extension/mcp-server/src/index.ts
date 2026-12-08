#!/usr/bin/env node
import { loadConfig } from './config.js';
import { logger, setLogLevel } from './logger.js';
import { runHttpTransport } from './transport/httpTransport.js';
import { runStdioTransport } from './transport/stdioTransport.js';

async function main(): Promise<void> {
  const config = loadConfig();
  setLogLevel(config.logLevel);

  if (config.transport === 'http') {
    await runHttpTransport(config);
  } else {
    await runStdioTransport(config);
  }
}

main().catch((error: unknown) => {
  logger.error('Fatal error starting FlowGraph Studio MCP Server', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
