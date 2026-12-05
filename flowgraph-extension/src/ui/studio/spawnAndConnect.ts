import type { FlowEdge, FlowNode } from './model';
import { checkNodeConnectionSemantics, portsForKind, portTypesCompatible } from './ports';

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
  if (sourceNode) {
    if (!checkNodeConnectionSemantics(sourceNode.data, { kind }).compatible) return null;
    const outputs = portsForKind(sourceNode.data.kind).outputs
      .filter(p => p.connectable !== false)
      .sort((a, b) => Number(b.id === sourceHandle) - Number(a.id === sourceHandle));
    const inputs = portsForKind(kind).inputs.filter(p => p.connectable !== false);
    for (const out of outputs) {
      for (const input of inputs) {
        if (portTypesCompatible(out.type, input.type)) {
          return { source: sourceNode.id, sourceHandle: out.id, target: newId, targetHandle: input.id };
        }
      }
    }
    return null;
  }
  if (!checkNodeConnectionSemantics({ kind }, targetNode!.data).compatible) return null;
  const sourceOutputs = portsForKind(kind).outputs.filter(p => p.connectable !== false);
  const inputs = portsForKind(targetNode!.data.kind).inputs
    .filter(p => p.connectable !== false)
    .sort((a, b) => Number(b.id === targetHandle) - Number(a.id === targetHandle));
  for (const input of inputs) {
    if (!input.multiple && edges.some(edge => edge.target === targetNode!.id
        && (edge.targetHandle === input.id || (!edge.targetHandle && inputs.length === 1)))) continue;
    for (const out of sourceOutputs) {
      if (portTypesCompatible(out.type, input.type)) {
        return { source: newId, sourceHandle: out.id, target: targetNode!.id, targetHandle: input.id };
      }
    }
  }
  return null;
}
