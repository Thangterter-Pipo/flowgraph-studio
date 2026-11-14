import {describe,it,expect,vi} from 'vitest';
import {mixMasterAudio,type MixStem} from '../../src/runtime/post/MasterAudioMixer';
function pcm(samples:number,amp:number,channels=2,rate=48000):AudioBuffer {
 const data=Array.from({length:channels},()=>new Float32Array(samples).fill(amp));
 return {numberOfChannels:channels,length:samples,sampleRate:rate,duration:samples/rate,getChannelData:(i:number)=>data[i]} as AudioBuffer;
}
function stem(role:MixStem['role'],amp:number,loop=false,offsetSeconds=0):MixStem{
 return {role,buffer:pcm(4800,amp,1),gainDb:0,loop,offsetSeconds};
}
describe('Local master audio mixing',()=>{
 it('keeps native audio and samples to exact frame-aligned duration',async()=>{
   const p=pcm(4800,.2),r=await mixMasterAudio(p,{nativeGainDb:0,duckMusicDb:-9,stems:[]});
   expect(r.samples).toBe(4800);expect(r.stems).toBe(0);expect(p.getChannelData(0)[2000]).toBeCloseTo(.2);expect(r.attenuationDb).toBe(0);
 });
 it('mixes mono voice into both channels and applies headroom',async()=>{
   const p=pcm(4800,.7);const r=await mixMasterAudio(p,{nativeGainDb:0,duckMusicDb:-9,stems:[stem('voice',.7)]});
   expect(r.peakBefore).toBeGreaterThan(1);expect(r.peakAfter).toBeLessThanOrEqual(Math.pow(10,-1/20)+1e-6);
   expect(p.getChannelData(0)[2400]).toBeCloseTo(p.getChannelData(1)[2400]);expect(r.attenuationDb).toBeLessThan(0);
 });
 it('ducks music when native audio is active without mutating imported stem',async()=>{
   const a=pcm(9600,.2),b=pcm(9600,.2),track=stem('music',.1,true);
   await mixMasterAudio(a,{nativeGainDb:0,duckMusicDb:0,stems:[track]});await mixMasterAudio(b,{nativeGainDb:0,duckMusicDb:-18,stems:[track]});
   expect(a.getChannelData(0)[3500]).toBeGreaterThan(b.getChannelData(0)[3500]+.04);
   expect(track.buffer.getChannelData(0)[3500]).toBeCloseTo(.1);
 });
 it('respects nonlooping offsets and does not extend the film',async()=>{
   const p=pcm(14400,.0);await mixMasterAudio(p,{nativeGainDb:0,duckMusicDb:0,stems:[stem('foley',.3,false,.1)]});
   expect(p.getChannelData(0)[2000]).toBe(0);expect(p.getChannelData(0)[7200]).toBeGreaterThan(.1);expect(p.getChannelData(0)[12000]).toBe(0);
 });
 it('rejects duplicate stem roles, invalid gains and cancelled processing',async()=>{
   const p=pcm(4800,.1);
   await expect(mixMasterAudio(p,{nativeGainDb:0,duckMusicDb:0,stems:[stem('voice',.1),stem('voice',.2)]})).rejects.toThrow('MASTER_INVALID_STEM');
   await expect(mixMasterAudio(p,{nativeGainDb:999,duckMusicDb:0,stems:[]})).rejects.toThrow('MASTER_INVALID_MIX');
   const c=new AbortController();c.abort();await expect(mixMasterAudio(p,{nativeGainDb:0,duckMusicDb:0,stems:[]},c.signal)).rejects.toThrow('MASTER_CANCELLED');
 });
});
