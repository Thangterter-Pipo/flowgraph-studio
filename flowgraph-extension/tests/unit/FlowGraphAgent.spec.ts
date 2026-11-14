import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
import {FlowGraphAgent} from '../../src/agent/FlowGraphAgent';
import type {ToolExecutionContext} from '../../src/agent/FlowGraphAgentTools';
import type {FlowNode,FlowEdge} from '../../src/ui/studio/model';
import fixture from '../fixtures/director-workflow-missing-ref-20261115.json';

class TestStorage {
 private values=new Map<string,string>();
 getItem(k:string){return this.values.get(k)??null}
 setItem(k:string,v:string){this.values.set(k,v)}
 removeItem(k:string){this.values.delete(k)}
}
const tool=(name:string,args:unknown,id:string)=>({message:{role:'assistant',tool_calls:[{type:'function',id,function:{name,arguments:JSON.stringify(args)}}]}});
const done={message:{role:'assistant',content:'Workflow complete.'}};
const unresolvedBatch={...fixture.failedBatch,nodes:fixture.failedBatch.nodes.map(n=>n.kind==='reference'?{...n,config:{...n.config,prompt:'An astronaut reference not present in the project'}}:n)};
function setup(){
 let nodes:FlowNode[]=[],edges:FlowEdge[]=[];
 const onStep=vi.fn(),mutate=vi.fn(),render=vi.fn();
 const ctx:ToolExecutionContext={getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},getEdges:()=>edges,setEdges:f=>{edges=f(edges)},getActiveProject:()=>({projectId:'fixture-project'}),onBeforeGraphMutation:mutate,onRequestApproval:vi.fn().mockResolvedValue(false),onRunWorkflow:render};
 const agent=new FlowGraphAgent(ctx,{onStep,maxTurns:10});
 const chat=vi.spyOn((agent as any).client,'chat').mockRejectedValue(Error('UNEXPECTED_LLM_CALL'));
 return {agent,chat,onStep,mutate,render,get nodes(){return nodes},get edges(){return edges}};
}
beforeEach(()=>vi.stubGlobal('localStorage',new TestStorage()));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()});

describe('FlowGraphAgent — captured build failure completion gate',()=>{
 it('does not report complete after an unresolved reference batch and validation of the old anchors',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('build_workflow',fixture.anchorBatch,'a'))
   .mockResolvedValueOnce(tool('build_workflow',unresolvedBatch,'b'))
   .mockResolvedValueOnce(tool('validate_graph',{},'c')).mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(result.success).toBe(false);
  expect(s.agent.getStatus()).toBe('error');
  expect(s.nodes).toHaveLength(4);
  expect(s.edges).toHaveLength(2);
  expect(s.onStep.mock.calls.some(([x])=>x.type==='success')).toBe(false);
  expect(s.render).not.toHaveBeenCalled();
 });
 it('recovers exact captured intent and legacy chunks; validates once and commits once',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('plan_video_workflow',{intent:fixture.intent},'p'))
   .mockResolvedValueOnce(tool('build_workflow',fixture.anchorBatch,'a'))
   .mockResolvedValueOnce(tool('build_workflow',fixture.failedBatch,'b'))
   .mockResolvedValueOnce(tool('validate_graph',{},'c')).mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(result.success,result.error).toBe(true);
  expect(s.agent.getStatus()).toBe('success');
  expect(s.mutate).toHaveBeenCalledTimes(1);
  expect(s.nodes.filter(n=>n.data.kind==='reference')).toHaveLength(6);
  expect(s.render).not.toHaveBeenCalled();
 });
 it('keeps the planner error and blocks a partial manual anchor commit after plan failure',async()=>{
  const s=setup();
  const invalid={...fixture.intent,durationSeconds:31};
  s.chat.mockResolvedValueOnce(tool('plan_video_workflow',{intent:invalid},'p'))
   .mockResolvedValueOnce(tool('build_workflow',fixture.anchorBatch,'a'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v')).mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(result.success).toBe(false);
  expect(result.error).toContain('TIMELINE_DURATION_MISMATCH');
  expect(s.nodes).toHaveLength(0);expect(s.mutate).not.toHaveBeenCalled();
 });
 it('does not clear a failed shot batch with an unrelated successful manual build',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('build_workflow',fixture.anchorBatch,'a'))
   .mockResolvedValueOnce(tool('build_workflow',unresolvedBatch,'b'))
   .mockResolvedValueOnce(tool('build_workflow',{nodes:[{alias:'extra',kind:'prompt',config:{prompt:'unrelated'}}],edges:[]},'x'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v')).mockResolvedValueOnce(done);
  expect((await s.agent.runPrompt('Tạo video hoạt hình 30 giây')).success).toBe(false);
 });
 it('requires post-commit validation rather than accepting a candidate receipt alone',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('plan_video_workflow',{intent:fixture.intent},'p'))
   .mockResolvedValueOnce(tool('build_workflow',fixture.anchorBatch,'a')).mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(result.success).toBe(false);
  expect(result.error).toContain('validate_graph');
  expect(s.render).not.toHaveBeenCalled();
 });
});
