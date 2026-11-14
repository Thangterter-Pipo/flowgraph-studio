import type { FlowNode, FlowEdge } from '../../ui/studio/model';
import { runNodeSignatures, type RunReceipt } from '../../ui/studio/workflowRunMode';
import { RealGoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { isStitchArtifact, acquireStitchArtifactUrl } from '../../runtime/stitch/StitchArtifactStore';
import { captureVisualFrames, type VisualFrame } from '../qcFrameCapture';
import { inspectMediaWithVision, type VisionReview } from '../visionQcReview';
import { readVisionReviews, saveVisionReview } from '../visionQcEvidence';
import { readFilmBible, type FilmBible } from '../filmBible';
import { qcPromptFingerprint, qcShotPrompt } from '../qcPromptIdentity';

export const SHOT_KINDS=new Set(['t2v','i2v','reference','interpolation','extend']);
export const MAX_QC_BATCH=4;
export type QcSnapshot={projectId:string;nodes:FlowNode[];edges:FlowEdge[];bible:FilmBible};
export type AutoReview=VisionReview & {sourceFingerprint:string;referenceMediaIds:string[]};
export type QcDependencies={
 capture:(mediaId:string,projectId:string,type:'image'|'video',signal?:AbortSignal)=>Promise<VisualFrame[]>;
 review:typeof inspectMediaWithVision;
 read:(projectId:string)=>VisionReview[];
 save:(r:VisionReview)=>void;
};
const abortCheck=(s?:AbortSignal)=>{if(s?.aborted)throw Error('QC_ABORTED');};
const provenance=(n:FlowNode,projectId:string)=>{
 const r=n.data.result;
 return n.data.status==='success'&&r?.projectId===projectId&&!!r.mediaId&&!/^(local-|mock:|data:|blob:)/i.test(r.mediaId);
};
/** Bind evidence to execution config, ordered incoming ports and ancestor media, not transient preview URLs. */
export function qcSourceFingerprint(nodeId:string,s:QcSnapshot){
 const ancestors=new Set([nodeId]);let changed=true;
 while(changed){changed=false;for(const e of s.edges)if(ancestors.has(e.target)&&!ancestors.has(e.source)){ancestors.add(e.source);changed=true;}}
 const signatures=runNodeSignatures(s.nodes,s.edges,s.projectId);
 return qcPromptFingerprint(JSON.stringify([...ancestors].sort().map(id=>{
  const n=s.nodes.find(n=>n.id===id);
  return [id,signatures.get(id),n?.data.status,n?.data.result?.projectId,n?.data.result?.mediaId,n?.data.result?.type];
 })));
}
export function isCurrentAutoReview(r:VisionReview|undefined,n:FlowNode,s:QcSnapshot):r is AutoReview{
 const a=r as AutoReview|undefined;
 return !!a&&provenance(n,s.projectId)&&a.projectId===s.projectId&&a.nodeId===n.id
  &&a.mediaId===n.data.result?.mediaId&&a.mediaType===n.data.result?.type&&a.bibleRevision===s.bible.revision
  &&a.promptFingerprint===qcPromptFingerprint(qcShotPrompt(n,s.nodes,s.edges))
  &&a.sourceFingerprint===qcSourceFingerprint(n.id,s)&&Array.isArray(a.referenceMediaIds)
  &&a.referenceMediaIds.length===a.referenceFrameCount;
}
function relevantReferences(n:FlowNode,s:QcSnapshot){
 // Only image inputs actually connected to the shot (not the first unrelated Film Bible character).
 const inputIds=s.edges.filter(e=>e.target===n.id&&['references','image','startImage','endImage'].includes(e.targetHandle??'')).map(e=>e.source);
 const available=inputIds.map(id=>s.nodes.find(x=>x.id===id)).filter((x):x is FlowNode=>!!x&&provenance(x,s.projectId)&&x.data.result?.type==='image');
 const canonIds=new Set(s.bible.characters.map(c=>c.referenceMediaId).filter(Boolean));
 // Prefer canon among actual inputs. The existing Vision gateway allows one reference frame.
 return available.sort((a,b)=>Number(canonIds.has(b.data.result?.mediaId))-Number(canonIds.has(a.data.result?.mediaId)));
}
export async function captureExactQcFrames(mediaId:string,projectId:string,type:'image'|'video',signal?:AbortSignal){
 abortCheck(signal);
 if(isStitchArtifact(mediaId)){
  if(type!=='video')throw Error('QC_MEDIA_TYPE_MISMATCH');
  const lease=await acquireStitchArtifactUrl(mediaId,projectId,'visual-qc');
  try{return await captureVisualFrames(lease.url,type,signal);}finally{lease.release();}
 }
 const adapter=new RealGoogleFlowAdapter();
 if(type==='video'){
  // Status/preview URLs have aliased different clips in live Flow. Use exact editor capture.
  let r:Awaited<ReturnType<RealGoogleFlowAdapter['captureStitchVideo']>>|undefined;
  for(let attempt=0;attempt<2;attempt++){
   abortCheck(signal);
   try{r=await adapter.captureStitchVideo(mediaId,projectId);break;}
   catch(e){
    const detail=e instanceof Error?e.message:'';
    if(attempt!==0||!(/Exact clip capture did not get an accessible Flow blob|Provider blob capture: Failed to fetch|Could not find.*video|Download.*menu/i.test(detail)))throw e;
    await new Promise(resolve=>setTimeout(resolve,800));abortCheck(signal);
   }
  }
  abortCheck(signal);if(!r)throw Error('QC_NO_CAPTURE_BLOB');
  if(r.mediaId!==mediaId||r.projectId!==projectId||r.mimeType!=='video/mp4'||!r.dataUrl.startsWith('data:video/mp4;base64,')||r.dataUrl.length>34_000_000)
   throw Error('QC_EXACT_VIDEO_IDENTITY_MISMATCH');
  const blob=await (await fetch(r.dataUrl)).blob();abortCheck(signal);
  const header=new Uint8Array(await blob.slice(0,12).arrayBuffer());
  if(header.length<12||String.fromCharCode(...header.slice(4,8))!=='ftyp')throw Error('QC_INVALID_MP4_BYTES');
  const url=URL.createObjectURL(blob);
  try{return await captureVisualFrames(url,'video',signal);}finally{URL.revokeObjectURL(url);}
 }
 const r=await adapter.waitForMedia({mediaId,projectId,mediaType:'IMAGE'});abortCheck(signal);
 if(r.status!=='SUCCESSFUL'||r.media?.mediaId!==mediaId||r.media.projectId!==projectId||r.media.type!=='IMAGE'||!r.media.previewUrl)
  throw Error('QC_EXACT_IMAGE_IDENTITY_UNVERIFIED');
 return captureVisualFrames(r.media.previewUrl,'image',signal);
}
const defaults:QcDependencies={capture:captureExactQcFrames,review:inspectMediaWithVision,read:readVisionReviews,save:saveVisionReview};
export type AutoQcItem={nodeId:string;stage?:'capture'|'reference'|'vision'|'persist';status:'reviewed'|'reused'|'unverified'|'stale'|'cancelled';review?:AutoReview;reason?:string};
const activeQcRuns=new Set<string>();
export async function runAutonomousQc(args:{
 snapshot:()=>QcSnapshot;nodeIds?:string[];limit?:number;signal?:AbortSignal;fresh?:boolean;
 dependencies?:QcDependencies;onProgress?:(done:number,total:number,nodeId:string)=>void;
}){
 const dep=args.dependencies??defaults, initial=structuredClone(args.snapshot());
 if(activeQcRuns.size)throw Error('QC_ALREADY_RUNNING');
 activeQcRuns.add(initial.projectId);
 try{
 const limit=args.limit??MAX_QC_BATCH;
 if(!Number.isInteger(limit)||limit<1||limit>MAX_QC_BATCH)throw Error('QC_BATCH_LIMIT');
 if(initial.nodes.some(n=>n.data.status==='running'||n.data.status==='queued'))throw Error('QC_RUNTIME_BUSY');
 if(args.nodeIds&&(!Array.isArray(args.nodeIds)||args.nodeIds.length>100||args.nodeIds.some(id=>typeof id!=='string'||!initial.nodes.some(n=>n.id===id))))throw Error('QC_UNKNOWN_NODE');
 const candidates=initial.nodes.filter(n=>(SHOT_KINDS.has(n.data.kind)||n.data.kind==='videoConcat')&&(!args.nodeIds||args.nodeIds.includes(n.id)));
 const existing=dep.read(initial.projectId),items:AutoQcItem[]=[];
 const queue:FlowNode[]=[];
 for(const n of candidates){
  if(!provenance(n,initial.projectId)||n.data.result?.type!=='video'){items.push({nodeId:n.id,status:'unverified',reason:'QC_MEDIA_NOT_READY'});continue;}
  const cached=existing.find(r=>r.nodeId===n.id);
  if(!args.fresh&&isCurrentAutoReview(cached,n,initial)&&(n.data.kind==='videoConcat'||cached.briefCoverage==='complete_input')){items.push({nodeId:n.id,status:'reused',review:cached});continue;}
  queue.push(n);
 }
 const selected=queue.slice(0,limit);
 const stillCurrent=(n:FlowNode)=>{
  const now=args.snapshot(), current=now.nodes.find(x=>x.id===n.id);
  return now.projectId===initial.projectId&&now.bible.revision===initial.bible.revision
    &&!now.nodes.some(x=>x.data.status==='running'||x.data.status==='queued')&&!!current&&provenance(current,now.projectId)
    &&qcSourceFingerprint(n.id,now)===qcSourceFingerprint(n.id,initial);
 };
 for(const [index,n] of selected.entries()){
  if(args.signal?.aborted){items.push({nodeId:n.id,status:'cancelled'});break;}
  args.onProgress?.(index,selected.length,n.id);
  if(!stillCurrent(n)){items.push({nodeId:n.id,status:'stale',reason:'QC_SOURCE_CHANGED'});break;}
  let stage:AutoQcItem['stage']='capture';
  try{
   const result=n.data.result!;
   const frames=await dep.capture(result.mediaId!,initial.projectId,'video',args.signal);abortCheck(args.signal);
   if(!stillCurrent(n))throw Error('QC_SOURCE_CHANGED');
   stage='reference';
   const refs=relevantReferences(n,initial);
   let referenceFrames:VisualFrame[]=[],referenceMediaIds:string[]=[];
   if(refs.length){
    try{
     const r=refs[0].data.result!;
     referenceFrames=await dep.capture(r.mediaId!,initial.projectId,'image',args.signal);
     abortCheck(args.signal);
     if(referenceFrames.length===1)referenceMediaIds=[r.mediaId!];else referenceFrames=[];
    }catch(e){abortCheck(args.signal);referenceFrames=[];}
   }
   if(!stillCurrent(n))throw Error('QC_SOURCE_CHANGED');
   const prompt=qcShotPrompt(n,initial.nodes,initial.edges);
   stage='vision';
   const review=await dep.review({projectId:initial.projectId,nodeId:n.id,mediaId:result.mediaId!,mediaType:'video',
    bible:initial.bible,shotPrompt:prompt,frames,referenceFrames,signal:args.signal});
   abortCheck(args.signal);
   if(!stillCurrent(n))throw Error('QC_SOURCE_CHANGED');
   if(review.nodeId!==n.id||review.projectId!==initial.projectId||review.mediaId!==result.mediaId||review.mediaType!=='video'
     ||review.bibleRevision!==initial.bible.revision||review.promptFingerprint!==qcPromptFingerprint(prompt)
     ||review.frameCount!==frames.length||review.referenceFrameCount!==referenceFrames.length)throw Error('QC_REVIEW_IDENTITY_MISMATCH');
   const evidence:AutoReview={...review,sourceFingerprint:qcSourceFingerprint(n.id,initial),referenceMediaIds,
    limitations:[...review.limitations,'Sampled stills only; full motion, audio and identity are not verified.',
      ...(refs.length>1?['Only one of '+refs.length+' connected image references was compared.']:[]),
      ...(!referenceFrames.length?['No verified reference still was available.']:[])].slice(0,12)};
   stage='persist';
   dep.save(evidence);
   const saved=dep.read(initial.projectId).find(r=>r.nodeId===n.id);
   if(!isCurrentAutoReview(saved,n,initial)||saved.checkedAt!==evidence.checkedAt||saved.briefCoverage!==evidence.briefCoverage)throw Error('QC_PERSISTENCE_UNCONFIRMED');
   items.push({nodeId:n.id,status:'reviewed',review:evidence});
  }catch(e){
   const reason=e instanceof Error?e.message:'QC_FAILED';
   const stale=reason==='QC_SOURCE_CHANGED';
   const code=typeof e==='object'&&e!==null&&'code' in e?String(e.code):'';
   const safeCode=/^(QC|VISION)_[A-Z_]+$/.test(reason)?reason:
     /NO_CAPTURE_BLOB|exact clip capture did not get an accessible Flow blob/i.test(reason)?'QC_NO_CAPTURE_BLOB':
     /Provider blob capture|Failed to fetch/i.test(reason)&&stage==='capture'?'QC_BLOB_UNREADABLE':
     /^(MEDIA_TIMEOUT|INVALID_DIMENSIONS|NO_CANVAS|CORS|FRAME_TOO_LARGE|IMAGE_LOAD_FAILED|VIDEO_LOAD_FAILED|INVALID_DURATION|SEEK_FAILED|TIMEOUT|MEDIA_FAILED|PROJECT_ISOLATION|CANCELLED|UI_NOT_READY)$/.test(code)?code:
     /timeout|timed out/i.test(reason)?'QC_STEP_TIMEOUT':
     /quota|429|rate limit/i.test(reason)?'QC_RATE_LIMIT':
     /401|403|token|unauthorized/i.test(reason)?'QC_AUTH_OR_TOKEN':
     /invalid json|invalid schema/i.test(reason)?'VISION_INVALID_RESPONSE':
     'QC_'+String(stage).toUpperCase()+'_FAILED';
   items.push({nodeId:n.id,status:args.signal?.aborted?'cancelled':stale?'stale':'unverified',
    stage,reason:safeCode});
   if(stale||args.signal?.aborted)break;
  }
 }
 const processed=new Set(items.map(i=>i.nodeId));
 return {projectId:initial.projectId,items,remainingNodeIds:candidates.filter(n=>!processed.has(n.id)).map(n=>n.id),
  scope:'sampled_frames_only',renderDispatched:false,reviewedCount:items.filter(i=>i.status==='reviewed').length,
  note:'Only actual sampled video frames; no full motion, audio or final delivery PASS. No media generation.'};
 }finally{activeQcRuns.delete(initial.projectId);}
}
