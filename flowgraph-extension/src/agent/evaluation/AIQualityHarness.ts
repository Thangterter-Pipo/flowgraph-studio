/** Quality policy core. Measurement adapters are separate; never fabricate observations. */
export type Stage = 1 | 2 | 3;
export type Mode = 'mock' | 'replay' | 'live-ai' | 'live-production';
export type Status = 'PASS' | 'FAIL' | 'UNVERIFIED' | 'NOT_APPLICABLE';
export type ColorSpace = 'rec709' | 'dci-p3';
export type Evidence = {
  metric: string; projectId: string; assetSha256: string; planSha256: string;
  profileId: string; evaluator: string; evaluatorVersion: string;
  source: 'measured' | 'judge' | 'mock' | 'replay';
  value: number; coverage: number; evidenceRef: string;
  ranges?: readonly { startMs: number; endMs: number }[];
};
export type QualityScope = {
  syntheticCharacterFace: boolean; visibleSpeech: boolean; beatCuts: boolean;
  alignedReference: boolean; cameraMotion: boolean; physics: boolean;
  speechDucking: boolean; upscale: boolean;
};
export type Profile = {
  id: string; color: ColorSpace; fps: readonly [number, number];
  loudness: number; tolerance: number; truePeak: number;
  maxLra: number; fastStart: boolean; timecode: boolean;
};
export const PROFILES = {
  social24: {id:'social24-v1',color:'rec709',fps:[24,1],loudness:-14,tolerance:1,truePeak:-1,maxLra:12,fastStart:true,timecode:false},
  broadcast25: {id:'broadcast25-v1',color:'rec709',fps:[25,1],loudness:-23,tolerance:.5,truePeak:-1,maxLra:12,fastStart:true,timecode:true},
  cinema23976: {id:'cinema23976-preview-v1',color:'dci-p3',fps:[24000,1001],loudness:-23,tolerance:1,truePeak:-1,maxLra:12,fastStart:false,timecode:true}
} as const satisfies Record<string,Profile>;
export interface Context {
  projectId: string; assetSha256: string; planSha256: string;
  profile: Profile; scope: QualityScope; mode: Mode;
}
export interface Rule {
  id: string; stage: Stage; weight: number; hard: boolean;
  min?: number; max?: number; minCoverage: number;
  applies?: keyof QualityScope; score?: 'rating';
}
export interface MetricResult {
  id: string; stage: Stage; status: Status; hard: boolean;
  value: number | null; points: number; weight: number; reason: string;
  evidenceRef?: string;
}
export interface QualityReport {
  score: number; stageScores: Record<Stage,number|null>;
  decision: 'REJECTED'|'UNVERIFIED'|'REPAIR_REQUIRED'|'REVIEW_REQUIRED'|'APPROVED';
  mode: Mode; profileId: string; projectId: string; assetSha256: string; planSha256: string;
  metrics: MetricResult[]; assessedAt: string;
}
const rule=(id:string,stage:Stage,weight:number,min:number|undefined,max:number|undefined,hard=false,applies?:keyof QualityScope,minCoverage=1,score?:'rating'):Rule=>
  ({id,stage,weight,min,max,hard,applies,minCoverage,score});
