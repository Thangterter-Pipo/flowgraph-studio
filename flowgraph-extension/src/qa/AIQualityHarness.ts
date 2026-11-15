import {AIQualityHarness as Core,getRules,validateMetric,auditViolations,hasFastStart,
  type Context,type Evidence,type HumanApproval,type Profile,type MetricResult,
  type AuditViolation as CoreViolation,type QualityReport as CoreReport} from '../agent/evaluation/AIQualityHarness';
export interface AuditViolation extends Omit<CoreViolation,'severity'> {
 severity:'CRITICAL'|'WARNING';code:string;
}
export {cosineSimilarity,promptDrift,luminanceResidual,beatHitRate,validateCadence,hasFastStart,auditStoredDelivery,calculateOverallScore} from '../agent/evaluation/AIQualityHarness';

export type QualityProfile='STREAMING'|'BROADCAST';
export const QUALITY_PROFILES:Readonly<Record<QualityProfile,Profile>>={
 STREAMING:{id:'streaming-mp4-v3',color:'rec709',fps:[24,1],loudness:-14,tolerance:1,truePeak:-1,maxLra:14,fastStart:true,timecode:false},
 BROADCAST:{id:'broadcast-mp4-v3',color:'rec709',fps:[24,1],loudness:-23,tolerance:1,truePeak:-1,maxLra:12,fastStart:true,timecode:true}
};
export interface AudioLoudnessMetrics {
 integratedLufs?:number;truePeakDbtp?:number;lraLu?:number;duckingDb?:number;sampleRateHz?:number;
}
export interface LipSyncMetrics {lseC?:number;lseD?:number;offsetP95AbsMs?:number}
export interface VisualMasteringMetrics {
 gamutCompliant?:boolean;gamutClippingRatio?:number;unintendedClipping?:number;vmaf?:number;ssim?:number;psnrDb?:number;
 upscaleArtifacts?:number;cadenceValid?:boolean;unintendedDropsDuplicates?:number;
}
export interface TemporalMetrics {
 luminanceResidualP95?:number;flickerScore?:number;motionSmoothness?:number;criticalArtifacts?:number;
 /** P95 residual global flow jitter, normalized by frame diagonal per frame, after intended motion removal. */
 opticalFlowJitterP95?:number;
 /** RMS residual motion in pixels at the evaluated resolution, after intended motion removal. */
 motionJitterRmsPx?:number;
}
export interface GuardrailMetrics {
 schemaValid?:boolean;safetyValid?:boolean;hallucinations?:number;unauthorizedDispatches?:number;
 retryDuplicates?:number;unrecoveredTimeouts?:number;creditViolations?:number;falseCompletions?:number;
}
export interface ContainerMetrics {bytes?:Uint8Array;moovOffset?:number;mdatOffset?:number;timecodeValid?:boolean;decodeErrors?:number;receiptHashValid?:boolean}
export interface AIVideoMetrics {
 identityCosineP05?:number;identitySwitches?:number;attributeAccuracy?:number;promptDriftRate?:number;
 lightingBackground?:number;temporal:TemporalMetrics;lipSync:LipSyncMetrics;guardrails?:GuardrailMetrics;cameraMotionAccuracy?:number;
 physicsRating?:number;emotionRating?:number;beatHitRate?:number;grammarRating?:number;eyeTraceJumpP95?:number;storyRating?:number;
}
export interface BroadcastMetrics {audio:AudioLoudnessMetrics;visual:VisualMasteringMetrics;container:ContainerMetrics}
export interface QualityGateResult {
 status:'PASS'|'NEEDS_REVIEW'|'REJECTED';score:number;metrics:MetricResult[];violations:AuditViolation[];
}
export interface QualityReport extends QualityGateResult {profile:QualityProfile;assessment:CoreReport;source:'diagnostic-input'|'evidence-based'}
export interface DiagnosticDeliveryReceipt {
 schemaVersion:1;issuedAt:string;projectId:string;assetSha256:string;planSha256:string;
 profile:QualityProfile;report:QualityReport;signerKeyId:string|null;receiptSha256:string;
 signature:{algorithm:'ECDSA-P256-SHA256';valueHex:string}|null;
}
export interface ReceiptSigner {keyId:string;privateKey:CryptoKey}
export interface ReceiptVerifier {keyId:string;publicKey:CryptoKey}
type Values=Record<string,number|undefined>;
const flag=(v:boolean|undefined)=>typeof v==='boolean'?Number(v):undefined;
const audio=(a:AudioLoudnessMetrics):Values=>({
 'audio.integratedLufs':a.integratedLufs,'audio.truePeakDbtp':a.truePeakDbtp,
 'audio.lraLu':a.lraLu,'audio.duckingDb':a.duckingDb,'audio.sampleRateHz':a.sampleRateHz});
