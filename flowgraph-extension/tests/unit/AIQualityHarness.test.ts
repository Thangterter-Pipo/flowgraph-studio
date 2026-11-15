import {vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {webcrypto} from 'node:crypto';
import {cosineSimilarity,promptDrift,luminanceResidual,beatHitRate,validateCadence,hasFastStart,auditViolations,auditStoredDelivery} from '../../src/agent/evaluation/AIQualityHarness';
import {saveStitchArtifact,saveDeliveryReceipt,stitchAssetLifecycle} from '../../src/runtime/stitch/StitchArtifactStore';
import {makeDeliveryReceipt} from '../../src/runtime/post/DeliveryReceipt';
import {sha256Asset} from '../../src/runtime/assets/AssetManifest';

import {describe,it,expect} from 'vitest';
import {AIQualityHarness,PROFILES,getRules,validateBroadcastAudio,validateBroadcastVisual,type Context,type Evidence} from '../../src/agent/evaluation/AIQualityHarness';
const ctx:Context={projectId:'p',assetSha256:'a'.repeat(64),planSha256:'b'.repeat(64),profile:PROFILES.social24,mode:'live-production',scope:{syntheticCharacterFace:true,visibleSpeech:true,beatCuts:true,alignedReference:true,cameraMotion:true,physics:true,speechDucking:true,upscale:true}};
const engine=new AIQualityHarness();
const evidence=(c=ctx):Evidence[]=>getRules(c.profile).map(r=>({metric:r.id,projectId:c.projectId,assetSha256:c.assetSha256,planSha256:c.planSha256,profileId:c.profile.id,evaluator:'fixture',evaluatorVersion:'1',source:'measured',value:r.score==='rating'?5:r.min??r.max??0,coverage:1,evidenceRef:'fixture/'+r.id}));
const approval={projectId:ctx.projectId,assetSha256:ctx.assetSha256,planSha256:ctx.planSha256,profileId:ctx.profile.id,reviewerId:'test',approved:true};
describe('AIQualityHarness policy core (synthetic measurements only)',()=>{
 it('scores complete live-mode fixture and requires bound human approval',()=>{expect(engine.evaluate(ctx,evidence()).decision).toBe('REVIEW_REQUIRED');expect(engine.evaluate(ctx,evidence(),approval)).toMatchObject({score:100,decision:'APPROVED'});});
 it('rejects true peak exceeding limit despite other perfect scores',()=>{const e=evidence();e.find(x=>x.metric==='audio.truePeakDbtp')!.value=-.9;expect(engine.evaluate(ctx,e,approval).decision).toBe('REJECTED');});
 it('fails closed on missing, stale, duplicate and inadequate evidence',()=>{for(const e of [evidence().slice(1),evidence().map((x,i)=>i?x:{...x,assetSha256:'c'.repeat(64)}),[...evidence(),evidence()[0]],evidence().map((x,i)=>i?x:{...x,coverage:.1})])expect(engine.evaluate(ctx,e,approval).decision).toBe('UNVERIFIED');});
 it('never approves mock mode or mock evidence in live mode',()=>{expect(engine.evaluate({...ctx,mode:'mock'},evidence(),approval).decision).toBe('REVIEW_REQUIRED');expect(engine.evaluate(ctx,evidence().map(e=>({...e,source:'mock'})),approval).decision).toBe('UNVERIFIED');});
 it('prevents stale approvals',()=>expect(engine.evaluate(ctx,evidence(),{...approval,planSha256:'c'.repeat(64)}).decision).toBe('REVIEW_REQUIRED'));
 it('handles conditional metrics only through explicit scope',()=>{const c={...ctx,scope:{...ctx.scope,visibleSpeech:false,alignedReference:false}};const e=evidence(c).filter(x=>!x.metric.startsWith('lip.')&&!['visual.vmaf','visual.ssim','visual.psnrDb'].includes(x.metric));expect(engine.evaluate(c,e,approval).metrics.filter(x=>x.status==='NOT_APPLICABLE')).toHaveLength(6);expect(engine.evaluate(c,e,approval).score).toBe(100);});
 it('uses separate audio profile thresholds',()=>{const c={...ctx,profile:PROFILES.broadcast25};const e=evidence(c);expect(validateBroadcastAudio(c,e).every(x=>x.status==='PASS')).toBe(true);e.find(x=>x.metric==='audio.integratedLufs')!.value=-22;expect(validateBroadcastAudio(c,e).find(x=>x.id==='audio.integratedLufs')!.status).toBe('FAIL');});
 it('validates visual delivery thresholds',()=>{const e=evidence();e.find(x=>x.metric==='visual.ssim')!.value=.959;expect(validateBroadcastVisual(ctx,e).find(x=>x.id==='visual.ssim')!.status).toBe('FAIL');expect(engine.evaluate(ctx,e,approval).decision).toBe('REPAIR_REQUIRED');});
 it('rejects NaN and unverified hard gate judge values',()=>{const e=evidence();e[0].value=NaN;expect(engine.evaluate(ctx,e,approval).decision).toBe('UNVERIFIED');const j=evidence();j[0].source='judge';expect(engine.evaluate(ctx,j,approval).decision).toBe('UNVERIFIED');});
 it('does not accept arbitrary invalid scope or profile',()=>{expect(()=>engine.evaluate({...ctx,scope:{...ctx.scope,visibleSpeech:undefined!}},[])).toThrow();expect(()=>engine.evaluate({...ctx,profile:{...ctx.profile,tolerance:-1}},[])).toThrow();});
});

describe('mathematical validators and persisted delivery integration',()=>{
 it('checks aligned embeddings, prompt drift and masked luma residual',()=>{
  expect(cosineSimilarity([1,0],[.85,Math.sqrt(1-.85**2)])).toBeCloseTo(.85);
  expect(()=>cosineSimilarity([0,0],[1,0])).toThrow();
  expect(promptDrift({coat:'red',hair:'black'},{coat:'blue',hair:'black'})).toBe(.5);
  expect(luminanceResidual([.1,.4,.2],[.12,.42,1],[true,true,false])).toMatchObject({coverage:2/3});
  expect(luminanceResidual([.1],[.13],[true]).residual).toBeCloseTo(.03);
  expect(()=>luminanceResidual([.1],[.2],[false])).toThrow();
 });
 it('supports exact fractional frame clock and rejects drops, duplicates and unsorted PTS',()=>{
  const pts=Array.from({length:48},(_,i)=>i*1001/24000);
  expect(validateCadence(pts,48,[24000,1001])).toBe(true);
  expect(validateCadence(pts.slice(1),48,[24000,1001])).toBe(false);
  expect(validateCadence([...pts.slice(0,47),pts[46]],48,[24000,1001])).toBe(false);
  expect(validateCadence([...pts].reverse(),48,[24000,1001])).toBe(false);
 });
 it('uses absolute beat offsets and inclusive tolerance',()=>{
  expect(beatHitRate([100,250,400],[50,400])).toBeCloseTo(2/3);
  expect(()=>beatHitRate([],[])).toThrow();
 });
 const box=(name:string)=>new Uint8Array([0,0,0,8,...Array.from(name,c=>c.charCodeAt(0))]);
 const bytes=(...names:string[])=>new Uint8Array(names.flatMap(n=>Array.from(box(n))));
 it('walks boxes instead of detecting strings inside media bytes',()=>{
  expect(hasFastStart(bytes('ftyp','moov','mdat'))).toBe(true);
  expect(hasFastStart(bytes('ftyp','mdat','moov'))).toBe(false);
  expect(hasFastStart(bytes('ftyp','moov','moof','mdat'))).toBe(false);
  expect(hasFastStart(bytes('ftyp','moov','mdat').slice(0,-1))).toBe(false);
  const bad=bytes('ftyp','moov','mdat');bad[3]=255;expect(hasFastStart(bad)).toBe(false);
 });
 it('rejects invalid values and records actual thresholds',()=>{
  const e=evidence();e.find(x=>x.metric==='lip.offsetP95AbsMs')!.value=40.1;
  e.find(x=>x.metric==='temporal.luminanceResidualP95')!.value=.031;
  const report=engine.evaluate(ctx,e,approval);
  expect(report.decision).toBe('REPAIR_REQUIRED');
  expect(auditViolations(ctx,report)).toEqual(expect.arrayContaining([
   expect.objectContaining({metricId:'lip.offsetP95AbsMs',actual:40.1,expected:{min:0,max:40}}),
   expect.objectContaining({metricId:'temporal.luminanceResidualP95',actual:.031,expected:{min:0,max:.03}})
  ]));
 });
 it('checks persisted receipt, actual asset hash and fast-start without creating URLs',async()=>{
  vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('crypto',webcrypto);
  try{
   const blob=new Blob([bytes('ftyp','moov','mdat')],{type:'video/mp4'});
   const assetSha256=await sha256Asset(blob),c={...ctx,assetSha256,mode:'mock' as const};
   const assetId=await saveStitchArtifact(c.projectId,{blob,duration:1,width:320,height:180});
   const d=makeDeliveryReceipt({projectId:c.projectId,format:'mp4',requestedFormat:'mp4',duration:1,resolution:{width:320,height:180},fps:24,bytes:blob.size,sha256:assetSha256,blobStorageKey:assetId,audioProfile:{codec:'aac',channels:2,sampleRate:48000}});
   await saveDeliveryReceipt(d);
   const r=await auditStoredDelivery(c,d.deliveryId,evidence(c));
   expect(r.deliveryVerified).toBe(true);expect(r.qualityReport.decision).toBe('REVIEW_REQUIRED');expect(stitchAssetLifecycle.refCount(assetId,c.projectId)).toBe(0);
   const {receiptSha256,...body}=r;expect(receiptSha256).toBe(await sha256Asset(new Blob([JSON.stringify(body)])));
   const wrong={...c,assetSha256:'f'.repeat(64)};
   const rejected=await auditStoredDelivery(wrong,d.deliveryId,evidence(wrong));
   expect(rejected.deliveryVerified).toBe(false);expect(rejected.qualityReport.decision).toBe('REJECTED');
   await expect(auditStoredDelivery({...c,projectId:'other'},d.deliveryId,[])).rejects.toThrow('QUALITY_DELIVERY_NOT_FOUND');
  }finally{vi.unstubAllGlobals();}
 });
});
