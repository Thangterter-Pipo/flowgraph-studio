import type { QcSnapshot } from './AutonomousVisualQc';
import type { VisionReview } from '../visionQcReview';
import { qcPromptFingerprint,qcShotPrompt } from '../qcPromptIdentity';
import { isCurrentAutoReview } from './AutonomousVisualQc';

type Attempt={nodeId:string;mediaId:string;bibleRevision:number;sourceFingerprint:string;proposedFingerprint:string;beforeHigh:number;beforeMedium:number;createdAt:number;state:'authorized_edit'|'applied'};
type Ledger={version:1;projectId:string;attempts:Attempt[]};
type Store=Pick<Storage,'getItem'|'setItem'>;
const MAX_RECORDS=100,MAX_ATTEMPTS=2;
const key=(id:string)=>{if(!/^[\w-]{1,128}$/.test(id))throw Error('INVALID_REPAIR_PROJECT');return 'flowgraph.repairLedger.v1.'+id;};
const fp=(v:unknown)=>typeof v==='string'&&/^v1-[a-z0-9]+-[a-f0-9]+$/.test(v);
export function readRepairLedger(projectId:string,storage:Pick<Storage,'getItem'>=localStorage):Ledger{
 const raw=storage.getItem(key(projectId));if(!raw)return {version:1,projectId,attempts:[]};
 if(raw.length>100000)throw Error('REPAIR_LEDGER_INVALID');
 const j=JSON.parse(raw) as Ledger;
 if(!j||j.version!==1||j.projectId!==projectId||!Array.isArray(j.attempts)||j.attempts.length>MAX_RECORDS||j.attempts.some(a=>!a||typeof a.nodeId!=='string'||a.nodeId.length>128||typeof a.mediaId!=='string'||a.mediaId.length>256||!Number.isSafeInteger(a.bibleRevision)||!fp(a.sourceFingerprint)||!fp(a.proposedFingerprint)||!Number.isSafeInteger(a.beforeHigh)||a.beforeHigh<0||a.beforeHigh>12||!Number.isSafeInteger(a.beforeMedium)||a.beforeMedium<0||a.beforeMedium>12||!Number.isFinite(a.createdAt)||!['authorized_edit','applied'].includes(a.state)))throw Error('REPAIR_LEDGER_INVALID');
 return j;
}
export function assessRepairHistory(s:QcSnapshot,nodeId:string,review:VisionReview|undefined,ledger:Ledger){
 if(ledger.projectId!==s.projectId)throw Error('REPAIR_LEDGER_PROJECT_MISMATCH');
 const records=ledger.attempts.filter(a=>a.nodeId===nodeId&&a.bibleRevision===s.bible.revision);
 const last=records.at(-1),n=s.nodes.find(n=>n.id===nodeId);
 let outcome='NOT_ATTEMPTED';
 if(last){
  if(!n||n.data.status!=='success'||!n.data.result?.mediaId||n.data.result.mediaId===last.mediaId)outcome='WAIT_NEW_MEDIA';
  else if(qcPromptFingerprint(qcShotPrompt(n,s.nodes,s.edges))!==last.proposedFingerprint)outcome='PROMPT_CHANGED';
  else if(!isCurrentAutoReview(review,n,s)||review.checkedAt<=last.createdAt)outcome='RECHECK_REQUIRED';
  else if(review.verdict==='acceptable'&&!review.findings.some(f=>f.severity==='high'||f.severity==='medium'))outcome='SAMPLES_IMPROVED';
  else outcome='REVIEW_STILL_REQUIRED';
 }
 const blocked=records.length>=MAX_ATTEMPTS||ledger.attempts.length>=MAX_RECORDS||['WAIT_NEW_MEDIA','RECHECK_REQUIRED','PROMPT_CHANGED'].includes(outcome);
 return {attempts:records.length,maxAttempts:MAX_ATTEMPTS,outcome,blocked,last};
}
export function reserveRepairAttempt(s:QcSnapshot,plan:{nodeId:string;mediaId:string;sourceFingerprint:string;proposedPrompt:string},review:VisionReview|undefined,storage:Store=localStorage){
 const n=s.nodes.find(n=>n.id===plan.nodeId);
 if(!n||!isCurrentAutoReview(review,n,s)||review.mediaId!==plan.mediaId||review.sourceFingerprint!==plan.sourceFingerprint)throw Error('REPAIR_LEDGER_STALE_EVIDENCE');
 const ledger=readRepairLedger(s.projectId,storage);
 const history=assessRepairHistory(s,plan.nodeId,review,ledger);
 const proposedFingerprint=qcPromptFingerprint(plan.proposedPrompt);
 if(history.blocked||ledger.attempts.some(a=>a.nodeId===plan.nodeId&&a.bibleRevision===s.bible.revision&&(a.mediaId===plan.mediaId||a.proposedFingerprint===proposedFingerprint)))throw Error('REPAIR_ATTEMPT_LIMIT_OR_DUPLICATE');
 const attempt:Attempt={nodeId:plan.nodeId,mediaId:plan.mediaId,bibleRevision:s.bible.revision,sourceFingerprint:plan.sourceFingerprint,proposedFingerprint,beforeHigh:review.findings.filter(f=>f.severity==='high').length,beforeMedium:review.findings.filter(f=>f.severity==='medium').length,createdAt:Date.now(),state:'authorized_edit'};
 ledger.attempts.push(attempt);
 // Save before edit. A lost/failed commit consumes an attempt conservatively; never silently retry it.
 storage.setItem(key(s.projectId),JSON.stringify(ledger));
 return attempt;
}
export function confirmRepairAttempt(projectId:string,attempt:Attempt,storage:Store=localStorage){
 const ledger=readRepairLedger(projectId,storage);
 const a=ledger.attempts.find(x=>x.nodeId===attempt.nodeId&&x.mediaId===attempt.mediaId&&x.createdAt===attempt.createdAt&&x.proposedFingerprint===attempt.proposedFingerprint);
 if(!a)throw Error('REPAIR_ATTEMPT_MISSING');
 a.state='applied';storage.setItem(key(projectId),JSON.stringify(ledger));
}
