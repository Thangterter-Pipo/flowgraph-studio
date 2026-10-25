import { describe,expect,it } from 'vitest';
import { buildCookingShortsWorkflow, EGG_FRIED_RICE_SHORTS } from '../../src/ui/studio/CookingShortsWorkflow';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { validateGraph } from '../../src/runtime/GraphValidator';
import { supportedKinds } from '../../src/runtime/executors';
import { portsForKind } from '../../src/ui/studio/ports';
import { registryModelResolver } from '../../src/runtime/registryModelResolver';
import { selectStitchClipDurations, planStitchTimeline } from '../../src/runtime/stitch/BrowserStitchEngine';

describe('Professional vertical cooking shorts',()=>{
 const graph=buildCookingShortsWorkflow();
 const stageCount=EGG_FRIED_RICE_SHORTS.stages.length;
 const durations=EGG_FRIED_RICE_SHORTS.stages.map(s=>s.seconds);
 it('is available as a single professional template, no separate short projects',()=>{
  expect(BUILTIN_TEMPLATES.some(t=>t.id===graph.id)).toBe(true);
  expect(stageCount).toBe(7);
  expect(graph.nodes.filter(n=>n.data.kind==='prompt')).toHaveLength(stageCount);
  expect(graph.nodes.filter(n=>n.data.kind==='t2v')).toHaveLength(stageCount);
  expect(graph.nodes.filter(n=>n.data.kind==='videoConcat')).toHaveLength(1);
  expect(graph.nodes.filter(n=>n.data.kind==='download')).toHaveLength(1);
 });
 it('validates all real input/output handles and portrait provider format',()=>{
  const report=validateGraph(graph.nodes.map(n=>({id:n.id,kind:n.data.kind,config:n.data.config,
   inputs:portsForKind(n.data.kind).inputs,outputs:portsForKind(n.data.kind).outputs})),graph.edges,
   {activeProject:{projectId:'test'},supportedKinds,modelResolver:registryModelResolver});
  expect(report.valid,JSON.stringify(report.errors)).toBe(true);
  for(const video of graph.nodes.filter(n=>n.data.kind==='t2v')){
   expect(video.data.config.aspectRatio).toContain('9:16');
   expect(video.data.config.duration).toBe('10 seconds');
  }
 });
 it('has individual timed actions, fixed cooking quantities and stable kitchen',()=>{
  const stageIds=EGG_FRIED_RICE_SHORTS.stages.map(s=>s.id);
  const clips=graph.edges.filter(e=>e.target.endsWith('-edit')&&e.targetHandle==='videos');
  expect(clips.map(e=>e.source.split('-').at(-1))).toEqual(stageIds);
  for(const stage of EGG_FRIED_RICE_SHORTS.stages){
   const prompt=graph.nodes.find(n=>n.id.endsWith('-p-'+stage.id));
   expect(prompt?.data.config.prompt).toContain(EGG_FRIED_RICE_SHORTS.styleBible);
   expect(prompt?.data.config.prompt).toContain(stage.cameraAndAction);
   expect(prompt?.data.config.prompt).toContain('first '+stage.seconds+' seconds');
  }
 });
 it('edits 7 ten-second clips into a real 40-second vertical timeline',()=>{
  const s=graph.nodes.find(n=>n.data.kind==='videoConcat');
  expect(s?.data.config).toMatchObject({expectedClipCount:'7',expectedDurationSeconds:'40',fps:'24',transition:'cut'});
  expect(JSON.parse(s!.data.config.clipDurationsSeconds)).toEqual(durations);
  const selected=selectStitchClipDurations(Array(7).fill(10.005),s!.data.config);
  expect(planStitchTimeline(selected,s!.data.config).duration).toBe(40);
 });
 it('rejects an unsupported length and invalid instruction instead of silently dropping steps',()=>{
  expect(()=>buildCookingShortsWorkflow({...EGG_FRIED_RICE_SHORTS,
   stages:EGG_FRIED_RICE_SHORTS.stages.slice(0,2)})).toThrow('3–18');
  expect(()=>buildCookingShortsWorkflow({...EGG_FRIED_RICE_SHORTS,
   stages:EGG_FRIED_RICE_SHORTS.stages.map((s,i)=>i? s:{...s,seconds:11})})).toThrow('0.5–10');
  expect(()=>buildCookingShortsWorkflow({...EGG_FRIED_RICE_SHORTS,
   stages:EGG_FRIED_RICE_SHORTS.stages.map((s,i)=>i? s:{...s,cameraAndAction:''})})).toThrow('complete');
  expect(()=>selectStitchClipDurations([10,10],{clipDurationsSeconds:'[3]'})).toThrow('match');
  expect(()=>selectStitchClipDurations([10,10],{clipDurationsSeconds:'[3,11]'})).toThrow('decoded source');
  expect(()=>selectStitchClipDurations([10,10],{clipDurationsSeconds:'{bad json'})).toThrow('JSON array');
 });
});
