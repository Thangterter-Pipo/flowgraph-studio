import { stitchYield } from '../stitch/StitchAsync';
export const MASTER_TARGET_LUFS=-14;
export const MASTER_MAX_DBTP=-1;
export type LoudnessReading={integratedLufs:number|null;truePeakDbtp:number|null;samplePeak:number;blocks:number};
const RATE=48000,STEP=4800,BLOCK=19200;
const db=(v:number)=>20*Math.log10(v);
const lin=(d:number)=>10**(d/20);
const lufs=(p:number)=>-0.691+10*Math.log10(p);
const check=(s?:AbortSignal)=>{if(s?.aborted)throw Error('MASTER_CANCELLED');};
// ITU-R BS.1770-5 Annex 1 (48 kHz) and Annex 2 example 4-phase interpolator.
const fir=[
[.001708984375,.010986328125,-.0196533203125,.033203125,-.0594482421875,.1373291015625,.97216796875,-.102294921875,.047607421875,-.026611328125,.014892578125,-.00830078125],
[-.0291748046875,.029296875,-.0517578125,.089111328125,-.16650390625,.465087890625,.77978515625,-.2003173828125,.1015625,-.0582275390625,.0330810546875,-.0189208984375],
[-.0189208984375,.0330810546875,-.0582275390625,.1015625,-.2003173828125,.77978515625,.465087890625,-.16650390625,.089111328125,-.0517578125,.029296875,-.0291748046875],
[-.00830078125,.014892578125,-.026611328125,.047607421875,-.102294921875,.97216796875,.1373291015625,-.0594482421875,.033203125,-.0196533203125,.010986328125,.001708984375]];
function biquad(b0:number,b1:number,b2:number,a1:number,a2:number){
 let z1=0,z2=0;
 return (x:number)=>{const y=b0*x+z1;z1=b1*x-a1*y+z2;z2=b2*x-a2*y;return y;};
}
export async function measureMasterLoudness(pcm:AudioBuffer,signal?:AbortSignal):Promise<LoudnessReading>{
 if(pcm.sampleRate!==RATE||pcm.numberOfChannels!==2||!Number.isSafeInteger(pcm.length)||pcm.length<1||pcm.length>RATE*181)throw Error('MASTER_LOUDNESS_FORMAT');
 const arrays=[pcm.getChannelData(0),pcm.getChannelData(1)];
 const steps=new Float64Array(Math.floor(pcm.length/STEP));
 let samplePeak=0,truePeak=0;
 for(const a of arrays){
  const shelf=biquad(1.53512485958697,-2.69169618940638,1.19839281085285,-1.69065929318241,.73248077421585);
  const high=biquad(1,-2,1,-1.99004745483398,.99007225036621);
  for(let i=0;i<a.length+11;i++){
   if((i&32767)===0){check(signal);if(i)await stitchYield(signal);}
   if(i<a.length){const x=a[i];if(!Number.isFinite(x))throw Error('MASTER_INVALID_SAMPLE');samplePeak=Math.max(samplePeak,Math.abs(x));const y=high(shelf(x));const k=Math.floor(i/STEP);if(k<steps.length)steps[k]+=y*y;}
   for(const phase of fir){let v=0;for(let k=0;k<12;k++){const j=i-k;if(j>=0&&j<a.length)v+=a[j]*phase[k];}truePeak=Math.max(truePeak,Math.abs(v));}
  }
 }
 const blocks:number[]=[];
 for(let i=0;i+3<steps.length;i++)blocks.push((steps[i]+steps[i+1]+steps[i+2]+steps[i+3])/BLOCK);
 const absolute=blocks.filter(p=>p>0&&lufs(p)>-70);
 const mean=(a:number[])=>a.reduce((x,y)=>x+y,0)/a.length;
 const rel=absolute.length?lufs(mean(absolute))-10:-Infinity;
 const gated=absolute.filter(p=>lufs(p)>rel);
 return {integratedLufs:gated.length?lufs(mean(gated)):null,truePeakDbtp:truePeak>0?db(truePeak):null,samplePeak,blocks:blocks.length};
}
export async function normalizeMasterLoudness(pcm:AudioBuffer,signal?:AbortSignal,pcmCeiling=-1.7){
 const before=await measureMasterLoudness(pcm,signal);
 if(before.integratedLufs===null||before.truePeakDbtp===null)throw Error('MASTER_LOUDNESS_SILENT_OR_TOO_SHORT');
 const l=pcm.getChannelData(0),r=pcm.getChannelData(1);
 // Preserve original samples while tuning. Smooth soft-knee only when linear gain would violate headroom.
 const cap=lin(pcmCeiling),knee=cap*.72;
 const copy=[new Float32Array(l),new Float32Array(r)];
 let gainDb=Math.min(24,Math.max(-60,MASTER_TARGET_LUFS-before.integratedLufs));
 let reading=before;
 let finalPad=0;
 for(let attempt=0;attempt<7;attempt++){
  const scale=lin(gainDb),soft=before.truePeakDbtp+gainDb>pcmCeiling;
  for(let i=0;i<l.length;i++){
   if((i&65535)===0){check(signal);if(i)await stitchYield(signal);}
   for(let c=0;c<2;c++){
    let x=copy[c][i]*scale;const abs=Math.abs(x);
    if(soft&&abs>knee)x=Math.sign(x)*(knee+(cap-knee)*Math.tanh((abs-knee)/(cap-knee)));
    (c===0?l:r)[i]=x;
   }
  }
  reading=await measureMasterLoudness(pcm,signal);
  finalPad=Math.min(0,pcmCeiling-(reading.truePeakDbtp??pcmCeiling));
  const effective=(reading.integratedLufs??-100)+finalPad;
  if(Math.abs(effective-MASTER_TARGET_LUFS)<=.25||attempt===6)break;
  gainDb=Math.min(24,Math.max(-60,gainDb+Math.max(-6,Math.min(6,MASTER_TARGET_LUFS-effective))));
 }
 if(finalPad<0){const scale=lin(finalPad);for(let i=0;i<l.length;i++){if((i&65535)===0){check(signal);if(i)await stitchYield(signal);}l[i]*=scale;r[i]*=scale;}reading=await measureMasterLoudness(pcm,signal);}
 return {before,after:reading,targetLufs:MASTER_TARGET_LUFS,maxTruePeakDbtp:MASTER_MAX_DBTP,appliedGainDb:gainDb+finalPad,targetMet:reading.integratedLufs!==null&&Math.abs(reading.integratedLufs-MASTER_TARGET_LUFS)<=.5&&reading.truePeakDbtp!==null&&reading.truePeakDbtp<=MASTER_MAX_DBTP};
}
