import type { AgentTool } from '../types';
import type { DirectorRoute } from './IntentRouter';
import type { GenreId } from '../genre/GenreIntelligence';

const READ_ONLY_CORE = [
  'get_current_graph',
  'get_available_nodes',
  'get_film_bible',
  'get_production_state',
  'get_run_status',
  'load_director_skills',
  'get_production_handbook',
  'list_custom_skills',
  'list_workflow_templates',
  'inspect_workflow_template',
  'analyze_youtube_video',
] as const;
const QC_READ_TOOLS = ['get_visual_qc_report', 'get_quality_action_plan', 'get_qc_repair_plan'] as const;
const QC_INSPECT_TOOLS = [...QC_READ_TOOLS, 'run_autonomous_qc', 'plan_selective_repair'] as const;
const QC_ACTIVE_TOOLS = [...QC_INSPECT_TOOLS, 'apply_selective_repair'] as const;
const MASTER_TOOLS = ['get_master_sources', 'prepare_master', 'verify_master', 'download_master'] as const;
const GRAPH_EDIT_TOOLS = [
  'validate_graph',
  'add_node',
  'import_chat_image',
  'generate_reference_image',
  'update_node_config',
  'connect_nodes',
  'disconnect_edge',
  'remove_node',
  'auto_layout',
] as const;
const RENDER_TOOLS = ['request_render_approval', 'trigger_render', 'cancel_render'] as const;
const BUILD_TOOLS = [
  'update_film_bible',
  'save_custom_skill',
  'apply_workflow_template',
  'save_workflow_template',
  'update_workflow_template',
  'delete_workflow_template',
  'save_story_dna',
  'clone_story_variation',
  'plan_video_workflow',
  'build_planned_video',
  'build_workflow',
  'clear_canvas',
] as const;

export const ROUTE_TOOL_NAMES: Record<DirectorRoute, readonly string[]> = {
  chat: [...READ_ONLY_CORE],
  inspect: [...READ_ONLY_CORE, 'validate_graph', ...QC_INSPECT_TOOLS, 'get_master_sources'],
  repair: [...READ_ONLY_CORE, ...GRAPH_EDIT_TOOLS, ...QC_ACTIVE_TOOLS, ...RENDER_TOOLS],
  execute: [...READ_ONLY_CORE, 'validate_graph', ...RENDER_TOOLS, ...QC_ACTIVE_TOOLS, ...MASTER_TOOLS],
  production: [...READ_ONLY_CORE, ...BUILD_TOOLS, ...GRAPH_EDIT_TOOLS, ...RENDER_TOOLS],
};

export interface ToolScopeOptions {
  hasMedia?: boolean;
  hasQcIntent?: boolean;
  hasMasterIntent?: boolean;
  genreId?: GenreId;
}

export function selectToolsForRoute(
  route: DirectorRoute,
  allTools: readonly AgentTool[],
  options: ToolScopeOptions = {},
): AgentTool[] {
  const allowed = new Set<string>(ROUTE_TOOL_NAMES[route] ?? ROUTE_TOOL_NAMES.production);
  if (route === 'chat') {
    if (options.hasMedia) {
      for (const n of QC_READ_TOOLS) allowed.add(n);
      allowed.add('import_chat_image');
    }
    return allTools.filter((t) => allowed.has(t.function.name));
  }
  if (options.hasMedia) {
    for (const n of QC_READ_TOOLS) allowed.add(n);
    allowed.add('import_chat_image');
  }
  if (options.hasQcIntent) {
    for (const n of route === 'inspect' ? QC_INSPECT_TOOLS : QC_ACTIVE_TOOLS) allowed.add(n);
  }
  if (options.hasMasterIntent) {
    for (const n of route === 'inspect' ? QC_INSPECT_TOOLS : QC_ACTIVE_TOOLS) allowed.add(n);
    if (route !== 'inspect') {
      for (const n of MASTER_TOOLS) allowed.add(n);
    }
  }
  return allTools.filter((t) => allowed.has(t.function.name));
}
