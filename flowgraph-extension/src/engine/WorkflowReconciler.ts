import type { FlowNode, FlowEdge } from '../ui/studio/model';
import { portsForKind } from '../ui/studio/ports';
import { validateGraph } from '../runtime/GraphValidator';
import { planGraph } from '../runtime/GraphPlanner';
import { buildRunModePlan } from '../ui/studio/workflowRunMode';

export interface WorkflowSnapshot {
  projectId: string;
  revision: number;
  nodes: FlowNode[];
  edges: FlowEdge[];
}
export interface DirectorPlan {
  mode: 'create' | 'update' | 'extend' | 'replace' | 'repair' | 'optimize';
  /** Full desired graph for the managed scope, including retained dependencies. */
  nodes: FlowNode[];
  edges: FlowEdge[];
  /** Explicitly authorized scope; never infer ownership from a title. */
  managedNodeIds: string[];
  prune?: boolean;
  force?: boolean;
  allowInvalidateMedia?: boolean;
}
export interface WorkflowDelta {
  projectId: string;
  baseRevision: number;
  baseIdentity: string;
  nodesToAdd: FlowNode[];
  nodesToUpdate: FlowNode[];
  nodesToDelete: string[];
  edgesToAdd: FlowEdge[];
  edgesToRemove: string[];
  /** Complete desired edge order (concat and other ordered inputs depend on it). */
  edgeOrder: string[];
  nodeIdMap: Record<string,string>;
  reusedNodeIds: string[];
  invalidatedNodeIds: string[];
  force: boolean;
  allowInvalidateMedia: boolean;
}
export interface ReconcilerOptions {
  preserveNodesWithMedia?: boolean;
  /** Explicit cleanup scope, e.g. confirmed obsolete AI-owned branches. */
  managedNodeIds?: readonly string[];
  sinkNodeIds?: readonly string[];
  force?: boolean;
}
const clone = <T>(x:T):T => structuredClone(x);
const stable = (x:unknown):string => JSON.stringify(x,(_k,v:unknown)=>
  v && typeof v==='object' && !Array.isArray(v) && Object.getPrototypeOf(v)===Object.prototype
    ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)) : v);
const identity = (g:WorkflowSnapshot) => stable(g);
const binding = (e:FlowEdge) => stable([e.source,e.sourceHandle??null,e.target,e.targetHandle??null]);
const localKey = (n:FlowNode) => stable([n.data.kind,config(n)]);
const incomingKey=(id:string,edges:FlowEdge[],remap?:Map<string,string>)=>stable(edges.filter(e=>e.target===id).map(e=>[remap?.get(e.source)??e.source,e.sourceHandle??null,e.targetHandle??null]));
// A compact non-cryptographic index; never sufficient on its own to authorize reuse.
function hashKey(value:string):string {
  let hash=0xcbf29ce484222325n;
  for(let i=0;i<value.length;i++){hash^=BigInt(value.charCodeAt(i));hash=BigInt.asUintN(64,hash*0x100000001b3n);}
  return hash.toString(16).padStart(16,'0');
}
const config = (n:FlowNode) => Object.fromEntries(Object.entries(n.data.config??{})
  .filter(([k])=>!['signedPreviewUrl','transientUrl','flowMode'].includes(k)));
const hasAsset = (n:FlowNode) => Boolean(n.data.status==='success'||n.data.result||n.data.runReceipt||n.data.config?.mediaId||
  n.data.config?.assetId||n.data.config?.previewUrl);
const locked = (n:FlowNode) => n.data.locked===true||n.data.pinned===true;
const owned = (n:FlowNode) => n.data.createdBy==='ai' || n.data.createdBy==='system';
const fail = (code:string):never => { throw new Error(code); };

