import {describe,it,expect} from 'vitest';
import {measureMasterLoudness,normalizeMasterLoudness} from '../../src/runtime/post/MasterLoudness';
import {compressRepairPrompt} from '../../src/agent/evaluation/PromptCompressor';
import type {VisionFinding} from '../../src/agent/visionQcReview';
function audio(amp:number,frequency=1000,seconds=1){
 const a=Float32Array.from({length:48000*seconds},(_,i)=>amp*Math.sin(2*Math.PI*frequency*i/48000+Math.PI/4));
 const b=new Float32Array(a);
 return {numberOfChannels:2,sampleRate:48000,length:a.length,getChannelData:(i:number)=>i?b:a} as AudioBuffer;
}
describe('BS.1770 stereo master and guarded shot compression',()=>{
 it('measures calibrated steady 1kHz stereo and silence',async()=>{
  const m=await measureMasterLoudness(audio(.1));
  expect(m.integratedLufs).toBeCloseTo(-20,0);
  expect(m.truePeakDbtp).toBeCloseTo(-20,0);
  expect((await measureMasterLoudness(audio(0))).integratedLufs).toBeNull();
 });
 it('measures intersample peak above the sample peak',async()=>{
  const m=await measureMasterLoudness(audio(.8,12000));
  expect(m.truePeakDbtp!).toBeGreaterThan(20*Math.log10(m.samplePeak)+1);
 });
 it('normalizes quiet stereo to target and bounds true peak',async()=>{
  const r=await normalizeMasterLoudness(audio(.04));
  expect(r.targetMet).toBe(true);expect(r.after.integratedLufs).toBeCloseTo(-14,0);
  expect(r.after.truePeakDbtp!).toBeLessThanOrEqual(-1);
 });
 it('does not report silent audio as normalized',async()=>{
  await expect(normalizeMasterLoudness(audio(0))).rejects.toThrow('MASTER_LOUDNESS_SILENT_OR_TOO_SHORT');
 });
 it('does not silently truncate unrelated long repairs',()=>{
  expect(compressRepairPrompt('unknown','x'.repeat(2000),[])).toBeUndefined();
 });
 it('compresses known complete lock profile with all three repair topics',()=>{
  const original="SCENE 3 — SPICY PANIC. BIMO is an Indonesian man aged 27 mustard-yellow T-shirt navy shorts black sandals camera-left. NAYA is an Indonesian woman aged 26 coral-pink T-shirt cream trousers cream sandals small gold hoop earrings thin necklace camera-right. small white bowl of thick glossy red sambal large drumstick picked up only by his LEFT hand. 1.7–3.3s drink. Naya prepares chicken without dipping yet. stylized 3D animation; no spoken words.";
  const findings:VisionFinding[]=[{category:'action',severity:'high',observation:'chicken glass sambal',suggestion:'correct chicken glass sambal'}];
  const r=compressRepairPrompt(original,original+' '+ 'repair '.repeat(600),findings);
  expect(r?.method).toBe('spicy-panic-profile');expect(r!.prompt.length).toBeLessThanOrEqual(1150);
  expect(r!.prompt).toContain('Only Bimo LEFT');expect(r!.prompt).toContain('Naya RIGHT');expect(r!.prompt).toContain('1 white bowl');expect(r!.requiresReview).toBe(true);
 });
});