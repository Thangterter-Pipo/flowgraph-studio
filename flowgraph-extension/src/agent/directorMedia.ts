import type { AgentContentPart } from './types';
import { captureVisualFrames } from './qcFrameCapture';
import { inspectWavTone, inspectDecodedTone } from './audioEvidence';

export type DirectorMediaKind = 'image' | 'video' | 'audio';
export interface DirectorMediaInput {
  file: File;
  kind: DirectorMediaKind;
}

export const DIRECTOR_MEDIA_LIMITS = {
  maxFiles: 16,
  maxImages: 16,
  maxVideos: 1,
  maxAudios: 1,
  maxFrames: 20,
  maxImageBytes: 15 * 1024 * 1024,
  maxVideoBytes: 100 * 1024 * 1024,
  maxAudioBytes: 20 * 1024 * 1024,
  maxAudioPayloadBytes: 8 * 1024 * 1024,
  maxAudioDurationSeconds: 90,
} as const;

export function classifyDirectorMedia(file: Pick<File, 'type' | 'name' | 'size'>):
  {kind: DirectorMediaKind; error?: string} | undefined {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const kind: DirectorMediaKind | undefined =
    file.type.startsWith('image/') ? 'image'
      : file.type.startsWith('audio/') ? 'audio'
        : file.type.startsWith('video/') ? 'video'
          : ['jpg','jpeg','png','webp','gif','bmp'].includes(ext) ? 'image'
            : ['mp4','mov','m4v'].includes(ext) ? 'video'
              : ['wav','mp3','m4a','ogg','flac'].includes(ext) ? 'audio'
                : ext==='webm' ? 'video' : undefined;
  if (!kind) return undefined;
  const maximum = kind === 'image' ? DIRECTOR_MEDIA_LIMITS.maxImageBytes
    : kind === 'video' ? DIRECTOR_MEDIA_LIMITS.maxVideoBytes
      : DIRECTOR_MEDIA_LIMITS.maxAudioBytes;
  return {kind, ...(file.size === 0 ? {error:'Media rỗng, không thể gửi tới AI.'}
    : file.size > maximum ? {error:'Media quá lớn (giới hạn '+Math.round(maximum/1024/1024)+' MB).'} : {})};
}
function safeName(name:string):string {
  return Array.from(name.slice(0,100),char=>char.charCodeAt(0)<32?' ':char).join('');
}
function base64(bytes: Uint8Array):string {
  let output = '';
  for(let i=0;i<bytes.length;i+=32768) {
    output += String.fromCharCode(...bytes.subarray(i,i+32768));
  }
  return btoa(output);
}
async function audioForChat(file:File):Promise<{data:string;format:'mp3'|'wav';signalEvidence?:string}> {
  const extension=file.name.split('.').pop()?.toLowerCase();
  const directMp3=extension==='mp3' || /^(audio\/(?:mpeg|mp3))$/i.test(file.type);
  const directWav=extension==='wav' || /^audio\/(?:wav|wave|x-wav|vnd\.wave)$/i.test(file.type);
  const bytes=await file.arrayBuffer();
  if (directMp3 || directWav) {
    if(bytes.byteLength>DIRECTOR_MEDIA_LIMITS.maxAudioPayloadBytes)
      throw new Error('Audio MP3/WAV vượt 8 MB. Hãy cắt ngắn file trước khi gửi.');
    let signalEvidence=directWav?inspectWavTone(bytes):undefined;
    // Short MP3s can be decoded for a conservative local tone estimate;
    // decoding is bounded, best effort, and never substitutes for speech-to-text.
    if(directMp3&&bytes.byteLength<=2*1024*1024
      &&typeof AudioContext!=='undefined'){
      const context=new AudioContext();
      try {
        const decoded=await context.decodeAudioData(bytes.slice(0));
        if(decoded.duration<=DIRECTOR_MEDIA_LIMITS.maxAudioDurationSeconds)
          signalEvidence=inspectDecodedTone(decoded.getChannelData(0),
            decoded.sampleRate,decoded.duration,'MP3');
      } catch { /* Audio still transports as original MP3 if local decoder fails. */ }
      finally { await context.close(); }
    }
    return {data:base64(new Uint8Array(bytes)),format:directMp3?'mp3':'wav',
      ...(signalEvidence?{signalEvidence}:{})};
  }
  // Browser decodes mobile formats (m4a/ogg/webm/flac) and resamples to mono
  // 16kHz PCM WAV. Never pretend to have transcribed the audio locally.
  if(typeof AudioContext==='undefined' || typeof OfflineAudioContext==='undefined')
    throw new Error('Trình duyệt không có bộ giải mã audio cho định dạng này. Hãy dùng MP3 hoặc WAV.');
  const context=new AudioContext();
  let decoded:AudioBuffer;
  try {
    decoded=await context.decodeAudioData(bytes);
  } catch {
    throw new Error('Không giải mã được âm thanh. Hãy dùng MP3/WAV hoặc file audio được hỗ trợ.');
  } finally { await context.close(); }
  if(!Number.isFinite(decoded.duration)||decoded.duration<=0
    ||decoded.duration>DIRECTOR_MEDIA_LIMITS.maxAudioDurationSeconds)
    throw new Error('Audio cần dài tối đa 90 giây để gửi AI. Hãy cắt thành đoạn ngắn.');
  const sampleRate=16000;
  const sampleCount=Math.ceil(decoded.duration*sampleRate);
  const offline=new OfflineAudioContext(1,sampleCount,sampleRate);
  const source=offline.createBufferSource();
  source.buffer=decoded;source.connect(offline.destination);source.start();
  const rendered=await offline.startRendering();
  const pcm=rendered.getChannelData(0);
  const encoded=new ArrayBuffer(44+pcm.length*2);
  const view=new DataView(encoded);
  const chars=(offset:number,text:string)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i));};
  chars(0,'RIFF');view.setUint32(4,encoded.byteLength-8,true);
  chars(8,'WAVE');chars(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);
  chars(36,'data');view.setUint32(40,pcm.length*2,true);
  for(let i=0;i<pcm.length;i++){
    const v=Math.max(-1,Math.min(1,pcm[i]));
    view.setInt16(44+i*2,v<0?v*32768:v*32767,true);
  }
  if(encoded.byteLength>DIRECTOR_MEDIA_LIMITS.maxAudioPayloadBytes)
    throw new Error('Audio chuyển đổi quá lớn. Hãy cắt thành đoạn ngắn.');
  return {data:base64(new Uint8Array(encoded)),format:'wav'};
}

