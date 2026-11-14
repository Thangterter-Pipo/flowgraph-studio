import { loadStitchArtifact, saveStitchArtifact, isStitchArtifact } from '../stitch/StitchArtifactStore';
import { stitchInBrowser } from '../stitch/BrowserStitchEngine';
import { assertWebmCoverage,readWebmBytes } from '../stitch/WebmCoverage';
import { stitchWait } from '../stitch/StitchAsync';
import { measureMasterLoudness, type LoudnessReading, MASTER_TARGET_LUFS, MASTER_MAX_DBTP } from './MasterLoudness';
import type { AudioRole, MasterMixOptions, MixMetrics } from './MasterAudioMixer';
export type LocalStem={role:AudioRole;file:File;gainDb:number;loop:boolean;offsetSeconds:number};
export type MasterReceipt={projectId:string;sourceMediaId:string;mediaId:string;duration:number;width:number;height:number;fps:number;bytes:number;sha256:string;mimeType:string;mix?:MixMetrics;encodedLoudness?:LoudnessReading;loudnessTargetMet?:boolean};
const MAX_BYTES=24*1024*1024;
const check=(signal?:AbortSignal)=>{if(signal?.aborted)throw Error('MASTER_CANCELLED');};
export async function prepareMaster(input:{projectId:string;sourceMediaId:string;fps:number;stems:LocalStem[];nativeGainDb:number;duckMusicDb:number;normalizeLoudness?:boolean;signal?:AbortSignal}):Promise<MasterReceipt>{
 const {projectId,sourceMediaId,fps,stems,signal}=input;
 check(signal);
 if(!projectId||!isStitchArtifact(sourceMediaId)||![24,25,30,60].includes(fps)||stems.length>4||stems.reduce((n,s)=>n+s.file.size,0)>MAX_BYTES)throw Error('MASTER_INVALID_INPUT');
 const source=await loadStitchArtifact(sourceMediaId,projectId);check(signal);
 if(source.blob.type!=='video/webm'||source.duration>180)throw Error('MASTER_WEBM_REQUIRED');
 const sourceBytes=await stitchWait(readWebmBytes(source.blob,signal),signal);
 assertWebmCoverage(sourceBytes,source.duration,fps);check(signal);
 let output=source,mediaId=sourceMediaId,metrics:MixMetrics|undefined,encodedLoudness:LoudnessReading|undefined;
 if(stems.length||input.nativeGainDb!==0||input.normalizeLoudness){
   const ctx=new AudioContext({sampleRate:48000});
   let decodedBytes=0;
   const mix:MasterMixOptions={nativeGainDb:input.nativeGainDb,duckMusicDb:input.duckMusicDb,stems:[],normalizeLoudness:input.normalizeLoudness};
   try{
    for(const s of stems){
      check(signal);
      if(!s.file.size||s.file.size>MAX_BYTES||!/\.(wav|mp3|m4a|aac|ogg|flac|webm)$/i.test(s.file.name))throw Error('MASTER_UNSUPPORTED_AUDIO_FILE');
      const buf=await stitchWait(ctx.decodeAudioData(await s.file.arrayBuffer()),signal,30000);
      if(buf.duration>180||buf.numberOfChannels>2||buf.numberOfChannels<1)throw Error('MASTER_AUDIO_DURATION_OR_CHANNELS');
      decodedBytes+=buf.length*buf.numberOfChannels*4;if(decodedBytes>96*1024*1024)throw Error('MASTER_PCM_LIMIT');
      mix.stems.push({role:s.role,buffer:buf,gainDb:s.gainDb,loop:s.loop,offsetSeconds:s.offsetSeconds});
    }
   }finally{void ctx.close().catch(()=>undefined);}
   const url=URL.createObjectURL(source.blob);
   try{
     output=await stitchInBrowser([url],{transition:'cut',fps,clipDurationsSeconds:JSON.stringify([source.duration]),expectedDurationSeconds:source.duration},signal,{options:mix,onMetrics:m=>{metrics=m;}});
     if(!metrics||output.width!==source.width||output.height!==source.height||Math.abs(output.duration-source.duration)>.001)throw Error('MASTER_OUTPUT_MISMATCH');
     if(input.normalizeLoudness){
       // Verify decoded final Opus, not only pre-encode PCM. Chrome decoder may reject unsupported media.
       const inspect=async(blob:Blob)=>{
         const decoder=new AudioContext({sampleRate:48000});
         try{return await measureMasterLoudness(await stitchWait(decoder.decodeAudioData(await blob.arrayBuffer()),signal,30000),signal);}
         finally{void decoder.close().catch(()=>undefined);}
       };
       encodedLoudness=await inspect(output.blob);
       if(encodedLoudness.truePeakDbtp!==null&&encodedLoudness.truePeakDbtp>MASTER_MAX_DBTP){
         mix.pcmCeiling=-2.5;
         output=await stitchInBrowser([url],{transition:'cut',fps,clipDurationsSeconds:JSON.stringify([source.duration]),expectedDurationSeconds:source.duration},signal,{options:mix,onMetrics:m=>{metrics=m;}});
         encodedLoudness=await inspect(output.blob);
       }
       if(encodedLoudness.integratedLufs===null||encodedLoudness.truePeakDbtp===null||encodedLoudness.truePeakDbtp>MASTER_MAX_DBTP)throw Error('MASTER_ENCODED_TRUE_PEAK_UNVERIFIED');
       if(output.width!==source.width||output.height!==source.height||Math.abs(output.duration-source.duration)>.001)throw Error('MASTER_OUTPUT_MISMATCH');
     }
     check(signal);mediaId=await saveStitchArtifact(projectId,output,signal);
   }finally{URL.revokeObjectURL(url);}
 }
 check(signal);
 const bytes=await stitchWait(readWebmBytes(output.blob,signal),signal);
 assertWebmCoverage(bytes,output.duration,fps);
 const digest=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));check(signal);
 return {projectId,sourceMediaId,mediaId,duration:output.duration,width:output.width,height:output.height,fps,bytes:output.blob.size,
  sha256:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join(''),mimeType:output.blob.type,...(metrics?{mix:metrics}:{}),...(encodedLoudness?{encodedLoudness,loudnessTargetMet:encodedLoudness.integratedLufs!==null&&Math.abs(encodedLoudness.integratedLufs-MASTER_TARGET_LUFS)<=.5&&encodedLoudness.truePeakDbtp!==null&&encodedLoudness.truePeakDbtp<=MASTER_MAX_DBTP}:{})};
}
export async function downloadMaster(receipt:MasterReceipt,projectId:string,name:string,signal?:AbortSignal){
 if(receipt.projectId!==projectId)throw Error('MASTER_PROJECT_CHANGED');
 const artifact=await loadStitchArtifact(receipt.mediaId,projectId);check(signal);
 const bytes=await stitchWait(readWebmBytes(artifact.blob,signal),signal);assertWebmCoverage(bytes,receipt.duration,receipt.fps);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))),n=>n.toString(16).padStart(2,'0')).join('');
 if(hash!==receipt.sha256||artifact.blob.size!==receipt.bytes)throw Error('MASTER_HASH_MISMATCH');
 const filename=(name.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/\.webm$/i,'').slice(0,100)||'FlowGraph-master')+'.webm';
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
