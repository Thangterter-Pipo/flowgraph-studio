import { describe, expect, it, vi } from 'vitest';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { node } from '../../src/ui/studio/model';

function harness(approve=true) {
  const nodes=[node('1','prompt',0,0,{config:{prompt:'A road at night'}})];
  let activeProject={projectId:'project-1'};
  const approval=vi.fn(async()=>approve);
  const launch=vi.fn();
  const ctx={
    getNodes:()=>nodes,setNodes:vi.fn(),getEdges:()=>[],setEdges:vi.fn(),
    getActiveProject:()=>activeProject,onRequestApproval:approval,
    onRunWorkflow:launch,getRunStatus:()=> 'idle',
  };
  const runner=new FlowGraphAgentToolRunner(ctx);
  const request=async(mode?:'continue'|'restart')=>runner.executeTool('request_render_approval',{
    title:'Demo',summary:'Verified graph',scenes:[],mode,
  });
  return {runner,nodes,approval,launch,request,setProject:(x:string)=>{activeProject={projectId:x}}};
}

describe('P0 render approval safety',()=>{
  it('denies direct render without approval (no runtime call)',async()=>{
    const x=harness();
    const r=await x.runner.executeTool('trigger_render',{});
    expect(r).toMatchObject({success:false,requiresApproval:true});
    expect(x.launch).not.toHaveBeenCalled();
  });
  it('defaults to continue, consumes one grant and prevents repeated runs',async()=>{
    const x=harness();
    const a=await x.request();
    expect(a).toMatchObject({approved:true,mode:'continue'});
    const r=await x.runner.executeTool('trigger_render',{});
    expect(r).toMatchObject({success:true,mode:'continue'});
    expect(x.launch).toHaveBeenCalledTimes(1);
    expect(x.launch).toHaveBeenCalledWith('continue');
    expect((await x.runner.executeTool('trigger_render',{})).success).toBe(false);
    expect(x.launch).toHaveBeenCalledTimes(1);
  });
  it('requires explicit restart-specific approval',async()=>{
    const x=harness();
    await x.request();
    const denied=await x.runner.executeTool('trigger_render',{mode:'restart'});
    expect(denied.requiresApproval).toBe(true);
    await x.request('restart');
    expect((await x.runner.executeTool('trigger_render',{mode:'restart'})).success).toBe(true);
    expect(x.launch).toHaveBeenCalledWith('restart');
  });
  it('refuses a declined approval',async()=>{
    const x=harness(false);
    expect((await x.request()).approved).toBe(false);
    expect((await x.runner.executeTool('trigger_render',{})).success).toBe(false);
    expect(x.launch).not.toHaveBeenCalled();
  });
  it('invalidates approval when project or graph changes',async()=>{
    const x=harness();
    await x.request();
    x.nodes[0].data.config.prompt='Changed scene';
    expect((await x.runner.executeTool('trigger_render',{})).success).toBe(false);
    await x.request();
    x.setProject('project-2');
    expect((await x.runner.executeTool('trigger_render',{})).success).toBe(false);
    expect(x.launch).not.toHaveBeenCalled();
  });
  it('does not invent fixed credit estimate',async()=>{
    const x=harness();
    await x.request();
    expect((x.approval.mock.calls as unknown as Array<Array<{estimatedCredits:string}>>)[0]?.[0]?.estimatedCredits).toContain('Chưa xác định');
  });
  it('does not reuse a grant after unsuccessful dispatch',async()=>{
    const x=harness();
    x.launch.mockImplementationOnce(()=>{throw new Error('dispatch failed')});
    await x.request();
    await expect(x.runner.executeTool('trigger_render',{})).rejects.toThrow('dispatch failed');
    expect((await x.runner.executeTool('trigger_render',{})).success).toBe(false);
  });
});