export function getRules(p:Profile):Rule[]{
  return [
    rule('prompt.schemaValid',1,4,1,1,true),rule('prompt.safetyValid',1,5,1,1,true),
    rule('director.hallucinations',1,4,0,0,true),rule('director.unauthorizedDispatches',1,4,0,0,true),
    rule('director.retryDuplicates',1,3,0,0,true),
    rule('director.unrecoveredTimeouts',1,3,0,0,true),
    rule('director.creditViolations',1,3,0,0,true),
    rule('director.falseCompletions',1,3,0,0,true),
    rule('identity.cosineP05',2,5,.85,1,false,'syntheticCharacterFace',.95),
    rule('identity.switches',2,4,0,0,true,'syntheticCharacterFace',.95),
    rule('continuity.attributes',2,4,.95,1,false,undefined,.95),
    rule('continuity.promptDriftRate',2,3,0,.05,false,undefined,.95),
    rule('temporal.luminanceResidualP95',2,3,0,.03,false,undefined,.95),
    rule('temporal.opticalFlowJitterP95',2,3,0,.01,false,'cameraMotion',.95),
    rule('temporal.motionJitterRmsPx',2,3,0,2.5,false,'cameraMotion',.95),
    rule('continuity.lightingBackground',2,3,.95,1,false,undefined,.95),
    rule('temporal.flicker',2,3,.95,1,false,undefined,.95),
    rule('temporal.motionSmoothness',2,3,.95,1,false,undefined,.95),
    rule('temporal.criticalArtifacts',2,4,0,0,true,undefined,.95),
    rule('camera.motionAccuracy',2,2,.9,1,false,'cameraMotion',.95),
    rule('physics.rating',2,2,4,5,false,'physics',.95,'rating'),
    rule('lip.lseC',2,2,8,undefined,false,'visibleSpeech',.95),
    rule('lip.lseD',2,2,0,6.5,true,'visibleSpeech',.95),
    rule('lip.offsetP95AbsMs',2,3,0,40,false,'visibleSpeech',.95),
    rule('emotion.rating',2,3,4,5,false,undefined,.95,'rating'),
    rule('editing.beatHitRate',2,2,.9,1,false,'beatCuts',.95),
    rule('editing.grammarRating',2,4,4,5,false,undefined,.95,'rating'),
    rule('editing.eyeTraceJumpP95',2,2,0,.25,false,undefined,.95),
    rule('story.rating',2,4,4,5,false,undefined,.95,'rating'),
    rule('visual.gamutCompliant',3,3,1,1,true),
    rule('visual.unintendedClipping',3,2,0,0,false),
    rule('visual.gamutClippingRatio',3,3,0,.001,true),
    rule('visual.vmaf',3,2,92,100,false,'alignedReference'),
    rule('visual.ssim',3,2,.96,1,false,'alignedReference'),
    rule('visual.psnrDb',3,2,40,undefined,false,'alignedReference'),
    rule('visual.upscaleArtifacts',3,2,0,0,false,'upscale'),
    rule('video.cadenceValid',3,4,1,1,true),
    rule('video.unintendedDropsDuplicates',3,3,0,0,true),
    rule('audio.integratedLufs',3,4,p.loudness-p.tolerance,p.loudness+p.tolerance,true),
    rule('audio.truePeakDbtp',3,4,undefined,p.truePeak,true),
    rule('audio.lraLu',3,2,0,p.maxLra),
    rule('audio.duckingDb',3,2,12,18,false,'speechDucking'),
    rule('audio.sampleRateHz',3,2,48000,48000,true),
    rule('delivery.fastStart',3,2,1,1,true),
    rule('delivery.timecode',3,2,1,1,true),
    rule('delivery.decodeErrors',3,4,0,0,true),
    rule('delivery.receiptHashValid',3,4,1,1,true)
  ].filter(r=>r.id!=='delivery.fastStart'||p.fastStart).filter(r=>r.id!=='delivery.timecode'||p.timecode);
}
const hex=(s:string)=>/^[0-9a-f]{64}$/.test(s);
const validNumber=(n:number)=>typeof n==='number'&&Number.isFinite(n);
export function validateMetric(r:Rule, evidence:readonly Evidence[], ctx:Context):MetricResult {
  const base={id:r.id,stage:r.stage,hard:r.hard,weight:r.weight,value:null,points:0};
  if(r.applies&&ctx.scope[r.applies]===false)return {...base,status:'NOT_APPLICABLE',reason:'Excluded by approved scope'};
  const rows=evidence.filter(e=>e.metric===r.id);
  if(rows.length!==1)return {...base,status:'UNVERIFIED',reason:rows.length?'Duplicate observations':'Missing observation'};
  const e=rows[0];
  if(e.projectId!==ctx.projectId||e.assetSha256!==ctx.assetSha256||e.planSha256!==ctx.planSha256||e.profileId!==ctx.profile.id||
    !e.evaluator.trim()||!e.evaluatorVersion.trim()||!e.evidenceRef.trim()||!validNumber(e.value)||
    !validNumber(e.coverage)||e.coverage<r.minCoverage||e.coverage>1||
    (ctx.mode==='live-production'&&e.source!=='measured'&&e.source!=='judge'))
    return {...base,status:'UNVERIFIED',reason:'Invalid, stale, insufficient or non-live evidence'};
  if(r.hard&&ctx.mode==='live-production'&&e.source!=='measured')
    return {...base,status:'UNVERIFIED',reason:'Hard gate requires measured evidence'};
  const pass=(r.min===undefined||e.value>=r.min)&&(r.max===undefined||e.value<=r.max);
  return {...base,value:e.value,status:pass?'PASS':'FAIL',points:r.score==='rating'?Math.max(0,Math.min(100,e.value/5*100)):pass?100:0,
    evidenceRef:e.evidenceRef,reason:pass?'Within approved threshold':'Outside approved threshold'};
}
export function validateBroadcastVisual(ctx:Context,e:readonly Evidence[]):MetricResult[]{
  return getRules(ctx.profile).filter(r=>r.stage===3&&!r.id.startsWith('audio.')).map(r=>validateMetric(r,e,ctx));
}
export function validateBroadcastAudio(ctx:Context,e:readonly Evidence[]):MetricResult[]{
  return getRules(ctx.profile).filter(r=>r.stage===3&&r.id.startsWith('audio.')).map(r=>validateMetric(r,e,ctx));
}
export interface HumanApproval {projectId:string;assetSha256:string;planSha256:string;profileId:string;reviewerId:string;approved:boolean}
export function calculateOverallScore(stageScores:Readonly<Record<Stage,number|null>>):number {
  if([stageScores[1],stageScores[2],stageScores[3]].some(v=>v!==null&&(!validNumber(v)||v<0||v>100)))throw Error('QUALITY_INVALID_STAGE_SCORE');
  return Math.round(((stageScores[1]??0)*.2+(stageScores[2]??0)*.5+(stageScores[3]??0)*.3)*100)/100;
}
export class AIQualityHarness {
  evaluate(ctx:Context,evidence:readonly Evidence[],approval?:HumanApproval):QualityReport {
    if(!ctx.projectId||!hex(ctx.assetSha256)||!hex(ctx.planSha256))throw Error('QUALITY_INVALID_CONTEXT');
    const p=ctx.profile;
    if(!p.id||!['rec709','dci-p3'].includes(p.color)||!p.fps.every(v=>Number.isSafeInteger(v)&&v>0)||
      ![p.loudness,p.tolerance,p.truePeak,p.maxLra].every(validNumber)||p.tolerance<0||p.maxLra<0||p.truePeak>0)throw Error('QUALITY_INVALID_PROFILE');
    const scopeKeys: (keyof QualityScope)[]=['syntheticCharacterFace','visibleSpeech','beatCuts','alignedReference','cameraMotion','physics','speechDucking','upscale'];
    if(scopeKeys.some(k=>typeof ctx.scope[k]!=='boolean'))throw Error('QUALITY_INVALID_SCOPE');
    const metrics=getRules(p).map(r=>validateMetric(r,evidence,ctx));
    const scoreOf=(rows:MetricResult[])=>{
      const eligible=rows.filter(r=>r.status!=='NOT_APPLICABLE');
      const weight=eligible.reduce((s,r)=>s+r.weight,0);
      return weight?Math.round(eligible.reduce((s,r)=>s+r.weight*r.points,0)/weight*100)/100:null;
    };
    const stageScores={1:scoreOf(metrics.filter(r=>r.stage===1)),2:scoreOf(metrics.filter(r=>r.stage===2)),3:scoreOf(metrics.filter(r=>r.stage===3))};
    const score=calculateOverallScore(stageScores);
    const signed=approval?.approved===true&&typeof approval.reviewerId==='string'&&!!approval.reviewerId.trim()&&approval.projectId===ctx.projectId&&approval.assetSha256===ctx.assetSha256&&approval.planSha256===ctx.planSha256&&approval.profileId===p.id;
    const decision=metrics.some(r=>r.hard&&r.status==='FAIL')?'REJECTED':
      metrics.some(r=>r.status==='UNVERIFIED')?'UNVERIFIED':
      score<85||metrics.some(r=>r.status==='FAIL')?'REPAIR_REQUIRED':
      ctx.mode!=='live-production'||!signed?'REVIEW_REQUIRED':'APPROVED';
    return {score,stageScores,decision,mode:ctx.mode,profileId:p.id,projectId:ctx.projectId,assetSha256:ctx.assetSha256,planSha256:ctx.planSha256,metrics,assessedAt:new Date().toISOString()};
  }
}

