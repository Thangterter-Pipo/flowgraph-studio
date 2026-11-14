import { RuntimeError } from '../RuntimeError';
import { AssetIndexedDb } from '../assets/AssetIndexedDb';
import { AssetLifecycleManager } from '../assets/AssetLifecycleManager';
import type { AssetMetadata } from '../assets/AssetManifest';

const store=new AssetIndexedDb('flowgraph-image-artifacts-v1','images','image','image-idb:');
export const imageAssetLifecycle=new AssetLifecycleManager(store);
export const isImageArtifact=(id?:string):boolean=>Boolean(id?.startsWith('image-idb:'));
export async function saveImageArtifact(projectId:string,blob:Blob,signal?:AbortSignal,metadata:AssetMetadata={}):Promise<string>{
  return store.save(projectId,blob,metadata,signal);
}
export async function loadImageArtifact(id:string,projectId:string):Promise<Blob>{
  return (await store.read(id,projectId)).blob;
}
export function imageArtifactUrl(id:string,projectId:string):Promise<string>{
  return imageAssetLifecycle.legacyUrl(id,projectId);
}
export function acquireImageArtifactUrl(id:string,projectId:string,owner?:string){
  return imageAssetLifecycle.acquireLease(id,projectId,owner);
}
export function releaseImageArtifactUrl(id:string,projectId:string):void{
  imageAssetLifecycle.releaseLegacyUrl(id,projectId);
}
const FLOW_ID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function linkedFlowImageArtifact(id:string,projectId:string):Promise<string|undefined>{
  if(!isImageArtifact(id)||!projectId)return undefined;
  const value=await store.linkedProviderId(id,projectId);
  return value&&FLOW_ID_RE.test(value)?value:undefined;
}
export async function linkFlowImageArtifact(id:string,projectId:string,flowMediaId:string):Promise<void>{
  if(!isImageArtifact(id)||!projectId||!FLOW_ID_RE.test(flowMediaId))
    throw new RuntimeError('INVALID_INPUT','Cannot bind an unverified Flow IMAGE id.');
  return store.linkProviderId(id,projectId,flowMediaId);
}
