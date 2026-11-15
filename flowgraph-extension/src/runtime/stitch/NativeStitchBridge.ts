import { RuntimeError } from '../RuntimeError';
import type { StitchArtifact } from './StitchArtifactStore';
export interface ClipManifest { mediaId: string; source: string }
export interface ConcatConfig { fps?: unknown; transition?: unknown; clipDurationsSeconds?: unknown; expectedDurationSeconds?: unknown; outputFormat?: unknown }
export interface StitchResult extends StitchArtifact { sha256: string; fps: number; codec: string; file_size_bytes: number; file_path: string; resolution: string; executionMode: 'AUTO_FALLBACK_FFMPEG' }
const HOST = 'com.flowgraph.stitch';
const CAP = 128 * 1024 * 1024;
const CHUNK = 192 * 1024;
const fail = (message: string) => new RuntimeError('MEDIA_FAILED', message, {reason:'NATIVE_STITCH_FAILED'});
export function nativeCompatible(config: ConcatConfig): boolean {
  return (config.transition ?? 'cut') === 'cut' && (config.outputFormat === undefined || config.outputFormat === '' || config.outputFormat === 'mp4')
    && [24,25,30,60].includes(Number(config.fps ?? 30));
}
async function hash(blob: Blob): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
}
export class NativeStitchBridge {
  async executeConcat(clips: ClipManifest[], config: ConcatConfig, signal?: AbortSignal): Promise<StitchResult> {
    if (!nativeCompatible(config) || clips.length<2 || clips.length>32 || clips.some(c=>!c.mediaId||!c.source.startsWith('data:video/mp4;base64,')))
      throw new RuntimeError('INVALID_INPUT','Native Stitch requires exact MP4 sources and a cut-only MP4 timeline.');
    if(signal?.aborted) throw new RuntimeError('CANCELLED','Stitch cancelled.');
    if(typeof chrome==='undefined'||!chrome.runtime?.connectNative) throw fail('Native Stitch host is unavailable.');
    const encoded = clips.map(c=>c.source.slice('data:video/mp4;base64,'.length));
    if(encoded.reduce((s,c)=>s+c.length,0)>Math.ceil(CAP*4/3)) throw fail('Native Stitch input exceeds byte limit.');
    return new Promise<StitchResult>((resolve,reject)=>{
      const port=chrome.runtime.connectNative(HOST);
      let done=false, index=0, offset=0, received=0, meta:Record<string,unknown>|undefined;
      const parts:Uint8Array<ArrayBuffer>[]=[];
      const timer=setTimeout(()=>finish(new RuntimeError('TIMEOUT','Native Stitch timed out.')),240000);
      const finish=(err?:unknown,value?:StitchResult)=>{
        if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);
        try{port.disconnect()}catch{/* disconnected */}parts.length=0;
        if(err)reject(err);else resolve(value!);
      };
      const abort=()=>finish(new RuntimeError('CANCELLED','Native Stitch cancelled.'));
      const sendNext=()=>{
        if(index>=encoded.length){port.postMessage({op:'render'});return;}
        const str=encoded[index];const data=str.slice(offset,offset+CHUNK);
        port.postMessage({op:'chunk',index,data});
        offset+=data.length;
        if(offset===str.length){index++;offset=0;}
      };
      port.onDisconnect.addListener(()=>finish(fail('Native Stitch host disconnected or is not installed.')));
      port.onMessage.addListener((message:Record<string,unknown>)=>{
        if(done)return;
        try{
          if(message.op==='ack'){sendNext();return;}
          if(message.op==='error'){finish(fail('Native Stitch rejected input or failed validation.'));return;}
          if(message.op==='metadata'){if(meta)throw fail('Duplicate output metadata.');meta=message;return;}
          if(message.op==='data'){
            if(!meta||typeof message.data!=='string'||message.data.length>CHUNK*2)throw fail('Invalid native chunk.');
            const bytes=Uint8Array.from(atob(message.data),c=>c.charCodeAt(0));received+=bytes.length;
            if(received>CAP)throw fail('Native output exceeds limit.');parts.push(bytes);return;
          }
          if(message.op==='done'){
            const m=meta;if(!m)throw fail('Missing native metadata.');
            const blob=new Blob(parts,{type:'video/mp4'});
            void (async()=>{
              const duration=Number(m.duration),width=Number(m.width),height=Number(m.height),fps=Number(m.fps);
              const checksum=await hash(blob);
              if(!blob.size||blob.size!==m.file_size_bytes||checksum!==m.sha256||!Number.isFinite(duration)||duration<=0||duration>181
                ||!Number.isSafeInteger(width)||width<=0||width>4096||!Number.isSafeInteger(height)||height<=0||height>4096||fps!==Number(config.fps??30)||m.codec!=='h264'||typeof m.file_path!=='string')
                throw fail('Native artifact integrity or metadata mismatch.');
              finish(undefined,{blob,duration,width,height,sha256:checksum,fps,codec:'h264',file_path:m.file_path,file_size_bytes:blob.size,resolution:width+'x'+height,executionMode:'AUTO_FALLBACK_FFMPEG'});
            })().catch(finish);return;
          }
          throw fail('Unexpected native protocol message.');
        }catch(error){finish(error)}
      });
      signal?.addEventListener('abort',abort,{once:true});
      if(signal?.aborted){abort();return;}
      try{port.postMessage({op:'start',count:clips.length,fps:Number(config.fps??30),clipDurationsSeconds:config.clipDurationsSeconds??null,expectedDurationSeconds:config.expectedDurationSeconds??null});}catch(error){finish(error)}
    });
  }
}
