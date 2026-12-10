import type { FlowEdge, FlowNode } from './model';
import {
  checkNodeConnectionSemantics,
  effectiveOutputPortType,
  isSourcePortActiveForNode,
  portsForKind,
  portTypesCompatible,
} from './ports';
import { STUDIO_SUPPORTED_KINDS } from './studioGraphValidation';

/** Choose a *real* compatible port pair before creating a node.
 * Direction is explicit and never inferred from the first port on a node.
 * Existing single-input occupancy is respected; optional preferred handles
 * are honored when compatible, but do not override port type safety.
 */
export function resolveSpawnConnection(args: {
  kind: string;
  newId: string;
  sourceNode?: FlowNode;
  targetNode?: FlowNode;
  sourceHandle?: string;
  targetHandle?: string;
  edges: FlowEdge[];
}): { source: string; sourceHandle: string; target: string; targetHandle: string } | null {
  const { kind, newId, sourceNode, targetNode, sourceHandle, targetHandle, edges } = args;
  if (Boolean(sourceNode) === Boolean(targetNode)) return null;
  if (!STUDIO_SUPPORTED_KINDS.has(kind)) return null;
  if (sourceNode) {
    if (!STUDIO_SUPPORTED_KINDS.has(sourceNode.data.kind)) return null;
    if (!checkNodeConnectionSemantics(sourceNode.data, { kind }).compatible) return null;
    const allOutputs = portsForKind(sourceNode.data.kind).outputs.filter(p => p.connectable !== false);
    const outputs = sourceHandle
      ? allOutputs.filter(p => p.id === sourceHandle)
      : allOutputs.filter(p => isSourcePortActiveForNode(sourceNode.data, p.id));
    const inputs = portsForKind(kind).inputs.filter(p => p.connectable !== false);
    for (const out of outputs) {
      const effectiveType = effectiveOutputPortType(sourceNode.data, out);
      for (const input of inputs) {
        if (portTypesCompatible(effectiveType, input.type)) {
          return { source: sourceNode.id, sourceHandle: out.id, target: newId, targetHandle: input.id };
        }
      }
    }
    return null;
  }
  if (!STUDIO_SUPPORTED_KINDS.has(targetNode!.data.kind)) return null;
  if (!checkNodeConnectionSemantics({ kind }, targetNode!.data).compatible) return null;
  const sourceOutputs = portsForKind(kind).outputs.filter(p => p.connectable !== false);
  const allInputs = portsForKind(targetNode!.data.kind).inputs.filter(p => p.connectable !== false);
  const inputs = targetHandle
    ? allInputs.filter(p => p.id === targetHandle)
    : allInputs;
  const targetIncoming = edges.filter(edge => edge.target === targetNode!.id);
  const isUnifiedI2v = targetNode!.data.kind === 'i2v';
  const isCappedRefTarget = isUnifiedI2v || targetNode!.data.kind === 'reference';
  const i2vHasStart = isUnifiedI2v && targetIncoming.some(edge => edge.targetHandle === 'image' || (!edge.targetHandle && allInputs.length === 1));
  const i2vHasRefs = isUnifiedI2v && targetIncoming.some(edge => edge.targetHandle === 'references');
  const referenceCount = targetIncoming.filter(edge => edge.targetHandle === 'references').length;
  for (const input of inputs) {
    if (isUnifiedI2v && input.id === 'references' && i2vHasStart) continue;
    if (isUnifiedI2v && input.id === 'image' && i2vHasRefs) continue;
    if (isCappedRefTarget && input.id === 'references' && referenceCount >= 3) continue;
    if (!input.multiple && targetIncoming.some(edge =>
        edge.targetHandle === input.id || (!edge.targetHandle && allInputs.length === 1))) continue;
    for (const out of sourceOutputs) {
      if (portTypesCompatible(out.type, input.type)) {
        return { source: newId, sourceHandle: out.id, target: targetNode!.id, targetHandle: input.id };
      }
    }
  }
  return null;
}
