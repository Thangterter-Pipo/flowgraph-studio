// Graph validation (FG-0401/0402/0403) — port-level + graph-level pre-run report.
// Blocking errors must be fixed before Run calls Google Flow (no wasted credits).
import { planGraph, type PlanEdge } from './GraphPlanner';

export type { PlanEdge } from './GraphPlanner';

export interface RuntimePlanEdge extends Omit<PlanEdge, 'sourceHandle' | 'targetHandle'> {
  sourceHandle?: string | null;
  targetHandle?: string | null;
}
import { checkNodeConnectionSemantics, portTypesCompatible, type PortDataType } from '../ui/studio/ports';
import { auditPrompt } from '../ui/studio/promptSkills/promptRules';

export { portTypesCompatible };

export type ValidationSeverity = 'ERROR' | 'WARNING';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  message: string;
  nodeIds: string[];
}

export interface ValidationReport {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  valid: boolean;
}

export interface PortSpec {
  id: string;
  label: string;
  type: PortDataType;
  required?: boolean;
  multiple?: boolean;
  connectable?: boolean;
  configKey?: string;
}

export interface NodeSpecForValidation {
  id: string;
  kind: string;
  inputs: PortSpec[];
  outputs: PortSpec[];
  config: Record<string, string>;
}

export interface ValidateOptions {
  activeProject?: { projectId: string } | null;
  supportedKinds?: ReadonlySet<string>;
  /** Validate model/aspect/duration against a provider resolver when available. */
  modelResolver?: (node: NodeSpecForValidation) => { valid: boolean; reason?: string };
}

const BASIC_TYPES: Record<string, PortDataType> = {
  prompt: 'PROMPT',
  text: 'TEXT',
  image: 'IMAGE',
  video: 'VIDEO',
  media: 'MEDIA',
  file: 'FILE',
  character: 'CHARACTER',
  number: 'NUMBER',
  boolean: 'BOOLEAN',
};

/** Map a runtime value type to its port data type for compatibility checks. */
export function runtimeTypeToPort(runtimeType: string): PortDataType | undefined {
  return BASIC_TYPES[runtimeType];
}

