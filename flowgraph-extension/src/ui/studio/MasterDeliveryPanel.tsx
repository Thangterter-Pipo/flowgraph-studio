import React,{useEffect,useRef,useState} from 'react';
import type { FlowNode } from './model';
import { prepareMaster, downloadMaster, redownloadDelivery, type LocalStem, type MasterReceipt } from '../../runtime/post/MasterDelivery';
import type { AudioRole } from '../../runtime/post/MasterAudioMixer';
import type {DeliveryFormat} from '../../runtime/post/DeliveryFormat';
import type {DeliveryReceipt} from '../../runtime/post/DeliveryReceipt';
import { acquireStitchArtifactUrl,isStitchArtifact,listDeliveryReceipts } from '../../runtime/stitch/StitchArtifactStore';

const roles: {role:AudioRole;label:string;gainDb:number;loop:boolean}[]=[
 {role:'voice',label:'Giọng đọc / lời thoại bổ sung',gainDb:0,loop:false},
 {role:'music',label:'Nhạc nền',gainDb:-18,loop:true},
 {role:'ambience',label:'Âm thanh môi trường',gainDb:-20,loop:true},
 {role:'foley',label:'Hiệu ứng âm thanh',gainDb:-12,loop:false},
];
export function MasterDeliveryPanel({projectId,nodes,locked=false}:{projectId:string;nodes:FlowNode[];locked?:boolean}){
 const available=nodes.filter(n=>n.data.kind==='videoConcat'&&n.data.status==='success'&&n.data.result?.projectId===projectId&&isStitchArtifact(n.data.result.mediaId));
 const [sourceId,setSourceId]=useState('');
 const source=available.find(n=>n.id===sourceId)??available[0];
 const [files,setFiles]=useState<Partial<Record<AudioRole,File>>>({});
 const [gains,setGains]=useState<Record<AudioRole,number>>({voice:0,music:-18,ambience:-20,foley:-12});
 const [native,setNative]=useState(0),[duck,setDuck]=useState(-9);
 const [receipt,setReceipt]=useState<MasterReceipt>();
 const [format,setFormat]=useState<DeliveryFormat>('mp4');
 const [deliveries,setDeliveries]=useState<DeliveryReceipt[]>([]);
 const [preview,setPreview]=useState('');
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const [name,setName]=useState('FlowGraph-master');
 const abort=useRef<AbortController|null>(null);
 const identity=source?.data.result?.mediaId;
 const latest=useRef({projectId,identity,locked});
 latest.current={projectId,identity,locked};
 const mounted=useRef(true);
 const releasePreview=useRef<(()=>void)|undefined>(undefined);
 const clearPreview=()=>{releasePreview.current?.();releasePreview.current=undefined;};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;abort.current?.abort();clearPreview();};},[]);
 useEffect(()=>{abort.current?.abort();clearPreview();setReceipt(undefined);setPreview('');setMessage('');setFiles({});},[projectId,identity]);
 useEffect(()=>{let active=true;setDeliveries([]);void listDeliveryReceipts(projectId).then(items=>{if(active)setDeliveries(items);}).catch(()=>{if(active)setMessage('Không đọc được lịch sử xuất.');});return()=>{active=false;};},[projectId]);
 const reset=()=>{clearPreview();setReceipt(undefined);setPreview('');setMessage('');};
 const renderMaster=async()=>{
  if(!source||!identity||busy||locked)return;
  const c=new AbortController();abort.current=c;setBusy(true);reset();setMessage('Đang kiểm tra và xử lý master cục bộ…');
  try{
   const stems:LocalStem[]=roles.flatMap(r=>files[r.role]?[{role:r.role,file:files[r.role]!,gainDb:gains[r.role],loop:r.loop,offsetSeconds:0}]:[]);
   const out=await prepareMaster({projectId,sourceMediaId:identity,fps:Number(source.data.config.fps??30),stems,nativeGainDb:native,duckMusicDb:duck,normalizeLoudness:true,format,signal:c.signal});
   if(c.signal.aborted||!mounted.current||latest.current.projectId!==projectId||latest.current.identity!==identity)return;
   const lease=await acquireStitchArtifactUrl(out.mediaId,projectId,'master-preview');
   if(c.signal.aborted||!mounted.current||latest.current.projectId!==projectId||latest.current.identity!==identity){lease.release();return;}
   clearPreview();releasePreview.current=lease.release;
   setReceipt(out);setPreview(lease.url);if(out.delivery){const delivery=out.delivery;setDeliveries(prev=>[delivery,...prev.filter(r=>r.deliveryId!==delivery.deliveryId)]);}setMessage(out.loudnessTargetMet?'Master đã xác minh loudness, coverage và SHA-256. Chưa tải xuống.':'Master đã kiểm tra coverage và SHA-256; loudness chưa đạt mục tiêu.');
  }catch(e){if(!c.signal.aborted&&mounted.current)setMessage(e instanceof Error?e.message:'MASTER_FAILED');}
  finally{if(abort.current===c){abort.current=null;if(mounted.current){setBusy(false);if(c.signal.aborted&&latest.current.projectId===projectId)setMessage('Đã hủy tác vụ.');}}}
 };
 const download=async()=>{
  if(!receipt||locked||busy)return;
  const c=new AbortController();abort.current=c;setBusy(true);
  try{const r=await downloadMaster(receipt,projectId,name,c.signal);if(!c.signal.aborted&&mounted.current)setMessage('Đã tải xuống · '+r.filename+' · '+r.bytes.toLocaleString()+' bytes');}
  catch(e){if(!c.signal.aborted&&mounted.current)setMessage(e instanceof Error?e.message:'MASTER_DOWNLOAD_FAILED');}
  finally{if(abort.current===c){abort.current=null;if(mounted.current){setBusy(false);if(c.signal.aborted&&latest.current.projectId===projectId)setMessage('Đã hủy tác vụ.');}}}
 };
 const redownload=async(deliveryId:string)=>{
  if(busy||locked)return;
  const c=new AbortController();abort.current=c;setBusy(true);
  try{const r=await redownloadDelivery(projectId,deliveryId,c.signal);if(!c.signal.aborted&&mounted.current&&latest.current.projectId===projectId)setMessage('Đã tải lại · '+r.filename);}
  catch(e){if(!c.signal.aborted&&mounted.current&&latest.current.projectId===projectId)setMessage(e instanceof Error?e.message:'DELIVERY_FAILED');}
  finally{if(abort.current===c){abort.current=null;if(mounted.current){setBusy(false);if(c.signal.aborted&&latest.current.projectId===projectId)setMessage('Đã hủy tác vụ.');}}}
 };
 const cancelExport=()=>{const c=abort.current;if(!c)return;c.abort();clearPreview();setPreview('');setReceipt(undefined);setMessage('Đang hủy tác vụ và giải phóng tài nguyên…');};
 const disabled=busy||locked||!source;
 const [open,setOpen]=useState(false);
 return <details className="director-master-panel" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>Audio Mixing &amp; Master Delivery</summary>
  <p className="director-master-hint">Giữ nguyên phim nguồn. Nhạc, voice, ambience và Foley từ file cục bộ; không gửi audio lên AI. Giảm nhạc theo mức hoạt động âm thanh, không tách giọng.</p>
  {!source?<p className="director-master-hint">Cần một artifact Stitch hoàn thành, đúng project.</p>:<>
   <label>Phim nguồn<select aria-label="Phim nguồn master" value={source.id} disabled={disabled} onChange={e=>setSourceId(e.target.value)}>{available.map(n=><option key={n.id} value={n.id}>{n.data.title} · {n.id}</option>)}</select></label>
   <label>Định dạng xuất<select aria-label="Định dạng xuất" value={format} disabled={disabled} onChange={e=>{setFormat(e.target.value as DeliveryFormat);reset();}}><option value="mp4">MP4 · H.264/AAC</option><option value="webm">WebM · VP9/Opus</option></select></label>
   <label>Âm thanh gốc ({native} dB)<input aria-label="Âm lượng gốc" type="range" min="-30" max="6" step="1" value={native} disabled={disabled} onChange={e=>{setNative(Number(e.target.value));reset();}}/></label>
   {roles.map(r=><div className="director-master-track" key={r.role}>
    <label>{r.label}<input key={projectId+':'+identity+':'+r.role} data-master-stem={r.role} aria-label={r.label} type="file" accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.flac,.webm" disabled={disabled} onChange={e=>{const file=e.target.files?.[0];setFiles(prev=>({...prev,[r.role]:file}));reset();}}/></label>
    {files[r.role]&&<label>Gain ({gains[r.role]} dB)<input type="range" aria-label={'Gain '+r.role} min="-40" max="6" step="1" value={gains[r.role]} disabled={disabled} onChange={e=>{setGains(v=>({...v,[r.role]:Number(e.target.value)}));reset();}}/></label>}
   </div>)}
   <label>Giảm nhạc theo hoạt động âm thanh ({duck} dB)<input aria-label="Giảm nhạc" type="range" min="-24" max="0" step="1" value={duck} disabled={disabled} onChange={e=>{setDuck(Number(e.target.value));reset();}}/></label>
   <button type="button" className="director-master-render" disabled={disabled} onClick={()=>void renderMaster()}>{busy?'Đang xử lý…':'Kiểm tra / tạo bản master '+format.toUpperCase()}</button>

   {receipt&&<div className="director-master-receipt" data-master-receipt={receipt.mediaId}>
     <video src={preview} controls preload="metadata" />
     <p>{receipt.width} × {receipt.height} · {receipt.fps} fps · {receipt.duration.toFixed(3)}s · {receipt.bytes.toLocaleString()} bytes</p>
     {receipt.mix&&<p>Peak PCM sau mix: {Math.round(20*Math.log10(Math.max(receipt.mix.peakAfter,1e-10))*10)/10} dBFS · {receipt.mix.stems} stem bổ sung</p>}
     {receipt.delivery&&<p>Định dạng: {receipt.delivery.format.toUpperCase()}{receipt.delivery.requestedFormat!==receipt.delivery.format?' · Fallback WebM (MP4 không khả dụng hoặc bộ mã hóa đã được phục hồi)':''}</p>}
     {receipt.encodedLoudness&&<p>Decoded audio: {receipt.encodedLoudness.integratedLufs?.toFixed(2)} LUFS · {receipt.encodedLoudness.truePeakDbtp?.toFixed(2)} dBTP · {receipt.loudnessTargetMet?'Đạt mục tiêu':'Chưa đạt mục tiêu'}</p>}
     <code title={receipt.sha256}>SHA-256: {receipt.sha256}</code>
     <label>Tên file<input aria-label="Tên file master" value={name} onChange={e=>setName(e.target.value)} disabled={busy}/></label>
     <button type="button" className="director-master-download" disabled={busy||locked||receipt.loudnessTargetMet===false} onClick={()=>void download()}>Tải master đã xác minh</button>
   </div>}
  </>}
  {busy&&<button type="button" onClick={cancelExport}>Hủy xuất video / Cancel Export</button>}
  {deliveries.length>0&&<section aria-label="Lịch sử xuất video"><h4>Lịch sử xuất video</h4>{deliveries.map(r=><div key={r.deliveryId}><p>{r.filename} · {r.resolution.width} × {r.resolution.height} · {r.fps} fps · {r.duration.toFixed(2)}s · {r.audioProfile.targetMet===true?'Loudness đạt':r.audioProfile.targetMet===false?'Loudness chưa đạt':'Loudness chưa đo'}</p><button type="button" disabled={busy||locked||r.audioProfile.targetMet===false} onClick={()=>void redownload(r.deliveryId)}>Tải lại {r.format.toUpperCase()}</button></div>)}</section>}
  {message&&<p role="status" className="director-master-status">{message}</p>}
 </details>;
}