/**
 * Explicit user uploads only. In-memory media is attached to the FIRST user
 * message of this one Director run, not stored in chat history or Film Bible.
 * Video is sampled at 10/50/90%: it does not convey full temporal motion or sound.
 */
export async function prepareDirectorMedia(inputs:DirectorMediaInput[],
  signal?:AbortSignal):Promise<AgentContentPart[]> {
  if(inputs.length>DIRECTOR_MEDIA_LIMITS.maxFiles)
    throw new Error(`Chỉ gửi tối đa ${DIRECTOR_MEDIA_LIMITS.maxFiles} tệp media mỗi lần.`);
  if(inputs.filter(x=>x.kind==='video').length>DIRECTOR_MEDIA_LIMITS.maxVideos
    ||inputs.filter(x=>x.kind==='audio').length>DIRECTOR_MEDIA_LIMITS.maxAudios
    ||inputs.filter(x=>x.kind==='image').length>DIRECTOR_MEDIA_LIMITS.maxImages)
    throw new Error(`Mỗi lượt tối đa ${DIRECTOR_MEDIA_LIMITS.maxVideos} video, ${DIRECTOR_MEDIA_LIMITS.maxAudios} audio và ${DIRECTOR_MEDIA_LIMITS.maxImages} ảnh (không quá ${DIRECTOR_MEDIA_LIMITS.maxFiles} tệp).`);
  const parts:AgentContentPart[]=[];
  let frames=0;
  for(const {file,kind} of inputs) {
    if(signal?.aborted)throw new Error('Đã hủy gửi media.');
    const classified=classifyDirectorMedia(file);
    if(!classified||classified.kind!==kind||classified.error)
      throw new Error(safeName(file.name)+': '+(classified?.error||'Định dạng media không hợp lệ.'));
    if(kind==='audio'){
      const audio=await audioForChat(file);
      parts.push({type:'text',text:'Âm thanh người dùng đính kèm: '+safeName(file.name)
        +'. Chỉ mô tả nội dung nghe được nếu model hỗ trợ input_audio; không tự bịa bản chép lời.'
        +(audio.signalEvidence?'\n'+audio.signalEvidence
          +' Nếu không nghe được input_audio, vẫn có thể trả lời từ phép đo PCM; phải ghi nguồn là phân tích sóng cục bộ, không nói đã nghe.':'')});
      parts.push({type:'input_audio',input_audio:{data:audio.data,format:audio.format}});
      continue;
    }
    const url=URL.createObjectURL(file);
    try {
      const extracted=await captureVisualFrames(url,kind,signal);
      if(frames+extracted.length>DIRECTOR_MEDIA_LIMITS.maxFrames)
        throw new Error(`Tổng ảnh và frame video vượt ${DIRECTOR_MEDIA_LIMITS.maxFrames} khung. Hãy gửi ít media hơn.`);
      parts.push({type:'text',text:kind==='video'
        ? 'Video người dùng: '+safeName(file.name)+'. Chỉ 3 frame tại khoảng 10%, 50%, 90% thời lượng; KHÔNG có âm thanh hay đủ khung hình để xác nhận toàn bộ chuyển động.'
        : 'Ảnh người dùng: '+safeName(file.name)});
      for(const sample of extracted){
        parts.push({type:'text',text:sample.label});
        parts.push({type:'image_url',image_url:{url:sample.dataUrl,detail:'low'}});
      }
      frames+=extracted.length;
    } finally {URL.revokeObjectURL(url);}
  }
  return parts;
}