/** Build node specs from plan nodes without requiring full FlowNode types. */
export function validateGraph(nodes: NodeSpecForValidation[], edges: RuntimePlanEdge[], options: ValidateOptions = {}): ValidationReport {
  const planEdges: PlanEdge[] = edges.map((edge) => ({ ...edge, sourceHandle: edge.sourceHandle ?? undefined, targetHandle: edge.targetHandle ?? undefined }));
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const supported = options.supportedKinds;
  const byId = new Map<string, NodeSpecForValidation>();
  for (const node of nodes) {
    if (!node.id || byId.has(node.id)) {
      errors.push({
        severity: 'ERROR',
        code: 'DUPLICATE_NODE_ID',
        message: node.id ? `Duplicate node ID "${node.id}".` : 'Node is missing an id.',
        nodeIds: node.id ? [node.id] : [],
      });
      continue;
    }
    byId.set(node.id, node);
  }

  // Edge integrity: imported/persisted graphs must not smuggle dangling nodes or
  // invalid handles past the UI connection guard. Runtime input assembly is handle-
  // keyed, so an unknown/missing handle would otherwise become a silent empty input.
  for (const edge of planEdges) {
    const sourceNode = byId.get(edge.source);
    const targetNode = byId.get(edge.target);
    if (!sourceNode || !targetNode) {
      errors.push({
        severity: 'ERROR',
        code: 'DANGLING_EDGE',
        message: `Edge "${edge.id}" references a missing source or target node.`,
        nodeIds: [edge.source, edge.target].filter((id) => byId.has(id)),
      });
      continue;
    }
    const sourcePort = edge.sourceHandle ? sourceNode.outputs.find((port) => port.id === edge.sourceHandle) : undefined;
    const targetPort = edge.targetHandle ? targetNode.inputs.find((port) => port.id === edge.targetHandle) : undefined;
    if (!sourcePort || !targetPort) {
      errors.push({
        severity: 'ERROR',
        code: 'INVALID_EDGE_HANDLE',
        message: `Edge "${edge.id}" references an unknown or missing port handle.`,
        nodeIds: [edge.source, edge.target],
      });
    } else if (sourcePort.connectable === false || targetPort.connectable === false) {
      errors.push({
        severity: 'ERROR',
        code: edge.sourceHandle === 'lastFrame' ? 'UNVERIFIED_LAST_FRAME' : 'UNCONNECTABLE_PORT',
        message: edge.sourceHandle === 'lastFrame'
          ? 'Direct Frame Bridge is disabled until a real ending frame is extracted and uploaded as project IMAGE media.'
          : `Port "${edge.sourceHandle === sourcePort.id && sourcePort.connectable === false ? sourcePort.id : targetPort.id}" cannot be connected in workflows.`,
        nodeIds: [edge.source, edge.target],
      });
    }
    if (sourceNode.kind === 't2i' && (edge.sourceHandle === 'image' || edge.sourceHandle === 'images')) {
      const count = Number(String(sourceNode.config.batchCount ?? '1').trim().replace(/^x/i, ''));
      const availableHandle = Number.isInteger(count) && count > 1 && count <= 4 ? 'images' : 'image';
      if (edge.sourceHandle !== availableHandle) {
        errors.push({
          severity: 'ERROR',
          code: 'BATCH_OUTPUT_PORT_MISMATCH',
          message: `T2I batch configuration emits "${availableHandle}", not "${edge.sourceHandle}".`,
          nodeIds: [edge.source, edge.target],
        });
      }
    }
    if (sourceNode.kind === 'storyboardSplit' && sourceNode.config.gridFormat === '2x2'
      && /^shot([5-9])$/.test(edge.sourceHandle ?? '')) {
      errors.push({
        severity: 'ERROR',
        code: 'INVALID_EDGE_HANDLE',
        message: `Storyboard 2x2 grid only emits shot1..shot4, not "${edge.sourceHandle}".`,
        nodeIds: [edge.source, edge.target],
      });
    }
  }

  // Graph-level: cycles (via planner)
  const compiled = planGraph(nodes.map(({ id, kind }) => ({ id, kind })), planEdges);
  if (compiled.cycles.length) {
    errors.push({
      severity: 'ERROR',
      code: 'CYCLE_DETECTED',
      message: `Graph contains a cycle: ${compiled.cycles[0].join(' → ')}.`,
      nodeIds: compiled.cycles[0],
    });
  }

  // Graph-level: active project required
  if (!options.activeProject) {
    errors.push({
      severity: 'ERROR',
      code: 'PROJECT_REQUIRED',
      message: 'An active Google Flow project is required before running.',
      nodeIds: [],
    });
  }

  if (nodes.length === 0) {
    errors.push({
      severity: 'ERROR',
      code: 'EMPTY_GRAPH',
      message: 'Workflow canvas is empty; add at least one node before validating or running.',
      nodeIds: [],
    });
  }

  const disconnectedSet = new Set(compiled.disconnected);
  for (const node of nodes) {
    const nodeId = node.id;
    const isDisconnectedLeaf = disconnectedSet.has(nodeId);

    // Unsupported node kind
    if (supported && !supported.has(node.kind)) {
      errors.push({
        severity: 'ERROR',
        code: 'UNSUPPORTED_NODE',
        message: `Node "${node.kind}" has no runtime executor in this build.`,
        nodeIds: [nodeId],
      });
      continue;
    }

    // Port-level: required inputs must be connected or provided via config
    const incoming = planEdges.filter((edge) => edge.target === nodeId);
    if ((node.kind === 'reference' || node.kind === 'i2v') && incoming.filter((edge) => edge.targetHandle === 'references').length > 3) {
      errors.push({
        severity: 'ERROR',
        code: 'REFERENCE_LIMIT_EXCEEDED',
        message: 'At most three reference connections are supported.',
        nodeIds: [nodeId],
      });
    }
    if (node.kind === 'i2v' && !isDisconnectedLeaf) {
      const startCount = incoming.filter((edge) => edge.targetHandle === 'image').length;
      const refCount = incoming.filter((edge) => edge.targetHandle === 'references').length;
      if (startCount === 0 && refCount === 0) {
        errors.push({
          severity: 'ERROR',
          code: 'MISSING_REQUIRED_INPUT',
          message: 'Node requires "Start" or "Ref" input but nothing is connected.',
          nodeIds: [nodeId],
        });
      } else if (startCount > 0 && refCount > 0) {
        errors.push({
          severity: 'ERROR',
          code: 'CONFLICTING_IMAGE_INPUTS',
          message: 'Image to Video accepts either "Start" frame or "Ref" images, not both at once.',
          nodeIds: [nodeId],
        });
      }
    }
    for (const input of node.inputs) {
      const connections = incoming.filter((edge) => edge.targetHandle === input.id);
      const configProvided = input.configKey !== undefined
        && Boolean(String(node.config[input.configKey] ?? '').trim())
        && (input.configKey !== 'customPrompt' || node.config.promptSource === 'Custom');
      if (input.required && connections.length === 0 && !configProvided) {
        if (!isDisconnectedLeaf) {
          errors.push({
            severity: 'ERROR',
            code: 'MISSING_REQUIRED_INPUT',
            message: `Node requires "${input.label}" input but nothing is connected.`,
            nodeIds: [nodeId],
          });
        }
        continue;
      }
      if (!input.multiple && connections.length > 1) {
        errors.push({
          severity: 'ERROR',
          code: 'MULTIPLE_SOURCE',
          message: `Input "${input.label}" accepts a single connection (${connections.length} found).`,
          nodeIds: [nodeId],
        });
        continue;
      }
      // Type compatibility
      for (const connection of connections) {
        const sourceNode = byId.get(connection.source);
        const sourcePort = sourceNode?.outputs.find((port) => port.id === connection.sourceHandle);
        if (sourceNode && sourcePort && !portTypesCompatible(sourcePort.type, input.type)) {
          errors.push({
            severity: 'ERROR',
            code: 'TYPE_MISMATCH',
            message: `Edge "${connection.id}" connects ${sourcePort.type} → ${input.type} (incompatible).`,
            nodeIds: [nodeId, connection.source],
          });
        }
        if (sourceNode) {
          const semantic = checkNodeConnectionSemantics(sourceNode, node);
          if (!semantic.compatible) {
            errors.push({
              severity: 'ERROR',
              code: semantic.code ?? 'INCOMPATIBLE_NODE_CONNECTION',
              message: semantic.reason ?? `Cannot connect "${sourceNode.kind}" to "${node.kind}".`,
              nodeIds: [nodeId, connection.source],
            });
          }
        }
      }
    }

    // Config validation: prompt nodes must have a prompt; generation nodes need a model
    if (!isDisconnectedLeaf) {
      const configNode = node.config as Record<string, unknown>;
      const promptText = String(configNode.prompt ?? '').trim();
      if (node.kind === 'prompt' && !promptText) {
        errors.push({
          severity: 'ERROR',
          code: 'MISSING_CONFIG',
          message: 'Prompt node has an empty prompt.',
          nodeIds: [nodeId],
        });
      }
      // Advisory prompt-quality audit (never blocks a run): catches backward
      // references, frame-bleed tokens, em dashes and malformed @handles that
      // make Flow/Veo generations drift. Only ERROR/WARNING issues surface here;
      // INFO-level advisories stay out of the run report to avoid noise.
      if (node.kind === 'prompt' && promptText) {
        for (const issue of auditPrompt(promptText)) {
          if (issue.severity === 'INFO') continue;
          warnings.push({
            severity: 'WARNING',
            code: `PROMPT_${issue.code}`,
            message: issue.message,
            nodeIds: [nodeId],
          });
        }
      }
      if (['t2i', 'i2v', 't2v', 'extend', 'interpolation', 'reference'].includes(node.kind) && !configNode.model) {
        errors.push({
          severity: 'ERROR',
          code: 'INVALID_MODEL',
          message: `Node is missing its model/resolution config.`,
          nodeIds: [nodeId],
        });
      }
      if (node.kind === 'videoUpscale' && String(configNode.targetResolution ?? configNode.resolution ?? '') === '270p') {
        errors.push({
          severity: 'ERROR',
          code: 'INVALID_RESOLUTION',
          message: 'Google Flow 270p là định dạng GIF động, không phải video MP4. Hãy chọn 720p, 1080p hoặc 4K.',
          nodeIds: [nodeId],
        });
      }
    }

    // Model/duration/aspect validation via provider resolver
    if (options.modelResolver) {
      const resolved = options.modelResolver(node);
      if (!resolved.valid) {
        errors.push({
          severity: 'ERROR',
          code: 'INVALID_MODEL',
          message: resolved.reason ?? 'Model configuration does not match the provider registry.',
          nodeIds: [nodeId],
        });
      }
    }
  }

  // Disconnected required inputs from disconnected nodes → warning, not error (may be intentional leaves)
  if (compiled.disconnected.length) {
    warnings.push({
      severity: 'WARNING',
      code: 'DISCONNECTED_NODES',
      message: `Nodes outside the output execution scope will be skipped: ${compiled.disconnected.join(', ')}.`,
      nodeIds: compiled.disconnected,
    });
  }

  return { errors, warnings, valid: errors.length === 0 };
}

export function validateAgainstPorts(
  kind: string,
  config: Record<string, string>,
  inputs: PortSpec[],
  outputs: PortSpec[],
  supportedKinds?: ReadonlySet<string>,
): ValidationIssue[] {
  const report = validateGraph([{ id: 'node', kind, config, inputs, outputs }], [], { activeProject: { projectId: 'x' }, supportedKinds });
  return [...report.errors, ...report.warnings];
}