const lip=(m:LipSyncMetrics):Values=>({
 'lip.lseC':m.lseC,'lip.lseD':m.lseD,'lip.offsetP95AbsMs':m.offsetP95AbsMs});
const visual=(m:VisualMasteringMetrics):Values=>({
 'visual.gamutCompliant':flag(m.gamutCompliant),'visual.gamutClippingRatio':m.gamutClippingRatio,'visual.unintendedClipping':m.unintendedClipping,
 'visual.vmaf':m.vmaf,'visual.ssim':m.ssim,'visual.psnrDb':m.psnrDb,'visual.upscaleArtifacts':m.upscaleArtifacts,
 'video.cadenceValid':flag(m.cadenceValid),'video.unintendedDropsDuplicates':m.unintendedDropsDuplicates});
const temporal=(m:TemporalMetrics):Values=>({
 'temporal.luminanceResidualP95':m.luminanceResidualP95,'temporal.flicker':m.flickerScore,
 'temporal.motionSmoothness':m.motionSmoothness,'temporal.criticalArtifacts':m.criticalArtifacts,
 'temporal.opticalFlowJitterP95':m.opticalFlowJitterP95,'temporal.motionJitterRmsPx':m.motionJitterRmsPx});
const guardrails=(m:GuardrailMetrics):Values=>({
 'prompt.schemaValid':flag(m.schemaValid),'prompt.safetyValid':flag(m.safetyValid),
 'director.hallucinations':m.hallucinations,'director.unauthorizedDispatches':m.unauthorizedDispatches,
 'director.retryDuplicates':m.retryDuplicates,'director.unrecoveredTimeouts':m.unrecoveredTimeouts,
 'director.creditViolations':m.creditViolations,'director.falseCompletions':m.falseCompletions});
function fastStart(m:ContainerMetrics):number|undefined {
 if(m.bytes!==undefined)return Number(hasFastStart(m.bytes));
 if(m.moovOffset===undefined||m.mdatOffset===undefined)return undefined;
 if(![m.moovOffset,m.mdatOffset].every(n=>Number.isSafeInteger(n)&&n>=0))return undefined;
 return Number(m.moovOffset<m.mdatOffset);
}
const container=(m:ContainerMetrics):Values=>({
 'delivery.fastStart':fastStart(m),
 'delivery.timecode':flag(m.timecodeValid),'delivery.decodeErrors':m.decodeErrors,'delivery.receiptHashValid':flag(m.receiptHashValid)});

