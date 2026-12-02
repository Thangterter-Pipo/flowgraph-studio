/** Collects actual media pixels, without inventing previews. */
export type VisualFrame={label:string;dataUrl:string};
export class FrameCaptureError extends Error {
 constructor(public readonly code:string,message:string){super(message);this.name='FrameCaptureError';}
}
const LIMIT=400000;
const TIMEOUT=18000;
function loadWithTimeout<T>(work:(ok:(value:T)=>void,bad:(error:unknown)=>void)=>void,onTimeout?:()=>void):Promise<T>{
 return new Promise<T>((resolve,reject)=>{const timeout=setTimeout(()=>{onTimeout?.();reject(new FrameCaptureError('MEDIA_TIMEOUT','Media không phản hồi kịp thời.'));},TIMEOUT);
 work(value=>{clearTimeout(timeout);resolve(value);},error=>{clearTimeout(timeout);reject(error);});});
}
function frame(element:HTMLImageElement|HTMLVideoElement,label:string):VisualFrame{
 const width=element instanceof HTMLVideoElement?element.videoWidth:element.naturalWidth;
 const height=element instanceof HTMLVideoElement?element.videoHeight:element.naturalHeight;
 if(!width||!height)throw new FrameCaptureError('INVALID_DIMENSIONS','Media không có kích thước hình hợp lệ.');
 const scale=Math.min(1,640/Math.max(width,height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
 const ctx=canvas.getContext('2d');
 if(!ctx)throw new FrameCaptureError('NO_CANVAS','Trình duyệt không hỗ trợ trích frame.');
 let dataUrl='';
 try{ctx.drawImage(element,0,0,canvas.width,canvas.height);dataUrl=canvas.toDataURL('image/jpeg',.68);}
 catch{throw new FrameCaptureError('CORS','Không có quyền đọc pixel của media, cần URL có CORS hoặc nguồn cục bộ.');}
 finally{canvas.width=0;canvas.height=0;}
 if(!dataUrl.startsWith('data:image/jpeg;base64,')||dataUrl.length>LIMIT)
  throw new FrameCaptureError('FRAME_TOO_LARGE','Frame vượt giới hạn kích thước gửi AI.');
 return {label,dataUrl};
}
function sourceCheck(src:string,type:'image'|'video'){
 if(!src||src.length>2000000||!(/^(https:\/\/|http:\/\/localhost[:/]|http:\/\/127\.0\.0\.1[:/]|blob:|data:image\/)/i.test(src)))
  throw new FrameCaptureError('UNSUPPORTED_URL','URL media không được hỗ trợ để đọc frame.');
 if(type==='video'&&/^data:/i.test(src))throw new FrameCaptureError('UNSUPPORTED_VIDEO_URL','Chưa hỗ trợ data URL video.');
}
export async function captureVisualFrames(src:string,type:'image'|'video',signal?:AbortSignal):Promise<VisualFrame[]>{
 sourceCheck(src,type);
 if(signal?.aborted)throw new FrameCaptureError('ABORTED','Đã hủy kiểm tra.');
 if(type==='image'){
  let cleanup=()=>{};
  return loadWithTimeout<VisualFrame[]>((resolve,reject)=>{
   const img=new Image();img.crossOrigin='anonymous';let finished=false;
   cleanup=()=>{img.onload=null;img.onerror=null;signal?.removeEventListener('abort',abort);};
   const abort=()=>{if(finished)return;finished=true;cleanup();img.src='';reject(new FrameCaptureError('ABORTED','Đã hủy kiểm tra.'));};
   signal?.addEventListener('abort',abort,{once:true});
   img.onload=()=>{if(finished)return;finished=true;cleanup();try{resolve([frame(img,'Ảnh đầu ra')]);}catch(e){reject(e);}};
   img.onerror=()=>{if(finished)return;finished=true;cleanup();reject(new FrameCaptureError('IMAGE_LOAD_FAILED','Không thể tải ảnh đầu ra.'));};
   img.src=src;
  },()=>{cleanup();});
 }
 const video=document.createElement('video');video.crossOrigin='anonymous';video.preload='auto';video.muted=true;video.playsInline=true;
 try{
  let cleanupLoad=()=>{};
  await loadWithTimeout<void>((resolve,reject)=>{
   cleanupLoad=()=>{video.onloadedmetadata=null;video.onerror=null;signal?.removeEventListener('abort',abort);};
   const abort=()=>{cleanupLoad();reject(new FrameCaptureError('ABORTED','Đã hủy kiểm tra.'));};
   signal?.addEventListener('abort',abort,{once:true});
   video.onloadedmetadata=()=>{cleanupLoad();resolve();};
   video.onerror=()=>{cleanupLoad();reject(new FrameCaptureError('VIDEO_LOAD_FAILED','Không thể tải video.'));};
   video.src=src;video.load();
  },()=>{cleanupLoad();});
  if(!Number.isFinite(video.duration)||video.duration<=0)throw new FrameCaptureError('INVALID_DURATION','Video không có thời lượng hợp lệ.');
  const frames:VisualFrame[]=[];
  for(const [i,fraction] of [.1,.5,.9].entries()){
   if(signal?.aborted)throw new FrameCaptureError('ABORTED','Đã hủy kiểm tra.');
   const time=Math.min(Math.max(.01,video.duration*fraction),Math.max(.01,video.duration-.01));
   let cleanupSeek=()=>{};
   await loadWithTimeout<void>((resolve,reject)=>{
    cleanupSeek=()=>{video.onseeked=null;video.onerror=null;signal?.removeEventListener('abort',abort);};
    const abort=()=>{cleanupSeek();reject(new FrameCaptureError('ABORTED','Đã hủy kiểm tra.'));};
    signal?.addEventListener('abort',abort,{once:true});
    video.onseeked=()=>{cleanupSeek();resolve();};
    video.onerror=()=>{cleanupSeek();reject(new FrameCaptureError('SEEK_FAILED','Không thể tìm đến frame video.'));};
    try{video.currentTime=time;}catch(error){cleanupSeek();reject(error);}
   },()=>{cleanupSeek();});
   frames.push(frame(video,'Frame '+(i+1)+' @ '+time.toFixed(2)+'s'));
  }
  return frames;
 } finally {video.pause();video.removeAttribute('src');video.load();}
}