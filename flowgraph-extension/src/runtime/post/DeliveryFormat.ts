export type DeliveryFormat = 'mp4' | 'webm';
export async function chooseDeliveryFormat(requested:DeliveryFormat,probe:()=>Promise<boolean>):Promise<DeliveryFormat>{
 if(requested==='webm')return 'webm';
 if(requested!=='mp4')throw Error('MASTER_INVALID_FORMAT');
 return await probe().catch(()=>false)?'mp4':'webm';
}
export function assertFrameClock(frames:{timestamp:number;duration:number}[],duration:number,fps:number){
 const raw=duration*fps,near=Math.round(raw),expected=Math.abs(raw-near)<=1e-9?near:Math.ceil(raw);
 if(![24,25,30,60].includes(fps)||!Number.isFinite(duration)||duration<=0||frames.length!==expected)throw Error('DELIVERY_FRAME_COUNT');
 const sorted=[...frames].sort((a,b)=>a.timestamp-b.timestamp),step=1/fps;
 const tsTol=Math.max(.05,1.25*step),durTol=Math.max(.025,.75*step);
 for(let i=0;i<sorted.length;i++){
  const f=sorted[i],isLast=i===sorted.length-1;
  if(!Number.isFinite(f.timestamp)||!Number.isFinite(f.duration)||f.duration<=0||Math.abs(f.timestamp-i*step)>tsTol)throw Error('DELIVERY_FRAME_CLOCK');
  if(isLast){if(f.duration>1.75*step+.025)throw Error('DELIVERY_FRAME_CLOCK');}
  else if(Math.abs(f.duration-step)>durTol)throw Error('DELIVERY_FRAME_CLOCK');
 }
 const last=sorted[sorted.length-1],videoEnd=last.timestamp+last.duration;
 if(videoEnd<duration-Math.max(.05,step)||videoEnd>duration+1.75*step+.05)throw Error('DELIVERY_FRAME_CLOCK');
}
