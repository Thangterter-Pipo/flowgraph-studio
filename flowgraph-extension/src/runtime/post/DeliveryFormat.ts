export type DeliveryFormat = 'mp4' | 'webm';
export async function chooseDeliveryFormat(requested:DeliveryFormat,probe:()=>Promise<boolean>):Promise<DeliveryFormat>{
 if(requested==='webm')return 'webm';
 if(requested!=='mp4')throw Error('MASTER_INVALID_FORMAT');
 return await probe().catch(()=>false)?'mp4':'webm';
}
export function assertFrameClock(frames:{timestamp:number;duration:number}[],duration:number,fps:number){
 const expected=Math.ceil(duration*fps-1e-8);
 if(![24,25,30,60].includes(fps)||!Number.isFinite(duration)||duration<=0||frames.length!==expected)throw Error('DELIVERY_FRAME_COUNT');
 const sorted=[...frames].sort((a,b)=>a.timestamp-b.timestamp);
 for(let i=0;i<sorted.length;i++){
  const f=sorted[i],span=Math.min(1/fps,duration-i/fps);
  if(!Number.isFinite(f.timestamp)||!Number.isFinite(f.duration)||Math.abs(f.timestamp-i/fps)>.0015||Math.abs(f.duration-span)>.0015)throw Error('DELIVERY_FRAME_CLOCK');
 }
}
