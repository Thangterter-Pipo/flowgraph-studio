// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { blankFilmBible } from '../../src/agent/filmBible';
import { prepareQcRepairPlan } from '../../src/agent/qcRepairPlan';
import { parseVisionResponse, type VisionReview } from '../../src/agent/visionQcReview';
import { saveVisionReview } from '../../src/agent/visionQcEvidence';
import { qcPromptFingerprint } from '../../src/agent/qcPromptIdentity';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';

const project='p2-repair';
const source=()=>node('prompt-1','prompt',0,0,{config:{prompt:'A red coat in the rain'}});
const video=()=>{const n=node('video-1','t2v',200,0);n.data.status='success';n.data.result={
 type:'video',mediaId:'media-123',projectId:project,previewUrl:'https://example.com/clip.mp4',
};return n;};
const reference=():VisionReview=>({
 status:'reviewed' as const,projectId:project,nodeId:'video-1',mediaId:'media-123',
 mediaType:'video' as const,referenceFrameCount:0,bibleRevision:0,model:'vision-test',
 frameCount:3,promptFingerprint:qcPromptFingerprint('A red coat in the rain'),checkedAt:Date.now(),
 ...parseVisionResponse(JSON.stringify({verdict:'needs_regeneration',
  summary:'Trang phục mờ ở frame giữa.',
  findings:[{category:'wardrobe',severity:'high',observation:'Áo đỏ trở thành màu xanh.',
  suggestion:'Keep the original vivid red jacket throughout the shot'}],
  limitations:['Sampled 3 frames only.']})),
});
const link=()=>({id:'link-1',source:'prompt-1',sourceHandle:'prompt',
 target:'video-1',targetHandle:'prompt'} as FlowEdge);
