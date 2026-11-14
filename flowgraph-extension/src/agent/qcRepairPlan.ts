import type { FlowNode, FlowEdge } from '../ui/studio/model';
import type { VisionReview, VisionFinding } from './visionQcReview';
import type { FilmBible } from './filmBible';
import { qcPromptFingerprint, qcShotPrompt } from './qcPromptIdentity';

export type QcRepairPlan={
  version:1;
  projectId:string;
  nodeId:string;
  mediaId:string;
  bibleRevision:number;
  targetNodeId:string;
  source:'node-config'|'prompt-node';
  originalPrompt:string;
  proposedPrompt:string;
  findings:VisionFinding[];
  summary:string;
  warning:string;
  requiresApproval:true;
  requiresRenderApproval:true;
};
const MAX_PROMPT=6000;
function getPromptTarget(node:FlowNode,nodes:FlowNode[],edges:FlowEdge[]):{node:FlowNode;source:QcRepairPlan['source']}|undefined{
  const incoming=edges.filter(e=>e.target===node.id&&e.targetHandle==='prompt');
  if(node.data.config.prompt?.trim() && !incoming.length)return {node,source:'node-config'};
  if(node.data.config.prompt?.trim() && incoming.length)return undefined;
  if(incoming.length!==1)return undefined;
  const edge=incoming[0];
  // Never rewrite a shared upstream prompt, as other shots depend on it.
  if(edges.filter(e=>e.source===edge.source&&e.sourceHandle===edge.sourceHandle).length!==1)return undefined;
  const upstream=nodes.find(n=>n.id===edge.source);
  if(upstream?.data.kind!=='prompt'||!upstream.data.config.prompt?.trim())return undefined;
  return {node:upstream,source:'prompt-node'};
}
/** Derives a preview-only repair. No mutations and no media generation. */
export function prepareQcRepairPlan(input:{
  projectId:string;nodeId:string;nodes:FlowNode[];edges:FlowEdge[];
  bible:FilmBible;review:VisionReview;
}):QcRepairPlan {
  const {projectId,nodeId,nodes,edges,bible,review}=input;
  const shot=nodes.find(n=>n.id===nodeId);
  if(!shot||!shot.data.result||shot.data.status!=='success'
    ||!shot.data.result.mediaId||shot.data.result.projectId!==projectId
    ||review.projectId!==projectId||review.nodeId!==nodeId
    ||review.mediaId!==shot.data.result.mediaId||review.mediaType!==shot.data.result.type
    ||bible.projectId!==projectId||review.bibleRevision!==bible.revision)
    throw new Error('QC_REPAIR_STALE_EVIDENCE');
  if(review.promptFingerprint!==qcPromptFingerprint(qcShotPrompt(shot,nodes,edges)))
    throw new Error('QC_REPAIR_PROMPT_CHANGED');
  if(review.verdict==='acceptable')throw new Error('QC_REPAIR_NOT_REQUIRED');
  const actionable=review.findings.filter(f=>f.observation.trim()
    &&f.suggestion.trim()&&['medium','high'].includes(f.severity)).slice(0,6);
  if(!actionable.length)throw new Error('QC_REPAIR_NO_ACTIONABLE_FINDINGS');
  const target=getPromptTarget(shot,nodes,edges);
  if(!target)throw new Error('QC_REPAIR_NO_SAFE_PROMPT_TARGET');
  const originalPrompt=target.node.data.config.prompt;
  const notes=actionable.map((f,i)=>
    'QC '+(i+1)+' ['+f.category+']: '+f.suggestion.trim().replace(/\s+/g,' ').slice(0,450));
  const suffix='\n\n[QC REPAIR GUIDANCE — proposed, not rendered]\n'+notes.join('\n');
  if(originalPrompt.length+suffix.length>MAX_PROMPT)throw new Error('QC_REPAIR_PROMPT_TOO_LONG');
  return {
    version:1,projectId,nodeId,mediaId:review.mediaId,bibleRevision:bible.revision,
    targetNodeId:target.node.id,source:target.source,
    originalPrompt,proposedPrompt:originalPrompt+suffix,
    findings:actionable,summary:'Dự thảo sửa '+actionable.length+' vấn đề quan sát từ frame mẫu.',
    warning:'Chưa sửa hoặc render. Phải giữ phong cách gốc; dấu sáng cố định một góc có thể là overlay/watermark cần xử lý hậu kỳ, không chắc là lỗi prompt. Mọi lần render cần phê duyệt riêng.',
    requiresApproval:true,requiresRenderApproval:true,
  };
}
