import {describe,it,expect,vi} from 'vitest';
import {FlowGraphAgentToolRunner,type ToolExecutionContext} from '../../src/agent/FlowGraphAgentTools';
import {node,type FlowNode,type FlowEdge} from '../../src/ui/studio/model';
import {planGraph} from '../../src/runtime/GraphPlanner';
import fixture from '../fixtures/director-workflow-missing-ref-20261115.json';

function setup(initial:FlowNode[]=[],initialEdges:FlowEdge[]=[]){
 let nodes=initial,edges=initialEdges;
 const mutate=vi.fn(),approval=vi.fn().mockResolvedValue(false);
 const ctx:ToolExecutionContext={getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},getEdges:()=>edges,setEdges:f=>{edges=f(edges)},getActiveProject:()=>({projectId:'fixture-project'}),onRequestApproval:approval,onBeforeGraphMutation:mutate};
 const commit=vi.fn((next:FlowNode[],wires:FlowEdge[])=>{nodes=next;edges=wires;return true;});ctx.commitGraph=commit;
 return {runner:new FlowGraphAgentToolRunner(ctx),newTurn:()=>new FlowGraphAgentToolRunner(ctx),get nodes(){return nodes},get edges(){return edges},mutate,approval,commit};
}

describe('DirectorWorkflowArchitect — captured Chrome regression',()=>{
 it('auto-wires all twelve Ref edges from the exact captured second batch, across two independent turns',async()=>{
  const s=setup();
  const anchors=await s.runner.executeTool('build_workflow',fixture.anchorBatch);
  expect(anchors.success).toBe(true);expect(s.nodes).toHaveLength(4);expect(s.edges).toHaveLength(2);
  const turn2=s.newTurn();
  const built=await turn2.executeTool('build_workflow',fixture.failedBatch);
  expect(built.success,JSON.stringify(built)).toBe(true);
  expect(built.autoWiredRefCount).toBe(12);
  expect(s.nodes).toHaveLength(11);expect(s.edges).toHaveLength(20);
  for(const v of s.nodes.filter(n=>n.data.kind==='reference')){
   expect(s.edges.filter(e=>e.target===v.id&&e.targetHandle==='references').map(e=>e.source).sort()).toEqual([anchors.aliases.ci,anchors.aliases.ki].sort());
  }
  expect(await turn2.executeTool('validate_graph',{})).toMatchObject({valid:true,errors:[]});
  expect(s.commit).toHaveBeenCalledTimes(2);expect(s.mutate).toHaveBeenCalledTimes(2);
 });
 it('rejects ambiguous reference roles before commit, retaining all original canvas nodes and edges',async()=>{
  const s=setup();expect((await s.runner.executeTool('build_workflow',fixture.anchorBatch)).success).toBe(true);
  const duplicate={mode:'append' as const,nodes:[{alias:'pc',kind:'prompt',config:{prompt:'A second orange cat reference'}},{alias:'im',kind:'t2i',title:'Cat reference',config:{batchCount:'1'}}],edges:[{source:'pc',sourceHandle:'prompt',target:'im',targetHandle:'prompt'}]};
  expect((await s.runner.executeTool('build_workflow',duplicate)).success).toBe(true);
  const before=JSON.stringify([s.nodes,s.edges]);const count=s.commit.mock.calls.length;
  const result=await s.newTurn().executeTool('build_workflow',fixture.failedBatch);
  expect(result.success).toBe(false);
  expect(result.errors.some((e:any)=>e.code==='AMBIGUOUS_REFERENCE_SOURCE')).toBe(true);
  expect(JSON.stringify([s.nodes,s.edges])).toBe(before);expect(s.commit).toHaveBeenCalledTimes(count);
 });
 it('does not borrow unrelated sources or synthesize bindings without explicit role evidence',async()=>{
  const s=setup();await s.runner.executeTool('build_workflow',fixture.anchorBatch);
  const broken={...fixture.failedBatch,nodes:fixture.failedBatch.nodes.map(n=>n.kind==='reference'?{...n,config:{...n.config,prompt:'An alien ship using astronaut reference'}}:n)};
  const before=JSON.stringify([s.nodes,s.edges]);const result=await s.newTurn().executeTool('build_workflow',broken);
  expect(result.success).toBe(false);
  expect(result.errors.some((e:any)=>e.code==='REFERENCE_SOURCE_UNRESOLVED')).toBe(true);
  expect(JSON.stringify([s.nodes,s.edges])).toBe(before);
  expect(s.commit).toHaveBeenCalledTimes(1);
 });
 it('routes captured legacy batches through one compiled 30s plan, without duplicate mutations',async()=>{
  const s=setup();
  const plan=await s.runner.executeTool('plan_video_workflow',{intent:fixture.intent});
  expect(plan.success,JSON.stringify(plan)).toBe(true);
  expect(plan.shotCount).toBe(6);
  expect(s.nodes).toHaveLength(0);
  const built=await s.runner.executeTool('build_workflow',fixture.anchorBatch);
  expect(built).toMatchObject({success:true,changed:true,validated:true,recovery:'COMPILED_PLAN_APPLIED'});
  const second=await s.runner.executeTool('build_workflow',fixture.failedBatch);
  expect(second).toMatchObject({success:true,changed:false,alreadyApplied:true});
  expect(s.mutate).toHaveBeenCalledTimes(1);expect(s.commit).toHaveBeenCalledTimes(1);expect(built.atomic).toBe(true);
  expect(s.nodes).toHaveLength(plan.nodeCount);
  expect(s.edges).toHaveLength(plan.edgeCount);
  const refs=s.nodes.filter(n=>n.data.kind==='reference');
  expect(refs).toHaveLength(6);
  for(const v of refs)expect(s.edges.filter(e=>e.target===v.id&&e.targetHandle==='references')).toHaveLength(2);
  expect(planGraph(s.nodes.map(n=>({id:n.id,kind:n.data.kind})),s.edges.map(e=>({...e,sourceHandle:e.sourceHandle??undefined,targetHandle:e.targetHandle??undefined}))).cycles).toEqual([]);
  expect((await s.runner.executeTool('validate_graph',{})).valid).toBe(true);
 });
 it('falls back to generated identity for an absent ID but does not reuse an unrelated or unverified existing image',async()=>{
  const s=setup([node('7','t2i',0,0)]);
  const input={...fixture.intent,entities:fixture.intent.entities.map((e,i)=>({...e,referenceNodeId:i?'':'absent-image-123'}))};
  const plan=await s.runner.executeTool('plan_video_workflow',{intent:input});
  expect(plan.success).toBe(true);
  expect(plan.warnings.some((w:string)=>w.startsWith('REFERENCE_FALLBACK_GENERATED:'))).toBe(true);
  expect(plan.graph.nodes.filter((n:any)=>n.kind==='imageInput')).toHaveLength(0);
  const wrong={...input,entities:input.entities.map((e,i)=>({...e,referenceNodeId:i?'':'7'}))};
  expect(await s.runner.executeTool('plan_video_workflow',{intent:wrong})).toMatchObject({success:false,error:'UNVERIFIED_REFERENCE:cat'});
 });
 it('reuses explicit pending T2I anchors from the captured Chrome graph without treating them as verified media',async()=>{
  const s=setup();
  const a=await s.runner.executeTool('build_workflow',fixture.anchorBatch);
  expect(a.success).toBe(true);
  const intent={...fixture.intent,entities:fixture.intent.entities.map((e,i)=>({...e,referenceNodeId:a.aliases[i?'ki':'ci']}))};
  const plan=await s.runner.executeTool('plan_video_workflow',{intent});
  expect(plan.success,JSON.stringify(plan)).toBe(true);
  expect(plan.nodeCount).toBe(14);
  expect(plan.edgeCount).toBe(25);
  expect(plan.graph.nodes.filter((n:any)=>n.kind==='imageInput'||n.kind==='t2i')).toHaveLength(0);
  expect(plan.warnings.filter((w:string)=>w.startsWith('PENDING_REFERENCE_SOURCE:'))).toHaveLength(2);
  expect((await s.runner.executeTool('build_planned_video',{planId:plan.planId,mode:'replace'})).error).toBe('REPLACE_REQUIRES_SELF_CONTAINED_PLAN');
  const built=await s.runner.executeTool('build_planned_video',{planId:plan.planId,mode:'append'});
  expect(built.success,JSON.stringify(built)).toBe(true);
  expect(s.nodes).toHaveLength(18);expect(s.edges).toHaveLength(27);
  for(const v of s.nodes.filter(n=>n.data.kind==='reference')){
   expect(s.edges.filter(e=>e.target===v.id&&e.targetHandle==='references').map(e=>e.source).sort()).toEqual([a.aliases.ci,a.aliases.ki].sort());
  }
  expect((await s.runner.executeTool('validate_graph',{})).valid).toBe(true);
 });
 it('does not add duplicate reference edges to an explicitly wired shot',async()=>{
  const s=setup();const a=await s.runner.executeTool('build_workflow',fixture.anchorBatch);
  const batch={...fixture.failedBatch,edges:[...fixture.failedBatch.edges,...fixture.failedBatch.nodes.filter(n=>n.kind==='reference').map(n=>({source:'existing:'+a.aliases.ci,sourceHandle:'image',target:n.alias,targetHandle:'references'}))]};
  const result=await s.newTurn().executeTool('build_workflow',batch);
  expect(result.success).toBe(true);expect(result.autoWiredRefCount).toBe(0);
  expect(s.edges.filter(e=>e.targetHandle==='references')).toHaveLength(6);
 });
 it('normalizes empty optional shot fields emitted by the live gateway without weakening morph endpoints',async()=>{
  const s=setup();
  const a=await s.runner.executeTool('build_workflow',fixture.anchorBatch);
  const intent={...fixture.intent,entities:fixture.intent.entities.map((e,i)=>({...e,referenceNodeId:a.aliases[i?'ki':'ci']})),shots:fixture.intent.shots.map(x=>({...x,camera:'',audio:'',startFrame:'',endFrame:''}))};
  const plan=await s.runner.executeTool('plan_video_workflow',{intent});
  expect(plan.success,JSON.stringify(plan)).toBe(true);
  expect(plan.nodeCount).toBe(14);expect(plan.edgeCount).toBe(25);
  const morph={...intent,shots:intent.shots.map((x,i)=>i===0?{...x,boundary:'morph'}:x)};
  expect(await s.runner.executeTool('plan_video_workflow',{intent:morph})).toMatchObject({success:false,error:'MORPH_ENDPOINTS_REQUIRED'});
 });
 it('blocks incremental node edits and manual fallback after a failed plan, then permits one complete retry',async()=>{
  const s=setup();
  expect((await s.runner.executeTool('plan_video_workflow',{intent:{...fixture.intent,durationSeconds:60}})).success).toBe(false);
  expect(await s.runner.executeTool('build_workflow',fixture.anchorBatch)).toMatchObject({success:false,error:'COMPILED_PLAN_REQUIRED'});
  const plan=await s.runner.executeTool('plan_video_workflow',{intent:fixture.intent});
  expect(plan.success).toBe(true);expect(plan.atomic).toBe(true);
  expect(await s.runner.executeTool('add_node',{kind:'prompt'})).toMatchObject({success:false,error:'ATOMIC_PLAN_EDIT_BLOCKED'});
  expect(s.commit).not.toHaveBeenCalled();
  const b=await s.runner.executeTool('build_planned_video',{planId:plan.planId});
  expect(b).toMatchObject({success:true,atomic:true,autoWiredRefCount:0});
  expect(s.commit).toHaveBeenCalledTimes(1);
  expect(await s.runner.executeTool('connect_nodes',{})).toMatchObject({success:false,error:'ATOMIC_PLAN_EDIT_BLOCKED'});
 });
 it('rejects concurrent build and cancelled replace without committing any candidate',async()=>{
  const original=node('1','prompt',0,0,{config:{prompt:'Existing work'}});
  const s=setup([original]);
  let resolveApproval!:(v:boolean)=>void;
  s.approval.mockImplementationOnce(()=>new Promise<boolean>(resolve=>{resolveApproval=resolve;}));
  const plan=await s.runner.executeTool('plan_video_workflow',{intent:fixture.intent});
  const controller=new AbortController();
  const flight=s.runner.executeTool('build_planned_video',{planId:plan.planId,mode:'replace'},controller.signal);
  expect(await s.runner.executeTool('build_planned_video',{planId:plan.planId,mode:'replace'})).toMatchObject({success:false,error:'WORKFLOW_BUILD_IN_FLIGHT'});
  controller.abort();resolveApproval(true);
  expect(await flight).toMatchObject({success:false,error:'AGENT_ABORTED'});
  expect(s.commit).not.toHaveBeenCalled();expect(s.nodes).toEqual([original]);
 });
 it('does not mistake unrelated additional manual work for a duplicate legacy chunk',async()=>{
  const s=setup();
  const plan=await s.runner.executeTool('plan_video_workflow',{intent:fixture.intent});
  const unrelated={nodes:[{alias:'other',kind:'prompt',config:{prompt:'An unrelated film'}}],edges:[]};
  expect(await s.runner.executeTool('build_workflow',unrelated)).toMatchObject({success:false,error:'PLAN_APPLICATION_REQUIRED'});
  expect(s.mutate).not.toHaveBeenCalled();
  expect((await s.runner.executeTool('build_planned_video',{planId:plan.planId})).success).toBe(true);
  expect(await s.runner.executeTool('build_workflow',unrelated)).toMatchObject({success:false,error:'PLAN_ALREADY_APPLIED_REPLAN_REQUIRED'});
  expect(s.mutate).toHaveBeenCalledTimes(1);
 });
 it('aggregates malformed node/edge definitions without mutating or throwing',async()=>{
  const s=setup();
  const result=await s.runner.executeTool('build_workflow',{nodes:[{alias:'x',kind:'prompt',title:3},{alias:'y',kind:'t2v',config:{duration:{invalid:true}}}],edges:[null]});
  expect(result).toMatchObject({success:false,error:'INVALID_WORKFLOW_DEFINITION'});
  expect(result.errors.map((e:any)=>e.code)).toEqual(expect.arrayContaining(['INVALID_NODE_TITLE','INVALID_CONFIG_VALUE','INVALID_EDGE_DEFINITION']));
  expect(s.mutate).not.toHaveBeenCalled();
 });
 it('supports an explicit existing image source in append without guessing identity',async()=>{
  const s=setup();
  const a=await s.runner.executeTool('build_workflow',fixture.anchorBatch);
  const batch={...fixture.failedBatch,edges:[...fixture.failedBatch.edges,...fixture.failedBatch.nodes.filter(n=>n.kind==='reference').flatMap(n=>['ci','ki'].map(alias=>({source:'existing:'+a.aliases[alias],sourceHandle:'image',target:n.alias,targetHandle:'references'})))]};
  const result=await s.runner.executeTool('build_workflow',batch);
  expect(result.success,JSON.stringify(result)).toBe(true);
  expect(s.nodes).toHaveLength(11);
  expect(s.edges).toHaveLength(20);
  expect((await s.runner.executeTool('validate_graph',{})).valid).toBe(true);
 });
 it('rejects missing sockets even when an old download sink excludes passive leaves from execution scope',async()=>{
  const s=setup([node('1','prompt',0,0,{config:{prompt:'old'}}),node('2','t2i',200,0),node('3','download',400,0)],[{id:'old1',source:'1',sourceHandle:'prompt',target:'2',targetHandle:'prompt'},{id:'old2',source:'2',sourceHandle:'image',target:'3',targetHandle:'media'}]);
  const b=await s.runner.executeTool('build_workflow',{nodes:[{alias:'missing',kind:'reference',config:{prompt:'new visual'}}],edges:[]});
  expect(b.success).toBe(false);
  expect(b.errors.some((e:any)=>e.code==='MISSING_REQUIRED_INPUT')).toBe(true);
  expect(s.mutate).not.toHaveBeenCalled();
 });
 it('compiles Prompt -> Gemini Enhance -> Video natively when intent.enhancePrompts=true',async()=>{
  const s=setup();
  const plan=await s.runner.executeTool('plan_video_workflow',{intent:{...fixture.intent,enhancePrompts:true,enhanceStyle:'Cinematic'},autoBuild:true,buildMode:'replace'});
  expect(plan.success,JSON.stringify(plan)).toBe(true);
  expect(plan.autoBuilt).toBe(true);
  const geminiNodes=s.nodes.filter(n=>n.data.kind==='gemini');
  expect(geminiNodes).toHaveLength(fixture.intent.shots.length);
  for(const g of geminiNodes){
   expect(s.edges.some(e=>e.target===g.id && e.targetHandle==='prompt')).toBe(true);
   expect(s.edges.some(e=>e.source===g.id && e.sourceHandle==='enhancedPrompt' && e.targetHandle==='prompt')).toBe(true);
  }
  expect((await s.runner.executeTool('validate_graph',{})).valid).toBe(true);
 });
});
