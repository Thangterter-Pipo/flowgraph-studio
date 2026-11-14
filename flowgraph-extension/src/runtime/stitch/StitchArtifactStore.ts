import type {DeliveryReceipt} from '../post/DeliveryReceipt';
import { RuntimeError } from '../RuntimeError';
import { AssetIndexedDb } from '../assets/AssetIndexedDb';
import { AssetLifecycleManager } from '../assets/AssetLifecycleManager';

export interface StitchArtifact {blob:Blob;duration:number;width:number;height:number;}
const store=new AssetIndexedDb('flowgraph-stitch-artifacts-v1','artifacts','video','stitch-idb:');
export const stitchAssetLifecycle=new AssetLifecycleManager(store);
export const isStitchArtifact=(id?:string):boolean=>Boolean(id?.startsWith('stitch-idb:'));
export async function saveStitchArtifact(projectId:string,artifact:StitchArtifact,signal?:AbortSignal):Promise<string>{
  if(!Number.isFinite(artifact.duration)||artifact.duration<=0)
    throw new RuntimeError('MEDIA_FAILED','Cannot save an invalid Stitch artifact.');
  return store.save(projectId,artifact.blob,{duration:artifact.duration,width:artifact.width,height:artifact.height},signal);
}
export async function loadStitchArtifact(id:string,projectId:string):Promise<StitchArtifact>{
  const value=await store.read(id,projectId);
  return {blob:value.blob,duration:value.duration!,width:value.width!,height:value.height!};
}
export const saveDeliveryReceipt=(receipt:DeliveryReceipt,signal?:AbortSignal)=>store.attachDelivery(receipt,signal);
export const listDeliveryReceipts=(projectId:string)=>store.listDeliveries(projectId);
export function stitchArtifactUrl(id:string,projectId:string):Promise<string>{
  return stitchAssetLifecycle.legacyUrl(id,projectId);
}
export function acquireStitchArtifactUrl(id:string,projectId:string,owner?:string){
  return stitchAssetLifecycle.acquireLease(id,projectId,owner);
}
export function releaseStitchArtifactUrl(id:string,projectId:string):void{
  stitchAssetLifecycle.releaseLegacyUrl(id,projectId);
}