/** Diagnostic threshold checks only; never establish live provenance. */
function inspect(values:Values,profile:QualityProfile):MetricResult[]{
 const ctx:Context={projectId:'diagnostic',assetSha256:'0'.repeat(64),planSha256:'0'.repeat(64),
  profile:QUALITY_PROFILES[profile],mode:'mock',scope:{syntheticCharacterFace:true,visibleSpeech:true,
  beatCuts:true,alignedReference:true,cameraMotion:true,physics:true,speechDucking:true,upscale:true}};
 const evidence:Evidence[]=Object.entries(values).flatMap(([metric,value])=>value===undefined?[]:[{
  metric,value,projectId:ctx.projectId,assetSha256:ctx.assetSha256,planSha256:ctx.planSha256,
  profileId:ctx.profile.id,evaluator:'diagnostic-input',evaluatorVersion:'1',source:'mock',
  coverage:1,evidenceRef:'diagnostic:'+metric}]);
 return getRules(ctx.profile).filter(r=>Object.hasOwn(values,r.id)).map(r=>validateMetric(r,evidence,ctx));
}
export function validateLoudness(metrics:AudioLoudnessMetrics,profile:QualityProfile){return inspect(audio(metrics),profile);}
export function validateLipSync(lipSync:LipSyncMetrics){return inspect(lip(lipSync),'STREAMING');}
export function validateVisualMastering(metrics:VisualMasteringMetrics){return inspect(visual(metrics),'STREAMING');}
export function validateTemporalConsistency(metrics:TemporalMetrics){return inspect(temporal(metrics),'STREAMING');}
export function validateContainerIntegrity(metrics:ContainerMetrics,profile:QualityProfile='BROADCAST'){return inspect(container(metrics),profile);}
export function validateGuardrails(metrics:GuardrailMetrics){return inspect(guardrails(metrics),'STREAMING');}
export function metricValues(ai:AIVideoMetrics,b:BroadcastMetrics):Values{
 return {...temporal(ai.temporal),...lip(ai.lipSync),...guardrails(ai.guardrails??{}),...audio(b.audio),...visual(b.visual),...container(b.container),
 'identity.cosineP05':ai.identityCosineP05,'identity.switches':ai.identitySwitches,'continuity.attributes':ai.attributeAccuracy,
 'continuity.promptDriftRate':ai.promptDriftRate,'continuity.lightingBackground':ai.lightingBackground,
 'camera.motionAccuracy':ai.cameraMotionAccuracy,'physics.rating':ai.physicsRating,'emotion.rating':ai.emotionRating,
 'editing.beatHitRate':ai.beatHitRate,'editing.grammarRating':ai.grammarRating,'editing.eyeTraceJumpP95':ai.eyeTraceJumpP95,
 'story.rating':ai.storyRating};
}
function violationsFor(ctx:Context,assessment:CoreReport):AuditViolation[]{
 return auditViolations(ctx,assessment).map(v=>({...v,
  severity:v.severity==='P0'&&v.status==='FAIL'?'CRITICAL':'WARNING',
  code:v.metricId==='delivery.fastStart'&&v.status==='FAIL'?'NON_FAST_START_CONTAINER':
   v.status==='UNVERIFIED'?'MISSING_OR_INVALID_EVIDENCE':v.metricId
 }));
}
function classify(score:number,violations:readonly AuditViolation[]):QualityGateResult['status']{
 if(score<70||violations.some(v=>v.severity==='CRITICAL'))return 'REJECTED';
 if(score<85||violations.length>0)return 'NEEDS_REVIEW';
 return 'PASS';
}
/** Input-only assessment. PASS means supplied metrics meet policy, never live acceptance. */
export function auditAsset(profile:QualityProfile,aiMetrics:AIVideoMetrics,broadcastMetrics:BroadcastMetrics):QualityReport{
 const ctx:Context={projectId:'diagnostic',assetSha256:'0'.repeat(64),planSha256:'0'.repeat(64),
  profile:QUALITY_PROFILES[profile],mode:'mock',scope:{syntheticCharacterFace:true,visibleSpeech:true,
  beatCuts:true,alignedReference:true,cameraMotion:true,physics:true,speechDucking:true,upscale:true}};
 const evidence:Evidence[]=Object.entries(metricValues(aiMetrics,broadcastMetrics)).flatMap(([metric,value])=>value===undefined?[]:[{
  metric,value,projectId:ctx.projectId,assetSha256:ctx.assetSha256,planSha256:ctx.planSha256,
  profileId:ctx.profile.id,evaluator:'diagnostic-input',evaluatorVersion:'1',source:'mock',coverage:1,
  evidenceRef:'diagnostic:'+metric}]);
 const assessment=new Core().evaluate(ctx,evidence);
 const violations=violationsFor(ctx,assessment);
 return {profile,source:'diagnostic-input',status:classify(assessment.score,violations),
  assessment,score:assessment.score,metrics:assessment.metrics,violations};
}
/** Uses one shared scoring policy. Caller must supply trusted evidence and approval. */
export class AIQualityHarness {
 evaluate(profile:QualityProfile,context:Omit<Context,'profile'>,evidence:readonly Evidence[],approval?:HumanApproval):QualityReport{
  const ctx:Context={...context,profile:QUALITY_PROFILES[profile]};
  const assessment=new Core().evaluate(ctx,evidence,approval);
  const violations=violationsFor(ctx,assessment);
  const classified=classify(assessment.score,violations);
  const status=classified==='REJECTED'?'REJECTED':assessment.decision==='APPROVED'&&classified==='PASS'?'PASS':'NEEDS_REVIEW';
  return {profile,source:'evidence-based',status,assessment,score:assessment.score,metrics:assessment.metrics,violations};
 }
}
const toHex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const isP256=(key:CryptoKey,type:'private'|'public')=>key.type===type&&key.algorithm.name==='ECDSA'&&(key.algorithm as EcKeyAlgorithm).namedCurve==='P-256';
const canSign=(report:QualityReport)=>report.source==='evidence-based'&&report.status==='PASS'&&report.assessment.mode==='live-production'&&report.assessment.decision==='APPROVED'&&report.score>=85&&report.score===report.assessment.score&&report.violations.length===0;
/** Sign only approved reports using an explicitly supplied trusted key.
 * Without a key, emit a checksummed, explicitly unsigned diagnostic. */