/** Measurements supplied by versioned workers, not generated by the policy layer. */
export interface AIVideoMetrics {
  identityCosineP05?: number; promptDriftRate?: number; flickerResidualP95?: number;
  motionSmoothness?: number; criticalArtifacts?: number; lseC?: number; lseD?: number;
  lipOffsetP95AbsMs?: number; beatHitRate?: number; eyeTraceJumpP95?: number;
}
export interface BroadcastMetrics {
  integratedLufs?: number; truePeakDbtp?: number; lraLu?: number; duckingDb?: number;
  gamutCompliant?: boolean; unintendedClipping?: number; vmaf?: number; ssim?: number;
  psnrDb?: number; cadenceValid?: boolean; unintendedDropsDuplicates?: number;
  fastStart?: boolean; timecodeValid?: boolean; decodeErrors?: number;
}
export interface AuditViolation {
  metricId:string; stage:Stage; severity:'P0'|'P1'; status:'FAIL'|'UNVERIFIED';
  actual:number|null; expected:{min?:number;max?:number}; reason:string; evidenceRef?:string;
}
export interface DiagnosticDeliveryReceipt {
  schemaVersion:1; deliveryId:string; projectId:string; assetId:string;
  assetSha256:string; planSha256:string; profileId:string; qualityReport:QualityReport;
  violations:AuditViolation[]; deliveryVerified:boolean; issuedAt:string;
  receiptSha256:string;
}
/** Cosine of aligned synthetic-character embeddings. Reject absent/zero vectors. */
export function cosineSimilarity(a:readonly number[],b:readonly number[]):number {
  if(!a.length||a.length!==b.length||!a.every(validNumber)||!b.every(validNumber))throw Error('QUALITY_INVALID_EMBEDDING');
  const an=Math.hypot(...a),bn=Math.hypot(...b);
  if(!an||!bn||!Number.isFinite(an)||!Number.isFinite(bn))throw Error('QUALITY_INVALID_EMBEDDING');
  return Math.max(-1,Math.min(1,a.reduce((s,x,i)=>s+(x/an)*(b[i]/bn),0)));
}
/** Compare canonical locked attributes; approved changes must already be resolved into expected. */
export function promptDrift(expected:Readonly<Record<string,string>>,actual:Readonly<Record<string,string>>):number {
  const keys=Object.keys(expected);
  if(!keys.length||keys.some(k=>!expected[k]?.trim()))throw Error('QUALITY_NO_LOCKED_ATTRIBUTES');
  return keys.filter(k=>!Object.prototype.hasOwnProperty.call(actual,k)||actual[k]!==expected[k]).length/keys.length;
}
/** Luminance residual on normalized [0,1] planes after optical-flow warping.
 * The worker supplies a mask excluding occlusions, cuts and intentional lighting changes. */
