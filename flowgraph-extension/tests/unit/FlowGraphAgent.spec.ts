import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
import {FlowGraphAgent,isExplicitNoRenderPrompt} from '../../src/agent/FlowGraphAgent';
import {AGENT_TOOLS,type ToolExecutionContext} from '../../src/agent/FlowGraphAgentTools';
import {node,type FlowNode,type FlowEdge} from '../../src/ui/studio/model';
import fixture from '../fixtures/director-workflow-missing-ref-20261115.json';

// Preserve the captured legacy fixture. Success-path tests use a corrected
// candidate with explicit character DNA, keeping its original anchor topology.
const reviewedIntent={...fixture.intent,entities:fixture.intent.entities.map(e=>e.id==='cat'?{...e,anchorMode:'single_hero',dna:{face:'Green eyes, orange tabby markings',wardrobe:'Cream apron',proportions:'Chubby cat, white belly'}}:e)};

class TestStorage {
 private values=new Map<string,string>();
 getItem(k:string){return this.values.get(k)??null}
 setItem(k:string,v:string){this.values.set(k,v)}
 removeItem(k:string){this.values.delete(k)}
}
const tool=(name:string,args:unknown,id:string)=>({message:{role:'assistant' as const,tool_calls:[{type:'function' as const,id,function:{name,arguments:JSON.stringify(args)}}]}});
const done={message:{role:'assistant' as const,content:'Workflow complete.'}};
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
 it('forces the missing plan after premature validation and final prose on an empty canvas',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('validate_graph',{},'early'))
   .mockResolvedValueOnce(done)
   .mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p'))
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-1'},'b'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v'))
   .mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Tạo video mèo nấu cá kho. Chỉ dựng workflow và validate_graph, không render.');
  const diagnostics=s.onStep.mock.calls.filter(([x])=>x.type==='tool_result').map(([x])=>({name:x.toolName,success:x.toolResult?.success,buildable:x.toolResult?.buildable,selfReviewRequired:x.toolResult?.selfReviewRequired,scriptStatus:x.toolResult?.scriptReport?.status,warnings:x.toolResult?.actionableWarnings,error:x.toolResult?.error,phase:x.toolResult?.phase}));
  expect(result.success,result.error+' '+JSON.stringify(diagnostics)).toBe(true);
  expect(s.nodes.length).toBeGreaterThan(0);
  expect(s.onStep.mock.calls.some(([x])=>x.toolResult?.error==='COMPLETION_GATE_ORDER_BLOCKED')).toBe(true);
  expect(s.render).not.toHaveBeenCalled();
 });
 it('rejects the original sparse-DNA plan until a corrected review receipt exists',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('plan_video_workflow',{intent:fixture.intent},'p1'))
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-1'},'early'))
   .mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p2'))
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-2'},'b'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v'))
   .mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(result.success,result.error).toBe(true);
  expect(s.mutate).toHaveBeenCalledTimes(1);
  expect(s.onStep.mock.calls.some(([x])=>x.toolResult?.error==='COMPLETION_GATE_ORDER_BLOCKED')).toBe(true);
 });
 it('retries a blocked screenplay on a normal video request even when the model stops with prose',async()=>{
  const s=setup();
  const bad={intent:reviewedIntent,screenplay:{}};
  s.chat.mockResolvedValueOnce(tool('plan_video_workflow',bad,'p1'))
   .mockResolvedValueOnce(done)
   .mockResolvedValueOnce(tool('plan_video_workflow',bad,'p2'))
   .mockResolvedValueOnce(tool('plan_video_workflow',bad,'p3'))
   .mockResolvedValueOnce(tool('plan_video_workflow',bad,'p4'));
  const result=await s.agent.runPrompt('Tạo video mèo nấu cá kho');
  expect(result.success).toBe(false);
  expect(result.error).toContain('INVALID_SCREENPLAY');
  expect(s.chat).toHaveBeenCalledTimes(5);
  expect(s.mutate).not.toHaveBeenCalled();
  expect(s.render).not.toHaveBeenCalled();
 });
 it('does not report complete after an unresolved reference batch and validation of the old anchors',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('build_workflow',fixture.anchorBatch,'a'))
   .mockResolvedValueOnce(tool('build_workflow',unresolvedBatch,'b'))
   .mockResolvedValueOnce(tool('validate_graph',{},'c')).mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(result.success).toBe(false);
  expect(s.agent.getStatus()).toBe('error');
  // The engine now rejects legacy partial builds before a reviewed plan.
  expect(s.nodes).toHaveLength(0);
  expect(s.edges).toHaveLength(0);
  expect(s.onStep.mock.calls.some(([x])=>x.type==='success')).toBe(false);
  expect(s.render).not.toHaveBeenCalled();
 });
 it('recovers exact captured intent and legacy chunks; validates once and commits once',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p'))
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
  const invalid={...reviewedIntent,durationSeconds:31};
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
  s.chat.mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p'))
   .mockResolvedValueOnce(tool('build_workflow',fixture.anchorBatch,'a')).mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(result.success).toBe(false);
  expect(result.error).toContain('validate_graph');
  expect(s.render).not.toHaveBeenCalled();
 });
 it('clears recoverable non-build tool error (e.g. update_film_bible) once a subsequent retry succeeds',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p'))
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-1'},'b'))
   .mockResolvedValueOnce(tool('update_film_bible',{section:'project',expectedRevision:999,fields:{title:'Wrong Rev'}},'u1'))
   .mockResolvedValueOnce(tool('update_film_bible',{section:'project',expectedRevision:0,fields:{title:'Right Rev'}},'u2'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v'))
   .mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(result.success,result.error).toBe(true);
  expect(s.agent.getStatus()).toBe('success');
 });
 it('applies effectiveServiceTier on build and re-anchors identity on validate_graph without false WORKFLOW_GRAPH_CHANGED_AFTER_BUILD',async()=>{
  let nodes:FlowNode[]=[],edges:FlowEdge[]=[];
  const ctx:ToolExecutionContext={
   getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},
   getEdges:()=>edges,setEdges:f=>{edges=f(edges)},
   getActiveProject:()=>({projectId:'fixture-project'}),
   getEffectiveServiceTier:()=>'SERVICE_TIER_ADVANCED',
   onRequestApproval:vi.fn().mockResolvedValue(true),
   onRunWorkflow:vi.fn(),
  };
  const agent=new FlowGraphAgent(ctx,{maxTurns:10});
  const chat=vi.spyOn((agent as any).client,'chat')
   .mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p'))
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-1'},'b'))
   .mockResolvedValueOnce(tool('auto_layout',{},'l'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v'))
   .mockResolvedValueOnce(done);
  const result=await agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(chat).toHaveBeenCalled();
  expect(result.success,result.error).toBe(true);
  expect(nodes.some(n=>n.data.config.serviceTier==='SERVICE_TIER_ADVANCED')).toBe(true);
 });
 it('allows chat and run-status inspection while workflow is running but blocks canvas mutations',async()=>{
  let nodes:FlowNode[]=[],edges:FlowEdge[]=[];
  const ctx:ToolExecutionContext={
   getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},
   getEdges:()=>edges,setEdges:f=>{edges=f(edges)},
   getActiveProject:()=>({projectId:'fixture-project'}),
   getRunStatus:()=>'running',
   getRunFeedback:()=>'Đang render shot 1/3',
   onRequestApproval:vi.fn().mockResolvedValue(false),
  };
  const agent=new FlowGraphAgent(ctx,{maxTurns:6});
  vi.spyOn((agent as any).client,'chat')
   .mockResolvedValueOnce(tool('get_run_status',{},'s1'))
   .mockResolvedValueOnce({message:{role:'assistant',content:'Workflow đang render shot 1/3.'}});
  const chatRes=await agent.runPrompt('Tiến độ thế nào rồi?');
  expect(chatRes.success,chatRes.error).toBe(true);
  expect(chatRes.summary).toContain('shot 1/3');
  const blocked=await (agent as any).toolRunner.executeTool('add_node',{kind:'prompt'});
  expect(blocked).toMatchObject({success:false,error:'WORKFLOW_RUNTIME_BUSY'});
 });
 it('ignores post-validation serviceTier sync and config key reordering while still failing closed on real config edits',async()=>{
  let nodes:FlowNode[]=[],edges:FlowEdge[]=[];
  const ctx:ToolExecutionContext={
   getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},
   getEdges:()=>edges,setEdges:f=>{edges=f(edges)},
   getActiveProject:()=>({projectId:'fixture-project'}),
   onRequestApproval:vi.fn().mockResolvedValue(true),
   onRunWorkflow:vi.fn(),
  };
  const agent=new FlowGraphAgent(ctx,{maxTurns:10});
  vi.spyOn((agent as any).client,'chat')
   .mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p'))
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-1'},'b'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v'))
   .mockImplementationOnce(async()=>{
    // Simulate background Studio entitlement sync changing serviceTier and key order after validate_graph.
    nodes=nodes.map(n=>{
     const entries=Object.entries(n.data.config).reverse();
     return {...n,data:{...n.data,config:{...Object.fromEntries(entries),serviceTier:'SERVICE_TIER_ADVANCED'}}};
    });
    return done;
   });
  const okRes=await agent.runPrompt('Tạo video hoạt hình 30 giây');
  expect(okRes.success,okRes.error).toBe(true);

  const agent2=new FlowGraphAgent(ctx,{maxTurns:10});
  nodes=[];edges=[];
  vi.spyOn((agent2 as any).client,'chat')
   .mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p2'))
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-1'},'b2'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v2'))
   .mockImplementationOnce(async()=>{
    // Real post-validation mutation must still fail closed.
    nodes=nodes.map((n,i)=>i===0?{...n,data:{...n.data,config:{...n.data.config,prompt:'mutated externally'}}}:n);
    return done;
   });
  const failRes=await agent2.runPrompt('Tạo video hoạt hình 30 giây');
  expect(failRes.success).toBe(false);
  expect(failRes.error).toBe('WORKFLOW_GRAPH_CHANGED_AFTER_BUILD');
 });
 it('recovers premature final prose after a planner blocker and builds without rendering',async()=>{
  const s=setup();
  s.chat.mockResolvedValueOnce(tool('plan_video_workflow',{intent:{...reviewedIntent,durationSeconds:60}},'bad'))
   .mockResolvedValueOnce(done)
   .mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p'))
   .mockResolvedValueOnce(done)
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-1'},'b'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v'))
   .mockResolvedValueOnce(done);
  const result=await s.agent.runPrompt('Chỉ dựng workflow và kiểm tra validate_graph, tuyệt đối không render.');
  expect(result.success,result.error).toBe(true);
  expect(s.nodes.length).toBeGreaterThan(0);
  expect(s.render).not.toHaveBeenCalled();
 });
 it('does not expose or dispatch paid tools for an explicit build-only request even under full autopilot',async()=>{
  let nodes:FlowNode[]=[],edges:FlowEdge[]=[];
  const onRunWorkflow=vi.fn(),onRequestApproval=vi.fn();
  const agent=new FlowGraphAgent({
   getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},getEdges:()=>edges,setEdges:f=>{edges=f(edges)},
   getActiveProject:()=>({projectId:'fixture-project'}),onRequestApproval,onRunWorkflow,
  },{maxTurns:10,fullAutopilot:true});
  const runner=vi.spyOn(agent['toolRunner'],'executeTool');
  const chat=vi.spyOn(agent['client'],'chat')
   .mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p'))
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-1'},'b'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v'))
   .mockResolvedValueOnce(tool('request_render_approval',{},'a'))
   .mockResolvedValueOnce(tool('trigger_render',{mode:'continue'},'r'))
   .mockResolvedValueOnce(tool('generate_reference_image',{},'i'))
   .mockResolvedValue(done);
  await agent.runPrompt('Tạo workflow. Chỉ dựng workflow và kiểm tra validate_graph, tuyệt đối không render hoặc yêu cầu duyệt render.');
  const names=['request_render_approval','trigger_render','generate_reference_image'];
  expect(chat.mock.calls[0]?.[1]?.some(t=>names.includes(t.function.name))).toBe(false);
  expect(runner.mock.calls.some(([name])=>names.includes(name))).toBe(false);
  expect(onRequestApproval).not.toHaveBeenCalled();expect(onRunWorkflow).not.toHaveBeenCalled();
 });
 it('exposes all AGENT_TOOLS and completes build -> validate -> approval -> trigger_render when fullAutopilot is enabled',async()=>{
  expect(isExplicitNoRenderPrompt('Tạo workflow 15s, không render')).toBe(true);
  expect(isExplicitNoRenderPrompt('Tạo video 15s và chạy luôn')).toBe(false);
  let nodes:FlowNode[]=[],edges:FlowEdge[]=[];
  const onRunWorkflow=vi.fn().mockResolvedValue(undefined);
  const onRequestApproval=vi.fn().mockResolvedValue(true);
  const ctx:ToolExecutionContext={
   getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},
   getEdges:()=>edges,setEdges:f=>{edges=f(edges)},
   getActiveProject:()=>({projectId:'fixture-project'}),
   onRequestApproval,
   onRunWorkflow,
  };
  const agent=new FlowGraphAgent(ctx,{maxTurns:10,fullAutopilot:true});
  const chat=vi.spyOn((agent as any).client,'chat')
   .mockResolvedValueOnce(tool('plan_video_workflow',{intent:reviewedIntent},'p'))
   .mockResolvedValueOnce(tool('build_planned_video',{planId:'director-plan-1'},'b'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v'))
   .mockResolvedValueOnce(tool('request_render_approval',{title:'Auto render',summary:'Run all shots',scenes:[{index:1,title:'Shot 1',prompt:'Cat'}]},'a'))
   .mockResolvedValueOnce(tool('trigger_render',{mode:'continue'},'r'))
   .mockResolvedValueOnce(done);
  const res=await agent.runPrompt('Tạo video hoạt hình 30 giây và render luôn');
  expect(res.success,res.error).toBe(true);
  const passedTools=chat.mock.calls[0]?.[1]??[];
  expect(passedTools).toHaveLength(AGENT_TOOLS.length);
  expect(onRequestApproval).toHaveBeenCalledTimes(1);
  expect(onRunWorkflow).toHaveBeenCalledWith('continue');
 });
 it('supports existing:<id> as edge target in build_workflow and clears stale buildError when a retry build_workflow + validate_graph succeeds',async()=>{
  let nodes:FlowNode[]=[
   node('31','prompt',40,120,{config:{prompt:'A lantern glows in rain'}}),
   node('32','t2v',320,120),
   node('33','videoConcat',900,120),
  ];
  let edges:FlowEdge[]=[
   {id:'e_31_32',source:'31',sourceHandle:'prompt',target:'32',targetHandle:'prompt',type:'default'},
   {id:'e_32_33',source:'32',sourceHandle:'video',target:'33',targetHandle:'videos',type:'default'},
  ];
  const ctx:ToolExecutionContext={
   getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},
   getEdges:()=>edges,setEdges:f=>{edges=f(edges)},
   getActiveProject:()=>({projectId:'fixture-project'}),
   onRequestApproval:vi.fn().mockResolvedValue(true),
  };
  const agent=new FlowGraphAgent(ctx,{maxTurns:8});
  vi.spyOn((agent as any).client,'chat')
   .mockResolvedValueOnce(tool('build_workflow',{
    mode:'append',
    nodes:[
     {alias:'p8',kind:'prompt',config:{prompt:'A second lantern glows in rain'}},
     {alias:'shot8',kind:'t2v'},
    ],
    edges:[
     {source:'p8',sourceHandle:'prompt',target:'shot8',targetHandle:'prompt'},
     {source:'shot8',sourceHandle:'video',target:'existing:999',targetHandle:'videos'},
    ],
   },'b1'))
   .mockResolvedValueOnce(tool('build_workflow',{
    mode:'append',
    nodes:[
     {alias:'p8_fixed',kind:'prompt',config:{prompt:'A second lantern glows in rain'}},
     {alias:'shot8_fixed',kind:'t2v'},
    ],
    edges:[
     {source:'p8_fixed',sourceHandle:'prompt',target:'shot8_fixed',targetHandle:'prompt'},
     {source:'shot8_fixed',sourceHandle:'video',target:'existing:33',targetHandle:'videos'},
    ],
   },'b2'))
   .mockResolvedValueOnce(tool('validate_graph',{},'v'))
   .mockResolvedValueOnce(done);
  const res=await agent.runPrompt('Thêm cảnh shot 8 nối vào stitch 33');
  expect(res.success,res.error).toBe(true);
  expect(edges.some(e=>e.target==='33'&&e.targetHandle==='videos'&&e.source!=='32')).toBe(true);
 });

 it('preserves interleaved assistant text across multiple tool-call turns without wiping streamed text', async () => {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const streamEvents: Array<{ round: number; phase: string; text: string }> = [];
  const agent = new FlowGraphAgent(
   {
    getNodes: () => nodes,
    setNodes: () => {},
    getEdges: () => edges,
    setEdges: () => {},
    getActiveProject: () => ({ projectId: 'p-stream' }),
    onRequestApproval: async () => true,
   },
   {
    onStream: (u) => { streamEvents.push({ round: u.round, phase: u.phase, text: u.text }); },
   },
  );
  vi.spyOn((agent as any).client, 'chat')
   .mockResolvedValueOnce({
    message: {
     role: 'assistant',
     content: 'Con kiểm tra canvas hiện tại trước nhé.',
     tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_current_graph', arguments: '{}' } }],
    },
    finishReason: 'tool_calls',
   })
   .mockResolvedValueOnce({
    message: { role: 'assistant', content: 'Canvas hiện đang trống, sẵn sàng dựng mới.' },
    finishReason: 'stop',
   });

  const res = await agent.runPrompt('Kiểm tra canvas giúp bố');
  expect(res.success, res.error).toBe(true);
  expect(res.summary).toContain('Con kiểm tra canvas hiện tại trước nhé.');
  expect(res.summary).toContain('Canvas hiện đang trống, sẵn sàng dựng mới.');
  const round2Start = streamEvents.find((e) => e.round === 2 && e.phase === 'receiving');
  expect(round2Start?.text).toContain('Con kiểm tra canvas hiện tại trước nhé.');
 });

 it('fast-builds a video workflow in 2 LLM turns using LIVE STUDIO SNAPSHOT, compact tool schema, autoBuild=true, and compact tool result history', async () => {
  const s = setup();
  s.chat
   .mockResolvedValueOnce(tool('plan_video_workflow', { intent: reviewedIntent, autoBuild: true, buildMode: 'replace' }, 'fast-plan'))
   .mockResolvedValueOnce(done);
  const res = await s.agent.runPrompt('Tạo workflow video ngắn 30 giây phong cách anime. Chỉ dựng workflow và kiểm tra validate_graph, không render.');
  expect(res.success, res.error).toBe(true);
  expect(s.chat).toHaveBeenCalledTimes(2);
  expect(s.nodes.length).toBeGreaterThan(0);
  expect(s.render).not.toHaveBeenCalled();

  const turn1Messages = (s.chat.mock.calls[0]?.[0] ?? []) as Array<{ role: string; content: unknown; name?: string }>;
  const turn1Tools = (s.chat.mock.calls[0]?.[1] ?? []) as Array<{ function: { name: string; parameters?: { properties?: Record<string, unknown> } } }>;
  expect(turn1Messages.some((m) => m.role === 'system' && String(m.content).includes('LIVE STUDIO SNAPSHOT'))).toBe(true);
  const planSchema = turn1Tools.find((t) => t.function.name === 'plan_video_workflow')?.function.parameters;
  expect(planSchema?.properties?.screenplay).toBeUndefined();
  expect(planSchema?.properties?.storyDnaId).toBeUndefined();
  expect(planSchema?.properties?.autoBuild).toBeDefined();

  const turn2Messages = (s.chat.mock.calls[1]?.[0] ?? []) as Array<{ role: string; content: unknown; name?: string }>;
  const toolMsg = turn2Messages.find((m) => m.role === 'tool' && m.name === 'plan_video_workflow');
  const parsedToolMsg = JSON.parse(String(toolMsg?.content ?? '{}'));
  expect(parsedToolMsg.autoBuilt).toBe(true);
  expect(parsedToolMsg.validationResult?.valid).toBe(true);
  expect(parsedToolMsg.graph).toBeUndefined();
 });

 it('allows import_chat_image in PLAN phase before plan_video_workflow and auto-preserves staged uploadImage on autoBuild replace', async () => {
  let nodes: FlowNode[] = [];
  let edges: FlowEdge[] = [];
  const onStep = vi.fn();
  const mutate = vi.fn();
  const render = vi.fn();
  const pngBytes = new Uint8Array([
   137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
   0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0,
   13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 0, 0, 3, 1, 1, 0,
   24, 221, 141, 176, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
  ]);
  const chatFile = new File([pngBytes], 'cat-ref.png', { type: 'image/png' });
  const ctx: ToolExecutionContext = {
   getNodes: () => nodes,
   setNodes: (f) => { nodes = f(nodes); },
   getEdges: () => edges,
   setEdges: (f) => { edges = f(edges); },
   getActiveProject: () => ({ projectId: 'fixture-project' }),
   getImageAttachments: () => [{ id: 'att-1', name: 'cat-ref.png', mimeType: 'image/png', file: chatFile }],
   onBeforeGraphMutation: mutate,
   onRequestApproval: vi.fn().mockResolvedValue(false),
   onRunWorkflow: render,
  };
  const agent = new FlowGraphAgent(ctx, { onStep, maxTurns: 8 });
  let stagedNodeId = '';
  const chat = vi.spyOn((agent as unknown as { client: { chat: (...args: unknown[]) => unknown } }).client, 'chat')
   .mockResolvedValueOnce(tool('import_chat_image', { index: 1, title: 'Ref · Cat' }, 'imp-1'))
   .mockImplementationOnce(async () => {
    stagedNodeId = nodes.find((n) => n.data.kind === 'uploadImage')?.id ?? '';
    return tool('plan_video_workflow', {
     autoBuild: true,
     buildMode: 'replace',
     intent: {
      ...reviewedIntent,
      entities: reviewedIntent.entities.map((e) => (
       e.id === 'cat' ? { ...e, referenceNodeId: stagedNodeId } : e
      )),
     },
    }, 'plan-with-ref');
   })
   .mockResolvedValueOnce(done);

  const res = await agent.runPrompt('Tạo video 30 giây từ ảnh mèo đính kèm. Chỉ dựng workflow và validate_graph, không render.');
  expect(res.success, res.error).toBe(true);
  expect(chat).toHaveBeenCalledTimes(3);
  expect(onStep.mock.calls.some(([x]) => x.toolResult?.error === 'COMPLETION_GATE_ORDER_BLOCKED')).toBe(false);
  expect(stagedNodeId).not.toBe('');
  expect(nodes.some((n) => n.id === stagedNodeId && n.data.kind === 'uploadImage')).toBe(true);
  expect(edges.some((e) => e.source === stagedNodeId)).toBe(true);
  expect(render).not.toHaveBeenCalled();
 });

 it('recovers in the same turn when plan_video_workflow fails with REFERENCE_LIMIT_UNVERIFIED then stages chat images via import_chat_image and replans', async () => {
  let nodes: FlowNode[] = [];
  let edges: FlowEdge[] = [];
  const onStep = vi.fn();
  const mutate = vi.fn();
  const render = vi.fn();
  const pngBytes = new Uint8Array([
   137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
   0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0,
   13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 0, 0, 3, 1, 1, 0,
   24, 221, 141, 176, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
  ]);
  const attachments = [
   { id: 'att-hero', name: 'vo-tong.png', mimeType: 'image/png', file: new File([pngBytes], 'vo-tong.png', { type: 'image/png' }) },
   { id: 'att-host', name: 'chu-quan.png', mimeType: 'image/png', file: new File([pngBytes], 'chu-quan.png', { type: 'image/png' }) },
   { id: 'att-tiger', name: 'ho.png', mimeType: 'image/png', file: new File([pngBytes], 'ho.png', { type: 'image/png' }) },
  ];
  const ctx: ToolExecutionContext = {
   getNodes: () => nodes,
   setNodes: (f) => { nodes = f(nodes); },
   getEdges: () => edges,
   setEdges: (f) => { edges = f(edges); },
   getActiveProject: () => ({ projectId: 'fixture-project' }),
   getImageAttachments: () => attachments,
   onBeforeGraphMutation: mutate,
   onRequestApproval: vi.fn().mockResolvedValue(false),
   onRunWorkflow: render,
  };
  const agent = new FlowGraphAgent(ctx, { onStep, maxTurns: 10 });
  const overLimitIntent = {
   genre: 'martial arts drama',
   durationSeconds: 16,
   aspectRatio: '16:9',
   entities: [
    { id: 'vo_tong', description: 'Muscular Song-dynasty warrior in blue tunic', consistency: 'strict', anchorMode: 'single_hero', dna: { face: 'Sharp brow', wardrobe: 'Blue tunic', proportions: 'Broad shoulders' } },
    { id: 'chu_quan', description: 'Middle-aged tavern keeper in brown robe', consistency: 'strict', anchorMode: 'single_hero', dna: { face: 'Weathered beard', wardrobe: 'Brown robe', proportions: 'Average build' } },
    { id: 'tavern', description: 'Rustic wooden wayside tavern interior', consistency: 'strict', anchorMode: 'single_hero' },
    { id: 'bamboo_road', description: 'Misty mountain bamboo forest path', consistency: 'strict', anchorMode: 'single_hero' },
   ],
   shots: [
    { id: 'shot_01', action: 'Vo Tong drinks wine at the tavern table while the tavern keeper warns him.', durationSeconds: 8, entityIds: ['vo_tong', 'chu_quan'], boundary: 'initial', strategy: 'reference' },
    { id: 'shot_02', action: 'Vo Tong leaves the tavern onto the misty bamboo road despite the warning.', durationSeconds: 8, entityIds: ['vo_tong', 'chu_quan', 'tavern', 'bamboo_road'], boundary: 'hard_cut', strategy: 'reference' },
   ],
  };

  let heroNodeId = '';
  let hostNodeId = '';
  let tigerNodeId = '';
  const chat = vi.spyOn((agent as unknown as { client: { chat: (...args: unknown[]) => unknown } }).client, 'chat')
   .mockResolvedValueOnce(tool('plan_video_workflow', { autoBuild: true, buildMode: 'replace', ignoreChatImages: true, intent: overLimitIntent }, 'plan-fail'))
   // Same-turn recovery: direct add_node stays blocked, while staging all 3 chat images succeeds!
   .mockResolvedValueOnce({
    message: {
     role: 'assistant' as const,
     tool_calls: [
      { type: 'function' as const, id: 'bad-add', function: { name: 'add_node', arguments: JSON.stringify({ kind: 'prompt' }) } },
      { type: 'function' as const, id: 'imp-1', function: { name: 'import_chat_image', arguments: JSON.stringify({ index: 1, title: 'Ref · Võ Tòng' }) } },
      { type: 'function' as const, id: 'imp-2', function: { name: 'import_chat_image', arguments: JSON.stringify({ index: 2, title: 'Ref · Chủ quán' }) } },
      { type: 'function' as const, id: 'imp-3', function: { name: 'import_chat_image', arguments: JSON.stringify({ index: 3, title: 'Ref · Hổ' }) } },
     ],
    },
   })
   .mockImplementationOnce(async () => {
    const uploaded = nodes.filter((n) => n.data.kind === 'uploadImage');
    heroNodeId = uploaded[0]?.id ?? '';
    hostNodeId = uploaded[1]?.id ?? '';
    tigerNodeId = uploaded[2]?.id ?? '';
    return tool('plan_video_workflow', {
     autoBuild: true,
     buildMode: 'replace',
     intent: {
      genre: 'martial arts drama',
      durationSeconds: 16,
      aspectRatio: '16:9',
      entities: [
       { id: 'vo_tong', description: 'Muscular Song-dynasty warrior in blue tunic', consistency: 'strict', referenceNodeId: heroNodeId },
       { id: 'chu_quan', description: 'Middle-aged tavern keeper in brown robe', consistency: 'strict', referenceNodeId: hostNodeId },
       { id: 'tiger', description: 'Fierce striped mountain tiger', consistency: 'strict', referenceNodeId: tigerNodeId },
      ],
      shots: [
       { id: 'shot_01', action: 'Vo Tong drinks wine at the tavern table while the tavern keeper warns him.', environment: 'Rustic wooden wayside tavern interior', durationSeconds: 8, entityIds: ['vo_tong', 'chu_quan'], boundary: 'initial', strategy: 'reference' },
       { id: 'shot_02', action: 'Vo Tong faces the fierce mountain tiger on the misty bamboo forest path.', environment: 'Misty mountain bamboo forest path', durationSeconds: 8, entityIds: ['vo_tong', 'tiger'], boundary: 'hard_cut', strategy: 'reference' },
      ],
     },
    }, 'plan-ok');
   })
   .mockResolvedValueOnce(done);

  const res = await agent.runPrompt('Tạo video Võ Tòng 16 giây ngang 16:9 từ 3 ảnh nhân vật đính kèm. Chỉ dựng workflow và validate_graph, không render.');
  expect(res.success, res.error).toBe(true);
  expect(chat).toHaveBeenCalledTimes(4);

  const toolResults = onStep.mock.calls.filter(([x]) => x.type === 'tool_result').map(([x]) => x);
  const firstPlanErr = toolResults.find((x) => x.toolName === 'plan_video_workflow' && x.toolResult?.success === false);
  expect(firstPlanErr?.toolResult?.error).toBe('REFERENCE_LIMIT_UNVERIFIED');
  expect(String(firstPlanErr?.toolResult?.message ?? '')).toContain('shot_02');
  expect(String(firstPlanErr?.toolResult?.message ?? '')).toContain('vo_tong');

  const addBlocked = toolResults.find((x) => x.toolName === 'add_node');
  expect(addBlocked?.toolResult?.error).toBe('COMPLETION_GATE_ORDER_BLOCKED');

  const importResults = toolResults.filter((x) => x.toolName === 'import_chat_image');
  expect(importResults).toHaveLength(3);
  expect(importResults.every((x) => x.toolResult?.success === true)).toBe(true);

  expect([heroNodeId, hostNodeId, tigerNodeId].every(Boolean)).toBe(true);
  expect(nodes.filter((n) => n.data.kind === 'uploadImage').map((n) => n.id)).toEqual(expect.arrayContaining([heroNodeId, hostNodeId, tigerNodeId]));
  expect(edges.some((e) => e.source === heroNodeId)).toBe(true);
  expect(edges.some((e) => e.source === hostNodeId)).toBe(true);
  expect(edges.some((e) => e.source === tigerNodeId)).toBe(true);
  expect(render).not.toHaveBeenCalled();
 });

 it('enforces CHAT_IMAGES_NOT_IMPORTED_YET and STAGED_CHAT_IMAGES_UNBOUND so user Word character images are wired directly with zero duplicate DNA Sheet or Hero Ref nodes', async () => {
  let nodes: FlowNode[] = [];
  let edges: FlowEdge[] = [];
  const onStep = vi.fn();
  const mutate = vi.fn();
  const render = vi.fn();
  const pngBytes = new Uint8Array([
   137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
   0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0,
   13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 0, 0, 3, 1, 1, 0,
   24, 221, 141, 176, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
  ]);
  const attachments = [
   { id: 'att-vt', name: 'image1.jpeg', mimeType: 'image/png', file: new File([pngBytes], 'image1.jpeg', { type: 'image/png' }) },
   { id: 'att-cq', name: 'image2.jpeg', mimeType: 'image/png', file: new File([pngBytes], 'image2.jpeg', { type: 'image/png' }) },
   { id: 'att-ho', name: 'image3.jpeg', mimeType: 'image/png', file: new File([pngBytes], 'image3.jpeg', { type: 'image/png' }) },
  ];
  const ctx: ToolExecutionContext = {
   getNodes: () => nodes,
   setNodes: (f) => { nodes = f(nodes); },
   getEdges: () => edges,
   setEdges: (f) => { edges = f(edges); },
   getActiveProject: () => ({ projectId: 'fixture-project' }),
   getImageAttachments: () => attachments,
   onBeforeGraphMutation: mutate,
   onRequestApproval: vi.fn().mockResolvedValue(false),
   onRunWorkflow: render,
  };
  const agent = new FlowGraphAgent(ctx, { onStep, maxTurns: 10 });
  const baseIntent = {
   genre: 'martial arts comedy',
   durationSeconds: 16,
   aspectRatio: '16:9',
   entities: [
    { id: 'vo_tong', description: 'Muscular warrior with brown headband', consistency: 'strict', dna: { face: 'Cheerful', wardrobe: 'Brown pants', proportions: 'Muscular' } },
    { id: 'chu_quan', description: 'Tavern keeper holding wine jar', consistency: 'strict', dna: { face: 'Worried', wardrobe: 'Brown apron', proportions: 'Stocky' } },
    { id: 'ho', description: 'Orange striped tiger with headband', consistency: 'strict', dna: { face: 'Smug', wardrobe: 'Fur shoulder', proportions: 'Large tiger' } },
   ],
   shots: [
    { id: 'shot_01', action: 'Chu quan can ngan Vo Tong trong tuu quan.', durationSeconds: 8, entityIds: ['vo_tong', 'chu_quan'], boundary: 'initial', strategy: 'reference' },
    { id: 'shot_02', action: 'Vo Tong doi mat Ho tren duong rung tre.', durationSeconds: 8, entityIds: ['vo_tong', 'ho'], boundary: 'hard_cut', strategy: 'reference' },
   ],
  };

  let vtId = '';
  let cqId = '';
  let hoId = '';
  const chat = vi.spyOn((agent as unknown as { client: { chat: (...args: unknown[]) => unknown } }).client, 'chat')
   // Round 1: AI forgets to import images -> blocked immediately with CHAT_IMAGES_NOT_IMPORTED_YET
   .mockResolvedValueOnce(tool('plan_video_workflow', { autoBuild: true, buildMode: 'replace', intent: baseIntent }, 'p-miss-import'))
   // Round 2: AI imports all 3 chat images in the same turn
   .mockResolvedValueOnce({
    message: {
     role: 'assistant' as const,
     tool_calls: [
      { type: 'function' as const, id: 'i1', function: { name: 'import_chat_image', arguments: JSON.stringify({ index: 1, title: 'Ref · Võ Tòng' }) } },
      { type: 'function' as const, id: 'i2', function: { name: 'import_chat_image', arguments: JSON.stringify({ index: 2, title: 'Ref · Chủ quán' }) } },
      { type: 'function' as const, id: 'i3', function: { name: 'import_chat_image', arguments: JSON.stringify({ index: 3, title: 'Ref · Hổ' }) } },
     ],
    },
   })
   // Round 3: AI still forgets to wire referenceNodeId -> blocked immediately with STAGED_CHAT_IMAGES_UNBOUND
   .mockResolvedValueOnce(tool('plan_video_workflow', { autoBuild: true, buildMode: 'replace', intent: baseIntent }, 'p-miss-bind'))
   // Round 4: AI binds all 3 staged uploadImage nodeIds -> autoBuild succeeds with zero t2i/DNA Sheet nodes!
   .mockImplementationOnce(async () => {
    const uploaded = nodes.filter((n) => n.data.kind === 'uploadImage');
    vtId = uploaded[0]?.id ?? '';
    cqId = uploaded[1]?.id ?? '';
    hoId = uploaded[2]?.id ?? '';
    return tool('plan_video_workflow', {
     autoBuild: true,
     buildMode: 'replace',
     intent: {
      ...baseIntent,
      entities: [
       { ...baseIntent.entities[0], referenceNodeId: vtId },
       { ...baseIntent.entities[1], referenceNodeId: cqId },
       { ...baseIntent.entities[2], referenceNodeId: hoId },
      ],
     },
    }, 'p-bound');
   })
   .mockResolvedValueOnce(done);

  const res = await agent.runPrompt('Tạo và dựng workflow video hoàn chỉnh trên canvas từ tài liệu kịch bản và ảnh tham chiếu đính kèm (chỉ dựng workflow và validate_graph, không render).');
  expect(res.success, res.error).toBe(true);
  expect(chat).toHaveBeenCalledTimes(5);

  const toolResults = onStep.mock.calls.filter(([x]) => x.type === 'tool_result').map(([x]) => x);
  const planErrors = toolResults.filter((x) => x.toolName === 'plan_video_workflow' && x.toolResult?.success === false).map((x) => x.toolResult?.error);
  expect(planErrors).toEqual(['CHAT_IMAGES_NOT_IMPORTED_YET', 'STAGED_CHAT_IMAGES_UNBOUND']);

  expect(nodes.filter((n) => n.data.kind === 't2i')).toHaveLength(0);
  expect(nodes.some((n) => /DNA Sheet|Hero Ref/i.test(n.data.title))).toBe(false);
  expect(nodes.filter((n) => n.data.kind === 'uploadImage').map((n) => n.id)).toEqual([vtId, cqId, hoId]);
  expect(edges.some((e) => e.source === vtId && e.targetHandle === 'references')).toBe(true);
  expect(edges.some((e) => e.source === cqId && e.targetHandle === 'references')).toBe(true);
  expect(edges.some((e) => e.source === hoId && e.targetHandle === 'references')).toBe(true);
  expect(render).not.toHaveBeenCalled();
 });
});
