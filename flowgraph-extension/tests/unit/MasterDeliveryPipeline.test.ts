import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {webcrypto} from 'node:crypto';
import {chooseDeliveryFormat,assertFrameClock} from '../../src/runtime/post/DeliveryFormat';
import {prepareMaster,redownloadDelivery} from '../../src/runtime/post/MasterDelivery';
import {saveStitchArtifact,listDeliveryReceipts,stitchAssetLifecycle} from '../../src/runtime/stitch/StitchArtifactStore';
import {sha256Asset} from '../../src/runtime/assets/AssetManifest';
import {mixMasterAudio} from '../../src/runtime/post/MasterAudioMixer';
import {measureMasterLoudness} from '../../src/runtime/post/MasterLoudness';
import {stitchInBrowser} from '../../src/runtime/stitch/BrowserStitchEngine';
vi.mock('../../src/runtime/stitch/BrowserStitchEngine',()=>({stitchInBrowser:vi.fn()}));
vi.mock('../../src/runtime/stitch/WebmCoverage',()=>({assertWebmCoverage:vi.fn(),readWebmBytes:async(b:Blob)=>new Uint8Array(await b.arrayBuffer())}));
vi.mock('../../src/runtime/post/Mp4Coverage',()=>({assertMp4Coverage:vi.fn()}));
const PCM=()=>{const length=48000;const channels=[new Float32Array(length),new Float32Array(length)];for(const c of channels)for(let i=0;i<length;i++)c[i]=.1*Math.sin(2*Math.PI*440*i/48000);return {length,numberOfChannels:2,sampleRate:48000,duration:1,getChannelData:(i:number)=>channels[i]} as AudioBuffer;};
const asset=(format='webm')=>({blob:new Blob(['synthetic '+format],{type:'video/'+format}),width:320,height:180,duration:1});
let sourceMediaId:string, supported:boolean, decoded:AudioBuffer;
beforeEach(async()=>{
 vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('crypto',webcrypto);supported=true;decoded=PCM();
 vi.stubGlobal('AudioContext',class{decodeAudioData=async()=>decoded;close=async()=>{};});
 vi.mocked(stitchInBrowser).mockImplementation(async(_sources,config,signal,post)=>{
  const pcm=PCM();const metrics=await mixMasterAudio(pcm,post!.options,signal);post!.onMetrics?.(metrics);decoded=pcm;
  return asset(await chooseDeliveryFormat(config.outputFormat==='mp4'?'mp4':'webm',async()=>supported));
 });
 sourceMediaId=await saveStitchArtifact('p',asset());
});
afterEach(()=>{vi.clearAllMocks();vi.unstubAllGlobals();});
const prepare=()=>prepareMaster({projectId:'p',sourceMediaId,fps:24,stems:[],nativeGainDb:0,duckMusicDb:-9,normalizeLoudness:true,format:'mp4'});
describe('Delivery orchestration with real PCM, checksum and IndexedDB; mocked codec/download boundary',()=>{
 it.each([true,false])('chooses supported MP4 or WebM fallback (H264 support=%s)',async ok=>{
  supported=ok;const r=await prepare();expect(r.delivery?.format).toBe(ok?'mp4':'webm');expect(r.delivery?.requestedFormat).toBe('mp4');
  expect(r.delivery).toMatchObject({projectId:'p',duration:1,resolution:{width:320,height:180},fps:24,bytes:r.bytes,sha256:r.sha256,format:ok?'mp4':'webm'});
  expect(r.delivery?.filename.endsWith(ok?'.mp4':'.webm')).toBe(true);
  expect(r.delivery?.audioProfile).toMatchObject({channels:2,sampleRate:48000,targetMet:true});
  expect(r.delivery?.audioProfile.codec).toBe(ok?'aac':'opus');expect(r.loudnessTargetMet).toBe(true);
  expect(r.encodedLoudness!.integratedLufs).toBeCloseTo(-14,0);expect(r.encodedLoudness!.truePeakDbtp).toBeLessThanOrEqual(-1);
  expect(r.sha256).toBe(await sha256Asset(asset(ok?'mp4':'webm').blob));
  expect(r.delivery?.blobStorageKey).toBe(r.mediaId);expect(r.delivery?.deliveryId).toBeTruthy();expect(r.delivery?.exportedAt).toBeGreaterThan(0);
  expect(await listDeliveryReceipts('p')).toEqual([r.delivery]);expect(await listDeliveryReceipts('other')).toEqual([]);
 });
 it('does not purge a delivered asset and downloads its exact bytes without rendering again',async()=>{
  const r=await prepare();const d=r.delivery!;
  const result=await stitchAssetLifecycle.purgeOrphanedAssets('p',{candidateIds:new Set([r.mediaId]),protectedIds:new Set(),minimumAgeMs:0,now:Date.now()+1000,exclusiveAccess:true,dryRun:false});
  expect(result.deleted).toEqual([]);
  const download=vi.fn(async()=>7),search=vi.fn(async()=>[{state:'complete',filename:d.filename,fileSize:r.bytes}]);
  vi.stubGlobal('chrome',{downloads:{download,search}});
  const out=await redownloadDelivery('p',d.deliveryId);expect(out.sha256).toBe(r.sha256);expect(download).toHaveBeenCalledWith(expect.objectContaining({filename:d.filename}));expect(stitchInBrowser).toHaveBeenCalledTimes(1);
  await expect(redownloadDelivery('other',d.deliveryId)).rejects.toThrow('DELIVERY_NOT_READY');
 });
 it('measures normalized real PCM',async()=>{const pcm=PCM();await mixMasterAudio(pcm,{nativeGainDb:0,duckMusicDb:-9,stems:[],normalizeLoudness:true});const r=await measureMasterLoudness(pcm);expect(r.integratedLufs).toBeCloseTo(-14,0);expect(r.truePeakDbtp).toBeLessThanOrEqual(-1);});
 it.each([24,30,60])('checks exact %s fps packet clock and rejects missing frames',fps=>{const frames=Array.from({length:fps},(_,i)=>({timestamp:i/fps,duration:1/fps}));expect(()=>assertFrameClock(frames,1,fps)).not.toThrow();expect(()=>assertFrameClock(frames.slice(1),1,fps)).toThrow();});
 it('accepts 96s 24fps hardware H.264 packets with fractional tail duration and nominal final stts delta',()=>{
  const fps=24,duration=95.978,count=Math.ceil(duration*fps);
  const frames=Array.from({length:count},(_,i)=>({timestamp:i/fps+(i%3===0?0.004:0),duration:1/fps}));
  expect(()=>assertFrameClock(frames,duration,fps)).not.toThrow();
  expect(()=>assertFrameClock(frames.slice(0,-3),duration,fps)).toThrow('DELIVERY_FRAME_COUNT');
 });
 it('handles unavailable capability probes',async()=>{expect(await chooseDeliveryFormat('mp4',async()=>{throw Error('unsupported');})).toBe('webm');});
});
