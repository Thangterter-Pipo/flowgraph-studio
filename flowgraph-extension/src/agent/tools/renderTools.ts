import type { AgentTool } from '../types';
import { studioAgentToolsByCategory } from '../../../mcp-server/src/mcp/studioToolCatalog';

export const RENDER_TOOL_DEFS: AgentTool[] = studioAgentToolsByCategory('render');
