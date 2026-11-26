import { describe,it,expect } from 'vitest';
import { WorkflowReconciler,semanticFingerprints,type WorkflowSnapshot,type DirectorPlan } from '../WorkflowReconciler';
import {node,type FlowNode,type FlowEdge,type FlowNodeData} from '../../ui/studio/model';
import {createRunReceipt,runNodeSignatures} from '../../ui/studio/workflowRunMode';
import type {RuntimeMediaRef} from '../../runtime/RuntimeValue';
const edge=(source:string,sourceHandle:string,target:string,targetHandle:string):FlowEdge=>({id:[source,sourceHandle,target,targetHandle].join('_'),source,sourceHandle,target,targetHandle});
const mk=(id:string,kind:string,overrides:Partial<FlowNodeData>={}):FlowNode=>node(id,kind,0,0,overrides);
function graph():WorkflowSnapshot{
 const nodes=[
 mk('1','prompt',{config:{prompt:'Old cat'},createdBy:'ai'}),
 mk('2','t2i',{createdBy:'ai'}),mk('3','prompt',{config:{prompt:'Old kitchen'},createdBy:'ai'}),mk('4','t2i',{createdBy:'ai'}),
 mk('5','prompt',{config:{prompt:'Cat reference'}}),mk('6','t2i'),mk('7','prompt',{config:{prompt:'Kitchen reference'}}),mk('8','t2i'),
 ...[9,11,13,15,17,19].map(i=>mk(String(i),'prompt',{config:{prompt:'Shot '+i}})),
 ...[10,12,14,16,18,20].map(i=>mk(String(i),'reference',{config:{model:'Omni 1.2 Flash',duration:'5 seconds',aspectRatio:'9:16'}})),
 mk('21','videoConcat'),mk('22','preview'),mk('23','download')];
 const edges=[edge('1','prompt','2','prompt'),edge('3','prompt','4','prompt'),edge('5','prompt','6','prompt'),edge('7','prompt','8','prompt')];
 for(const i of [10,12,14,16,18,20])edges.push(edge(String(i-1),'prompt',String(i),'prompt'),edge('6','image',String(i),'references'),edge('8','image',String(i),'references'),edge(String(i),'video','21','videos'));
 edges.push(edge('21','video','22','media'),edge('22','media','23','media'));
 const g={projectId:'p',revision:4,nodes,edges};
 const sig=runNodeSignatures(nodes,edges,'p');
 for(const n of nodes.filter(n=>['5','6','7','8'].includes(n.id))){
  n.data.status='success';
  if(n.data.kind==='prompt')n.data.runReceipt=createRunReceipt(sig.get(n.id)!,{prompt:{type:'text',value:n.data.config.prompt}});
  else {
   const media={provider:'GOOGLE_FLOW',type:'IMAGE',projectId:'p',mediaId:'image-verified-'+n.id} as const;
   n.data.result={type:'image',previewUrl:'blob:fixture-'+n.id,mediaId:media.mediaId,projectId:'p'};
   n.data.runReceipt=createRunReceipt(sig.get(n.id)!,{image:{type:'image',value:media as RuntimeMediaRef}});
  }
 }
 for(const n of nodes.filter(n=>['12','14','16','18','20'].includes(n.id))){
   n.data.status='success';n.data.result={type:'video',previewUrl:'blob:fixture-'+n.id,mediaId:'video-'+n.id,projectId:'p'};
 }
 return g;
}
function plan(g:WorkflowSnapshot,overrides:Partial<DirectorPlan>={}):DirectorPlan{return {mode:'optimize',nodes:g.nodes,edges:g.edges,managedNodeIds:g.nodes.map(n=>n.id),...overrides};}
describe('WorkflowReconciler',()=>{
 it('prunes exactly the obsolete two branches, preserving all seven media outputs',()=>{
  const g=graph();const before=structuredClone(g);
  const r=new WorkflowReconciler({managedNodeIds:['1','2','3','4']}).pruneOrphanNodes(g);
  expect(r.prunedNodeIds).toEqual(['1','2','3','4']);expect(r.prunedEdgeIds).toHaveLength(2);expect(r.cleanedGraph.nodes).toHaveLength(19);expect(r.cleanedGraph.edges).toHaveLength(28);
  expect(r.cleanedGraph.nodes.filter(n=>n.data.result)).toEqual(g.nodes.filter(n=>n.data.result));expect(g).toEqual(before);
 });
 it('preserves unowned and locked branches and ancestors of any media node',()=>{
  const g=graph();g.nodes.find(n=>n.id==='2')!.data.result={type:'image',previewUrl:'blob:old'};
  const r=new WorkflowReconciler({managedNodeIds:['1','2']}).pruneOrphanNodes(g);
  expect(r.prunedNodeIds).toEqual([]);
  expect(new WorkflowReconciler({managedNodeIds:['1','2'],force:true,preserveNodesWithMedia:false}).pruneOrphanNodes(g).prunedNodeIds).toEqual(['1','2']);
  g.nodes.find(n=>n.id==='2')!.data.locked=true;
  expect(new WorkflowReconciler({managedNodeIds:['1','2'],force:true,preserveNodesWithMedia:false}).pruneOrphanNodes(g).prunedNodeIds).toEqual([]);
 });
 it('requires an explicit sink and does not delete unknown ownership by default',()=>{
  const g=graph();delete g.nodes.find(n=>n.id==='4')!.data.createdBy;
  expect(new WorkflowReconciler().pruneOrphanNodes(g).prunedNodeIds).toEqual(['1','2']);
  const h={...g,nodes:g.nodes.filter(n=>!['21','22','23'].includes(n.id)),edges:g.edges.filter(e=>!['21','22','23'].includes(e.target)&&!['21','22','23'].includes(e.source))};
  expect(new WorkflowReconciler().pruneOrphanNodes(h).prunedNodeIds).toEqual([]);
 });
 it('reuses an equivalent verified anchor with resolved incoming IDs and preserves its receipt',()=>{
  const g=graph();const desired=structuredClone(g);
  const n=desired.nodes.find(n=>n.id==='6')!;n.id='new-anchor';
  for(const e of desired.edges){if(e.source==='6')e.source=n.id;if(e.target==='6')e.target=n.id;}
  const r=new WorkflowReconciler();const d=r.reconcileIntent(g,plan(desired,{managedNodeIds:g.nodes.map(n=>n.id)}));
  expect(d.nodesToAdd).toHaveLength(0);expect(d.nodesToDelete).toHaveLength(0);expect(d.reusedNodeIds).toContain('6');
  const out=r.applyDeltaWithRollback(g,d);expect(out.nodes.find(n=>n.id==='6')).toEqual(g.nodes.find(n=>n.id==='6'));
 });
 it('different refs do not hash or reuse as the same input, and stale media must be approved',()=>{
  const g=graph();const desired=structuredClone(g);
  desired.nodes.find(n=>n.id==='5')!.data.config.prompt='Different cat';
  expect(semanticFingerprints(g).get('6')).not.toBe(semanticFingerprints(desired).get('6'));
  expect(()=>new WorkflowReconciler().reconcileIntent(g,plan(desired))).toThrow('MEDIA_INVALIDATION_REQUIRES_APPROVAL');
  const r=new WorkflowReconciler();const d=r.reconcileIntent(g,plan(desired,{allowInvalidateMedia:true}));
  expect(d.invalidatedNodeIds).toEqual(expect.arrayContaining(['6','10','12','14','16','18','20','21','22','23']));
  expect(d.invalidatedNodeIds).not.toContain('8');
  const out=r.applyDeltaWithRollback(g,d);expect(out.nodes.find(n=>n.id==='6')!.data.result).toBeUndefined();
  expect(out.nodes.find(n=>n.id==='8')!.data.result).toEqual(g.nodes.find(n=>n.id==='8')!.data.result);
 });
 it('applies a cleanup delta atomically and rejects stale revision or invalid edges',()=>{
  const g=graph(),r=new WorkflowReconciler(),before=structuredClone(g);
  const d=r.reconcileIntent(g,plan(g,{prune:true,managedNodeIds:['1','2','3','4']}));
  const out=r.applyDeltaWithRollback(g,d);expect(out.nodes).toHaveLength(19);expect(out.edges).toHaveLength(28);expect(out.revision).toBe(5);
  expect(()=>r.applyDeltaWithRollback(out,d)).toThrow('STALE_GRAPH');
  const invalid=structuredClone(d);invalid.edgesToAdd.push(edge('missing','image','10','references'));invalid.edgeOrder.push(invalid.edgesToAdd.at(-1)!.id);
  expect(()=>r.applyDeltaWithRollback(g,invalid)).toThrow();expect(g).toEqual(before);
 });
 it('rejects attempts to remove rendered nodes without explicit force and pinned nodes even with force',()=>{
  const g=graph(),r=new WorkflowReconciler();g.nodes.find(n=>n.id==='6')!.data.pinned=true;
  const d=r.reconcileIntent(g,plan(g));d.nodesToDelete.push('6');d.force=true;
  expect(()=>r.applyDeltaWithRollback(g,d)).toThrow('PROTECTED_NODE_DELETE');
  const d2=r.reconcileIntent(g,plan(g));d2.nodesToDelete.push('8');
  expect(()=>r.applyDeltaWithRollback(g,d2)).toThrow('PROTECTED_NODE_DELETE');
 });
});
