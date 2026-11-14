import { RealGoogleFlowAdapter } from '../adapters/google-flow/GoogleFlowAdapter';
import { isStitchArtifact, stitchArtifactUrl } from '../runtime/stitch/StitchArtifactStore';
/** Read-only exact-ID provider media resolution; never initiates generation. */
export async function resolveQcMediaUrl(args:{
 mediaId:string;projectId:string;type:'image'|'video';previewUrl?:string;
 timeoutMs?:number; resolver?: (mediaId:string,projectId:string,type:'IMAGE'|'VIDEO')=>Promise<string|undefined>;
}):Promise<string>{
 if(!args.projectId||!args.mediaId)throw new Error('QC_MEDIA_ID_REQUIRED');
 // The watermark processor returns a durable project-scoped local MP4 key,
 // not a Google Flow media ID. Resolve that exact artifact from IndexedDB;
 // sending the key to FLOWGRAPH_MEDIA_STATUS would report a false failure.
 if(isStitchArtifact(args.mediaId)) {
  if(args.type!=='video')throw new Error('QC_MEDIA_TYPE_MISMATCH');
  return stitchArtifactUrl(args.mediaId,args.projectId);
 }
 if(args.previewUrl)return args.previewUrl;
 const resolver=args.resolver??((mediaId,projectId,type)=>
  new RealGoogleFlowAdapter().resolvePreviewUrl(mediaId,projectId,type));
 const duration=Math.min(30000,Math.max(1000,args.timeoutMs??18000));
 let timer:ReturnType<typeof setTimeout>|undefined;
 try {
  const resolved=await Promise.race<string|undefined>([
   resolver(args.mediaId,args.projectId,args.type==='video'?'VIDEO':'IMAGE'),
   new Promise<undefined>((_ok,reject)=>{timer=setTimeout(()=>reject(new Error('QC_MEDIA_LOOKUP_TIMEOUT')),duration);}),
  ]);
  if(!resolved || !/^(https:\/\/|blob:|data:image\/)/i.test(resolved))
   throw new Error('QC_MEDIA_PREVIEW_UNAVAILABLE');
  return resolved;
 } finally {if(timer)clearTimeout(timer);}
}