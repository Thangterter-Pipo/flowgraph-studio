import {describe,it,expect,vi} from 'vitest';
import {runPreflightCheck,type Node,type CompiledDagPlan,type PreflightContext} from '../WorkflowPreflightEngine';
import {nodePortCatalog} from '../../ui/studio/ports';
import {node,type FlowNode,type FlowEdge} from '../../ui/studio/model';
import {autoWireReferenceInputs} from '../../agent/DirectorWorkflowArchitect';
import {variantsForNode} from '../../ui/studio/flowModelRegistry';
const tier='SERVICE_TIER_INTERMEDIATE';
const provider={accountState:'CONNECTED',flowState:'READY',projectId:'p',credits:100000};
const ctx:PreflightContext={projectId:'p',provider};
const variant=variantsForNode('t2v',{serviceTier:tier}).find(v=>typeof v.creditMapping[tier]==='number'&&v.durationSeconds&&v.aspectRatios.includes('LANDSCAPE'))!;
function spec(id:string,kind:string,config:Record<string,string>={}):Node{return {id,kind,config,inputs:nodePortCatalog[kind]?.inputs??[],outputs:nodePortCatalog[kind]?.outputs??[]};}
function edge(id:string,source:string,sourceHandle:string,target:string,targetHandle:string){return {id,source,sourceHandle,target,targetHandle};}
function validDag():CompiledDagPlan{return {nodes:[spec('p','prompt',{prompt:'A boat on water'}),spec('v','t2v',{model:variant.familyName,usageKey:variant.usageKey,serviceTier:tier,duration:variant.durationSeconds+' seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'2'}),spec('download','download')],edges:[edge('a','p','prompt','v','prompt'),edge('b','v','video','download','media')]};}
const refConfig={model:'Omni 1.2 Flash',serviceTier:tier,duration:'5 seconds',aspectRatio:'16:9',resolution:'720p',prompt:'Use cat reference and kitchen reference.'};
describe('WorkflowPreflightEngine',()=>{
 it('passes a complete DAG with registry credit estimate and ordered layers',async()=>{
  const probe=vi.fn().mockResolvedValue(provider);
  const r=await runPreflightCheck(validDag(),{projectId:'p',probeProvider:probe});
  expect(r.status,JSON.stringify(r.errors)).toBe('PASS');expect(r.credit.estimatedCredits).toBe(Number(variant.creditMapping[tier])*2);
  expect(r.executionPlan?.layers).toEqual([['p'],['v'],['download']]);expect(r.executionPlan?.providerConcurrency).toBe(1);expect(probe).toHaveBeenCalledOnce();
 });
 it('fails missing required Ref even on a disconnected node; no provider probe',async()=>{
  const dag=validDag();dag.nodes.push(spec('ref','reference',refConfig));
  const probe=vi.fn().mockResolvedValue(provider);
  const r=await runPreflightCheck(dag,{...ctx,probeProvider:probe});
  expect(r.status).toBe('FAILED');expect(r.executionPlan).toBeNull();
  expect(r.errors).toEqual(expect.arrayContaining([expect.objectContaining({code:'MISSING_REQUIRED_INPUT',nodeIds:['ref']})]));
  expect(probe).not.toHaveBeenCalled();
 });
 it('rejects unknown model or offline provider',async()=>{
  const dag=validDag();dag.nodes[1].config.model='nonexistent-model';
  expect((await runPreflightCheck(dag,ctx)).errors.some(e=>e.code==='INVALID_MODEL')).toBe(true);
  const r=await runPreflightCheck(validDag(),{...ctx,provider:{...provider,flowState:'DISCONNECTED'}});
  expect(r.status).toBe('FAILED');expect(r.errors.some(e=>e.code==='PROVIDER_OFFLINE')).toBe(true);
 });
 it('rejects cyclic dependencies without a runnable execution order',async()=>{
  const dag={nodes:[spec('a','videoUpscale'),spec('b','videoUpscale')],edges:[edge('a-b','a','video','b','video'),edge('b-a','b','video','a','video')]};
  const r=await runPreflightCheck(dag,ctx);expect(r.status).toBe('FAILED');expect(r.errors.some(e=>e.code==='CYCLE_DETECTED')).toBe(true);expect(r.topology.order).toEqual([]);expect(r.executionPlan).toBeNull();
 });
 it('passes after real cross-turn auto-wire, retaining unknown price warning',async()=>{
  const old=[node('p1','prompt',0,0,{config:{prompt:'Orange cat reference'}}),node('a1','t2i',0,0,{title:'Cat reference'}),node('p2','prompt',0,0,{config:{prompt:'Vintage kitchen reference'}}),node('a2','t2i',0,0,{title:'Kitchen reference'})];
  const existingEdges:FlowEdge[]=[edge('1','p1','prompt','a1','prompt'),edge('2','p2','prompt','a2','prompt')];
  const fresh:FlowNode[]=Array.from({length:6},(_,i)=>node('v'+i,'reference',0,0,{config:refConfig}));
  const nodes=[...old,...fresh].map(n=>spec(n.id,n.data.kind,n.data.config));
  const before=await runPreflightCheck({nodes,edges:existingEdges},ctx);expect(before.status).toBe('FAILED');
  const repaired=autoWireReferenceInputs({existingNodes:old,existingEdges,newNodes:fresh,newEdges:[],projectId:'p'});
  expect(repaired.repairs).toHaveLength(12);
  const after=await runPreflightCheck({nodes,edges:[...existingEdges,...repaired.edges]},ctx);
  expect(after.status,JSON.stringify(after.errors)).toBe('PASS');expect(after.credit.estimatedCredits).toBeNull();expect(after.warnings.some(e=>e.code==='CREDIT_ESTIMATE_INCOMPLETE')).toBe(true);
 });
 it('blocks insufficient balance, unknown strict budget, and mismatched provider project',async()=>{
  const dag=validDag();expect((await runPreflightCheck(dag,{...ctx,maxCredits:0})).errors.some(x=>x.code==='CREDIT_BUDGET_EXCEEDED')).toBe(true);
  expect((await runPreflightCheck(dag,{...ctx,provider:{...provider,credits:0}})).errors.some(x=>x.code==='INSUFFICIENT_CREDITS')).toBe(true);
  expect((await runPreflightCheck(dag,{...ctx,provider:{...provider,projectId:'other'}})).errors.some(x=>x.code==='PROVIDER_PROJECT_MISMATCH')).toBe(true);
  dag.nodes[1].config={...refConfig};expect((await runPreflightCheck(dag,{...ctx,requireKnownBudget:true})).errors.some(x=>x.code==='CREDIT_ESTIMATE_INCOMPLETE')).toBe(true);
 });
 it('rejects dangling connections, duplicate bindings and incompatible socket types',async()=>{
  const dag=validDag();dag.edges.push(edge('bad','missing','image','v','prompt'),edge('dupe','p','prompt','v','prompt'),edge('wrong','p','prompt','download','media'));
  const result=await runPreflightCheck(dag,ctx);
  for(const code of ['DANGLING_EDGE','DUPLICATE_EDGE','TYPE_MISMATCH'])expect(result.errors.some(e=>e.code===code),code).toBe(true);
 });
 it('blocks Veo 3.1 - Lite Extend and Edit Video at preflight while allowing Omni Edit and reused historical receipts',async()=>{
  const extendDag=(extConfig:Record<string,string>):CompiledDagPlan=>({
   nodes:[
    spec('p1','prompt',{prompt:'Base clip'}),
    spec('v1','t2v',{model:variant.familyName,usageKey:variant.usageKey,serviceTier:tier,duration:variant.durationSeconds+' seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'}),
    spec('p2','prompt',{prompt:'Continue or edit clip'}),
    spec('ext','extend',extConfig),
    spec('dl','download'),
   ],
   edges:[
    edge('e1','p1','prompt','v1','prompt'),
    edge('e2','v1','video','ext','video'),
    edge('e3','p2','prompt','ext','prompt'),
    edge('e4','ext','video','dl','media'),
   ],
  });
  const veoExtend=await runPreflightCheck(extendDag({model:'Veo 3.1 - Lite',mode:'Extend Forward',serviceTier:tier,duration:'8 seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'}),ctx);
  expect(veoExtend.status).toBe('FAILED');
  expect(veoExtend.executionPlan).toBeNull();
  expect(veoExtend.errors).toEqual(expect.arrayContaining([expect.objectContaining({code:'CAPABILITY_UNAVAILABLE',nodeIds:['ext']})]));

  const veoLowPrioExtend=await runPreflightCheck(extendDag({model:'Veo 3.1 - Lite [Lower Priority]',mode:'Extend Forward',serviceTier:tier,duration:'8 seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'}),ctx);
  expect(veoLowPrioExtend.status).toBe('FAILED');
  expect(veoLowPrioExtend.errors.some(e=>e.code==='CAPABILITY_UNAVAILABLE'&&e.nodeIds.includes('ext'))).toBe(true);

  const veoEdit=await runPreflightCheck(extendDag({model:'Veo 3.1 - Lite',mode:'Edit Video',serviceTier:tier,aspectRatio:'16:9',resolution:'720p',batchCount:'1'}),ctx);
  expect(veoEdit.status).toBe('FAILED');
  expect(veoEdit.errors.some(e=>e.code==='CAPABILITY_UNAVAILABLE'&&e.nodeIds.includes('ext'))).toBe(true);

  const omniEdit=await runPreflightCheck(extendDag({model:'Omni 1.2 Flash',usageKey:'abra_edit',mode:'Edit Video',serviceTier:tier,aspectRatio:'16:9',resolution:'720p',batchCount:'1'}),ctx);
  expect(omniEdit.status,JSON.stringify(omniEdit.errors)).toBe('PASS');

  const reusedHistorical=await runPreflightCheck(
   extendDag({model:'Veo 3.1 - Lite',mode:'Extend Forward',serviceTier:tier,duration:'8 seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'}),
   {...ctx,completedNodeIds:new Set(['p1','v1','p2','ext'])},
  );
  expect(reusedHistorical.status,JSON.stringify(reusedHistorical.errors)).toBe('PASS');
 });
 it('blocks retired models and retired usageKeys at preflight without silently substituting, while preserving historical completed receipts',async()=>{
  const singleShotDag=(cfg:Record<string,string>):CompiledDagPlan=>({
   nodes:[spec('p','prompt',{prompt:'A lantern floating on calm water'}),spec('v','t2v',cfg),spec('dl','download')],
   edges:[edge('e1','p','prompt','v','prompt'),edge('e2','v','video','dl','media')],
  });
  for(const cfg of [
   {model:'Omni 1.1 Flash',usageKey:'veo_omni_flash_10s',serviceTier:tier,duration:'10 seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'},
   {model:'Veo 3.1 - Fast',usageKey:'veo_3_1_t2v_fast',serviceTier:tier,duration:'8 seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'},
   {model:'Veo 3.1 - Quality',usageKey:'veo_3_1_t2v',serviceTier:tier,duration:'8 seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'},
   {model:'Veo 3.1 - Lite',usageKey:'veo_3_1_t2v_fast',serviceTier:tier,duration:'8 seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'},
   {model:'Veo 3.1 - Lite',usageKey:'veo_3_1_t2v',serviceTier:tier,duration:'8 seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'},
  ]){
   const res=await runPreflightCheck(singleShotDag(cfg),ctx);
   expect(res.status,JSON.stringify(cfg)).toBe('FAILED');
   expect(res.executionPlan).toBeNull();
   expect(res.errors,JSON.stringify(cfg)).toEqual(expect.arrayContaining([expect.objectContaining({code:'CAPABILITY_UNAVAILABLE',nodeIds:['v']})]));
  }
  const historicalOmni11=await runPreflightCheck(
   singleShotDag({model:'Omni 1.1 Flash',usageKey:'veo_omni_flash_10s',serviceTier:tier,duration:'10 seconds',aspectRatio:'16:9',resolution:'720p',batchCount:'1'}),
   {...ctx,completedNodeIds:new Set(['p','v'])},
  );
  expect(historicalOmni11.status,JSON.stringify(historicalOmni11.errors)).toBe('PASS');
 });
});
