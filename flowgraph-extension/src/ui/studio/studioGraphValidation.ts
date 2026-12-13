import type { FlowEdge, FlowNode } from './model';
import { portsForKind } from './ports';
import { validateGraph } from '../../runtime/GraphValidator';
import { registryModelResolver } from '../../runtime/registryModelResolver';

/**
 * Lightweight node-kind support registry for synchronous Studio canvas & Copilot
 * validation without statically pulling WorkflowRuntime, all 22 executors,
 * mediabunny, or the watermark engine into the initial Studio entry bundle.
 * Keep in sync with RUNTIME_SUPPORTED_KINDS in src/runtime/executors/index.ts.
 */
export const STUDIO_SUPPORTED_KINDS: ReadonlySet<string> = new Set([
  'prompt',
  'gemini',
  't2i',
  'i2v',
  't2v',
  'interpolation',
  'reference',
  'extend',
  'imageUpscale',
  'imageWatermarkRemove',
  'videoWatermarkRemove',
  'videoUpscale',
  'videoConcat',
  'videoLastFrame',
  'imageSelect',
  'storyboardSplit',
  'mediaInput',
  'imageInput',
  'videoInput',
  'uploadImage',
  'download',
]);

export function isLocalWatermarkOnlyImageInput(
  node: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
): boolean {
  if (node.data.kind !== 'imageInput' || !node.data.config.mediaId?.match(/^(local-|dropped-)/)) return false;
  const outgoing = edges.filter((edge) => edge.source === node.id);
  return outgoing.length > 0 && outgoing.every((edge) => {
    const target = nodes.find((candidate) => candidate.id === edge.target);
    return target?.data.kind === 'imageWatermarkRemove' && (edge.targetHandle === 'image' || !edge.targetHandle);
  });
}

export function buildValidationSpecs(nodes: FlowNode[], edges: FlowEdge[]) {
  return nodes.map((node) => {
    const portSpec = portsForKind(node.data.kind);
    return {
      id: node.id,
      kind: node.data.kind,
      title: node.data.title,
      position: node.position,
      config: isLocalWatermarkOnlyImageInput(node, nodes, edges)
        ? { ...node.data.config, localOnly: 'true' }
        : node.data.config,
      inputs: portSpec.inputs.map((port) => ({
        id: port.id,
        label: port.label,
        type: port.type,
        required: port.required,
        multiple: port.multiple,
        connectable: port.connectable,
        configKey: port.configKey,
      })),
      outputs: portSpec.outputs.map((port) => ({
        id: port.id,
        label: port.label,
        type: port.type,
        required: port.required,
        multiple: port.multiple,
        connectable: port.connectable,
        configKey: port.configKey,
      })),
    };
  });
}

export function validateWorkflowGraph(
  nodes: FlowNode[],
  edges: FlowEdge[],
  activeProjectId: string | undefined,
  supportedKinds: ReadonlySet<string> = STUDIO_SUPPORTED_KINDS,
) {
  return validateGraph(buildValidationSpecs(nodes, edges), edges, {
    activeProject: activeProjectId ? { projectId: activeProjectId } : null,
    supportedKinds,
    modelResolver: registryModelResolver,
  });
}
