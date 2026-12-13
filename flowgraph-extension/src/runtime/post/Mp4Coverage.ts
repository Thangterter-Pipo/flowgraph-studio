
import {stitchWait} from '../stitch/StitchAsync';
import {assertFrameClock} from './DeliveryFormat';
export async function assertMp4Coverage(blob:Blob,duration:number,fps:number,width:number,height:number,signal?:AbortSignal){
 if(blob.type!=='video/mp4'||!blob.size||blob.size>256*1024*1024)throw Error('DELIVERY_MP4_SIZE');
 const {Input,BlobSource,MP4,EncodedPacketSink}=await import('mediabunny');
 if(signal?.aborted)throw Error('MASTER_CANCELLED');
 const input=new Input({formats:[MP4],source:new BlobSource(blob)});
 const wait=<T>(p:Promise<T>)=>stitchWait(p,signal);
 try{
  const v=await wait(input.getPrimaryVideoTrack()),a=await wait(input.getPrimaryAudioTrack());
  if(!v||!a||await wait(v.getCodec())!=='avc'||await wait(a.getCodec())!=='aac'||
  await wait(v.getDisplayWidth())!==width||await wait(v.getDisplayHeight())!==height||
  await wait(a.getSampleRate())!==48000||await wait(a.getNumberOfChannels())!==2)throw Error('DELIVERY_MP4_TRACKS');
  const frames:{timestamp:number;duration:number}[]=[];
  const it=new EncodedPacketSink(v).packets(undefined,undefined,{metadataOnly:true});
  try{for(;;){const n=await wait(it.next());if(n.done)break;frames.push(n.value);if(frames.length>21601)throw Error('DELIVERY_FRAME_COUNT');}}finally{void it.return(undefined).catch(()=>undefined);}
  assertFrameClock(frames,duration,fps);
  const audio=new EncodedPacketSink(a).packets(undefined,undefined,{metadataOnly:true});
  let end=0,count=0;
  try{for(;;){const n=await wait(audio.next());if(n.done)break;const p=n.value;++count;const drift=count===1?Math.abs(p.timestamp):Math.abs(p.timestamp-end);if(count>100000||!Number.isFinite(p.timestamp)||!Number.isFinite(p.duration)||p.duration<=0||drift>.08)throw Error('DELIVERY_AUDIO_CLOCK');end=p.timestamp+p.duration;}}finally{void audio.return(undefined).catch(()=>undefined);}
  if(!count||Math.abs(end-duration)>.15)throw Error('DELIVERY_AUDIO_COVERAGE');
 }finally{input.dispose();}
}
