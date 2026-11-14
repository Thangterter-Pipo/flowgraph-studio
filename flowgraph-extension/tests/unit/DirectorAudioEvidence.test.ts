import {describe,expect,it} from 'vitest';
import {inspectWavTone,inspectDecodedTone} from '../../src/agent/audioEvidence';

export function makeWav(sampleRate=16000,seconds=1.2,kind:'tone'|'silence'|'mixed'='tone'):ArrayBuffer {
 const count=Math.round(sampleRate*seconds),buf=new ArrayBuffer(44+count*2),view=new DataView(buf);
 const tag=(index:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(index+i,value.charCodeAt(i))};
 tag(0,'RIFF');view.setUint32(4,buf.byteLength-8,true);tag(8,'WAVE');
 tag(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);
 view.setUint16(22,1,true);view.setUint32(24,sampleRate,true);
 view.setUint32(28,sampleRate*2,true);view.setUint16(32,2,true);
 view.setUint16(34,16,true);tag(36,'data');view.setUint32(40,count*2,true);
 for(let i=0;i<count;i++){
  const signal=kind==='silence'?0:kind==='tone'
   ?Math.sin(2*Math.PI*440*i/sampleRate)
   :0.5*Math.sin(2*Math.PI*440*i/sampleRate)+0.5*Math.sin(2*Math.PI*880*i/sampleRate);
  view.setInt16(44+i*2,Math.round(signal*9000),true);
 }
 return buf;
}
describe('Local audio signal evidence for AI Director',()=>{
 it('measures a real 440 Hz single-frequency PCM sine and discloses non-listening source',()=>{
  const evidence=inspectWavTone(makeWav());
  expect(evidence).toContain('440 Hz');
  expect(evidence).toContain('trình duyệt, không phải mô hình nghe audio');
  expect(evidence).toContain('KHÔNG có bằng chứng về lời nói');
 });
 it('does not classify silence or complex mixed-frequency signal as single tone',()=>{
  expect(inspectWavTone(makeWav(16000,1.2,'silence'))).toBeUndefined();
  expect(inspectWavTone(makeWav(16000,1.2,'mixed'))).toBeUndefined();
 });
 it('classifies decoded 440 Hz MP3 samples without claiming actual speech recognition',()=>{
  const sr=44100,duration=1.2,samples=Float32Array.from(
   {length:Math.round(sr*duration)},(_,i)=>Math.sin(2*Math.PI*440*i/sr)*0.4);
  const measured=inspectDecodedTone(samples,sr,duration,'MP3');
  expect(measured).toContain('440 Hz');
  expect(measured).toContain('MP3 1.20 giây');
  expect(measured).toContain('không phải mô hình nghe audio');
 });
 it('rejects garbage RIFF, bad format and unreasonably short files',()=>{
  const invalid=makeWav();new DataView(invalid).setUint16(20,3,true);
  expect(inspectWavTone(invalid)).toBeUndefined();
  expect(inspectWavTone(new Uint8Array(10).buffer)).toBeUndefined();
  expect(inspectWavTone(makeWav(16000,0.12))).toBeUndefined();
 });
 it('reads 48 kHz input and returns the same true pitch without resampling',()=>{
  expect(inspectWavTone(makeWav(48000))).toContain('440 Hz');
 });
});