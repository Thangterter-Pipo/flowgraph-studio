import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {FlowGraphAgentToolRunner,type ToolExecutionContext} from '../../src/agent/FlowGraphAgentTools';
import {saveStoryDna,loadStoryDnas,compileStoryDnaToVideoIntent} from '../../src/agent/story/UniversalStoryEngine';
import {composeDirectorContext} from '../../src/agent/context/ContextComposer';
import type {Screenplay} from '../../src/agent/screenplay/ScriptQualityGate';
import type {FlowNode,FlowEdge} from '../../src/ui/studio/model';
const story=()=>({id:'dna:process',story:{theme:'Clay preparation',genre:'process',characters:[],setting:'Workshop',initial_state:'Clay raw',actions:['Shape clay','Dry clay'],outcome:'Dry clay'},structure:{type:'process_asmr' as const,beats:[{id:'a',phase:'initial' as const,summary:'Shape the wet clay',characterIds:[]},{id:'b',phase:'outcome' as const,summary:'Show the dry clay after a time cut',characterIds:[]}]},presentation:{duration:8,aspect_ratio:'16:9' as const}});
function setup(){
 let nodes:FlowNode[]=[],edges:FlowEdge[]=[];
 const mutation=vi.fn(),approval=vi.fn().mockResolvedValue(true),render=vi.fn();
 const ctx:ToolExecutionContext={getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},getEdges:()=>edges,setEdges:f=>{edges=f(edges)},getActiveProject:()=>({projectId:'creative-a'}),onRequestApproval:approval,onBeforeGraphMutation:mutation,onRunWorkflow:render};
 return {runner:new FlowGraphAgentToolRunner(ctx),ctx,mutation,approval,render,get nodes(){return nodes},get edges(){return edges}};
}
const script=():Screenplay=>({version:1,brief:'Clay preparation',audience:'General',message:'Show the process',initialState:[{key:'clay',value:'wet'}],finalState:[{key:'clay',value:'dry'}],shots:[
{shotId:'a',sceneId:'workshop',beatIds:['a'],purpose:'Shape',preconditions:[{key:'clay',value:'wet'}],changes:[{key:'clay',before:'wet',after:'shaped'}],acceptanceCriteria:['Shaped clay visible'],visualStart:'wet clay lump on wooden board',visualEnd:'shaped clay bowl on wooden board',cinematography:{scale:'close-up',movement:'static',angle:'overhead'}},
{shotId:'b',sceneId:'workshop',beatIds:['b'],purpose:'Dry',preconditions:[{key:'clay',value:'shaped'}],changes:[{key:'clay',before:'shaped',after:'dry'}],acceptanceCriteria:['Dry clay visible'],timeJump:'after drying',visualStart:'shaped dry clay bowl',visualEnd:'dry clay bowl on wooden board',cinematography:{scale:'medium close-up',movement:'static'}}]});
beforeEach(()=>{const mem=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>mem.get(k)??null,setItem:(k:string,v:string)=>mem.set(k,v),removeItem:(k:string)=>mem.delete(k)});});
afterEach(()=>vi.unstubAllGlobals());
describe('Authoring runtime and continuity gate',()=>{
 it('compiles from saved Story DNA and blocks missing screenplay without canvas mutations',async()=>{
  const s=setup();const d=await s.runner.executeTool('save_story_dna',story());expect(d.success).toBe(true);
  const p=await s.runner.executeTool('plan_video_workflow',{storyDnaId:d.dna.id});expect(p.success).toBe(true);expect(p.buildable).toBe(false);expect(p.compiledIntent.shots.map((x:{id:string})=>x.id)).toEqual(['a','b']);
  expect((await s.runner.executeTool('build_planned_video',{planId:p.planId})).error).toBe('SCRIPT_QUALITY_GATE_BLOCKED');expect(s.mutation).not.toHaveBeenCalled();expect(s.nodes).toEqual([]);
 });
 it('normalizes JSON-encoded intent and screenplay then builds a validated graph without rendering',async()=>{
  const s=setup();const saved=await s.runner.executeTool('save_story_dna',story());expect(saved.success).toBe(true);
  const intent=compileStoryDnaToVideoIntent(saved.dna);
  const p=await s.runner.executeTool('plan_video_workflow',{storyDnaId:saved.dna.id,intent:JSON.stringify({...intent,shots:JSON.stringify(intent.shots)}),screenplay:JSON.stringify(script())});
  expect(p.success,JSON.stringify(p)).toBe(true);expect(p.normalizedCount).toBe(3);expect(p.scriptReport.status,JSON.stringify(p.scriptReport)).toBe('PASS');
  const b=await s.runner.executeTool('build_planned_video',{planId:p.planId});expect(b.success,JSON.stringify(b)).toBe(true);
  expect((await s.runner.executeTool('validate_graph',{})).valid).toBe(true);expect(s.approval).not.toHaveBeenCalled();expect(s.render).not.toHaveBeenCalled();
 });
 it('rejects malformed explicit intent even with saved DNA and invalidates prior plan',async()=>{
  const s=setup();await s.runner.executeTool('save_story_dna',story());const p=await s.runner.executeTool('plan_video_workflow',{screenplay:script()});expect(p.buildable).toBe(true);
  const invalid=await s.runner.executeTool('plan_video_workflow',{intent:'not JSON',screenplay:script()});
  expect(invalid).toMatchObject({success:false,error:'INVALID_TOOL_ARGUMENT_TYPE',argumentPath:'arguments.intent',expectedType:'object'});
  expect((await s.runner.executeTool('build_planned_video',{planId:p.planId})).success).toBe(false);expect(s.nodes).toEqual([]);expect(s.render).not.toHaveBeenCalled();
 });
 it('returns exact AtomicActionSpec field diagnostics rather than a generic quality error',async()=>{
  const s=setup();await s.runner.executeTool('save_story_dna',story());
  const invalid={...script(),atomicActions:[{action:'Shape clay',minimumSeconds:2}]};
  const p=await s.runner.executeTool('plan_video_workflow',{screenplay:invalid});
  expect(p.buildable).toBe(false);
  const issue=p.scriptReport.issues.find((issue:{code:string})=>issue.code==='INVALID_ATOMIC_ACTIONS');
  expect(issue.detail).toContain('screenplay.atomicActions[0].actionId');
  expect(issue.detail).toContain('screenplay.atomicActions[0].requiredVisibleEvidence');
  expect(issue.detail).toContain('screenplay.atomicActions[0].unknownFields');
  expect(s.nodes).toEqual([]);expect(s.render).not.toHaveBeenCalled();
 });
 it('does not clear invalid structured plans after three passes or dropping the screenplay',async()=>{
  const s=setup();await s.runner.executeTool('save_story_dna',story());const invalid=script();invalid.shots[1].changes[0].before='wet';
  for(let i=0;i<3;i++){const p=await s.runner.executeTool('plan_video_workflow',{screenplay:invalid});expect(p.buildable).toBe(false);expect(p.selfReviewRequired).toBe(true);expect((await s.runner.executeTool('build_planned_video',{planId:p.planId})).success).toBe(false);}
  const p=await s.runner.executeTool('plan_video_workflow',{intent:compileStoryDnaToVideoIntent(loadStoryDnas('creative-a')[0])});expect(p.buildable).toBe(false);
  expect((await s.runner.executeTool('trigger_render',{})).success).toBe(false);expect(s.render).not.toHaveBeenCalled();expect(s.mutation).not.toHaveBeenCalled();
 });
 it('applies visible states and structured cinematography to actual compiled prompts, then persists the validated script',async()=>{
  const s=setup();await s.runner.executeTool('save_story_dna',story());const p=await s.runner.executeTool('plan_video_workflow',{screenplay:script()});
  expect(p.scriptReport.status,JSON.stringify(p.scriptReport)).toBe('PASS');expect(p.buildable).toBe(true);
  const b=await s.runner.executeTool('build_planned_video',{planId:p.planId});expect(b.success,JSON.stringify(b)).toBe(true);expect(b.productionMemory.saved).toBe(true);
  const prompt=s.nodes.filter(n=>n.data.kind==='prompt').map(n=>n.data.config.prompt).join(' ');
  expect(prompt).toContain('wet clay lump on wooden board');expect(prompt).toContain('shaped clay bowl on wooden board');expect(prompt).toContain('close-up');expect(prompt).toContain('locked-off camera');expect(s.render).not.toHaveBeenCalled();
  const reopened=new FlowGraphAgentToolRunner(s.ctx);const state=await reopened.executeTool('get_production_state',{});expect(state.state.plans[0].descriptor.creative.report.status).toBe('PASS');expect(state.state.plans[0].descriptor.creative.storyDnaId).toBe('dna:process');expect(reopened.getProductionContext()).not.toContain('wet clay lump on wooden board');
 });
 it('rejects stale story after planning',async()=>{
  const s=setup();await s.runner.executeTool('save_story_dna',story());const p=await s.runner.executeTool('plan_video_workflow',{screenplay:script()});expect(p.buildable).toBe(true);
  const changed=story();changed.story.theme='Changed';saveStoryDna(changed,'creative-a');expect((await s.runner.executeTool('build_planned_video',{planId:p.planId})).error).toBe('STALE_STORY_DNA_REPLAN_REQUIRED');expect(s.mutation).not.toHaveBeenCalled();
 });
 it('isolates same story ID and system context between projects',async()=>{
  saveStoryDna(story(),'creative-a');const other=story();other.story.theme='PRIVATE_OTHER_PROJECT';saveStoryDna(other,'creative-b');
  expect(loadStoryDnas('creative-a')[0].story.theme).toBe('Clay preparation');expect(loadStoryDnas('creative-b')[0].story.theme).toBe('PRIVATE_OTHER_PROJECT');
  const ctx=composeDirectorContext('Tao video ve gom',false,'creative-a');expect(ctx.systemPrompt).toContain('Clay preparation');expect(ctx.systemPrompt).not.toContain('PRIVATE_OTHER_PROJECT');
  const s=setup();const otherOnly=story();otherOnly.id='dna:other';saveStoryDna(otherOnly,'creative-b');expect((await s.runner.executeTool('plan_video_workflow',{storyDnaId:'dna:other'})).error).toBe('STORY_DNA_NOT_FOUND_IN_PROJECT');
 });
 it('preserves requested duration, explicit empty cast and actual previous shot cast',()=>{
  const input=story();const d=saveStoryDna(input,'creative-a');expect(()=>compileStoryDnaToVideoIntent(d,{durationSeconds:40})).toThrow('STORY_DURATION_REQUIRES_EXPLICIT_REPLAN');
  expect(compileStoryDnaToVideoIntent(d).shots.every(s=>s.entityIds.length===0)).toBe(true);
 });
});
