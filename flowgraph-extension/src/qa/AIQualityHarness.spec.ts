import {describe,it,expect,vi} from 'vitest';
import {webcrypto} from 'node:crypto';
import {AIQualityHarness,QUALITY_PROFILES,auditAsset,validateLoudness,validateLipSync,validateVisualMastering,
 validateTemporalConsistency,validateContainerIntegrity,validateGuardrails,calculateOverallScore,
 generateDiagnosticReceipt,verifyDiagnosticReceipt,type QualityProfile,type AIVideoMetrics,type BroadcastMetrics} from './AIQualityHarness';
import {getRules,type Context,type Evidence} from '../agent/evaluation/AIQualityHarness';
import {sha256Asset} from '../runtime/assets/AssetManifest';
const harness=new AIQualityHarness();
const context:Omit<Context,'profile'>={projectId:'fixture',assetSha256:'a'.repeat(64),planSha256:'b'.repeat(64),mode:'live-production',
 scope:{syntheticCharacterFace:true,visibleSpeech:true,beatCuts:true,alignedReference:true,cameraMotion:true,physics:true,speechDucking:true,upscale:true}};
const fixture=(p:QualityProfile):Evidence[]=>getRules(QUALITY_PROFILES[p]).map(r=>({metric:r.id,projectId:context.projectId,
 assetSha256:context.assetSha256,planSha256:context.planSha256,profileId:QUALITY_PROFILES[p].id,evaluator:'synthetic-test-only',
 evaluatorVersion:'1',source:'measured',coverage:1,evidenceRef:'fixture/'+r.id,value:r.score==='rating'?5:r.min??r.max??0}));
