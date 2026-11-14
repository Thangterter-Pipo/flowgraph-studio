import type {FlowNode} from '../ui/studio/model';
import {isStitchArtifact,loadStitchArtifact} from '../runtime/stitch/StitchArtifactStore';
import {prepareMaster,downloadMaster,type MasterReceipt,type LocalStem} from '../runtime/post/MasterDelivery';
import {evaluateContinueSafety} from './policies/RecoveryPolicy';
import type {FlowEdge} from '../ui/studio/model';
import {runNodeSignatures,type RunReceipt} from '../ui/studio/workflowRunMode';
export type DirectorAudioAttachment={id:string;file:File};
type Snapshot={projectId:string;nodes:FlowNode[];edges:FlowEdge[]};
export class DirectorMasterTools{
 private receipt?:{value:MasterReceipt;nodeId:string;identity:string;id:string;verified:boolean};
 private busy=false;
 constructor(private snapshot:()=>Snapshot,private attachments:()=>readonly DirectorAudioAttachment[]){}
 private source(s:Snapshot,id:unknown){
  const list=s.nodes.filter(n=>n.data.kind==='videoConcat'&&n.data.status==='success'&&n.data.result?.projectId===s.projectId&&isStitchArtifact(n.data.result.mediaId));
  const n=id===undefined&&list.length===1?list[0]:list.find(n=>n.id===id);
  if(!n)throw Error('MASTER_SELECT_VERIFIED_STITCH');
  const safety=evaluateContinueSafety(s.projectId,s.nodes,s.edges);
  // Local Stitch outputs are intentionally not reusable provider media in
  // Continue. For master delivery validate the exact local result and its
  // execution receipt, then require every direct input to be reusable.
  const receipt=n.data.runReceipt as RunReceipt|undefined;
  const output=receipt?.outputs?.video;
  const value=output&&!Array.isArray(output)?output.value:undefined;
  const incoming=s.edges.filter(e=>e.target===n.id);
  if(!safety.runtime.reuse.includes(n.id)&&(
    safety.allowed!==true||!incoming.length||
    receipt?.signature!==runNodeSignatures(s.nodes,s.edges,s.projectId).get(n.id)||
    !output||Array.isArray(output)||output.type!=='video'||!value||typeof value!=='object'||
    !('mediaId' in value)||value.mediaId!==n.data.result?.mediaId||
    !('projectId' in value)||value.projectId!==s.projectId||
    !('mimeType' in value)||value.mimeType!=='video/webm'||
    incoming.some(e=>!safety.runtime.reuse.includes(e.source))
  ))throw Error('MASTER_STITCH_RECEIPT_NOT_REUSABLE');
  return n;
 }
 private identity(s:Snapshot,n:FlowNode){return JSON.stringify([s.projectId,n.id,n.data.result?.mediaId,n.data.runReceipt,n.data.config,s.edges]);}
 async execute(name:string,args:Record<string,any>,signal?:AbortSignal){
  if(this.busy)return {success:false,error:'MASTER_BUSY'};
  this.busy=true;
  try{
   const s=this.snapshot();if(signal?.aborted)throw Error('MASTER_CANCELLED');
   if(name==='get_master_sources')return {success:true,sources:s.nodes.filter(n=>n.data.kind==='videoConcat'&&n.data.status==='success'&&n.data.result?.projectId===s.projectId&&isStitchArtifact(n.data.result.mediaId)).map(n=>({nodeId:n.id,title:n.data.title,mediaId:n.data.result?.mediaId})),audioAttachments:this.attachments().map(a=>({id:a.id,name:a.file.name,size:a.file.size})),format:'WebM',note:'Local files only; no external music generation.'};
   if(name==='prepare_master'){
    this.receipt=undefined;
    const n=this.source(s,args.nodeId),identity=this.identity(s,n);
    const raw=args.stems??[];
    if(!Array.isArray(raw)||raw.length>4)throw Error('MASTER_INVALID_STEMS');
    const used=new Set<string>(),roles=new Set<string>();
    const stems:LocalStem[]=raw.map(x=>{
     const a=this.attachments().find(a=>a.id===x.attachmentId);
     if(!a||used.has(a.id)||roles.has(x.role)||!['voice','music','ambience','foley'].includes(x.role)||typeof x.gainDb!=='number'||!Number.isFinite(x.gainDb)||x.gainDb< -60||x.gainDb>12||typeof x.loop!=='boolean')throw Error('MASTER_INVALID_STEM');
     used.add(a.id);roles.add(x.role);
     return {role:x.role,file:a.file,gainDb:x.gainDb,loop:x.loop,offsetSeconds:0};
    });
    const value=await prepareMaster({projectId:s.projectId,sourceMediaId:n.data.result!.mediaId!,fps:Number(n.data.config.fps??24),stems,nativeGainDb:0,duckMusicDb:-9,normalizeLoudness:true,signal});
    const now=this.snapshot();if(signal?.aborted||identity!==this.identity(now,this.source(now,n.id)))throw Error('MASTER_SOURCE_CHANGED');
    const id=crypto.randomUUID();this.receipt={value,nodeId:n.id,identity,id,verified:false};
    return {success:true,masterId:id,receipt:value,downloadReady:value.loudnessTargetMet===true,note:'Technical master only; not creative QC. No provider generation.'};
   }
   const saved=this.receipt;
   if(!saved||args.masterId!==saved.id||saved.identity!==this.identity(s,this.source(s,saved.nodeId)))throw Error('MASTER_STALE_OR_MISSING');
   const v=saved.value;
   if(name==='verify_master'){
    const artifact=await loadStitchArtifact(v.mediaId,s.projectId);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await artifact.blob.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
    if(signal?.aborted||saved.identity!==this.identity(this.snapshot(),this.source(this.snapshot(),saved.nodeId))||hash!==v.sha256||artifact.blob.size!==v.bytes)throw Error('MASTER_VERIFICATION_FAILED');
    saved.verified=v.loudnessTargetMet===true;
    return {success:true,receipt:v,downloadReady:saved.verified};
   }
   if(name!=='download_master'||!saved.verified||v.loudnessTargetMet!==true)throw Error('MASTER_NOT_READY');
   this.receipt=undefined;
   const result=await downloadMaster(v,s.projectId,typeof args.filename==='string'?args.filename:'FlowGraph-master',signal);
   return {success:true,...result,note:'Actual browser download receipt.'};
  }catch(e){return {success:false,error:e instanceof Error?e.message:'MASTER_FAILED'};}
  finally{this.busy=false;}
 }
}
