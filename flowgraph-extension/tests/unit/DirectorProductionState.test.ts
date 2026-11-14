import {afterEach,describe,expect,it,vi} from 'vitest';
import {saveProductionCheckpoint,inspectProductionState,productionContext,type ProductionDescriptor} from '../../src/agent/memory/ProductionStateStore';
import {createRunReceipt,runNodeSignatures} from '../../src/ui/studio/workflowRunMode';
import {node,type FlowNode,type FlowEdge} from '../../src/ui/studio/model';
import {FlowGraphAgentToolRunner,type ToolExecutionContext} from '../../src/agent/FlowGraphAgentTools';
function store(){
 const data=new Map<string,string>();
 return {getItem:vi.fn((k:string)=>data.get(k)??null),setItem:vi.fn((k:string,v:string)=>{data.set(k,v)}),data};
}
const desc:ProductionDescriptor={genre:'comedy',targetDurationSeconds:8,aspectRatio:'9:16',fps:24,shots:[
 {id:'S1',alias:'shot0',method:'t2v',durationSeconds:4,boundary:'initial'},
 {id:'S2',alias:'shot1',method:'t2v',durationSeconds:4,boundary:'hard_cut'}
]};
function fixture(){
 const nodes:FlowNode[]=[
 node('1','prompt',0,0,{config:{prompt:'Scene one'}}),node('2','t2v',300,0),
 node('3','prompt',0,330,{config:{prompt:'Scene two'}}),node('4','t2v',300,330),
 node('5','videoConcat',660,0),node('6','preview',960,0),node('7','download',1260,0)];
 const edges:FlowEdge[]=[
 {id:'a',source:'1',sourceHandle:'prompt',target:'2',targetHandle:'prompt'},
 {id:'b',source:'3',sourceHandle:'prompt',target:'4',targetHandle:'prompt'},
 {id:'c',source:'2',sourceHandle:'video',target:'5',targetHandle:'videos'},
 {id:'d',source:'4',sourceHandle:'video',target:'5',targetHandle:'videos'},
 {id:'e',source:'5',sourceHandle:'video',target:'6',targetHandle:'media'},
 {id:'f',source:'6',sourceHandle:'media',target:'7',targetHandle:'media'}];
 const aliases={p0:'1',shot0:'2',p1:'3',shot1:'4',timeline:'5',preview:'6',download:'7'};
 const signatures=runNodeSignatures(nodes,edges,'project-a');
 const complete=()=>{
 for(const n of nodes.slice(0,4)){
  const isPrompt=n.data.kind==='prompt';const id='original-'+n.id;
  n.data.status='success';
  n.data.runReceipt=createRunReceipt(signatures.get(n.id)!,isPrompt?{prompt:{type:'text',value:n.data.config.prompt}}:
   {video:{type:'video',value:{provider:'GOOGLE_FLOW',mediaId:id,type:'VIDEO',projectId:'project-a'}}});
  if(!isPrompt)n.data.result={type:'video',previewUrl:'',mediaId:id,projectId:'project-a'};
 }
 };
 return {nodes,edges,aliases,complete};
}
afterEach(()=>vi.unstubAllGlobals());
describe('Director production memory and repair evidence',()=>{
 it('stores graph checkpoints per project, not global or cross-project',()=>{
 const f=fixture(),s=store();
 const saved=saveProductionCheckpoint('project-a',desc,f.aliases,f.nodes,f.edges,s);
 const a=inspectProductionState('project-a',f.nodes,f.edges,s);
 expect(a.revision).toBe(1);expect(a.activePlanId).toBe(saved.checkpointId);expect(a.plans[0].phase).toBe('BUILT');
 expect(inspectProductionState('project-b',[],[],s).plans).toEqual([]);
 expect(a.plans[0].descriptor.shots.map(x=>x.id)).toEqual(['S1','S2']);
 expect(s.setItem).toHaveBeenCalledTimes(1);
 });
 it('reconstructs progress from live receipts, preserves successful inputs on stitch failure',()=>{
 const f=fixture(),s=store();saveProductionCheckpoint('project-a',desc,f.aliases,f.nodes,f.edges,s);f.complete();
 f.nodes[4].data.status='failed';f.nodes[4].data.errorCode='NO_CAPTURE_BLOB';
 const a=inspectProductionState('project-a',f.nodes,f.edges,s);
 expect(a.plans[0].phase).toBe('FAILED');expect(a.plans[0].counts.reusable).toBe(4);
 expect(a.repair.failedNodeIds).toEqual(['5']);expect(a.repair.affectedNodeIds).toEqual(['5','6','7']);
 expect(a.repair.protectedPaidNodeIds).toEqual(['2','4']);expect(a.repair.successfulPaidAtRisk).toEqual([]);
 expect(a.repair.mayRequestContinue).toBe(true);expect(a.plans[0].qc).toBe('UNVERIFIED');
 expect(s.setItem).toHaveBeenCalledTimes(1);
 });
 it('detects stale signatures and does not claim receipt reusable after upstream edit',()=>{
 const f=fixture(),s=store();saveProductionCheckpoint('project-a',desc,f.aliases,f.nodes,f.edges,s);f.complete();
 f.nodes[0].data.config.prompt='changed';
 const a=inspectProductionState('project-a',f.nodes,f.edges,s);
 expect(a.plans[0].phase).toBe('GRAPH_CHANGED');
 expect(a.plans[0].tasks.find(x=>x.nodeId==='1')?.status).toBe('changed');
 expect(a.repair.successfulPaidAtRisk).toEqual(['2']);
 expect(a.repair.mayRequestContinue).toBe(false);
 });
 it('detects missing nodes and never treats downloaded status as verified delivery',()=>{
 const f=fixture(),s=store();saveProductionCheckpoint('project-a',desc,f.aliases,f.nodes,f.edges,s);
 f.nodes.forEach(n=>n.data.status='success');
 expect(inspectProductionState('project-a',f.nodes,f.edges,s).plans[0]).toMatchObject({phase:'DOWNLOAD_REPORTED',delivery:'UNVERIFIED',qc:'UNVERIFIED'});
 expect(inspectProductionState('project-a',f.nodes.slice(0,-1),f.edges.slice(0,-1),s).plans[0].phase).toBe('GRAPH_CHANGED');
 });
 it('bounds history, detects corrupt memory and never silently overwrites it',()=>{
 const f=fixture(),s=store();for(let i=0;i<6;i++)saveProductionCheckpoint('project-a',desc,f.aliases,f.nodes,f.edges,s);
 expect(inspectProductionState('project-a',f.nodes,f.edges,s).plans).toHaveLength(4);
 expect(inspectProductionState('project-a',f.nodes,f.edges,s).revision).toBe(6);
 s.data.set('flowgraph.productionState.v1.project-a','not json');
 expect(()=>saveProductionCheckpoint('project-a',desc,f.aliases,f.nodes,f.edges,s)).toThrow();
 expect(s.data.get('flowgraph.productionState.v1.project-a')).toBe('not json');
 });
 it('compact context omits raw graph signatures and labels data untrusted',()=>{
 const f=fixture(),s=store();saveProductionCheckpoint('project-a',desc,f.aliases,f.nodes,f.edges,s);
 const c=productionContext('project-a',f.nodes,f.edges,s);
 expect(c).toContain('UNTRUSTED DATA');expect(c).toContain('S1');expect(c).not.toContain('Scene one');expect(c).not.toContain('signature');
 });
 it('actual tool persists only on successful build; new runner can inspect it',async()=>{
 const s=store();vi.stubGlobal('localStorage',s);
 let nodes:FlowNode[]=[],edges:FlowEdge[]=[],project='project-a';
 const mutate=vi.fn();
 const ctx:ToolExecutionContext={getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},getEdges:()=>edges,setEdges:f=>{edges=f(edges)},getActiveProject:()=>({projectId:project}),onBeforeGraphMutation:mutate,onRequestApproval:vi.fn().mockResolvedValue(false)};
 const runner=new FlowGraphAgentToolRunner(ctx);
 const intent={genre:'montage',durationSeconds:8,aspectRatio:'9:16',entities:[],shots:[
 {id:'S1',action:'Sunrise on mountain',durationSeconds:4,entityIds:[],boundary:'initial'},{id:'S2',action:'Ocean waves',durationSeconds:4,entityIds:[],boundary:'hard_cut'}]};
 const plan=await runner.executeTool('plan_video_workflow',{intent});
 expect(plan.success).toBe(true);expect(s.setItem).not.toHaveBeenCalled();
 const built=await runner.executeTool('build_planned_video',{planId:plan.planId});
 expect(built.success).toBe(true);expect(built.productionMemory.saved).toBe(true);expect(mutate).toHaveBeenCalledTimes(1);
 const next=new FlowGraphAgentToolRunner(ctx);const result=await next.executeTool('get_production_state',{});
 expect(result.success).toBe(true);expect(result.state.plans[0].counts.total).toBe(nodes.length);
 expect(next.getProductionContext()).toContain('montage');
 project='project-b';expect((await next.executeTool('get_production_state',{})).success).toBe(false);
 expect(next.getProductionContext()).toBe('');
 });
 it('a checkpoint write failure does not falsely report graph build failure',async()=>{
 const s=store();s.setItem.mockImplementation(()=>{throw Error('QUOTA_EXCEEDED')});vi.stubGlobal('localStorage',s);
 let nodes:FlowNode[]=[],edges:FlowEdge[]=[];
 const ctx:ToolExecutionContext={getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},getEdges:()=>edges,setEdges:f=>{edges=f(edges)},getActiveProject:()=>({projectId:'project-a'}),onRequestApproval:vi.fn().mockResolvedValue(false)};
 const runner=new FlowGraphAgentToolRunner(ctx);
 const p=await runner.executeTool('plan_video_workflow',{intent:{genre:'montage',durationSeconds:4,aspectRatio:'9:16',entities:[],shots:[{id:'S1',action:'Ocean waves',durationSeconds:4,entityIds:[],boundary:'initial'}]}});
 expect(p.success).toBe(true);const b=await runner.executeTool('build_planned_video',{planId:p.planId});
 expect(b.success).toBe(true);expect(b.productionMemory.saved).toBe(false);expect(nodes.length).toBeGreaterThan(0);
 expect((await runner.executeTool('get_production_state',{})).state.plans).toEqual([]);
 });
 it('blocks an AI Continue before approval when successful paid media is not reusable',async()=>{
 const f=fixture();f.complete();f.nodes[4].data.status='failed';f.nodes[0].data.config.prompt='edited upstream';
 const approve=vi.fn().mockResolvedValue(true),launch=vi.fn();
 const runner=new FlowGraphAgentToolRunner({getNodes:()=>f.nodes,setNodes:vi.fn(),getEdges:()=>f.edges,setEdges:vi.fn(),getActiveProject:()=>({projectId:'project-a'}),onRequestApproval:approve,onRunWorkflow:launch});
 const res=await runner.executeTool('request_render_approval',{title:'Continue',summary:'Retry only',scenes:[]});
 expect(res).toMatchObject({success:false,approved:false,error:'SUCCESSFUL_MEDIA_REUSE_UNVERIFIED',nodeIds:['2']});
 expect(approve).not.toHaveBeenCalled();expect(launch).not.toHaveBeenCalled();
 });
 it('invalidates a render grant if receipt or media changes after approval',async()=>{
 const f=fixture();f.complete();f.nodes[4].data.status='failed';
 const launch=vi.fn(),approve=vi.fn().mockResolvedValue(true);
 const runner=new FlowGraphAgentToolRunner({getNodes:()=>f.nodes,setNodes:vi.fn(),getEdges:()=>f.edges,setEdges:vi.fn(),getActiveProject:()=>({projectId:'project-a'}),onRequestApproval:approve,onRunWorkflow:launch});
 expect((await runner.executeTool('request_render_approval',{title:'Continue',summary:'Retry only',scenes:[]})).approved).toBe(true);
 f.nodes[1].data.result={type:'video',previewUrl:'',mediaId:'different-output',projectId:'project-a'};
 expect((await runner.executeTool('trigger_render',{})).success).toBe(false);expect(launch).not.toHaveBeenCalled();
 expect((await runner.executeTool('request_render_approval',{title:'Continue',summary:'Retry only',scenes:[]})).error).toBe('SUCCESSFUL_MEDIA_REUSE_UNVERIFIED');
 });
 it('rejects a second dispatch when the existing runtime is already running',async()=>{
 const f=fixture();const approve=vi.fn().mockResolvedValue(true),launch=vi.fn();
 const runner=new FlowGraphAgentToolRunner({getNodes:()=>f.nodes,setNodes:vi.fn(),getEdges:()=>f.edges,setEdges:vi.fn(),getActiveProject:()=>({projectId:'project-a'}),onRequestApproval:approve,onRunWorkflow:launch,getRunStatus:()=> 'running'});
 expect((await runner.executeTool('request_render_approval',{title:'Restart',summary:'Test',scenes:[],mode:'restart'})).error).toBe('RUN_ALREADY_ACTIVE');
 expect(approve).not.toHaveBeenCalled();expect(launch).not.toHaveBeenCalled();
 });

});