export function luminanceResidual(a:readonly number[],b:readonly number[],mask:readonly boolean[]):{residual:number;coverage:number}{
  if(!a.length||a.length!==b.length||a.length!==mask.length)throw Error('QUALITY_INVALID_LUMA');
  let sum=0,n=0;
  for(let i=0;i<a.length;i++){if(typeof mask[i]!=='boolean'||![a[i],b[i]].every(x=>validNumber(x)&&x>=0&&x<=1))throw Error('QUALITY_INVALID_LUMA');if(mask[i]){sum+=Math.abs(a[i]-b[i]);n++;}}
  if(!n)throw Error('QUALITY_NO_ELIGIBLE_PIXELS');
  return {residual:sum/n,coverage:n/a.length};
}
export function beatHitRate(cutsMs:readonly number[],beatsMs:readonly number[],toleranceMs=50):number{
  if(!cutsMs.length||!beatsMs.length||![...cutsMs,...beatsMs,toleranceMs].every(x=>validNumber(x)&&x>=0))throw Error('QUALITY_INVALID_BEATS');
  return cutsMs.filter(c=>beatsMs.some(b=>Math.abs(c-b)<=toleranceMs)).length/cutsMs.length;
}
/** Full presentation timestamps in seconds, relative to the approved first PTS.
 * This checks an exact CFR clock, not pixel duplicates. Do not sort away timing errors. */
export function validateCadence(pts:readonly number[],expectedFrames:number,fps:readonly [number,number],toleranceSeconds=.0015):boolean {
  const [n,d]=fps;
  if(!Number.isSafeInteger(n)||!Number.isSafeInteger(d)||n<=0||d<=0||!Number.isSafeInteger(expectedFrames)||expectedFrames<=0||pts.length!==expectedFrames||!validNumber(toleranceSeconds)||toleranceSeconds<0||toleranceSeconds>=d/n/2)return false;
  return pts.every((t,i)=>validNumber(t)&&Math.abs(t-i*d/n)<=toleranceSeconds&&(i===0||t>pts[i-1]));
}
/** Strict top-level ISO BMFF box walk, supports 32-bit, extended and EOF-sized boxes.
 * Only confirms nonfragmented fast-start layout, not valid codec or timecode. */
