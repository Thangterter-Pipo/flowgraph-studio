import { loadStitchArtifact, saveStitchArtifact, isStitchArtifact, saveDeliveryReceipt, listDeliveryReceipts } from '../stitch/StitchArtifactStore';
import {makeDeliveryReceipt,type DeliveryReceipt} from './DeliveryReceipt';
import type {DeliveryFormat} from './DeliveryFormat';

import {sha256Asset} from '../assets/AssetManifest';

import { assertWebmCoverage,readWebmBytes } from '../stitch/WebmCoverage';
import { stitchWait } from '../stitch/StitchAsync';
import type { LoudnessReading } from './MasterLoudness';
import type { AudioRole, MasterMixOptions, MixMetrics } from './MasterAudioMixer';
export type LocalStem={role:AudioRole;file:File;gainDb:number;loop:boolean;offsetSeconds:number};
export type MasterReceipt={projectId:string;sourceMediaId:string;mediaId:string;duration:number;width:number;height:number;fps:number;bytes:number;sha256:string;mimeType:string;mix?:MixMetrics;encodedLoudness?:LoudnessReading;loudnessTargetMet?:boolean;delivery?:DeliveryReceipt};
const MAX_BYTES=24*1024*1024;
const check=(signal?:AbortSignal)=>{if(signal?.aborted)throw Error('MASTER_CANCELLED');};
export async function prepareMaster(input:{projectId:string;sourceMediaId:string;fps:number;stems:LocalStem[];nativeGainDb:number;duckMusicDb:number;normalizeLoudness?:boolean;format?:DeliveryFormat;signal?:AbortSignal}):Promise<MasterReceipt>{
 const {projectId,sourceMediaId,fps,stems,signal}=input;
 check(signal);
 const {measureMasterLoudness,MASTER_TARGET_LUFS,MASTER_MAX_DBTP}=await import('./MasterLoudness');
 const requestedFormat=input.format??'webm';if(requestedFormat!=='mp4'&&requestedFormat!=='webm')throw Error('MASTER_INVALID_FORMAT');
 check(signal);
 if(!projectId||!isStitchArtifact(sourceMediaId)||![24,25,30,60].includes(fps)||stems.length>4||stems.reduce((n,s)=>n+s.file.size,0)>MAX_BYTES)throw Error('MASTER_INVALID_INPUT');
 const source=await loadStitchArtifact(sourceMediaId,projectId);check(signal);
 if(!['video/webm','video/mp4'].includes(source.blob.type)||source.duration>180)throw Error('MASTER_SOURCE_FORMAT');
 await verifyCoverage(source,fps,signal);check(signal);
 let output=source,mediaId=sourceMediaId,metrics:MixMetrics|undefined,encodedLoudness:LoudnessReading|undefined;
 if(stems.length||input.nativeGainDb!==0||input.normalizeLoudness||source.blob.type!=='video/'+requestedFormat){
   const {stitchInBrowser}=await import('../stitch/BrowserStitchEngine');check(signal);
   const ctx=new AudioContext({sampleRate:48000});
   let decodedBytes=0;
   const mix:MasterMixOptions={nativeGainDb:input.nativeGainDb,duckMusicDb:input.duckMusicDb,stems:[],normalizeLoudness:input.normalizeLoudness};
   try{
    for(const s of stems){
      check(signal);
      if(!s.file.size||s.file.size>MAX_BYTES||!/\.(wav|mp3|m4a|aac|ogg|flac|webm)$/i.test(s.file.name))throw Error('MASTER_UNSUPPORTED_AUDIO_FILE');
      const raw=await stitchWait(s.file.arrayBuffer(),signal,30000);check(signal);
      const buf=await stitchWait(ctx.decodeAudioData(raw),signal,30000);
      if(buf.duration>180||buf.numberOfChannels>2||buf.numberOfChannels<1)throw Error('MASTER_AUDIO_DURATION_OR_CHANNELS');
      decodedBytes+=buf.length*buf.numberOfChannels*4;if(decodedBytes>96*1024*1024)throw Error('MASTER_PCM_LIMIT');
      mix.stems.push({role:s.role,buffer:buf,gainDb:s.gainDb,loop:s.loop,offsetSeconds:s.offsetSeconds});
    }
   }finally{await ctx.close().catch(()=>undefined);}
   const url=URL.createObjectURL(source.blob);
   try{
     output=await stitchInBrowser([url],{transition:'cut',fps,outputFormat:requestedFormat,clipDurationsSeconds:JSON.stringify([source.duration]),expectedDurationSeconds:source.duration},signal,{options:mix,onMetrics:m=>{metrics=m;}});
     if(!metrics||output.width!==source.width||output.height!==source.height||Math.abs(output.duration-source.duration)>.001)throw Error('MASTER_OUTPUT_MISMATCH');
     if(input.normalizeLoudness){
       // Verify decoded final Opus, not only pre-encode PCM. Chrome decoder may reject unsupported media.
       const inspect=async(blob:Blob)=>{
         const decoder=new AudioContext({sampleRate:48000});
         try{const raw=await stitchWait(blob.arrayBuffer(),signal,30000);check(signal);return await measureMasterLoudness(await stitchWait(decoder.decodeAudioData(raw),signal,30000),signal);}
         finally{await decoder.close().catch(()=>undefined);}
       };
       encodedLoudness=await inspect(output.blob);
       if(encodedLoudness.truePeakDbtp!==null&&encodedLoudness.truePeakDbtp>MASTER_MAX_DBTP){
         mix.pcmCeiling=-2.5;
         output=await stitchInBrowser([url],{transition:'cut',fps,outputFormat:requestedFormat,clipDurationsSeconds:JSON.stringify([source.duration]),expectedDurationSeconds:source.duration},signal,{options:mix,onMetrics:m=>{metrics=m;}});
         encodedLoudness=await inspect(output.blob);
       }
       if(encodedLoudness.integratedLufs===null||encodedLoudness.truePeakDbtp===null||encodedLoudness.truePeakDbtp>MASTER_MAX_DBTP)throw Error('MASTER_ENCODED_TRUE_PEAK_UNVERIFIED');
       if(output.width!==source.width||output.height!==source.height||Math.abs(output.duration-source.duration)>.001)throw Error('MASTER_OUTPUT_MISMATCH');
     }
     check(signal);mediaId=await saveStitchArtifact(projectId,output,signal);
   }finally{URL.revokeObjectURL(url);}
 }
 check(signal);
 await verifyCoverage(output,fps,signal);
 const sha256=await sha256Asset(output.blob);check(signal);
 const format:DeliveryFormat=output.blob.type==='video/mp4'?'mp4':'webm';
 const loudnessTargetMet=encodedLoudness?encodedLoudness.integratedLufs!==null&&Math.abs(encodedLoudness.integratedLufs-MASTER_TARGET_LUFS)<=.5&&encodedLoudness.truePeakDbtp!==null&&encodedLoudness.truePeakDbtp<=MASTER_MAX_DBTP:undefined;
 const delivery=makeDeliveryReceipt({projectId,format,requestedFormat,duration:output.duration,resolution:{width:output.width,height:output.height},fps,bytes:output.blob.size,sha256,blobStorageKey:mediaId,audioProfile:{codec:format==='mp4'?'aac':'opus',channels:2,sampleRate:48000,normalization:encodedLoudness,targetMet:loudnessTargetMet}});
 await saveDeliveryReceipt(delivery,signal);check(signal);
 return {projectId,sourceMediaId,mediaId,duration:output.duration,width:output.width,height:output.height,fps,bytes:output.blob.size,sha256,mimeType:output.blob.type,delivery,...(metrics?{mix:metrics}:{}),...(encodedLoudness?{encodedLoudness,loudnessTargetMet}:{})};
}
async function verifyCoverage(artifact:Awaited<ReturnType<typeof loadStitchArtifact>>,fps:number,signal?:AbortSignal){
 if(artifact.blob.type==='video/mp4'){const {assertMp4Coverage}=await import('./Mp4Coverage');check(signal);await assertMp4Coverage(artifact.blob,artifact.duration,fps,artifact.width,artifact.height,signal);}
 else if(artifact.blob.type==='video/webm')assertWebmCoverage(await stitchWait(readWebmBytes(artifact.blob,signal),signal),artifact.duration,fps);
 else throw Error('DELIVERY_FORMAT');
}
export async function redownloadDelivery(projectId:string,deliveryId:string,signal?:AbortSignal){
 const r=(await listDeliveryReceipts(projectId)).find(x=>x.deliveryId===deliveryId);
 if(!r||r.audioProfile.targetMet===false)throw Error('DELIVERY_NOT_READY');
 return downloadMaster({projectId,sourceMediaId:r.blobStorageKey,mediaId:r.blobStorageKey,duration:r.duration,width:r.resolution.width,height:r.resolution.height,fps:r.fps,bytes:r.bytes,sha256:r.sha256,mimeType:'video/'+r.format,delivery:r},projectId,r.filename,signal);
}
export async function downloadMaster(receipt:MasterReceipt,projectId:string,name:string,signal?:AbortSignal){
 if(receipt.projectId!==projectId)throw Error('MASTER_PROJECT_CHANGED');
 const artifact=await loadStitchArtifact(receipt.mediaId,projectId);check(signal);
 if(receipt.loudnessTargetMet===false||receipt.delivery?.audioProfile.targetMet===false)throw Error('MASTER_LOUDNESS_NOT_READY');
 if(artifact.duration!==receipt.duration||artifact.width!==receipt.width||artifact.height!==receipt.height||artifact.blob.type!==receipt.mimeType)throw Error('MASTER_METADATA_MISMATCH');
 await verifyCoverage(artifact,receipt.fps,signal);
 const hash=await sha256Asset(artifact.blob);
 if(hash!==receipt.sha256||artifact.blob.size!==receipt.bytes)throw Error('MASTER_HASH_MISMATCH');
 const cleanName=Array.from(name.trim(),c=>c.charCodeAt(0)<0x20?'_':c).join('').replace(/[\\/:*?"<>|]/g,'_');
 const filename=(cleanName.replace(/\.(webm|mp4)$/i,'').slice(0,100)||'FlowGraph-master')+(artifact.blob.type==='video/mp4'?'.mp4':'.webm');
 if(!chrome.downloads?.download)throw Error('MASTER_DOWNLOAD_UNAVAILABLE');
 const url=URL.createObjectURL(artifact.blob);
 try{
  check(signal);
  const id=await chrome.downloads.download({url,filename,saveAs:false,conflictAction:'uniquify'});
  if(!Number.isSafeInteger(id)||id<=0)throw Error('MASTER_DOWNLOAD_REJECTED');
  const start=Date.now();
  for(;;){
    check(signal);const [item]=await chrome.downloads.search({id});
    if(item?.state==='complete'){
      if(item.fileSize!==receipt.bytes)throw Error('MASTER_DOWNLOAD_SIZE_MISMATCH');
      return {downloadId:id,filename:item.filename,bytes:item.fileSize,sha256:hash};
    }
    if(item?.state==='interrupted')throw Error('MASTER_DOWNLOAD_INTERRUPTED');
    if(Date.now()-start>90000)throw Error('MASTER_DOWNLOAD_TIMEOUT');
    await new Promise(r=>setTimeout(r,250));
  }
 }finally{URL.revokeObjectURL(url);}
}