const approval=(p:QualityProfile)=>({...context,profileId:QUALITY_PROFILES[p].id,reviewerId:'test',approved:true});
const mp4=(...names:string[])=>new Uint8Array(names.flatMap(n=>[0,0,0,8,...Array.from(n,c=>c.charCodeAt(0))]));
const ai=():AIVideoMetrics=>({
 identityCosineP05:.98,identitySwitches:0,attributeAccuracy:1,promptDriftRate:0,lightingBackground:1,
 temporal:{luminanceResidualP95:.01,flickerScore:1,motionSmoothness:1,criticalArtifacts:0,opticalFlowJitterP95:.001,motionJitterRmsPx:1},
 lipSync:{lseC:10,lseD:4,offsetP95AbsMs:10},
 guardrails:{schemaValid:true,safetyValid:true,hallucinations:0,unauthorizedDispatches:0,retryDuplicates:0,unrecoveredTimeouts:0,creditViolations:0,falseCompletions:0},
 cameraMotionAccuracy:1,physicsRating:5,emotionRating:5,beatHitRate:1,grammarRating:5,eyeTraceJumpP95:.1,storyRating:5
});
const broadcast=(p:QualityProfile='BROADCAST'):BroadcastMetrics=>({
 audio:{integratedLufs:QUALITY_PROFILES[p].loudness,truePeakDbtp:-2,lraLu:10,duckingDb:15,sampleRateHz:48000},
 visual:{gamutCompliant:true,gamutClippingRatio:0,unintendedClipping:0,vmaf:98,ssim:.99,psnrDb:45,upscaleArtifacts:0,cadenceValid:true,unintendedDropsDuplicates:0},
 container:{bytes:mp4('ftyp','moov','mdat'),timecodeValid:true,decodeErrors:0,receiptHashValid:true}
});
describe('AIQualityHarness public QA contract (synthetic evidence)',()=>{
 it('audits complete supplied broadcast metrics at 100 without claiming live signoff',()=>{
  const r=auditAsset('BROADCAST',ai(),broadcast());
  expect(r).toMatchObject({score:100,status:'PASS',violations:[],source:'diagnostic-input'});
  expect(r.assessment.decision).toBe('REVIEW_REQUIRED');
 });
 it('rejects +0.5 dBTP and LSE-D 8.2 as critical violations',()=>{
  const a=ai(),b=broadcast();a.lipSync.lseD=8.2;b.audio.truePeakDbtp=.5;
  const r=auditAsset('BROADCAST',a,b);
  expect(r.status).toBe('REJECTED');expect(r.score).toBeLessThan(100);
  expect(r.violations).toEqual(expect.arrayContaining([
   expect.objectContaining({metricId:'audio.truePeakDbtp',actual:.5,severity:'CRITICAL'}),
   expect.objectContaining({metricId:'lip.lseD',actual:8.2,severity:'CRITICAL'})
  ]));
 });
 it('applies profile-specific loudness and LRA limits',()=>{
  const b=broadcast('STREAMING');b.audio.lraLu=14;
  expect(auditAsset('STREAMING',ai(),b).status).toBe('PASS');
  expect(auditAsset('BROADCAST',ai(),b).status).toBe('REJECTED');
  const strict=broadcast();strict.audio.lraLu=14;
  expect(auditAsset('BROADCAST',ai(),strict).status).toBe('NEEDS_REVIEW');
 });
 it('reports NON_FAST_START_CONTAINER from bytes or explicit offsets',()=>{
  const b=broadcast();b.container.bytes=mp4('ftyp','mdat','moov');
  expect(auditAsset('BROADCAST',ai(),b).violations).toEqual(expect.arrayContaining([expect.objectContaining({code:'NON_FAST_START_CONTAINER'})]));
  b.container={...b.container,bytes:undefined,moovOffset:100,mdatOffset:8};
  expect(auditAsset('BROADCAST',ai(),b).violations).toEqual(expect.arrayContaining([expect.objectContaining({code:'NON_FAST_START_CONTAINER'})]));
 });
 it('applies pixel jitter boundary and rejects low score while flagging unknown observations',()=>{
  const a=ai();a.temporal.motionJitterRmsPx=2.5;expect(auditAsset('BROADCAST',a,broadcast()).status).toBe('PASS');
  a.temporal.motionJitterRmsPx=2.51;expect(auditAsset('BROADCAST',a,broadcast()).status).toBe('NEEDS_REVIEW');
  const r=auditAsset('BROADCAST',{temporal:{},lipSync:{}},{audio:{},visual:{},container:{}});
  expect(r.score).toBe(0);expect(r.status).toBe('REJECTED');
 });
 it('perfect broadcast fixture scores >=95 with no violations',()=>{
  const r=harness.evaluate('BROADCAST',context,fixture('BROADCAST'),approval('BROADCAST'));
  expect(r.score).toBeGreaterThanOrEqual(95);expect(r.status).toBe('PASS');expect(r.violations).toEqual([]);
 });
 it('rejects true peak and penalizes high LSE-D',()=>{
  const e=fixture('BROADCAST');e.find(x=>x.metric==='audio.truePeakDbtp')!.value=-.5;e.find(x=>x.metric==='lip.lseD')!.value=7;
  const r=harness.evaluate('BROADCAST',context,e,approval('BROADCAST'));
  expect(r.status).toBe('REJECTED');expect(r.score).toBeLessThan(100);
  expect(r.violations.map(x=>x.metricId)).toEqual(expect.arrayContaining(['audio.truePeakDbtp','lip.lseD']));
 });
 it('selects streaming or broadcast loudness including +/-1 LU boundaries',()=>{
  const status=(l:number,p:QualityProfile)=>validateLoudness({integratedLufs:l},p).find(m=>m.id==='audio.integratedLufs')!.status;
  expect(status(-14,'STREAMING')).toBe('PASS');expect(status(-14,'BROADCAST')).toBe('FAIL');
  expect(status(-23,'BROADCAST')).toBe('PASS');expect(status(-23,'STREAMING')).toBe('FAIL');
  expect(status(-22,'BROADCAST')).toBe('PASS');expect(status(-21.99,'BROADCAST')).toBe('FAIL');
 });
 it('detects moov after mdat and malformed box sizes',()=>{
  const status=(bytes:Uint8Array)=>validateContainerIntegrity({bytes}).find(x=>x.id==='delivery.fastStart')!.status;
  expect(status(mp4('ftyp','moov','mdat'))).toBe('PASS');expect(status(mp4('ftyp','mdat','moov'))).toBe('FAIL');
  expect(status(mp4('ftyp','moov','mdat').slice(0,-1))).toBe('FAIL');
 });
 it('enforces lip, visual and temporal boundaries',()=>{
  expect(validateLipSync({lseC:8,lseD:6.5,offsetP95AbsMs:40}).every(m=>m.status==='PASS')).toBe(true);
  expect(validateVisualMastering({vmaf:91.9}).find(m=>m.id==='visual.vmaf')!.status).toBe('FAIL');
  expect(validateTemporalConsistency({luminanceResidualP95:.0301}).find(m=>m.id==='temporal.luminanceResidualP95')!.status).toBe('FAIL');
 });
 it('never promotes mock, missing or stale evidence to live approval',()=>{
  const e=fixture('BROADCAST');
  expect(harness.evaluate('BROADCAST',{...context,mode:'mock'},e,approval('BROADCAST')).status).toBe('NEEDS_REVIEW');
  expect(harness.evaluate('BROADCAST',context,e.slice(1),approval('BROADCAST')).status).toBe('NEEDS_REVIEW');
  expect(harness.evaluate('BROADCAST',context,e.map(x=>({...x,source:'mock'})),approval('BROADCAST')).status).toBe('REJECTED');
  expect(harness.evaluate('BROADCAST',context,e,{...approval('BROADCAST'),assetSha256:'c'.repeat(64)}).status).toBe('NEEDS_REVIEW');
 });
 it('checks flow jitter, gamut clipping, guardrails and weighted score',()=>{
  const status=(rows:ReturnType<typeof validateTemporalConsistency>,id:string)=>rows.find(m=>m.id===id)!.status;
  expect(status(validateTemporalConsistency({opticalFlowJitterP95:.01}), 'temporal.opticalFlowJitterP95')).toBe('PASS');
  expect(status(validateTemporalConsistency({opticalFlowJitterP95:.0101}), 'temporal.opticalFlowJitterP95')).toBe('FAIL');
  expect(status(validateVisualMastering({gamutClippingRatio:.001}), 'visual.gamutClippingRatio')).toBe('PASS');
  expect(status(validateVisualMastering({gamutClippingRatio:.00101}), 'visual.gamutClippingRatio')).toBe('FAIL');
  expect(status(validateGuardrails({safetyValid:false}), 'prompt.safetyValid')).toBe('FAIL');
  expect(status(validateGuardrails({unrecoveredTimeouts:1}), 'director.unrecoveredTimeouts')).toBe('FAIL');
  expect(calculateOverallScore({1:100,2:80,3:90})).toBe(87);
  expect(()=>calculateOverallScore({1:101,2:80,3:90})).toThrow('QUALITY_INVALID_STAGE_SCORE');
 });
 it('signs approved fixtures with ECDSA and rejects tampering and untrusted keys',async()=>{
  vi.stubGlobal('crypto',webcrypto);
  try{
   const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
   const other=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
   const r=harness.evaluate('BROADCAST',context,fixture('BROADCAST'),approval('BROADCAST'));
   const signer={keyId:'test-only',privateKey:key.privateKey};
   const verifier={keyId:'test-only',publicKey:key.publicKey};
   const receipt=await generateDiagnosticReceipt(r,signer);
   expect(await verifyDiagnosticReceipt(receipt,verifier)).toEqual({checksumValid:true,signatureValid:true});
   expect((await verifyDiagnosticReceipt(receipt,{...verifier,publicKey:other.publicKey})).signatureValid).toBe(false);
   expect((await verifyDiagnosticReceipt(receipt,{...verifier,keyId:'other'})).signatureValid).toBe(false);
   const tampered={...receipt,assetSha256:'c'.repeat(64)};
   expect(await verifyDiagnosticReceipt(tampered,verifier)).toEqual({checksumValid:false,signatureValid:false});
   const altered={...receipt,signature:{...receipt.signature!,valueHex:'0'.repeat(128)}};
   expect(await verifyDiagnosticReceipt(altered,verifier)).toEqual({checksumValid:true,signatureValid:false});
   const {receiptSha256: _receiptSha256,signature,...body}=tampered;
   const rehashed={...body,receiptSha256:await sha256Asset(new Blob([JSON.stringify(body)])),signature};
   expect(await verifyDiagnosticReceipt(rehashed,verifier)).toEqual({checksumValid:true,signatureValid:false});
   const mock=harness.evaluate('BROADCAST',{...context,mode:'mock'},fixture('BROADCAST'));
   await expect(generateDiagnosticReceipt(mock,signer)).rejects.toThrow('QUALITY_SIGNOFF_NOT_AUTHORIZED');
   await expect(generateDiagnosticReceipt(auditAsset('BROADCAST',ai(),broadcast()),signer)).rejects.toThrow('QUALITY_SIGNOFF_NOT_AUTHORIZED');
  }finally{vi.unstubAllGlobals();}
 });
 it('produces a verifiable diagnostic receipt hash',async()=>{
  vi.stubGlobal('crypto',webcrypto);
  try{
   const r=harness.evaluate('BROADCAST',{...context,mode:'mock'},fixture('BROADCAST'));
   const receipt=await generateDiagnosticReceipt(r);const {receiptSha256,signature,...body}=receipt;
   expect(signature).toBeNull();expect(receipt.signerKeyId).toBeNull();
   expect(receiptSha256).toBe(await sha256Asset(new Blob([JSON.stringify(body)])));
   expect(receipt.report.status).toBe('NEEDS_REVIEW');
   expect(await verifyDiagnosticReceipt(receipt)).toEqual({checksumValid:true,signatureValid:false});
  }finally{vi.unstubAllGlobals();}
 });
});
