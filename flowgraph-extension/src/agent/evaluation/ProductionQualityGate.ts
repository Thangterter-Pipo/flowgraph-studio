import { isCurrentAutoReview,SHOT_KINDS,type QcSnapshot } from './AutonomousVisualQc';
import { readVisionReviews } from '../visionQcEvidence';
import type { VisionReview } from '../visionQcReview';
import { planSelectiveRepair } from './SelectiveRepairPlanner';
import { evaluateContinueSafety } from '../policies/RecoveryPolicy';
import { assessRepairHistory,readRepairLedger } from './RepairLedger';
import { qcShotPrompt } from '../qcPromptIdentity';

export function inspectProductionQuality(s:QcSnapshot,reviews:VisionReview[]=readVisionReviews(s.projectId),storage:Pick<Storage,'getItem'>=localStorage){
 const ledger=readRepairLedger(s.projectId,storage);
 const safety=evaluateContinueSafety(s.projectId,s.nodes,s.edges);
 const shots=s.nodes.filter(n=>SHOT_KINDS.has(n.data.kind));
 const finals=s.nodes.filter(n=>n.data.kind==='videoConcat');
 const inspect=(n:typeof s.nodes[number],final=false)=>{
  const review=reviews.find(r=>r.nodeId===n.id);
  const current=isCurrentAutoReview(review,n,s)?review:undefined;
  const history=assessRepairHistory(s,n.id,current,ledger);
  const high=current?.findings.filter(f=>f.severity==='high').length??0,medium=current?.findings.filter(f=>f.severity==='medium').length??0;
  const briefIncomplete=!final&&(!qcShotPrompt(n,s.nodes,s.edges).trim()||current?.briefCoverage!=='complete_input'||!!current.limitations.some(l=>/truncat|ends mid.sentenc|incomplete (?:brief|prompt)|brief.{0,35}(?:cut off|missing)/i.test(l)));
  const missingRefs=s.edges.filter(e=>e.target===n.id&&['references','image','startImage','endImage'].includes(e.targetHandle??'')).length>(current?.referenceFrameCount??0);
  let action='CHECK_RENDER';let reason='No current successful source media.';
  let repair:ReturnType<typeof planSelectiveRepair>|undefined;
  if(n.data.status==='success'&&n.data.result?.projectId===s.projectId&&n.data.result.type==='video'&&n.data.result.mediaId){
   if(!current){action='SCAN';reason='Missing or stale source-bound Vision review.';}
   else if(!final&&briefIncomplete){action='RESCAN_FULL_BRIEF';reason='Previous review lacks complete shot brief.';}
   else if(current.verdict==='acceptable'&&(high||medium)){action='HUMAN_REVIEW';reason='Contradiction between findings and verdict.';}
   else if((current.verdict==='needs_regeneration'||(current.verdict==='needs_review'&&high>0))&&!final){
    if(history.blocked){action='HUMAN_REVIEW';reason='Repair history requires recheck or attempt limit reached.';}
    else try{
     repair=planSelectiveRepair(s,n.id,reviews);
     action=repair.canContinueSelectively?'PROPOSE_REPAIR':!repair.promptBudgetOk?'COMPACT_PROMPT':'HUMAN_REVIEW';
     reason=repair.canContinueSelectively?'One approval-bound selective plan available.':repair.blockers.join('; ');
    }catch(e){action='HUMAN_REVIEW';reason=e instanceof Error?e.message:'REPAIR_PLAN_UNAVAILABLE';}
   }else if(current.verdict!=='acceptable'||missingRefs){action='HUMAN_REVIEW';reason=missingRefs?'Not all connected reference stills were compared.':'Sample evidence is inconclusive or has visible defects.';}
   else{action='SAMPLES_ACCEPTABLE';reason='Only sampled visual evidence; motion, sound, continuity and delivery not verified.';}
  }
  return {nodeId:n.id,title:n.data.title,mediaId:n.data.result?.projectId===s.projectId?n.data.result.mediaId:undefined,
   evidence:current?'CURRENT':'UNVERIFIED',verdict:current?.verdict??'unverified',high,medium,action,reason,
   briefIncomplete,missingRefs,repairHistory:{attempts:history.attempts,maxAttempts:history.maxAttempts,outcome:history.outcome},
   repair:repair?{regenerateNodeIds:repair.regenerateNodeIds,preserveNodeIds:repair.preserveNodeIds,promptLength:repair.promptLength,blockers:repair.blockers}:undefined};
 };
 const shotActions=shots.map(n=>inspect(n)),finalActions=finals.map(n=>inspect(n,true));
 const priority:Record<string,number>={CHECK_RENDER:0,SCAN:1,RESCAN_FULL_BRIEF:1,HUMAN_REVIEW:2,PROPOSE_REPAIR:3,COMPACT_PROMPT:3,SAMPLES_ACCEPTABLE:4};
 // Prioritize evidence gaps before edits; among safe candidates prefer fewer regenerated media nodes, then severe findings.
 const ordered=[...shotActions].sort((a,b)=>priority[a.action]-priority[b.action]||(a.repair?.regenerateNodeIds.length??Infinity)-(b.repair?.regenerateNodeIds.length??Infinity)||b.high-a.high||a.nodeId.localeCompare(b.nodeId));
 const busy=safety.busyNodeIds.length>0;
 const next=ordered.find(a=>a.action!=='SAMPLES_ACCEPTABLE')??finalActions.find(a=>a.action!=='SAMPLES_ACCEPTABLE');
 return {projectId:s.projectId,shots:shotActions,finals:finalActions,totalShots:shots.length,currentReviews:shotActions.filter(a=>a.evidence==='CURRENT').length,
  sampleGate:shots.length>0&&shotActions.every(a=>a.action==='SAMPLES_ACCEPTABLE')&&finalActions.length>0&&finalActions.every(a=>a.action==='SAMPLES_ACCEPTABLE')?'SAMPLED_ACCEPTABLE':'NOT_CLEARED',
  nextAction:busy?{action:'WAIT_RUNTIME'}:next?{action:next.action,nodeId:next.nodeId,reason:next.reason}:{action:'MANUAL_FINAL_QC'},
  renderSafety:{allowed:safety.allowed,successfulPaidAtRisk:safety.successfulPaidAtRisk,blockedNodeIds:safety.runtime.blocked},
  fullMotion:'UNVERIFIED',audio:'UNVERIFIED',crossShotContinuity:'UNVERIFIED',delivery:'UNVERIFIED',renderDispatched:false,
  note:'Read-only project quality assessment, no dispatch. Do not describe sample acceptance as film acceptance. Repair one approved plan, render separately, then recheck the new media before proposing another edit.'};
}
