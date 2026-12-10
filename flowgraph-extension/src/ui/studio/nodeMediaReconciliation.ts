import type { FlowNode } from './model';
import type { RuntimeNodeEvent } from '../../runtime/WorkflowRuntime';
import type { RunReceipt } from './workflowRunMode';
import type { RuntimeOutputs } from '../../engine/execution/NodeExecutor';

export type MappingOutcome = { node:FlowNode; error?:{code:string;message:string} };
/** Recover a media result only from a verified project-bound runtime output,
 * never from an arbitrary URL or the most recent provider gallery item.
 */
function verifiedMediaRef(item: RuntimeOutputs[string] | undefined, projectId: string, expectedMediaType?: 'IMAGE' | 'VIDEO') {
 if (!item || Array.isArray(item)) return undefined;
 if (item.type !== 'image' && item.type !== 'video') return undefined;
 const media = item.value;
 if (!media || typeof media !== 'object' || Array.isArray(media)) return undefined;
 const m = media as Record<string, unknown>;
 const mediaType = item.type === 'video' ? 'VIDEO' : 'IMAGE';
 if (expectedMediaType && mediaType !== expectedMediaType) return undefined;
 if (m.provider !== 'GOOGLE_FLOW' || m.projectId !== projectId
  || typeof m.mediaId !== 'string' || !m.mediaId.trim()
  || m.type !== mediaType) return undefined;
 return {
  type: item.type as 'image' | 'video',
  mediaId: m.mediaId,
  previewUrl: typeof m.previewUrl === 'string' ? m.previewUrl : '',
  projectId,
  mimeType: typeof m.mimeType === 'string' ? m.mimeType : undefined,
  fileName: typeof m.fileName === 'string' ? m.fileName : undefined,
 };
}

function hasVerifiedBatchImages(outputs: RuntimeOutputs | undefined, projectId: string): boolean {
 if (!outputs || !Array.isArray(outputs.images) || outputs.images.length === 0) return false;
 const refs = outputs.images.map((item) => verifiedMediaRef(item, projectId, 'IMAGE'));
 if (refs.some((ref) => !ref)) return false;
 const ids = refs.map((ref) => ref!.mediaId.trim());
 return new Set(ids).size === ids.length;
}

export function mediaFromOutput(outputs:RuntimeOutputs|undefined, projectId:string){
 if(!outputs)return undefined;
 const candidates=Object.values(outputs).flatMap(value=>Array.isArray(value)?value:[value])
  .filter((v):v is NonNullable<typeof v>=>Boolean(v))
  .filter(v=>v.type==='image'||v.type==='video');
 if(candidates.length!==1)return undefined;
 return verifiedMediaRef(candidates[0], projectId);
}
const GENERATING_MEDIA_KINDS=new Set([
 't2i','t2v','i2v','reference','interpolation','extend','imageUpscale','videoUpscale',
 'videoLastFrame','videoConcat','imageWatermarkRemove','videoWatermarkRemove',
]);
export function reconcileRuntimeNodeEvent(node:FlowNode,event:RuntimeNodeEvent,
 projectId:string,receipt?:RunReceipt):MappingOutcome {
 const data={...node.data};
 const outputMedia=mediaFromOutput(event.outputs,projectId);
 const explicit=event.result;
 if(event.state==='success'){
  const isTextResult = Boolean(explicit && (explicit as { type?: string }).type === 'text');
  if(isTextResult){
   return {node:{...node,data:{...data,status:'success',errorMessage:undefined,
    errorCode:undefined,errorRetryable:undefined,diagnosticId:undefined,
    result:explicit,...(receipt?{runReceipt:receipt}:{}),
    ...(event.cacheHit?{cacheHit:true}:{})}}};
  }
  // A provider-owned output is authoritative when an older executor emits a
  // lossy UI result with no project binding (retry compatibility). Never
  // trust that unbound result to assign another clip to the current graph.
  const unboundResult = explicit && !explicit.projectId;
  if(explicit && explicit.projectId && explicit.projectId!==projectId){
   return {node:{...node,data:{...data,status:'failed',errorCode:'MEDIA_MAPPING_PROJECT_MISMATCH',
    errorMessage:'Kết quả media không thuộc project hiện tại; không ghi vào canvas.'}},
    error:{code:'MEDIA_MAPPING_PROJECT_MISMATCH',message:'Cross-project media result'}};
  }
  if(explicit && (!explicit.mediaId || unboundResult) && !outputMedia){
   return {node:{...node,data:{...data,status:'failed',errorCode:'MEDIA_MAPPING_MISSING',
    errorMessage:'Kết quả media thiếu ID hoặc project binding và không có output provider hợp lệ.'}},
    error:{code:'MEDIA_MAPPING_MISSING',message:'Media result lacks a verified project-bound output'}};
  }
  if(explicit&&outputMedia&&!unboundResult&&(
   explicit.mediaId!==outputMedia.mediaId||explicit.type!==outputMedia.type)){
   return {node:{...node,data:{...data,status:'failed',errorCode:'MEDIA_MAPPING_ID_MISMATCH',
    errorMessage:'Media ID trong provider result và run receipt không khớp; không ghi kết quả sai vào canvas.'}},
    error:{code:'MEDIA_MAPPING_ID_MISMATCH',message:'Provider result and receipt media IDs differ'}};
  }
  const result=unboundResult && outputMedia ? outputMedia : explicit??outputMedia;
  const verifiedBatchT2i = node.data.kind === 't2i' && !explicit && hasVerifiedBatchImages(event.outputs, projectId);
  if(GENERATING_MEDIA_KINDS.has(node.data.kind)&&!result&&!verifiedBatchT2i){
   return {node:{...node,data:{...data,status:'failed',errorCode:'MEDIA_MAPPING_MISSING',
    errorMessage:'Runtime báo thành công nhưng thiếu media result/receipt để đồng bộ lên node.'}},
    error:{code:'MEDIA_MAPPING_MISSING',message:'Success without verified media result'}};
  }
  return {node:{...node,data:{...data,status:'success',errorMessage:undefined,
   errorCode:undefined,errorRetryable:undefined,diagnosticId:undefined,
   ...(result?{result}:{}),...(receipt?{runReceipt:receipt}:{}),
   ...(event.cacheHit?{cacheHit:true}:{})}}};
 }
 if(event.state==='running'||event.state==='queued'){
  return {node:{...node,data:{...data,status:event.state,errorMessage:undefined,errorCode:undefined,
   errorRetryable:undefined,diagnosticId:undefined}}};
 }
 return {node:{...node,data:{...data,status:event.state,
  ...(event.result?{result:event.result}:{}),
  ...(event.error?{errorMessage:event.error.message,errorCode:event.error.code,
   errorRetryable:event.error.retryable,diagnosticId:event.error.diagnosticId}:{}),
  ...(event.cacheHit?{cacheHit:true}:{})}}};
}
