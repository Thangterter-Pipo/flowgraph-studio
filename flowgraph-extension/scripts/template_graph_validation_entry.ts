import { validateWorkflowGraph } from '../src/ui/studio/runWorkflowExecution';
export const validate = (template) => validateWorkflowGraph(template.nodes, template.edges, 'automation-preflight-project');