beforeEach(()=>localStorage.clear());
describe('P2 read-only QC repair planning',()=>{
 it('drafts a repair for a unique upstream prompt without touching nodes',()=>{
  const a=source(),b=video(),oldPrompt=a.data.config.prompt;
  const plan=prepareQcRepairPlan({projectId:project,nodeId:b.id,nodes:[a,b],edges:[link()],
   bible:blankFilmBible(project),review:reference()});
  expect(plan.source).toBe('prompt-node');
  expect(plan.targetNodeId).toBe('prompt-1');
  expect(plan.proposedPrompt).toContain('Keep the original vivid red jacket');
  expect(plan.originalPrompt).toBe(oldPrompt);
  expect(a.data.config.prompt).toBe(oldPrompt);
  expect(plan.requiresRenderApproval).toBe(true);
 });
 it('rejects a prompt changed after the visual review without touching nodes',()=>{
  const a=source(),b=video();
  const review=reference();
  a.data.config.prompt='The main actor now wears a blue jacket';
  expect(()=>prepareQcRepairPlan({projectId:project,nodeId:b.id,nodes:[a,b],edges:[link()],
   bible:blankFilmBible(project),review})).toThrow('QC_REPAIR_PROMPT_CHANGED');
 });
 it('rejects shared prompt to avoid damaging another shot',()=>{
  const a=source(),b=video(),c=node('video-2','t2v',600,0);
  const links=[link(),{id:'link-2',source:'prompt-1',sourceHandle:'prompt',target:'video-2',targetHandle:'prompt'}] as FlowEdge[];
  expect(()=>prepareQcRepairPlan({projectId:project,nodeId:b.id,nodes:[a,b,c],edges:links,
   bible:blankFilmBible(project),review:reference()})).toThrow('QC_REPAIR_NO_SAFE_PROMPT_TARGET');
 });
 it('rejects stale media, changed Bible, no actionable findings and already acceptable takes',()=>{
  const a=source(),b=video();
  const params={projectId:project,nodeId:b.id,nodes:[a,b],edges:[link()],bible:blankFilmBible(project),review:reference()};
  expect(()=>prepareQcRepairPlan({...params,review:{...reference(),mediaId:'changed'}})).toThrow('QC_REPAIR_STALE_EVIDENCE');
  expect(()=>prepareQcRepairPlan({...params,bible:{...blankFilmBible(project),revision:1}})).toThrow('QC_REPAIR_STALE_EVIDENCE');
  expect(()=>prepareQcRepairPlan({...params,review:{...reference(),verdict:'acceptable'}})).toThrow('QC_REPAIR_NOT_REQUIRED');
  expect(()=>prepareQcRepairPlan({...params,review:{...reference(),findings:[]}})).toThrow('QC_REPAIR_NO_ACTIONABLE_FINDINGS');
 });
 it('prevents overwriting a changed prompt even when AI submits stale expectedPrompt',async()=>{
  const a=source(),b=video();
  const onMutation=vi.fn();
  let nodes=[a,b];
  const runner=new FlowGraphAgentToolRunner({
   getNodes:()=>nodes,setNodes:fn=>{nodes=fn(nodes)},
   getEdges:()=>[link()],setEdges:vi.fn(),
   getActiveProject:()=>({projectId:project}),
   onBeforeGraphMutation:onMutation,
   onRequestApproval:vi.fn().mockResolvedValue(false),
  });
  const rejected=await runner.executeTool('update_node_config',{
   nodeId:a.id,expectedPrompt:'An old prompt',
   config:{prompt:'Replace with new instructions'},
  });
  expect(rejected).toMatchObject({success:false,error:'STALE_NODE_PROMPT'});
  expect(onMutation).not.toHaveBeenCalled();
  expect(nodes[0].data.config.prompt).toBe('A red coat in the rain');
  const applied=await runner.executeTool('update_node_config',{
   nodeId:a.id,expectedPrompt:'A red coat in the rain',
   config:{prompt:'Keep a vivid red coat during the rain sequence'},
  });
  expect(applied.success).toBe(true);
  expect(onMutation).toHaveBeenCalledTimes(1);
  expect(nodes[0].data.config.prompt).toBe('Keep a vivid red coat during the rain sequence');
 });
 it('invalidates the edited prompt and downstream media/receipts after AI repair',async()=>{
  const prompt=source(),videoNode=video(),download=node('download-1','download',420,0);
  prompt.data.status='success';
  prompt.data.runReceipt={signature:'old-prompt',outputs:{prompt:{type:'text',value:'old'}}};
  videoNode.data.runReceipt={signature:'old-media',outputs:{video:{type:'video',
   value:{provider:'GOOGLE_FLOW',mediaId:'media-123',projectId:project,type:'VIDEO'}}}};
  download.data.status='success';
  download.data.result={type:'video',mediaId:'media-123',projectId:project,previewUrl:''};
  download.data.runReceipt={signature:'old-download',outputs:{file:{type:'file',value:'clip.mp4'}}};
  let nodes=[prompt,videoNode,download];
  const edges=[link(),{id:'video-to-download',source:'video-1',sourceHandle:'video',
   target:'download-1',targetHandle:'media'} as FlowEdge];
  const runner=new FlowGraphAgentToolRunner({
   getNodes:()=>nodes,setNodes:fn=>{nodes=fn(nodes)},getEdges:()=>edges,setEdges:vi.fn(),
   getActiveProject:()=>({projectId:project}),
   onRequestApproval:vi.fn().mockResolvedValue(false),
  });
  const updated=await runner.executeTool('update_node_config',{
   nodeId:'prompt-1',expectedPrompt:'A red coat in the rain',
   config:{prompt:'A red coat in the rain, with stronger continuity and realistic lighting'},
  });
  expect(updated.success).toBe(true);
  expect(updated.invalidatedNodeIds).toEqual(expect.arrayContaining(['prompt-1','video-1','download-1']));
  for(const n of nodes){
   expect(n.data.status).toBe('idle');
   expect(n.data.result).toBeUndefined();
   expect(n.data.runReceipt).toBeUndefined();
  }
  expect(nodes[0].data.config.prompt).toContain('stronger continuity');
  expect(edges).toHaveLength(2);
 });
 it('title-only rename keeps already generated media and receipt',async()=>{
  const prompt=source(),videoNode=video(); let nodes=[prompt,videoNode];
  videoNode.data.runReceipt={signature:'original',outputs:{video:{type:'video',
   value:{provider:'GOOGLE_FLOW',mediaId:'media-123',projectId:project,type:'VIDEO'}}}};
  const runner=new FlowGraphAgentToolRunner({
   getNodes:()=>nodes,setNodes:fn=>{nodes=fn(nodes)},getEdges:()=>[link()],setEdges:vi.fn(),
   getActiveProject:()=>({projectId:project}),
   onRequestApproval:vi.fn().mockResolvedValue(false),
  });
  const out=await runner.executeTool('update_node_config',{nodeId:'prompt-1',title:'Renamed prompt',config:{}});
  expect(out.success).toBe(true);
  expect(out.invalidatedNodeIds).toEqual([]);
  expect(nodes[1].data.status).toBe('success');
  expect(nodes[1].data.result?.mediaId).toBe('media-123');
  expect(nodes[1].data.runReceipt).toBeDefined();
 });
 it('rejects QC edit that turns original ultra realistic footage into 3D animation',async()=>{
  const a=source(),b=video();
  a.data.config.prompt='Ultra realistic cinematic sports car at night';
  const callback=vi.fn();
  const runner=new FlowGraphAgentToolRunner({
   getNodes:()=>[a,b],setNodes:callback,
   getEdges:()=>[link()],setEdges:vi.fn(),
   getActiveProject:()=>({projectId:project}),
   onRequestApproval:vi.fn().mockResolvedValue(false),
  });
  const result=await runner.executeTool('update_node_config',{
   nodeId:a.id,expectedPrompt:'Ultra realistic cinematic sports car at night',
   config:{prompt:'Stylized 3D animation render, not photoreal; neon car'},
  });
  expect(result).toMatchObject({success:false,error:'QC_STYLE_DRIFT'});
  expect(callback).not.toHaveBeenCalled();
  const safe=await runner.executeTool('update_node_config',{
   nodeId:a.id,expectedPrompt:'Ultra realistic cinematic sports car at night',
   config:{prompt:'Photorealistic cinematic sports car at night; subdued exhaust and realistic reflections'},
  });
  expect(safe.success).toBe(true);
 });
 it('agent tool returns plan only for current project, verified active media',async()=>{
  const a=source(),b=video();
  let current=project;
  saveVisionReview(reference());
  const graphChange=vi.fn(),render=vi.fn();
  const runner=new FlowGraphAgentToolRunner({
   getNodes:()=>[a,b],setNodes:graphChange,getEdges:()=>[link()],setEdges:graphChange,
   getActiveProject:()=>({projectId:current}),onRunWorkflow:render,onRequestApproval:vi.fn().mockResolvedValue(false),
  });
  const response=await runner.executeTool('get_qc_repair_plan',{nodeId:'video-1'});
  expect(response.success).toBe(true);
  expect(response.plan.targetNodeId).toBe('prompt-1');
  expect(graphChange).not.toHaveBeenCalled();
  expect(render).not.toHaveBeenCalled();
  current='other-project';
  expect(await runner.executeTool('get_qc_repair_plan',{nodeId:'video-1'})).toMatchObject({success:false,error:'PROJECT_CHANGED'});
 });
});