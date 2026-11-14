// @vitest-environment happy-dom
import {beforeEach,describe,it,expect,vi} from 'vitest';
import {node,type FlowNode,type FlowEdge} from '../../src/ui/studio/model';
import {blankFilmBible} from '../../src/agent/filmBible';
import {createRunReceipt,runNodeSignatures} from '../../src/ui/studio/workflowRunMode';
import {runAutonomousQc,qcSourceFingerprint,isCurrentAutoReview,type QcDependencies,type AutoReview} from '../../src/agent/evaluation/AutonomousVisualQc';
import {planSelectiveRepair} from '../../src/agent/evaluation/SelectiveRepairPlanner';
import {qcPromptFingerprint,qcShotPrompt} from '../../src/agent/qcPromptIdentity';
import {saveVisionReview,readVisionReviews} from '../../src/agent/visionQcEvidence';
import {FlowGraphAgentToolRunner} from '../../src/agent/FlowGraphAgentTools';
import {inspectProductionQuality} from '../../src/agent/evaluation/ProductionQualityGate';
import {assessRepairHistory,readRepairLedger,reserveRepairAttempt,confirmRepairAttempt} from '../../src/agent/evaluation/RepairLedger';
const projectId='qc-autonomous-test';
function fixture(){
 const nodes:FlowNode[]=[node('p1','prompt',0,0,{config:{prompt:'A red ball on a table'}}),node('v1','t2v',300,0),
 node('p2','prompt',0,320,{config:{prompt:'A green cup on a table'}}),node('v2','t2v',300,320),
 node('st','videoConcat',600,0),node('out','preview',900,0),node('dl','download',1200,0)];
 const edges:FlowEdge[]=[
 {id:'a',source:'p1',sourceHandle:'prompt',target:'v1',targetHandle:'prompt'},
 {id:'b',source:'p2',sourceHandle:'prompt',target:'v2',targetHandle:'prompt'},
 {id:'c',source:'v1',sourceHandle:'video',target:'st',targetHandle:'videos'},
 {id:'d',source:'v2',sourceHandle:'video',target:'st',targetHandle:'videos'},
 {id:'e',source:'st',sourceHandle:'video',target:'out',targetHandle:'media'},
 {id:'f',source:'out',sourceHandle:'media',target:'dl',targetHandle:'media'}];
 const bible=blankFilmBible(projectId);
 const signatures=runNodeSignatures(nodes,edges,projectId);
 for(const n of nodes.slice(0,4)){
  n.data.status='success';const mediaId='provider-'+n.id;
  n.data.runReceipt=createRunReceipt(signatures.get(n.id)!,n.data.kind==='prompt'?{prompt:{type:'text',value:n.data.config.prompt}}:
    {video:{type:'video',value:{provider:'GOOGLE_FLOW',mediaId,projectId,type:'VIDEO'}}});
  if(n.data.kind==='t2v')n.data.result={type:'video',mediaId,projectId,previewUrl:'https://example.org/poster.jpg'};
 }
 return {projectId,nodes,edges,bible};
}
function evidence(s:ReturnType<typeof fixture>,id='v1'):AutoReview{
 const n=s.nodes.find(n=>n.id===id)!;
 return {status:'reviewed',projectId:s.projectId,nodeId:id,mediaId:n.data.result!.mediaId!,mediaType:'video',
 referenceFrameCount:0,referenceMediaIds:[],briefCoverage:'complete_input',sourceFingerprint:qcSourceFingerprint(id,s),
 promptFingerprint:qcPromptFingerprint(qcShotPrompt(n,s.nodes,s.edges)),bibleRevision:s.bible.revision,model:'fixture-model',frameCount:3,
 checkedAt:123,verdict:'needs_regeneration',summary:'Wrong object appears in all samples.',
 findings:[{category:'action',severity:'high',observation:'A blue cube replaces the required red ball.',suggestion:'Show one red spherical ball on the table.'}],
 limitations:['Only 3 sampled frames']};
}
function mocks(s:ReturnType<typeof fixture>){
 const frame={label:'frame',dataUrl:'data:image/jpeg;base64,/9j/2Q=='};
 const capture=vi.fn(async()=>[frame,frame,frame]);
 const review=vi.fn(async(a:Parameters<QcDependencies['review']>[0])=>({...evidence(s,a.nodeId),frameCount:a.frames.length,referenceFrameCount:a.referenceFrames?.length??0}));
 const save=vi.fn(saveVisionReview);
 return {capture,review,save,read:readVisionReviews};
}
beforeEach(()=>localStorage.clear());
describe('Autonomous sampled QC & selective repair',()=>{
 it('scans actual media IDs sequentially, skips not-ready stitch and reuses fresh review',async()=>{
  const s=fixture(),d=mocks(s);
  const r=await runAutonomousQc({snapshot:()=>s,dependencies:d,limit:1});
  expect(r.reviewedCount).toBe(1);expect(r.remainingNodeIds).toEqual(['v2']);
  expect(d.capture).toHaveBeenCalledWith('provider-v1',projectId,'video',undefined);
  expect(d.save).toHaveBeenCalledTimes(1);
  expect(readVisionReviews(projectId)[0]).toMatchObject({sourceFingerprint:expect.any(String),referenceMediaIds:[]});
  const next=await runAutonomousQc({snapshot:()=>s,dependencies:d,limit:1});
  expect(next.items.find(i=>i.nodeId==='v1')?.status).toBe('reused');
  expect(next.reviewedCount).toBe(1);expect(d.capture).toHaveBeenCalledTimes(2);
  expect(s.nodes.find(n=>n.id==='v1')?.data.result?.mediaId).toBe('provider-v1');
 });
 it('does not store a review if media or ancestor changed while capture is pending',async()=>{
  const s=fixture(),d=mocks(s);
  d.capture.mockImplementationOnce(async()=>{s.nodes[0].data.config.prompt='edited';return [{label:'frame',dataUrl:'data:image/jpeg;base64,/9j/2Q=='}]});
  const r=await runAutonomousQc({snapshot:()=>s,dependencies:d,limit:1});
  expect(r.items.find(i=>i.nodeId==='v1')?.status).toBe('stale');expect(d.review).not.toHaveBeenCalled();expect(d.save).not.toHaveBeenCalled();
 });
 it('marks capture failure unverified without fake review and respects abort',async()=>{
  const s=fixture(),d=mocks(s);d.capture.mockRejectedValueOnce(Error('QC_EXACT_VIDEO_IDENTITY_MISMATCH'));
  const r=await runAutonomousQc({snapshot:()=>s,dependencies:d,limit:1});
  expect(r.items.find(i=>i.nodeId==='v1')).toMatchObject({status:'unverified',reason:'QC_EXACT_VIDEO_IDENTITY_MISMATCH'});
  expect(d.save).not.toHaveBeenCalled();
  const c=new AbortController();c.abort();
  const a=await runAutonomousQc({snapshot:()=>s,dependencies:d,signal:c.signal});
  expect(a.items.some(i=>i.status==='cancelled')).toBe(true);expect(d.capture).toHaveBeenCalledTimes(1);
 });
 it('rejects mismatched model response identity and refuses busy runtime',async()=>{
  const s=fixture(),d=mocks(s);d.review.mockResolvedValueOnce({...evidence(s),mediaId:'other'});
  const r=await runAutonomousQc({snapshot:()=>s,dependencies:d,limit:1});
  expect(r.items.find(i=>i.nodeId==='v1')?.status).toBe('unverified');expect(d.save).not.toHaveBeenCalled();
  s.nodes[1].data.status='running';await expect(runAutonomousQc({snapshot:()=>s,dependencies:d})).rejects.toThrow('QC_RUNTIME_BUSY');
 });
 it('previews only failed shot and downstream output, preserves independent shot and receipts',()=>{
  const s=fixture();const r=evidence(s);
  const p=planSelectiveRepair(s,'v1',[r]);
  expect(p.affectedNodeIds).toEqual(['p1','v1','st','out','dl']);
  expect(p.regenerateNodeIds).toEqual(['v1']);expect(p.preserveNodeIds).toEqual(['v2']);expect(p.canContinueSelectively).toBe(true);
  expect(s.nodes[1].data.status).toBe('success');
 });
 it('keeps over-budget repair read-only and accepts bounded reviewed replacement',()=>{
  const s=fixture();
  s.nodes[0].data.config.prompt='A red ball on a table. '+ Array.from({length:32},(_,i)=>'Keep original lighting and scene detail '+i+'. ').join('');
  const evidence0=evidence(s);
  const p=planSelectiveRepair(s,'v1',[evidence0]);
  expect(p.promptBudgetOk).toBe(false);expect(p.canContinueSelectively).toBe(false);
  expect(p.blockers[0]).toContain('REPAIR_PROMPT_BUDGET_EXCEEDED');
  const compact='A red spherical ball on the original table, keep original lighting and scene.';
  const fixed=planSelectiveRepair(s,'v1',[evidence0],compact);
  expect(fixed.promptBudgetOk).toBe(true);expect(fixed.proposedPrompt).toBe(compact);
  expect(fixed.regenerateNodeIds).toEqual(['v1']);expect(fixed.preserveNodeIds).toEqual(['v2']);
  expect(()=>planSelectiveRepair(s,'v1',[evidence0],'a'.repeat(1151))).toThrow('REPAIR_INVALID_COMPACT_PROMPT');
 });
 it('reports the failure stage without leaking raw gateway messages',async()=>{
  const s=fixture(),d=mocks(s);
  d.review.mockRejectedValueOnce(Error('401 unauthorized TOKEN=private'));
  const r=await runAutonomousQc({snapshot:()=>s,dependencies:d,limit:1});
  expect(r.items.find(i=>i.nodeId==='v1')).toMatchObject({status:'unverified',stage:'vision',reason:'QC_AUTH_OR_TOKEN'});
  expect(JSON.stringify(r)).not.toContain('TOKEN=private');
 });
 it('rejects stale, sample-ambiguous, overlay and identity without canon reference',()=>{
  const s=fixture(),r=evidence(s);
  for(const category of ['motion','artifact','identity','wardrobe'] as const){
   expect(()=>planSelectiveRepair(s,'v1',[{...r,findings:[{...r.findings[0],category}]}])).toThrow('REPAIR_NEEDS_HUMAN_REVIEW');
  }
  expect(planSelectiveRepair(s,'v1',[{...r,verdict:'needs_review'}]).confirmed).toBe(true);
  expect(()=>planSelectiveRepair(s,'v1',[{...r,verdict:'needs_review',findings:[{...r.findings[0],observation:'Cannot confirm the correct object.'}]}])).toThrow('REPAIR_REVIEW_NOT_CONFIRMED');
  expect(planSelectiveRepair(s,'v1',[r],null as unknown as string).canContinueSelectively).toBe(true);
  s.nodes[0].data.config.prompt='changed';expect(isCurrentAutoReview(r,s.nodes[1],s)).toBe(false);
  expect(()=>planSelectiveRepair(s,'v1',[r])).toThrow('REPAIR_CURRENT_AUTO_QC_REQUIRED');
 });
 it('reports dependent shots and rejects unrelated generation or unsafe shared prompt',()=>{
  const s=fixture();
  s.edges.push({id:'dependency',source:'v1',sourceHandle:'video',target:'v2',targetHandle:'video'});
  let r=evidence(s);expect(planSelectiveRepair(s,'v1',[r]).regenerateNodeIds).toEqual(['v1','v2']);
  s.edges.pop();s.nodes[3].data.status='idle';r=evidence(s);
  expect(planSelectiveRepair(s,'v1',[r]).canContinueSelectively).toBe(false);
  s.edges.push({id:'shared',source:'p1',sourceHandle:'prompt',target:'v2',targetHandle:'prompt'});
  expect(()=>planSelectiveRepair(s,'v1',[evidence(s)])).toThrow('QC_REPAIR_NO_SAFE_PROMPT_TARGET');
 });
 it('tool approval applies only planned prompt, invalidates downstream, never dispatches render',async()=>{
  const s=fixture();saveVisionReview(evidence(s));let nodes=s.nodes;const launch=vi.fn(),approve=vi.fn().mockResolvedValue(true);
  const runner=new FlowGraphAgentToolRunner({getNodes:()=>nodes,setNodes:f=>{nodes=f(nodes)},getEdges:()=>s.edges,setEdges:vi.fn(),getActiveProject:()=>({projectId}),onRequestApproval:approve,onRunWorkflow:launch});
  const p=await runner.executeTool('plan_selective_repair',{nodeId:'v1'});expect(p.success,p.error).toBe(true);
  const receipt=nodes[3].data.runReceipt;
  const b=await runner.executeTool('apply_selective_repair',{planId:p.planId});
  expect(b.success,JSON.stringify(b)).toBe(true);expect(b.validated).toBe(true);
  expect(approve.mock.calls[0][0].kind).toBe('repair');expect(nodes[1].data.status).toBe('idle');
  expect(nodes[3].data.result?.mediaId).toBe('provider-v2');expect(nodes[3].data.runReceipt).toEqual(receipt);
  expect(launch).not.toHaveBeenCalled();expect((await runner.executeTool('apply_selective_repair',{planId:p.planId})).success).toBe(false);
 });
 it('rejects stale approval and leaves all media intact',async()=>{
  const s=fixture();saveVisionReview(evidence(s));const mutate=vi.fn(),launch=vi.fn();
  const approve=vi.fn(async()=>{s.nodes[3].data.result!.mediaId='changed-provider-output';return true;});
  const runner=new FlowGraphAgentToolRunner({getNodes:()=>s.nodes,setNodes:mutate,getEdges:()=>s.edges,setEdges:vi.fn(),getActiveProject:()=>({projectId}),onRequestApproval:approve,onRunWorkflow:launch});
  const p=await runner.executeTool('plan_selective_repair',{nodeId:'v1'});
  expect(p.success).toBe(true);expect((await runner.executeTool('apply_selective_repair',{planId:p.planId})).success).toBe(false);
  expect(mutate).not.toHaveBeenCalled();expect(launch).not.toHaveBeenCalled();
 });
 it('film quality gate distinguishes incomplete brief, missing review and safe repair',async()=>{
  const s=fixture();const r=evidence(s);
  const gate=inspectProductionQuality(s,[{...r,limitations:['Supplied brief is truncated']}]);
  expect(gate.shots.find(a=>a.nodeId==='v1')?.action).toBe('RESCAN_FULL_BRIEF');
  expect(gate.shots.find(a=>a.nodeId==='v2')?.action).toBe('SCAN');
  expect(gate.sampleGate).toBe('NOT_CLEARED');expect(gate.delivery).toBe('UNVERIFIED');
  expect(inspectProductionQuality(s,[{...r,briefCoverage:undefined}]).shots[0].action).toBe('RESCAN_FULL_BRIEF');
  const complete=inspectProductionQuality(s,[r,evidence(s,'v2')]);
  expect(complete.nextAction.action).toBe('PROPOSE_REPAIR');
  expect(complete.shots[0].repair?.preserveNodeIds).toEqual(['v2']);
  expect(complete.renderDispatched).toBe(false);
 });
 it('rejects contradictory accept verdict and preserves separate unverified dimensions',()=>{
  const s=fixture();
  const r={...evidence(s),verdict:'acceptable' as const};
  const q=inspectProductionQuality(s,[r]);
  expect(q.shots[0].action).toBe('HUMAN_REVIEW');
  expect(q.audio).toBe('UNVERIFIED');expect(q.fullMotion).toBe('UNVERIFIED');
 });
 it('persistent repair history requires new media and new QC, limits to two attempts',()=>{
  const s=fixture();const r=evidence(s);
  const p=planSelectiveRepair(s,'v1',[r]);
  const a=reserveRepairAttempt(s,p,r);
  confirmRepairAttempt(projectId,a);
  expect(assessRepairHistory(s,'v1',r,readRepairLedger(projectId))).toMatchObject({attempts:1,blocked:true,outcome:'WAIT_NEW_MEDIA'});
  expect(()=>reserveRepairAttempt(s,p,r)).toThrow('REPAIR_ATTEMPT_LIMIT_OR_DUPLICATE');
  s.nodes[0].data.config.prompt=p.proposedPrompt;
  s.nodes[1].data.result!.mediaId='provider-repair-v1';
  expect(assessRepairHistory(s,'v1',r,readRepairLedger(projectId)).outcome).toBe('RECHECK_REQUIRED');
  const r2={...evidence(s),checkedAt:Date.now()+10000};
  expect(assessRepairHistory(s,'v1',r2,readRepairLedger(projectId))).toMatchObject({blocked:false,outcome:'REVIEW_STILL_REQUIRED'});
  const p2={...p,mediaId:r2.mediaId,sourceFingerprint:r2.sourceFingerprint,proposedPrompt:p.proposedPrompt+' new fix'};
  reserveRepairAttempt(s,p2,r2);
  expect(assessRepairHistory(s,'v1',r2,readRepairLedger(projectId))).toMatchObject({attempts:2,blocked:true});
  expect(readRepairLedger('another-project').attempts).toEqual([]);
 });
 it('fails closed on corrupt journal instead of silently forgetting repair attempts',()=>{
  const s=fixture();localStorage.setItem('flowgraph.repairLedger.v1.'+projectId,'{broken');
  expect(()=>inspectProductionQuality(s,[evidence(s)])).toThrow();
 });
 it('new tool is read-only and refuses repair based on incomplete brief before approval',async()=>{
  const s=fixture();saveVisionReview({...evidence(s),limitations:['Creative brief was truncated.']});
  const mutate=vi.fn(),launch=vi.fn(),approve=vi.fn().mockResolvedValue(true);
  const runner=new FlowGraphAgentToolRunner({getNodes:()=>s.nodes,setNodes:mutate,getEdges:()=>s.edges,setEdges:vi.fn(),getActiveProject:()=>({projectId}),onRequestApproval:approve,onRunWorkflow:launch});
  const q=await runner.executeTool('get_quality_action_plan',{});
  expect(q.success).toBe(true);expect(q.shots[0].action).toBe('RESCAN_FULL_BRIEF');
  const p=await runner.executeTool('plan_selective_repair',{nodeId:'v1'});
  expect(p.success).toBe(true);
  expect((await runner.executeTool('apply_selective_repair',{planId:p.planId})).error).toBe('REPAIR_REQUIRES_FULL_BRIEF_RESCAN');
  expect(mutate).not.toHaveBeenCalled();expect(approve).not.toHaveBeenCalled();expect(launch).not.toHaveBeenCalled();
 });

 it('rescans legacy reviews lacking full brief coverage instead of counting them as current',async()=>{
  const s=fixture();saveVisionReview({...evidence(s),briefCoverage:undefined});
  const d=mocks(s);const r=await runAutonomousQc({snapshot:()=>s,dependencies:d,nodeIds:['v1'],limit:1});
  expect(r.reviewedCount).toBe(1);expect(readVisionReviews(projectId)[0].briefCoverage).toBe('complete_input');expect(d.capture).toHaveBeenCalledTimes(1);
 });
 it('does not count a dropped save as reviewed and serializes simultaneous QC requests',async()=>{
  const s=fixture(),d=mocks(s);
  d.save.mockImplementationOnce(()=>{});
  const a=await runAutonomousQc({snapshot:()=>s,dependencies:d,nodeIds:['v1'],limit:1});
  expect(a.reviewedCount).toBe(0);expect(a.items[0]).toMatchObject({stage:'persist',reason:'QC_PERSISTENCE_UNCONFIRMED'});
  let release:()=>void=()=>{};
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const original=d.capture.getMockImplementation()!;
  d.capture.mockImplementationOnce(async()=>{await pending;return original();});
  const first=runAutonomousQc({snapshot:()=>s,dependencies:d,nodeIds:['v1'],limit:1});
  try{await expect(runAutonomousQc({snapshot:()=>s,dependencies:d,nodeIds:['v2'],limit:1})).rejects.toThrow('QC_ALREADY_RUNNING');}
  finally{release();}
  expect((await first).reviewedCount).toBe(1);
 });

});
