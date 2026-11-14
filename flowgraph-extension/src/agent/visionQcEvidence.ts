import type { VisionReview } from './visionQcReview';

const PREFIX='flowgraph.visionQcReviews.v1.';
const MAX_REVIEWS=40;
// A valid legacy journal can exceed 250k with 40 rich reviews. Use a common read/write bound.
const MAX_REVIEW_CHARS=1_000_000;
const safeKey=(projectId:string)=>{
 if(!/^[\w-]{1,128}$/.test(projectId))throw new Error('INVALID_QC_PROJECT');
 return PREFIX+projectId;
};
const matches=(r:unknown,projectId:string):r is VisionReview=>{
 if(!r||typeof r!=='object'||Array.isArray(r))return false;
 const v=r as Record<string,unknown>;
 return v.status==='reviewed'&&v.projectId===projectId&&typeof v.nodeId==='string'
  &&typeof v.mediaId==='string'&&v.mediaId.length<=256&&['image','video'].includes(String(v.mediaType))
  &&Number.isSafeInteger(v.bibleRevision)&&Number.isFinite(v.checkedAt)
  &&typeof v.promptFingerprint==='string'&&/^v1-[a-z0-9]+-[a-f0-9]+$/.test(v.promptFingerprint)
  &&(v.briefCoverage===undefined||['complete_input','truncated_input','absent'].includes(String(v.briefCoverage)))
  &&typeof v.model==='string'&&typeof v.summary==='string'&&v.summary.length<=1400
  &&['acceptable','needs_review','needs_regeneration'].includes(String(v.verdict))
  &&Number.isInteger(v.frameCount)&&Number(v.frameCount)>=1&&Number(v.frameCount)<=3
  &&(v.referenceFrameCount===undefined||(Number.isInteger(v.referenceFrameCount)&&Number(v.referenceFrameCount)>=0&&Number(v.referenceFrameCount)<=1))
  &&(v.sourceFingerprint===undefined||(typeof v.sourceFingerprint==='string'&&/^v1-[a-z0-9]+-[a-f0-9]+$/.test(v.sourceFingerprint)
    &&Array.isArray(v.referenceMediaIds)&&v.referenceMediaIds.length===v.referenceFrameCount
    &&v.referenceMediaIds.every(id=>typeof id==='string'&&id.length<=256)))
  &&Array.isArray(v.findings)&&v.findings.length<=12&&v.findings.every(f=>f&&typeof f==='object'
    &&['identity','wardrobe','location','style','composition','motion','artifact','action','other'].includes(f.category)
    &&['low','medium','high'].includes(f.severity)&&typeof f.observation==='string'&&f.observation.length<=600
    &&typeof f.suggestion==='string'&&f.suggestion.length<=600)
  &&Array.isArray(v.limitations)&&v.limitations.length<=12&&v.limitations.every(l=>typeof l==='string'&&l.length<=500);
};
function readStoredReviews(projectId:string,storage:Pick<Storage,'getItem'>):VisionReview[]{
 const raw=storage.getItem(safeKey(projectId));
 if(!raw)return [];
 if(raw.length>MAX_REVIEW_CHARS)throw Error('QC_JOURNAL_SIZE_LIMIT');
 const value:unknown=JSON.parse(raw);
 if(!Array.isArray(value)||value.length>MAX_REVIEWS||!value.every(item=>matches(item,projectId)))throw Error('QC_JOURNAL_INVALID');
 return value;
}
/** Stores only human-readable review results, never frame bytes, signed media URLs or tokens. */
export function readVisionReviews(projectId:string,storage:Pick<Storage,'getItem'>=localStorage):VisionReview[]{
 try {
  return readStoredReviews(projectId,storage);
 }catch{return [];}
}
export function saveVisionReview(report:VisionReview,storage:Pick<Storage,'getItem'|'setItem'>=localStorage):void {
 if(!matches(report,report.projectId))throw new Error('INVALID_QC_REVIEW');
 const previous=readStoredReviews(report.projectId,storage);
 if(previous.some(v=>v.nodeId===report.nodeId&&v.checkedAt>report.checkedAt))throw Error('QC_NEWER_REVIEW_EXISTS');
 const existing=previous.filter(v=>v.nodeId!==report.nodeId);
 if(existing.length>=MAX_REVIEWS)throw Error('QC_JOURNAL_CAPACITY');
 const next=JSON.stringify([...existing,report]);
 if(next.length>MAX_REVIEW_CHARS)throw Error('QC_JOURNAL_SIZE_LIMIT');
 const key=safeKey(report.projectId);
 storage.setItem(key,next);
 if(storage.getItem(key)!==next)throw Error('QC_PERSISTENCE_UNCONFIRMED');
}
export function currentVisionReview(projectId:string,nodeId:string,mediaId:string,bibleRevision:number,
 storage:Pick<Storage,'getItem'>=localStorage):VisionReview|undefined {
 return readVisionReviews(projectId,storage).find(v=>v.nodeId===nodeId
  &&v.mediaId===mediaId&&v.bibleRevision===bibleRevision);
}