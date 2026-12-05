import { describe, expect, it, vi } from 'vitest';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { buildDirectorSystemPrompt } from '../../src/agent/directorKnowledge';
import { node, type FlowNode, type FlowEdge } from '../../src/ui/studio/model';
import type { ToolExecutionContext } from '../../src/agent/FlowGraphAgentTools';

function setup(existing: FlowNode[] = [], approval = true) {
  let nodes = existing;
  let edges: FlowEdge[] = [];
  const approvalCall = vi.fn().mockResolvedValue(approval);
  const mutated = vi.fn();
  const context: ToolExecutionContext = {
    getNodes:()=>nodes, setNodes:update=>{nodes=update(nodes);},
    getEdges:()=>edges, setEdges:update=>{edges=update(edges);},
    getActiveProject:()=>({projectId:'test-project'}),
    onBeforeGraphMutation:mutated,onRequestApproval:approvalCall,
  };
  return {runner:new FlowGraphAgentToolRunner(context),get nodes(){return nodes},get edges(){return edges},approvalCall,mutated};
}
const plan = {
  mode:'append',nodes:[
    {alias:'intro',kind:'prompt',title:'Cảnh giới thiệu',config:{prompt:'A chef preparing ingredients in a bright kitchen'}},
    {alias:'v1',kind:'t2v',title:'Chuẩn bị món ăn',config:{model:'Omni 1.2 Flash',duration:'3 seconds',aspectRatio:'16:9'}},
    {alias:'next',kind:'prompt',title:'Cảnh chế biến',config:{prompt:'Close up of chef mixing vegetables in the pan'}},
    {alias:'v2',kind:'t2v',title:'Xào rau',config:{model:'Omni 1.2 Flash',duration:'3 seconds',aspectRatio:'16:9'}},
    {alias:'join',kind:'videoConcat',title:'Ghép hai cảnh'},
    {alias:'export',kind:'download',title:'Xuất phim'},
  ],edges:[
    {source:'intro',sourceHandle:'prompt',target:'v1',targetHandle:'prompt'},
    {source:'next',sourceHandle:'prompt',target:'v2',targetHandle:'prompt'},
    {source:'v1',sourceHandle:'video',target:'join',targetHandle:'videos'},
    {source:'v2',sourceHandle:'video',target:'join',targetHandle:'videos'},
    {source:'join',sourceHandle:'video',target:'export',targetHandle:'media'},
  ],
};
describe('AI Director canonical knowledge and atomic workflow construction',()=>{
  it('derives node knowledge dynamically, excludes unsupported audioInput/characterAssign',async()=>{
    const ctx=setup();
    const list=await ctx.runner.executeTool('get_available_nodes',{});
    expect(list.totalKinds).toBeGreaterThan(10);
    expect(list.availableNodes.some((n:any)=>n.kind==='audioInput')).toBe(false);
    expect(list.availableNodes.some((n:any)=>n.kind==='characterAssign')).toBe(false);
    expect(list.availableNodes.some((n:any)=>n.kind==='t2v'&&n.runnable===true)).toBe(true);
    const guide=buildDirectorSystemPrompt();
    expect(guide).toContain('build_workflow');
    expect(guide).toContain('i2v');
    expect(guide).toContain('never claim 100% perfect fidelity');
  });
  it('builds validated two-scene cooking film with one atomic mutation',async()=>{
    const ctx=setup();
    const result=await ctx.runner.executeTool('build_workflow',plan);
    expect(result.success).toBe(true);
    expect(result.validated).toBe(true);
    expect(ctx.nodes).toHaveLength(6);
    expect(ctx.edges).toHaveLength(5);
    expect(ctx.mutated).toHaveBeenCalledTimes(1);
    expect(ctx.approvalCall).not.toHaveBeenCalled();
    const second=await ctx.runner.executeTool('validate_graph',{});
    expect(second.valid).toBe(true);
  });
  it('rejects missing I2V required prompt without touching existing graph',async()=>{
    const initial=node('900','prompt',0,0,{config:{prompt:'Original project'}});
    const ctx=setup([initial]);
    const result=await ctx.runner.executeTool('build_workflow',{
      nodes:[{alias:'photo',kind:'t2i'},{alias:'clip',kind:'i2v'}],
      edges:[{source:'photo',sourceHandle:'image',target:'clip',targetHandle:'image'}],
    });
    expect(result.success).toBe(false);
    expect(result.errors.some((e:any)=>e.code==='MISSING_REQUIRED_INPUT')).toBe(true);
    expect(ctx.nodes).toHaveLength(1);
    expect(ctx.edges).toHaveLength(0);
    expect(ctx.mutated).not.toHaveBeenCalled();
  });
  it('rejects disabled ports, unsupported kinds and dangling aliases safely',async()=>{
    const ctx=setup();
    const unsupported=await ctx.runner.executeTool('build_workflow',{
      nodes:[{alias:'x',kind:'audioInput'}],edges:[],
    });
    expect(unsupported.success).toBe(false);
    const invalid=await ctx.runner.executeTool('build_workflow',{
      nodes:[{alias:'t',kind:'t2v'},{alias:'d',kind:'download'}],
      edges:[{source:'t',sourceHandle:'lastFrame',target:'d',targetHandle:'media'}],
    });
    expect(invalid.success).toBe(false);
    expect(ctx.nodes).toHaveLength(0);
    expect(ctx.mutated).not.toHaveBeenCalled();
  });
  it('supports a storyboard recipe with independent prompts and three scenes',async()=>{
    const ctx=setup();
    const n=[
      {alias:'gridText',kind:'prompt',config:{prompt:'3x3 storyboard grid of a futuristic cafe with multiple scenes'}},
      {alias:'gridImage',kind:'t2i',config:{batchCount:'1'}},
      {alias:'gridUpscale',kind:'imageUpscale',config:{targetResolution:'4K'}},
      {alias:'split',kind:'storyboardSplit'},
      ...[1,2,3].flatMap(i=>[
        {alias:'motion'+i,kind:'prompt',config:{prompt:'Shot '+i+': precise cinematic camera movement in cafe'}},
        {alias:'clip'+i,kind:'i2v',config:{model:'Omni 1.2 Flash',duration:'3 seconds'}},
      ]),
      {alias:'stitch',kind:'videoConcat'},
      {alias:'download',kind:'download'},
    ];
    const e=[
      {source:'gridText',sourceHandle:'prompt',target:'gridImage',targetHandle:'prompt'},
      {source:'gridImage',sourceHandle:'image',target:'gridUpscale',targetHandle:'image'},
      {source:'gridUpscale',sourceHandle:'image',target:'split',targetHandle:'image'},
      ...[1,2,3].flatMap(i=>[
        {source:'split',sourceHandle:'shot'+i,target:'clip'+i,targetHandle:'image'},
        {source:'motion'+i,sourceHandle:'prompt',target:'clip'+i,targetHandle:'prompt'},
        {source:'clip'+i,sourceHandle:'video',target:'stitch',targetHandle:'videos'},
      ]),
      {source:'stitch',sourceHandle:'video',target:'download',targetHandle:'media'},
    ];
    const result=await ctx.runner.executeTool('build_workflow',{nodes:n,edges:e});
    expect(result.success).toBe(true);
    expect(ctx.nodes.length).toBe(n.length);
    expect(ctx.edges.length).toBe(e.length);
  });
  it('builds four supported 15s clips for a 60-second video recipe',async()=>{
    const ctx=setup();
    const nodes=Array.from({length:4},(_,i)=>[
      {alias:'p'+i,kind:'prompt',config:{prompt:'Scene '+(i+1)+': action in chronological order'}},
      {alias:'v'+i,kind:'t2v',config:{model:'Omni 1.2 Flash',duration:'15 seconds',aspectRatio:'9:16'}},
    ]).flat().concat([{alias:'timeline',kind:'videoConcat',config:{transition:'cut'}},{alias:'save',kind:'download'}] as any);
    const edges=Array.from({length:4},(_,i)=>[
      {source:'p'+i,sourceHandle:'prompt',target:'v'+i,targetHandle:'prompt'},
      {source:'v'+i,sourceHandle:'video',target:'timeline',targetHandle:'videos'},
    ]).flat().concat([{source:'timeline',sourceHandle:'video',target:'save',targetHandle:'media'}]);
    const result=await ctx.runner.executeTool('build_workflow',{nodes,edges});
    expect(result.success).toBe(true);
    expect(ctx.nodes).toHaveLength(10);
    expect(ctx.edges).toHaveLength(9);
  });
  it('refuses destructive replacement without approval',async()=>{
    const initial=node('1','prompt',0,0,{config:{prompt:'Keep me safe'}});
    const ctx=setup([initial],false);
    const result=await ctx.runner.executeTool('build_workflow',{...plan,mode:'replace'});
    expect(result.success).toBe(false);
    expect(result.cancelled).toBe(true);
    expect(ctx.nodes[0]).toBe(initial);
    expect(ctx.approvalCall).toHaveBeenCalledTimes(1);
    expect(ctx.mutated).not.toHaveBeenCalled();
  });
  it('permits approved replace and prevents ID collisions in append',async()=>{
    const initial=node('1','prompt',0,0,{config:{prompt:'Previous shot'}});
    const ctx=setup([initial],true);
    const appended=await ctx.runner.executeTool('build_workflow',plan);
    expect(appended.success).toBe(true);
    expect(new Set(ctx.nodes.map(n=>n.id)).size).toBe(7);
    const replaced=await ctx.runner.executeTool('build_workflow',{...plan,mode:'replace'});
    expect(replaced.success).toBe(true);
    expect(ctx.nodes).toHaveLength(6);
    expect(ctx.approvalCall).toHaveBeenCalledTimes(1);
  });
});