function assertShape(g:WorkflowSnapshot):void {
  if(!g.projectId||!Number.isSafeInteger(g.revision)||g.revision<0)fail('INVALID_SNAPSHOT');
  if(g.nodes.some(n=>n.data.status==='running'||n.data.status==='queued'))fail('WORKFLOW_RUNTIME_BUSY');
  const ids=new Set(g.nodes.map(n=>n.id));
  if(ids.size!==g.nodes.length||g.nodes.some(n=>!n.id))fail('DUPLICATE_NODE_ID');
  const edgeIds=new Set<string>(),keys=new Set<string>();
  for(const e of g.edges){
    if(!e.id||edgeIds.has(e.id)||keys.has(binding(e)))fail('DUPLICATE_EDGE');
    if(!ids.has(e.source)||!ids.has(e.target))fail('DANGLING_EDGE');
    edgeIds.add(e.id);keys.add(binding(e));
  }
}
function validate(g:WorkflowSnapshot):void {
  assertShape(g);
  const nodes=g.nodes.map(n=>({id:n.id,kind:n.data.kind,config:n.data.config,...portsForKind(n.data.kind)}));
  const r=validateGraph(nodes,g.edges,{activeProject:{projectId:g.projectId}});
  if(!r.valid)fail('GRAPH_VALIDATION_FAILED:'+r.errors.map(e=>e.code).join(','));
}
function closure(roots:Iterable<string>,edges:FlowEdge[],reverse:boolean):Set<string>{
  const adjacency=new Map<string,string[]>();
  for(const e of edges){
    const a=reverse?e.target:e.source,b=reverse?e.source:e.target;
    const list=adjacency.get(a)??[];list.push(b);adjacency.set(a,list);
  }
  const seen=new Set(roots),queue=[...seen];
  for(let i=0;i<queue.length;i++)for(const next of adjacency.get(queue[i])??[])
    if(!seen.has(next)){seen.add(next);queue.push(next);}
  return seen;
}
/** Canonical dependency fingerprints. Exact local configuration and resolved input identities are checked separately.
 * Ordered references and project identity are significant. */
export function semanticFingerprints(g:WorkflowSnapshot):Map<string,string>{
  assertShape(g);
  const plan=planGraph(g.nodes.map(n=>({id:n.id,kind:'semantic'})),g.edges.map(e=>({
    ...e,sourceHandle:e.sourceHandle??undefined,targetHandle:e.targetHandle??undefined
  })));
  if(plan.cycles.length)fail('CYCLIC_DEPENDENCY_DETECTED');
  const byId=new Map(g.nodes.map(n=>[n.id,n]));
  const incomingByTarget=new Map<string,FlowEdge[]>();
  for(const e of g.edges){
    const list=incomingByTarget.get(e.target);
    if(list)list.push(e);
    else incomingByTarget.set(e.target,[e]);
  }
  const out=new Map<string,string>();
  for(const id of plan.order){
    const n=byId.get(id)!;
    out.set(id,hashKey(stable([g.projectId,n.data.kind,config(n),(incomingByTarget.get(id)??[])
      .map(e=>[e.sourceHandle,e.targetHandle,out.get(e.source)])])));
  }
  return out;
}
function invalidate(n:FlowNode):FlowNode{
  return {...n,data:{...n.data,status:'idle',result:undefined,runReceipt:undefined,
    cacheHit:false,errorCode:undefined,errorMessage:undefined,errorRetryable:undefined,diagnosticId:undefined}};
}

