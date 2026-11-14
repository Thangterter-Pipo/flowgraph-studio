import type { FlowNode, FlowEdge } from '../../ui/studio/model';
import { buildRunModePlan, type RunReceipt } from '../../ui/studio/workflowRunMode';

/** Advisory and execution preflight share the same actual Continue planner. */
export const PAID_MEDIA_KINDS = new Set(['t2i','t2v','i2v','reference','interpolation','extend','imageUpscale','videoUpscale']);
export function evaluateContinueSafety(projectId:string,nodes:FlowNode[],edges:FlowEdge[]){
 const runtime=buildRunModePlan('continue',nodes,edges,projectId);
 const reuse=new Set(runtime.reuse);
 const successfulPaid=nodes.filter(n=>PAID_MEDIA_KINDS.has(n.data.kind)&&n.data.status==='success');
 const risk=successfulPaid.filter(n=>{
  if(!reuse.has(n.id))return true;
  // If UI has an observed output, it must not contradict the receipt.
  const result=n.data.result;
  if(!result?.mediaId)return false;
  if(result.projectId!==projectId)return true;
  const receipt=n.data.runReceipt as RunReceipt|undefined;
  const flat=Object.values(receipt?.outputs??{}).flatMap(v=>Array.isArray(v)?v:v?[v]:[]);
  return !flat.some(v=>{
   const m=v.value;
   return m!==null&&typeof m==='object'&&'mediaId' in m&&m.mediaId===result.mediaId
    &&'projectId' in m&&m.projectId===projectId;
  });
 }).map(n=>n.id);
 const busy=nodes.filter(n=>n.data.status==='running'||n.data.status==='queued').map(n=>n.id);
 const reason=busy.length?'RUN_ALREADY_ACTIVE':risk.length?'SUCCESSFUL_MEDIA_REUSE_UNVERIFIED':runtime.blocked.length?'CONTINUE_PLAN_BLOCKED':undefined;
 return {runtime,protectedPaidNodeIds:successfulPaid.map(n=>n.id),successfulPaidAtRisk:risk,busyNodeIds:busy,reason,allowed:!reason};
}