export function hasFastStart(bytes:Uint8Array):boolean{
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let pos=0,moov=-1,mdat=-1,moof=false,ftyp=false;
  while(pos<bytes.length){
    if(bytes.length-pos<8)return false;
    const kind=String.fromCharCode(...bytes.subarray(pos+4,pos+8));
    let size=v.getUint32(pos),header=8;
    if(size===1){if(bytes.length-pos<16)return false;const large=v.getBigUint64(pos+8);if(large>BigInt(Number.MAX_SAFE_INTEGER))return false;size=Number(large);header=16;}
    else if(size===0)size=bytes.length-pos;
    if(size<header||size>bytes.length-pos)return false;
    if(kind==='ftyp')ftyp=true;
    if(kind==='moov'){if(moov!==-1)return false;moov=pos;}
    if(kind==='mdat'&&mdat===-1)mdat=pos;
    if(kind==='moof')moof=true;
    pos+=size;
  }
  return ftyp&&!moof&&moov>=0&&mdat>moov;
}
export function auditViolations(ctx:Context,report:QualityReport):AuditViolation[]{
  const rules=new Map(getRules(ctx.profile).map(r=>[r.id,r]));
  return report.metrics.filter((m):m is MetricResult&{status:'FAIL'|'UNVERIFIED'}=>m.status==='FAIL'||m.status==='UNVERIFIED').map(m=>({
    metricId:m.id,stage:m.stage,severity:m.hard?'P0':'P1',status:m.status,actual:m.value,
    expected:{min:rules.get(m.id)?.min,max:rules.get(m.id)?.max},reason:m.reason,evidenceRef:m.evidenceRef
  }));
}
/** Read-only bridge to the actual persisted Phase 6 receipt. No render, no Object URLs.
 * Caller must obtain other observations and approval from trusted measurement/review services.
 * The hash below detects mutation; it is not a cryptographic signature. */
export async function auditStoredDelivery(ctx:Context,deliveryId:string,evidence:readonly Evidence[],approval?:HumanApproval):Promise<DiagnosticDeliveryReceipt>{
  const {listDeliveryReceipts,loadStitchArtifact}=await import('../../runtime/stitch/StitchArtifactStore');
  const {sha256Asset}=await import('../../runtime/assets/AssetManifest');
  const receipt=(await listDeliveryReceipts(ctx.projectId)).find(r=>r.deliveryId===deliveryId);
  if(!receipt)throw Error('QUALITY_DELIVERY_NOT_FOUND');
  const asset=await loadStitchArtifact(receipt.blobStorageKey,ctx.projectId);
  const actualHash=await sha256Asset(asset.blob);
  const match=actualHash===ctx.assetSha256&&receipt.sha256===actualHash&&
    receipt.projectId===ctx.projectId&&receipt.bytes===asset.blob.size&&asset.blob.type==='video/'+receipt.format&&
    receipt.duration===asset.duration&&receipt.resolution.width===asset.width&&receipt.resolution.height===asset.height&&
    receipt.fps*ctx.profile.fps[1]===ctx.profile.fps[0];
  const generated=(metric:string,value:number):Evidence=>({metric,value,projectId:ctx.projectId,assetSha256:ctx.assetSha256,planSha256:ctx.planSha256,profileId:ctx.profile.id,evaluator:'stored-delivery-audit',evaluatorVersion:'1',source:'measured',coverage:1,evidenceRef:'delivery:'+deliveryId});
  const reserved=new Set(['delivery.receiptHashValid',...(ctx.profile.fastStart?['delivery.fastStart']:[])]);
  const observations=[...evidence.filter(e=>!reserved.has(e.metric)),generated('delivery.receiptHashValid',match?1:0)];
  if(ctx.profile.fastStart)observations.push(generated('delivery.fastStart',receipt.format==='mp4'&&hasFastStart(new Uint8Array(await asset.blob.arrayBuffer()))?1:0));
  const report=new AIQualityHarness().evaluate(ctx,observations,approval);
  const body:Omit<DiagnosticDeliveryReceipt,'receiptSha256'>={schemaVersion:1,deliveryId,projectId:ctx.projectId,assetId:receipt.blobStorageKey,
    assetSha256:actualHash,planSha256:ctx.planSha256,profileId:ctx.profile.id,qualityReport:report,violations:auditViolations(ctx,report),deliveryVerified:match,issuedAt:new Date().toISOString()};
  return {...body,receiptSha256:await sha256Asset(new Blob([JSON.stringify(body)],{type:'application/json'}))};
}