export class WorkflowReconciler {
  constructor(private readonly options:ReconcilerOptions={}){}
  private protected(n:FlowNode,force=false):boolean{
    return locked(n)||(hasAsset(n)&&!(force&&this.options.preserveNodesWithMedia===false));
  }
  pruneOrphanNodes(graph:WorkflowSnapshot):{cleanedGraph:WorkflowSnapshot;prunedNodeIds:string[];prunedEdgeIds:string[]}{
    assertShape(graph);
    semanticFingerprints(graph);
    const scope=new Set(this.options.managedNodeIds??graph.nodes.filter(owned).map(n=>n.id));
    const explicit=graph.nodes.filter(n=>['download','export'].includes(n.data.kind)||n.data.isOutput===true).map(n=>n.id);
    const sinks=this.options.sinkNodeIds??(explicit.length?explicit:graph.nodes.filter(n=>['videoConcat','stitch'].includes(n.data.kind)&&!graph.edges.some(e=>e.source===n.id)).map(n=>n.id));
    if(!sinks.length) return {cleanedGraph:clone(graph),prunedNodeIds:[],prunedEdgeIds:[]};
    const known=new Set(graph.nodes.map(n=>n.id));
    if([...scope].some(id=>!known.has(id)))fail('UNKNOWN_MANAGED_NODE');
    if(sinks.some(id=>!known.has(id)))fail('UNKNOWN_SINK');
    const roots=[...sinks,...graph.nodes.filter(n=>!scope.has(n.id)||this.protected(n,this.options.force===true)).map(n=>n.id)];
    const reachable=closure(roots,graph.edges,true);
    const removed=new Set(graph.nodes.filter(n=>scope.has(n.id)&&!reachable.has(n.id)).map(n=>n.id));
    const prunedEdgeIds=graph.edges.filter(e=>removed.has(e.source)||removed.has(e.target)).map(e=>e.id);
    const cleanedGraph=clone({...graph,nodes:graph.nodes.filter(n=>!removed.has(n.id)),
      edges:graph.edges.filter(e=>!removed.has(e.source)&&!removed.has(e.target))});
    validate(cleanedGraph);
    return {cleanedGraph,prunedNodeIds:[...removed],prunedEdgeIds};
  }
  reconcileIntent(currentGraph:WorkflowSnapshot,intentPlan:DirectorPlan):WorkflowDelta{
    const current=clone(currentGraph);
    assertShape(current);
    if(intentPlan.mode==='create'&&current.nodes.length)fail('CREATE_REQUIRES_EMPTY_GRAPH');
    const desired:WorkflowSnapshot={...current,nodes:clone(intentPlan.nodes),edges:clone(intentPlan.edges)};
    assertShape(desired);
    const oldKeys=semanticFingerprints(current),newKeys=semanticFingerprints(desired);
    const desiredOrder=planGraph(desired.nodes.map(n=>({id:n.id,kind:'semantic'})),desired.edges.map(e=>({...e,sourceHandle:e.sourceHandle??undefined,targetHandle:e.targetHandle??undefined}))).order;
    const desiredById=new Map(desired.nodes.map(n=>[n.id,n]));
    const old=new Map(current.nodes.map(n=>[n.id,n]));
    const scope=new Set(intentPlan.managedNodeIds);
    if([...scope].some(id=>!old.has(id)))fail('UNKNOWN_MANAGED_NODE');
    const reusable=new Set(buildRunModePlan('continue',current.nodes,current.edges,current.projectId).reuse);
    const index=new Map<string,FlowNode[]>();
    for(const n of current.nodes){const key=oldKeys.get(n.id)!;const list=index.get(key)??[];list.push(n);index.set(key,list);}
    const mapped=new Map<string,string>(),claimed=new Set<string>();
    // First reserve explicit identities, then match only uniquely equivalent verified nodes.
    for(const n of desired.nodes)if(old.has(n.id)){mapped.set(n.id,n.id);claimed.add(n.id);}
    for(const desiredId of desiredOrder){
      const n=desiredById.get(desiredId)!;
      if(mapped.has(n.id))continue;
      const equivalent=(index.get(newKeys.get(n.id)!)??[]).filter(o=>!claimed.has(o.id)&&scope.has(o.id)&&
        oldKeys.get(o.id)===newKeys.get(n.id)&&localKey(o)===localKey(n)&&
        incomingKey(o.id,current.edges)===incomingKey(n.id,desired.edges,mapped)&&
        (!n.data.semanticKey||n.data.semanticKey===o.data.semanticKey));
      const candidates=equivalent.filter(o=>reusable.has(o.id)||(!hasAsset(o)&&o.data.status!=='running'&&o.data.status!=='queued'&&o.data.status!=='success'));
      if(candidates.length>1||(!candidates.length&&equivalent.length))fail('AMBIGUOUS_OR_UNVERIFIED_REUSE:'+n.id);
      if(candidates.length===1){mapped.set(n.id,candidates[0].id);claimed.add(candidates[0].id);}
      else {mapped.set(n.id,n.id);claimed.add(n.id);}
    }
    const nextNodes=desired.nodes.map(n=>{
      const id=mapped.get(n.id)!;const o=old.get(id);
      if(o&&localKey(o)===localKey(n)&&incomingKey(o.id,current.edges)===incomingKey(n.id,desired.edges,mapped))return clone(o);
      if(o&&(!scope.has(id)||locked(o)))fail('PROTECTED_NODE_UPDATE:'+id);
      // New nodes must not bring fabricated execution evidence.
      return invalidate({...n,id,data:{...n.data,createdBy:o?.data.createdBy??'ai',locked:o?.data.locked,pinned:o?.data.pinned}});
    });
    const nextIds=new Set(nextNodes.map(n=>n.id));
    // Preserve unmentioned nodes outside managed scope and all protected media.
    for(const o of current.nodes)if(!nextIds.has(o.id)&&(!scope.has(o.id)||
      intentPlan.mode==='extend'||this.protected(o,intentPlan.force===true))){
      nextNodes.push(clone(o));nextIds.add(o.id);
    }
    const protectedAncestors=closure(nextNodes.filter(n=>old.has(n.id)&&(!scope.has(n.id)||this.protected(old.get(n.id)!,intentPlan.force===true))).map(n=>n.id),current.edges,true);
    for(const o of current.nodes)if(protectedAncestors.has(o.id)&&!nextIds.has(o.id)){nextNodes.push(clone(o));nextIds.add(o.id);}
    const desiredTargets=new Set(desired.nodes.map(n=>mapped.get(n.id)!));
    const nextEdges=desired.edges.map(e=>({...e,source:mapped.get(e.source)!,target:mapped.get(e.target)!}));
    const keys=new Set(nextEdges.map(binding));
    for(const e of current.edges){
      if(!nextIds.has(e.source)&&nextIds.has(e.target)&&!desiredTargets.has(e.target))
        fail('PROTECTED_DEPENDENCY:'+e.source);
      if(!nextIds.has(e.source)||!nextIds.has(e.target)||keys.has(binding(e)))continue;
      if(!desiredTargets.has(e.target)||!scope.has(e.target)){
        nextEdges.push(clone(e));keys.add(binding(e));
      }
    }
    // Existing edge identity wins when a binding is unchanged.
    const oldByBinding=new Map(current.edges.map(e=>[binding(e),e]));
    let candidate:WorkflowSnapshot={...current,nodes:nextNodes,edges:nextEdges.map(e=>clone(oldByBinding.get(binding(e))??e))};
    assertShape(candidate);
    semanticFingerprints(candidate);
    const candidateById=new Map(candidate.nodes.map(n=>[n.id,n]));
    const changed=current.nodes.filter(n=>nextIds.has(n.id)&&(localKey(n)!==localKey(candidateById.get(n.id)!)||incomingKey(n.id,current.edges)!==incomingKey(n.id,candidate.edges))).map(n=>n.id);
    const invalidated=closure(changed,[...current.edges,...candidate.edges],false);
    candidate.nodes=candidate.nodes.map(n=>{
      const o=old.get(n.id);
      if(!o||!invalidated.has(n.id))return n;
      if(locked(o)||(!scope.has(n.id)&&(localKey(o)!==localKey(n)||incomingKey(n.id,current.edges)!==incomingKey(n.id,candidate.edges))))fail('PROTECTED_NODE_UPDATE:'+n.id);
      if(hasAsset(o)&&!intentPlan.allowInvalidateMedia)fail('MEDIA_INVALIDATION_REQUIRES_APPROVAL:'+n.id);
      return invalidate(n);
    });
    if(intentPlan.prune)candidate=new WorkflowReconciler({...this.options,managedNodeIds:candidate.nodes.filter(n=>scope.has(n.id)||!old.has(n.id)).map(n=>n.id),
      force:intentPlan.force===true}).pruneOrphanNodes(candidate).cleanedGraph;
    validate(candidate);
    const after=new Map(candidate.nodes.map(n=>[n.id,n]));
    const oldEdges=new Map(current.edges.map(e=>[e.id,e]));
    const afterEdges=new Map(candidate.edges.map(e=>[e.id,e]));
    const removedEdges=current.edges.filter(e=>!afterEdges.has(e.id)||stable(afterEdges.get(e.id))!==stable(e)).map(e=>e.id);
    const delta:WorkflowDelta={projectId:current.projectId,baseRevision:current.revision,baseIdentity:identity(current),
      nodesToAdd:candidate.nodes.filter(n=>!old.has(n.id)),nodesToUpdate:candidate.nodes.filter(n=>old.has(n.id)&&stable(old.get(n.id))!==stable(n)),
      nodesToDelete:current.nodes.filter(n=>!after.has(n.id)).map(n=>n.id),
      edgesToAdd:candidate.edges.filter(e=>!oldEdges.has(e.id)||stable(oldEdges.get(e.id))!==stable(e)),
      edgesToRemove:removedEdges,edgeOrder:candidate.edges.map(e=>e.id),
      nodeIdMap:Object.fromEntries(mapped),
      reusedNodeIds:candidate.nodes.filter(n=>old.has(n.id)&&stable(old.get(n.id))===stable(n)).map(n=>n.id),
      invalidatedNodeIds:[...invalidated].filter(id=>after.has(id)),
      force:intentPlan.force===true,allowInvalidateMedia:intentPlan.allowInvalidateMedia===true};
    return clone(delta);
  }
  applyDeltaWithRollback(currentGraph:WorkflowSnapshot,delta:WorkflowDelta):WorkflowSnapshot{
    // Pure transaction: the caller's original graph remains untouched on any error.
    assertShape(currentGraph);
    if(currentGraph.projectId!==delta.projectId||currentGraph.revision!==delta.baseRevision||
      identity(currentGraph)!==delta.baseIdentity)fail('STALE_GRAPH');
    const original=clone(currentGraph);
    const nodes=new Map(original.nodes.map(n=>[n.id,n]));
    const edges=new Map(original.edges.map(e=>[e.id,e]));
    for(const id of delta.nodesToDelete){
      const n=nodes.get(id);
      if(!n||this.protected(n,delta.force&&this.options.force===true))fail('PROTECTED_NODE_DELETE:'+id);
      nodes.delete(id);
    }
    for(const n of delta.nodesToUpdate){
      const previous=nodes.get(n.id);
      if(!previous||locked(previous))throw new Error('PROTECTED_NODE_UPDATE:'+n.id);
      if(hasAsset(previous)&&stable([previous.data.result,previous.data.runReceipt,previous.data.config?.mediaId])!==stable([n.data.result,n.data.runReceipt,n.data.config?.mediaId])&&
        !delta.allowInvalidateMedia)fail('MEDIA_INVALIDATION_REQUIRES_APPROVAL:'+n.id);
      nodes.set(n.id,clone(n));
    }
    for(const n of delta.nodesToAdd){
      if(nodes.has(n.id)||n.data.result||n.data.runReceipt||n.data.status==='success')fail('INVALID_NEW_NODE:'+n.id);
      nodes.set(n.id,clone(n));
    }
    for(const id of delta.edgesToRemove)if(!edges.delete(id))fail('UNKNOWN_EDGE:'+id);
    for(const e of delta.edgesToAdd){if(edges.has(e.id))fail('DUPLICATE_EDGE');edges.set(e.id,clone(e));}
    if(delta.edgeOrder.length!==edges.size||new Set(delta.edgeOrder).size!==edges.size||
      delta.edgeOrder.some(id=>!edges.has(id)))fail('INVALID_EDGE_ORDER');
    const next:WorkflowSnapshot={...original,revision:original.revision+1,nodes:[...nodes.values()],
      edges:delta.edgeOrder.map(id=>edges.get(id)!)};
    validate(next);
    // Ensure no forged delta can keep stale successful outputs after config/input changes.
    const originalById=new Map(original.nodes.map(o=>[o.id,o]));
    const after=new Map(next.nodes.map(n=>[n.id,n]));
    const affected=closure(original.nodes.filter(n=>after.has(n.id)&&(localKey(n)!==localKey(after.get(n.id)!)||incomingKey(n.id,original.edges)!==incomingKey(n.id,next.edges))).map(n=>n.id),
      [...original.edges,...next.edges],false);
    for(const n of next.nodes)if(affected.has(n.id)){
      const prior=originalById.get(n.id);
      if(prior&&locked(prior))fail('PROTECTED_NODE_UPDATE:'+n.id);
      if(prior&&hasAsset(prior)&&!delta.allowInvalidateMedia)fail('MEDIA_INVALIDATION_REQUIRES_APPROVAL:'+n.id);
      if(n.data.result||n.data.runReceipt||n.data.status==='success')fail('STALE_EXECUTION_EVIDENCE:'+n.id);
    }
    return next;
  }
}
export default WorkflowReconciler;
