import {describe,it,expect,vi} from 'vitest';
import {composeDirectorContext,loadDirectorSkills,MAX_SKILL_CHARS} from '../../src/agent/context/ContextComposer';
import {skillRegistry} from '../../src/agent/skills/registry';
import {compileVideoIntent} from '../../src/agent/planner/WorkflowPlanner';
import {FlowGraphAgentToolRunner,type ToolExecutionContext} from '../../src/agent/FlowGraphAgentTools';
import {node,type FlowNode,type FlowEdge} from '../../src/ui/studio/model';

const baseline={genre:'montage',durationSeconds:8,aspectRatio:'9:16',fps:24,entities:[],shots:[
{id:'S1',action:'Wide shot of mountain at sunrise.',durationSeconds:4,entityIds:[],boundary:'initial'},
{id:'S2',action:'Ocean wave breaks on a rocky shore.',durationSeconds:4,entityIds:[],boundary:'hard_cut'}
]};
const comedy={...baseline,genre:'comedy',entities:[{id:'BIMO',description:'Round orange cartoon cat, small blue jacket.',consistency:'strict'}],shots:baseline.shots.map((s,i)=>({...s,entityIds:['BIMO'],action:i?'Bimo reacts to spicy food.':'Bimo confidently tastes food.'}))};
function setup(initial:FlowNode[]=[]){
 let nodes=initial,edges:FlowEdge[]=[];
 const approval=vi.fn().mockResolvedValue(false);
 const mutation=vi.fn();
 const ctx:ToolExecutionContext={getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},getEdges:()=>edges,setEdges:f=>{edges=f(edges)},getActiveProject:()=>({projectId:'project-a'}),onRequestApproval:approval,onBeforeGraphMutation:mutation};
 return {runner:new FlowGraphAgentToolRunner(ctx),get nodes(){return nodes},get edges(){return edges},approval,mutation};
}
describe('Director OS modular routing and graph planner',()=>{
 it('registers 18 distinct skills and keeps greetings core-only',()=>{
  expect(Object.keys(skillRegistry)).toHaveLength(18);
  const c=composeDirectorContext('Xin chào');
  expect(c.route).toBe('chat');expect(c.loaded).toEqual([]);expect(c.systemPrompt).not.toContain('Round orange');
  expect(c.systemPrompt).not.toContain('CURRENT EXECUTABLE NODE CATALOG');
 });
 it('routes comedy, montage, morph and repair differently',()=>{
  expect(composeDirectorContext('Tạo phim hài về hai nhân vật Bimo và Naya').loaded).toContain('character-consistency');
  expect(composeDirectorContext('Tạo video phong cảnh montage').loaded).not.toContain('character-consistency');
  expect(composeDirectorContext('Tạo video căn nhà biến hình').loaded).toContain('motion-continuity');
  const r=composeDirectorContext('Sửa lỗi NO_CAPTURE_BLOB');
  expect(r.route).toBe('repair');expect(r.loaded).toContain('error-diagnosis');expect(r.loaded).not.toContain('screenwriting');
 });
 it('enforces skill allowlist, deduplication and budget',()=>{
  expect(()=>loadDirectorSkills(['fake'])).toThrow();
  expect(loadDirectorSkills(['screenwriting'],new Set(['screenwriting'])).loaded).toEqual([]);
  expect(loadDirectorSkills(Object.keys(skillRegistry)).chars).toBeLessThanOrEqual(MAX_SKILL_CHARS);
  expect(loadDirectorSkills(['character-consistency'],new Set(),10).deferred).toEqual(['character-consistency']);
 });
 it('builds a montage from independent T2V and ordered cut timeline',()=>{
  const p=compileVideoIntent(baseline,'project-a');
  expect(p.methods).toEqual(['t2v','t2v']);
  expect(p.nodes.find(n=>n.kind==='videoConcat')?.config).toMatchObject({transition:'cut',fps:'24',clipDurationsSeconds:'[4,4]'});
  expect(p.edges.filter(e=>e.target==='timeline').map(e=>e.source)).toEqual(['shot0','shot1']);
 });
 it('uses one shared reference instead of duplicate characters',()=>{
  const p=compileVideoIntent(comedy,'project-a');
  expect(p.methods.every(x=>x==='reference'||x==='i2v')).toBe(true);
  expect(p.nodes.filter(n=>n.alias==='anchor0')).toHaveLength(1);
  expect(p.edges.filter(e=>e.source==='anchor0'&&e.targetHandle==='references')).toHaveLength(2);
 });
 it('uses actual frame extraction for continuous action',()=>{
  const p=compileVideoIntent({...baseline,shots:[baseline.shots[0],{...baseline.shots[1],boundary:'continuous'}]},'project-a');
  expect(p.methods).toEqual(['t2v','i2v']);
  expect(p.nodes.some(n=>n.kind==='videoLastFrame')).toBe(true);
  expect(p.edges).toContainEqual({source:'shot0',sourceHandle:'video',target:'shot1frame',targetHandle:'video'});
  expect(p.edges).toContainEqual({source:'shot1frame',sourceHandle:'image',target:'shot1',targetHandle:'image'});
 });
 it('uses two keyframes for controlled morph',()=>{
  const p=compileVideoIntent({...baseline,durationSeconds:8,shots:[{...baseline.shots[0],durationSeconds:8,boundary:'morph',startFrame:'Old house',endFrame:'Renovated house'}]},'project-a');
  expect(p.methods).toEqual(['interpolation']);
  expect(p.edges.map(e=>e.targetHandle)).toContain('startImage');
  expect(p.edges.map(e=>e.targetHandle)).toContain('endImage');
 });
 it('rejects incorrect timeline, mixed crossfades and unverified references',()=>{
  expect(()=>compileVideoIntent({...baseline,durationSeconds:10},'project-a')).toThrow('TIMELINE_DURATION_MISMATCH');
  expect(()=>compileVideoIntent({...baseline,durationSeconds:12,shots:[...baseline.shots,{...baseline.shots[0],id:'S3',boundary:'crossfade'}]},'project-a')).toThrow('MIXED_CROSSFADE_UNSUPPORTED');
  expect(()=>compileVideoIntent({...comedy,entities:[{...comedy.entities[0],referenceNodeId:'bad'}]},'project-a')).toThrow('UNVERIFIED_REFERENCE');
 });
 it('normalizes absent optional references but rejects non-string and unverified IDs',()=>{
  for(const referenceNodeId of [null,'','   ']){
   const p=compileVideoIntent({...comedy,entities:[{...comedy.entities[0],referenceNodeId}]},'project-a');
   expect(p.nodes.find(n=>n.alias==='anchor0')?.kind).toBe('t2i');
  }
  expect(()=>compileVideoIntent({...comedy,entities:[{...comedy.entities[0],referenceNodeId:123}]},'project-a')).toThrow('INVALID_REFERENCE_NODE');
  expect(()=>compileVideoIntent({...comedy,entities:[{...comedy.entities[0],referenceNodeId:'invented-node'}]},'project-a')).toThrow('UNVERIFIED_REFERENCE');
 });
 it('plans without mutations then applies through real graph validator',async()=>{
  const s=setup();
  const p=await s.runner.executeTool('plan_video_workflow',{intent:baseline});
  expect(p.success).toBe(true);expect(s.nodes).toHaveLength(0);
  const b=await s.runner.executeTool('build_planned_video',{planId:p.planId});
  expect(b.success,b.message).toBe(true);expect(b.validated).toBe(true);
  expect(s.nodes).toHaveLength(p.nodeCount);expect(s.mutation).toHaveBeenCalledTimes(1);
  expect((await s.runner.executeTool('validate_graph',{})).valid).toBe(true);
  expect((await s.runner.executeTool('build_planned_video',{planId:p.planId})).success).toBe(false);
 });
 it('validates actual strict and continuation plans through build tool',async()=>{
  for(const input of [comedy,{...baseline,shots:[baseline.shots[0],{...baseline.shots[1],boundary:'continuous'}]}]){
   const s=setup();const p=await s.runner.executeTool('plan_video_workflow',{intent:input});
   expect(p.success,p.error).toBe(true);
   const b=await s.runner.executeTool('build_planned_video',{planId:p.planId});
   expect(b.success,JSON.stringify(b)).toBe(true);
   expect((await s.runner.executeTool('validate_graph',{})).valid).toBe(true);
  }
 });
 it('requires replace approval and preserves old canvas',async()=>{
  const initial=node('1','prompt',0,0,{config:{prompt:'preserve existing'}});
  const s=setup([initial]);const p=await s.runner.executeTool('plan_video_workflow',{intent:baseline});
  const b=await s.runner.executeTool('build_planned_video',{planId:p.planId,mode:'replace'});
  expect(b.success).toBe(false);expect(s.nodes[0]).toEqual(initial);expect(s.approval).toHaveBeenCalledTimes(1);expect(s.mutation).not.toHaveBeenCalled();
 });
 it('selects models and resolution by qualityTarget (draft vs standard vs master)',()=>{
  const eightSec={...comedy,durationSeconds:16,shots:comedy.shots.map(s=>({...s,durationSeconds:8}))};
  const draft=compileVideoIntent({...eightSec,qualityTarget:'draft'},'project-a');
  expect(draft.nodes.find(n=>n.alias==='anchor0')?.config.model).toBe('🍌 Nano Banana 2 Lite');
  expect(draft.nodes.find(n=>n.alias==='shot0')?.config).toMatchObject({model:'Omni 1.2 Flash',resolution:'360p'});
  const master=compileVideoIntent({...eightSec,qualityTarget:'master'},'project-a');
  expect(master.nodes.find(n=>n.alias==='anchor0')?.config.model).toBe('🍌 Nano Banana 2');
  expect(master.nodes.find(n=>n.alias==='shot0')?.config).toMatchObject({model:'Veo 3.1 - Lite',resolution:'720p'});
 });
 it('warns on per-shot background music in multi-shot workflows but allows diegetic SFX',()=>{
  const withBgm=compileVideoIntent({...baseline,shots:[
   {...baseline.shots[0],audio:'Soft acoustic background music melody'},
   {...baseline.shots[1],audio:'Ocean waves crashing, seagull SFX'},
  ]},'project-a');
  expect(withBgm.warnings.some(w=>w.includes('S1: avoid per-shot background music'))).toBe(true);
  expect(withBgm.warnings.some(w=>w.includes('S2: avoid per-shot background music'))).toBe(false);
  const singleShot=compileVideoIntent({...baseline,durationSeconds:4,shots:[{...baseline.shots[0],audio:'Soft background music'}]},'project-a');
  expect(singleShot.warnings.some(w=>w.includes('avoid per-shot background music'))).toBe(false);
 });
 it('auto-compacts verbose entity/style descriptors within 1150 chars while failing closed on oversized core action',()=>{
  const longDesc='A very distinctive ginger tabby cat chef wearing a tall crisp white toque hat, miniature embroidered linen apron, bright emerald green eyes, and soft striped fur '.repeat(4);
  const longStyle='Stylized 3D Pixar-grade lighting with warm morning rim glow, volumetric dust motes, shallow depth of field, and rich tactile textures '.repeat(3);
  const compactedPlan=compileVideoIntent({
   ...comedy,
   style:longStyle,
   entities:[
    {id:'CHEF_CAT',description:longDesc,consistency:'strict'},
    {id:'SOUS_MOUSE',description:longDesc,consistency:'strict'},
   ],
   shots:comedy.shots.map(s=>({...s,entityIds:['CHEF_CAT','SOUS_MOUSE']})),
  },'project-a');
  const shotPrompt=compactedPlan.nodes.find(n=>n.alias==='shot0p')?.config.prompt??'';
  expect(shotPrompt.length).toBeGreaterThan(0);
  expect(shotPrompt.length).toBeLessThanOrEqual(1150);
  expect(shotPrompt).toContain('CHEF_CAT:');
  expect(shotPrompt).toContain('SOUS_MOUSE:');
  expect(compactedPlan.warnings.some(w=>w.includes('auto-compacted'))).toBe(true);
  const oversizedPlan=compileVideoIntent({
   ...baseline,
   durationSeconds:4,
   shots:[{...baseline.shots[0],action:'A'.repeat(700),camera:'B'.repeat(550)}],
  },'project-a');
  const oversizedPrompt=String(oversizedPlan.nodes.find(n=>n.alias==='shot0p')?.config.prompt??'');
  expect(oversizedPrompt).toContain('A'.repeat(700));
  expect(oversizedPrompt).toContain('B'.repeat(550));
 });
});
