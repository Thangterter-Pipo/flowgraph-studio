import { stitchYield } from '../stitch/StitchAsync';
import { normalizeMasterLoudness } from './MasterLoudness';
export type AudioRole='voice'|'music'|'ambience'|'foley';
export type MixStem={role:AudioRole;buffer:AudioBuffer;gainDb:number;loop:boolean;offsetSeconds:number};
export type MasterMixOptions={nativeGainDb:number;duckMusicDb:number;stems:MixStem[];normalizeLoudness?:boolean;pcmCeiling?:number};
export type MixMetrics={peakBefore:number;peakAfter:number;attenuationDb:number;sampleRate:number;samples:number;stems:number;loudness?:Awaited<ReturnType<typeof normalizeMasterLoudness>>};
const gain=(db:number)=>Math.pow(10,db/20);
const validDb=(v:number)=>Number.isFinite(v)&&v>=-60&&v<=12;
const check=(signal?:AbortSignal)=>{if(signal?.aborted)throw Error('MASTER_CANCELLED');};
export async function mixMasterAudio(pcm:AudioBuffer,options:MasterMixOptions,signal?:AbortSignal):Promise<MixMetrics>{
 const rate=pcm.sampleRate,len=pcm.length;
 if(pcm.numberOfChannels!==2||rate!==48000||!len||!validDb(options.nativeGainDb)||!Number.isFinite(options.duckMusicDb)||options.duckMusicDb< -30||options.duckMusicDb>0||options.stems.length>4)throw Error('MASTER_INVALID_MIX');
 const roles=new Set<AudioRole>();
 const stems=options.stems.map(s=>{
   if(!['voice','music','ambience','foley'].includes(s.role)||roles.has(s.role)||!validDb(s.gainDb)||!Number.isFinite(s.offsetSeconds)||s.offsetSeconds<0||s.offsetSeconds>=len/rate||s.buffer.numberOfChannels<1||s.buffer.numberOfChannels>2||!s.buffer.length||s.buffer.duration>180||!Number.isFinite(s.buffer.sampleRate))throw Error('MASTER_INVALID_STEM');
   roles.add(s.role);
   return {...s,channels:Array.from({length:s.buffer.numberOfChannels},(_,i)=>s.buffer.getChannelData(i)),linear:gain(s.gainDb)};
 });
 const bytes=stems.reduce((n,s)=>n+s.buffer.length*s.buffer.numberOfChannels*4,0)+len*8;
 if(bytes>128*1024*1024)throw Error('MASTER_PCM_LIMIT');
 const l=pcm.getChannelData(0),r=pcm.getChannelData(1),native=gain(options.nativeGainDb),minDuck=gain(options.duckMusicDb);
 let peakBefore=0,duck=1,activity=0;
 const sample=(s:typeof stems[number],i:number,c:number)=>{
   let p=(i/rate-s.offsetSeconds)*s.buffer.sampleRate;
   if(p<0)return 0;
   if(s.loop)p%=s.buffer.length;
   else if(p>=s.buffer.length)return 0;
   const a=Math.floor(p),f=p-a,arr=s.channels[c]??s.channels[0],b=s.loop?(a+1)%arr.length:Math.min(a+1,arr.length-1);
   const x=arr[a]+(arr[b]-arr[a])*f;
   if(!Number.isFinite(x))throw Error('MASTER_INVALID_SAMPLE');
   const relative=i/rate-s.offsetSeconds;
   // Short anti-click fades at entry, timeline end and loop boundaries.
   const edge=Math.min(1,relative/.025,(len-i)/(rate*.05),p/(s.buffer.sampleRate*.015),(s.buffer.length-p)/(s.buffer.sampleRate*.015));
   return x*s.linear*Math.max(0,edge);
 };
 for(let i=0;i<len;i++){
   if((i&16383)===0){check(signal);if(i)await stitchYield(signal);}
   let left=l[i]*native,right=r[i]*native;
   if(!Number.isFinite(left)||!Number.isFinite(right))throw Error('MASTER_INVALID_NATIVE_SAMPLE');
   let voiceL=0,voiceR=0;
   for(const s of stems)if(s.role==='voice'){voiceL=sample(s,i,0);voiceR=sample(s,i,1);}
   // Activity detector is based on native/voice amplitude, NOT speech recognition or source separation.
   const energy=Math.max(Math.abs(left),Math.abs(right),Math.abs(voiceL),Math.abs(voiceR));
   activity+= (energy-activity)*(energy>activity?0.002:0.00008);
   const target=activity>.025?minDuck:1;
   duck+=(target-duck)*(target<duck?0.001:0.00008);
   left+=voiceL;right+=voiceR;
   for(const s of stems)if(s.role!=='voice'){const g=s.role==='music'?duck:1;left+=sample(s,i,0)*g;right+=sample(s,i,1)*g;}
   l[i]=left;r[i]=right;peakBefore=Math.max(peakBefore,Math.abs(l[i]),Math.abs(r[i]));
 }
 // Conservative sample-peak limiter: globally attenuate only, never boost quiet speech or call this LUFS normalization.
 if(options.normalizeLoudness){
 const loudness=await normalizeMasterLoudness(pcm,signal,options.pcmCeiling??-1.7);
 return {peakBefore,peakAfter:loudness.after.samplePeak,attenuationDb:loudness.appliedGainDb,sampleRate:rate,samples:len,stems:stems.length,loudness};
 }
 const cap=gain(-1),scale=peakBefore>cap?cap/peakBefore:1;
 let peakAfter=0;
 for(let i=0;i<len;i++){if((i&16383)===0){check(signal);if(i)await stitchYield(signal);}l[i]*=scale;r[i]*=scale;peakAfter=Math.max(peakAfter,Math.abs(l[i]),Math.abs(r[i]));}
 return {peakBefore,peakAfter,attenuationDb:20*Math.log10(scale),sampleRate:rate,samples:len,stems:stems.length};
}
