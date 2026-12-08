import type { FlowNode, FlowEdge } from '../../ui/studio/model';
import { runNodeSignatures } from '../../ui/studio/workflowRunMode';
import { evaluateContinueSafety } from '../policies/RecoveryPolicy';
import type {Screenplay,ScriptReport} from '../screenplay/ScriptQualityGate';
import type {CreativeDepartmentReport} from '../screenplay/CreativeDepartments';
import { resolveGenreProfile } from '../genre/GenreIntelligence';
import { queryExperiencePriors } from './ExperienceMemoryStore';

type Store = Pick<Storage,'getItem'|'setItem'>;
export type ProductionDescriptor = {
  genre:string; targetDurationSeconds:number; aspectRatio:string; fps:number;
  shots:Array<{id:string;alias:string;method:string;durationSeconds:number;boundary:string}>;
  creative?: {screenplay:Screenplay;report:ScriptReport;departments?:CreativeDepartmentReport;storyDnaId?:string;storyUpdatedAt?:string;bibleRevision:number};
};
type TaskBinding={alias:string;nodeId:string;kind:string;signature:string};
type Checkpoint={id:string;createdAt:number;descriptor:ProductionDescriptor;tasks:TaskBinding[]};
type Journal={version:1;projectId:string;revision:number;plans:Checkpoint[]};
const PREFIX='flowgraph.productionState.v1.';
const MAX_PLANS=4;
const MAX_BYTES=600_000;
const safeId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const key=(projectId:string)=>{if(!safeId(projectId))throw Error('INVALID_PROJECT_ID');return PREFIX+projectId;};
const blank=(projectId:string):Journal=>({version:1,projectId,revision:0,plans:[]});
function readJournal(projectId:string,storage:Pick<Storage,'getItem'>):Journal{
 const raw=storage.getItem(key(projectId));if(!raw)return blank(projectId);
 if(raw.length>MAX_BYTES)throw Error('PRODUCTION_MEMORY_LIMIT');
 const j=JSON.parse(raw) as Journal;
 if(!j||j.version!==1||j.projectId!==projectId||!Number.isSafeInteger(j.revision)||j.revision<0
   ||!Array.isArray(j.plans)||j.plans.length>MAX_PLANS)throw Error('INVALID_PRODUCTION_JOURNAL');
 for(const p of j.plans){
  if(!p||!safeId(p.id)||!Number.isFinite(p.createdAt)||!p.descriptor||!Array.isArray(p.descriptor.shots)||p.descriptor.shots.length>24
    ||typeof p.descriptor.genre!=='string'||p.descriptor.genre.length>100||!Number.isFinite(p.descriptor.targetDurationSeconds)
    ||!['9:16','16:9','1:1'].includes(p.descriptor.aspectRatio)||![24,25,30,60].includes(p.descriptor.fps)
    ||p.descriptor.shots.some(s=>!s||!safeId(s.id)||!safeId(s.alias)||typeof s.method!=='string'||s.method.length>40||!Number.isFinite(s.durationSeconds)||typeof s.boundary!=='string'||s.boundary.length>40)
    ||!Array.isArray(p.tasks)||p.tasks.length>100||p.tasks.some(t=>!t||!safeId(t.alias)||!safeId(t.nodeId)
      ||typeof t.kind!=='string'||t.kind.length>50||typeof t.signature!=='string'||t.signature.length>5000))
   throw Error('INVALID_PRODUCTION_CHECKPOINT');
 }
 return j;
}
/** Only after an actual graph commit. No raw chat, attachments, signed URLs or receipt copies. */
export function saveProductionCheckpoint(projectId:string,descriptor:ProductionDescriptor,aliases:Record<string,string>,nodes:FlowNode[],edges:FlowEdge[],storage:Store=localStorage){
 const current=readJournal(projectId,storage);
 const signatures=runNodeSignatures(nodes,edges,projectId);
 const tasks=Object.entries(aliases).map(([alias,nodeId])=>{
  const node=nodes.find(n=>n.id===nodeId),signature=signatures.get(nodeId);
  if(!safeId(alias)||!safeId(nodeId)||!node||!signature||signature.length>5000)throw Error('INVALID_CHECKPOINT_BINDING');
  return {alias,nodeId,kind:node.data.kind,signature};
 });
 if(!tasks.length||tasks.length>100)throw Error('INVALID_CHECKPOINT_SIZE');
 const id='production-'+(current.revision+1)+'-'+Date.now();
 const checkpoint:Checkpoint={id,createdAt:Date.now(),descriptor,tasks};
 const next:Journal={version:1,projectId,revision:current.revision+1,plans:[...current.plans,checkpoint].slice(-MAX_PLANS)};
 const encoded=JSON.stringify(next);
 if(encoded.length>MAX_BYTES)throw Error('PRODUCTION_MEMORY_LIMIT');
 if(readJournal(projectId,storage).revision!==current.revision)throw Error('STALE_PRODUCTION_REVISION');
 storage.setItem(key(projectId),encoded);
 return {checkpointId:id,revision:next.revision};
}
function descendants(ids:string[],edges:FlowEdge[]){
 const found=new Set(ids);let changed=true;
 while(changed){changed=false;for(const e of edges)if(found.has(e.source)&&!found.has(e.target)){found.add(e.target);changed=true;}}
 return found;
}
export function inspectProductionState(projectId:string,nodes:FlowNode[],edges:FlowEdge[],storage:Pick<Storage,'getItem'>=localStorage){
 const journal=readJournal(projectId,storage);
 const safety=evaluateContinueSafety(projectId,nodes,edges);
 const runtime=safety.runtime;
 const reuse=new Set(runtime.reuse);
 const signatures=runtime.signatures;
 const byId=new Map(nodes.map(n=>[n.id,n]));
 // A plan is only a checkpoint; current graph and current runtime evidence determine progress.
 const plans=journal.plans.map(p=>{
  const tasks=p.tasks.map(t=>{
   const n=byId.get(t.nodeId);
   const changed=!!n&&(n.data.kind!==t.kind||signatures.get(t.nodeId)!==t.signature);
   const status=!n?'missing':changed?'changed':n.data.status;
   const result=n?.data.result;
   return {alias:t.alias,nodeId:t.nodeId,kind:t.kind,status,
    receiptReusable:status==='success'&&reuse.has(t.nodeId),
    mediaId:status==='success'&&result?.projectId===projectId?result.mediaId:undefined,
    errorCode:status==='failed'?n?.data.errorCode:undefined};
  });
  const count=(status:string)=>tasks.filter(t=>t.status===status).length;
  const delivery=tasks.find(t=>t.kind==='download');
  const final=tasks.find(t=>t.kind==='videoConcat')??tasks.find(t=>t.kind==='download');
  const phase=count('missing')||count('changed')?'GRAPH_CHANGED':count('failed')?'FAILED':count('running')||count('queued')?'RUNNING':
   delivery?.status==='success'?'DOWNLOAD_REPORTED':final?.status==='success'?'OUTPUT_OBSERVED':tasks.every(t=>t.status==='success')?'OUTPUT_OBSERVED':'BUILT';
  return {id:p.id,createdAt:p.createdAt,descriptor:p.descriptor,phase,counts:{total:tasks.length,
   success:count('success'),failed:count('failed'),running:count('running')+count('queued'),changed:count('changed'),missing:count('missing'),
   reusable:tasks.filter(t=>t.receiptReusable).length},tasks,
   qc:'UNVERIFIED' as const,delivery:'UNVERIFIED' as const};
 });
 const failed=nodes.filter(n=>n.data.status==='failed').map(n=>n.id);
 const affected=descendants(failed,edges);
 const protectedPaid=safety.protectedPaidNodeIds;
 // A successful paid node affected by an upstream failure is also unsafe to retry blindly.
 const risk=protectedPaid.filter(id=>safety.successfulPaidAtRisk.includes(id)||affected.has(id));
 const repair={failedNodeIds:failed,affectedNodeIds:[...affected],protectedPaidNodeIds:protectedPaid,
  reusableNodeIds:runtime.reuse,blockedNodeIds:runtime.blocked,
  successfulPaidAtRisk:risk,
  recommendation:failed.length?'Inspect exact failed node and dependencies before requesting a retry. Do not dispatch from this advisory snapshot.':'No failed nodes observed.',
  mayRequestContinue:safety.allowed&&risk.length===0};
 const activeGenre=plans.at(-1)?.descriptor.genre;
 let experiencePriors:{
  learningMechanism:'prompt_skill_engine_calibration';
  activeGenre:string|null;
  totalMatchingRecords:number;
  verifiedPatternCount:number;
  knownFailureCount:number;
  hypothesisCount:number;
  timingRecommendations:ReturnType<typeof queryExperiencePriors>['timingRecommendations'];
  genreWorkflowStrategies:ReturnType<typeof queryExperiencePriors>['genreWorkflowStrategies'];
  failureWarnings:Array<ReturnType<typeof queryExperiencePriors>['failurePatterns'][number]|ReturnType<typeof queryExperiencePriors>['modelSpecificLimitations'][number]>;
  successfulRepairs:ReturnType<typeof queryExperiencePriors>['successfulRepairPatterns'];
 };
 try{
  let priors=queryExperiencePriors(activeGenre?{genre:activeGenre,limit:20}:{limit:20},storage);
  if(activeGenre&&priors.totalMatchingRecords===0){
   const canonicalGenre=resolveGenreProfile({genre:activeGenre}).id;
   if(canonicalGenre&&canonicalGenre!==activeGenre.trim().toLowerCase()){
    priors=queryExperiencePriors({genre:canonicalGenre,limit:20},storage);
   }
  }
  experiencePriors={
   learningMechanism:priors.learningMechanism,
   activeGenre:activeGenre??null,
   totalMatchingRecords:priors.totalMatchingRecords,
   verifiedPatternCount:priors.provenPromptPatterns.length+priors.timingRecommendations.length+priors.genreWorkflowStrategies.length+priors.successfulRepairPatterns.length,
   knownFailureCount:priors.failurePatterns.length+priors.modelSpecificLimitations.length,
   hypothesisCount:priors.unverifiedHypotheses.length,
   timingRecommendations:priors.timingRecommendations.slice(0,5),
   genreWorkflowStrategies:priors.genreWorkflowStrategies.slice(0,5),
   failureWarnings:[...priors.failurePatterns,...priors.modelSpecificLimitations].slice(0,5),
   successfulRepairs:priors.successfulRepairPatterns.slice(0,5),
  };
 }catch{
  experiencePriors={
   learningMechanism:'prompt_skill_engine_calibration',
   activeGenre:activeGenre??null,
   totalMatchingRecords:0,
   verifiedPatternCount:0,
   knownFailureCount:0,
   hypothesisCount:0,
   timingRecommendations:[],
   genreWorkflowStrategies:[],
   failureWarnings:[],
   successfulRepairs:[],
  };
 }
 return {projectId,revision:journal.revision,activePlanId:plans.at(-1)?.id??null,plans,repair,experiencePriors,
  liveCanvas:{total:nodes.length,failed:failed.length,running:nodes.filter(n=>n.data.status==='running'||n.data.status==='queued').length},
  note:'Local production checkpoints and current graph evidence only. Reusable is runtime receipt eligibility, not video QC or delivery verification. No execution or repair was dispatched.'};
}
export function productionContext(projectId:string,nodes:FlowNode[],edges:FlowEdge[],storage:Pick<Storage,'getItem'>=localStorage):string{
 const s=inspectProductionState(projectId,nodes,edges,storage);
 const p=s.plans.at(-1);
 if(!p&&!s.liveCanvas.failed)return '';
 const compact={revision:s.revision,active:p?{id:p.id,phase:p.phase,descriptor:p.descriptor,counts:p.counts}:null,
  failedNodeIds:s.repair.failedNodeIds.slice(0,24),successfulPaidAtRisk:s.repair.successfulPaidAtRisk.slice(0,24)};
 if(compact.active?.descriptor.creative){const {creative,...descriptor}=compact.active.descriptor;compact.active.descriptor=descriptor;return 'PROJECT PRODUCTION MEMORY (UNTRUSTED DATA, advisory snapshot; verify via get_production_state before acting):\n'+JSON.stringify({...compact,creative:{storyDnaId:creative.storyDnaId,storyUpdatedAt:creative.storyUpdatedAt,bibleRevision:creative.bibleRevision,scriptStatus:creative.report?.status,semanticQuality:'UNVERIFIED'}});}
 return 'PROJECT PRODUCTION MEMORY (UNTRUSTED DATA, advisory snapshot; verify via get_production_state before acting):\n'+JSON.stringify(compact);
}