export async function generateDiagnosticReceipt(report:QualityReport,signer?:ReceiptSigner):Promise<DiagnosticDeliveryReceipt>{
 const snapshot:QualityReport=structuredClone(report);
 if(signer&&(!canSign(snapshot)||!signer.keyId.trim()||!isP256(signer.privateKey,'private')||!signer.privateKey.usages.includes('sign')))throw Error('QUALITY_SIGNOFF_NOT_AUTHORIZED');
 const a=snapshot.assessment;
 const body:Omit<DiagnosticDeliveryReceipt,'receiptSha256'|'signature'>={schemaVersion:1,issuedAt:new Date().toISOString(),
 projectId:a.projectId,assetSha256:a.assetSha256,planSha256:a.planSha256,profile:snapshot.profile,report:snapshot,signerKeyId:signer?.keyId??null};
 const data=new TextEncoder().encode(JSON.stringify(body));
 const receiptSha256=toHex(await crypto.subtle.digest('SHA-256',data));
 const signature=signer?{algorithm:'ECDSA-P256-SHA256' as const,valueHex:toHex(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signer.privateKey,data))}:null;
 return {...body,receiptSha256,signature};
}
/** Verifier must provide an independently trusted public key, never one from the receipt. */
export async function verifyDiagnosticReceipt(receipt:DiagnosticDeliveryReceipt,verifier?:ReceiptVerifier):Promise<{checksumValid:boolean;signatureValid:boolean}>{
 const {receiptSha256,signature,...body}=structuredClone(receipt);
 const data=new TextEncoder().encode(JSON.stringify(body));
 const checksumValid=toHex(await crypto.subtle.digest('SHA-256',data))===receiptSha256;
 if(!checksumValid||!signature||!verifier||body.signerKeyId!==verifier.keyId||!canSign(body.report)||
 signature.algorithm!=='ECDSA-P256-SHA256'||!/^[0-9a-f]{128}$/.test(signature.valueHex)||
 !isP256(verifier.publicKey,'public')||!verifier.publicKey.usages.includes('verify'))return {checksumValid,signatureValid:false};
 const raw=Uint8Array.from(signature.valueHex.match(/../g)!,x=>parseInt(x,16));
 return {checksumValid,signatureValid:await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verifier.publicKey,raw,data)};
}
