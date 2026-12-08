import type { AgentTool } from '../types';
import { studioAgentToolsByCategory } from '../../../mcp-server/src/mcp/studioToolCatalog';

export const GRAPH_TOOL_DEFS: AgentTool[] = studioAgentToolsByCategory('graph');
