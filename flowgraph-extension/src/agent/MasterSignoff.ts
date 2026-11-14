/** Only the current, direct user request can authorize a reviewed-build delivery. */
export function explicitMasterSignoff(text:string):boolean{
 const t=text.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').toLowerCase();
 return /^(?:toi )?(?:phe duyet|chap thuan) nghiem thu ban dung hien tai\b/.test(t)&&
   /\bprepare_master\b/.test(t)&&/\bverify_master\b/.test(t)&&/\bdownload_master\b/.test(t);
}
export function hasCompleteReviewEvidence(q:any):boolean{
 return q?.success!==false&&Number.isSafeInteger(q?.totalShots)&&q.totalShots>0&&
  q.currentReviews===q.totalShots&&Array.isArray(q.shots)&&q.shots.length===q.totalShots&&
  Array.isArray(q.finals)&&q.finals.length===1&&
  [...q.shots,...q.finals].every((x:any)=>x.evidence==='CURRENT'&&typeof x.mediaId==='string'&&x.mediaId.length>0&&!x.briefIncomplete&&!x.missingRefs)&&q.renderSafety?.allowed===true;
}
export function masterQualityAuthorized(q:any,signoffValid:boolean):boolean{
 return hasCompleteReviewEvidence(q)&&(q.sampleGate==='SAMPLED_ACCEPTABLE'||signoffValid);
}
