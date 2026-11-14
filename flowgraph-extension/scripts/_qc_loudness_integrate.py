from pathlib import Path
import datetime,shutil
backup=Path('evidence')/('qc_loudness_backup_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
def edit(name,rs):
 p=Path(name);s=p.read_text(encoding='utf-8');k=backup/p;k.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,k)
 for a,b in rs:
  assert s.count(a)==1,(name,a[:90],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/evaluation/SelectiveRepairPlanner.ts',[
 ("import { FLOW_PROMPT_SAFE_LIMIT, normalizeComposerPrompt }", "import { compressRepairPrompt } from './PromptCompressor';\nimport { FLOW_PROMPT_SAFE_LIMIT, normalizeComposerPrompt }"),
 (" const proposed=revisedPrompt===undefined?normalizeComposerPrompt(plan.proposedPrompt):normalizeComposerPrompt(revisedPrompt);"," const compression=revisedPrompt===undefined?compressRepairPrompt(plan.originalPrompt,plan.proposedPrompt,actionable):undefined;\n const proposed=revisedPrompt===undefined?(compression?.prompt??normalizeComposerPrompt(plan.proposedPrompt)):normalizeComposerPrompt(revisedPrompt);"),
 ("  promptBudgetOk,promptLength:proposed.length,revisedPrompt:","  compressionMethod:compression?.method??(revisedPrompt!==undefined?'reviewed-replacement':'blocked'),\n  promptBudgetOk,promptLength:proposed.length,revisedPrompt:")
])
edit('src/agent/visionQcReview.ts',[
 ("  shotPrompt:shotPrompt.slice(0,1800),\n }).slice(0,14500);","  shotPrompt:shotPrompt.slice(0,12000),promptTruncated:shotPrompt.length>12000,\n });"),
 ("   '3 sampled frames are NOT enough to prove full motion continuity or audio quality.',","   '3 sampled frames are NOT enough to prove full motion continuity or audio quality. Compare the complete brief including negative constraints. Be concise: at most six findings and six limitations, JSON only.',")
])
edit('src/agent/evaluation/AutonomousVisualQc.ts',[
 ("  const r=await adapter.captureStitchVideo(mediaId,projectId);abortCheck(signal);","""  let r:Awaited<ReturnType<RealGoogleFlowAdapter['captureStitchVideo']>>|undefined;
  for(let attempt=0;attempt<2;attempt++){
   abortCheck(signal);
   try{r=await adapter.captureStitchVideo(mediaId,projectId);break;}
   catch(e){
    const detail=e instanceof Error?e.message:'';
    if(attempt!==0||!(/Exact clip capture did not get an accessible Flow blob|Provider blob capture: Failed to fetch|Could not find.*video|Download.*menu/i.test(detail)))throw e;
    await new Promise(resolve=>setTimeout(resolve,800));abortCheck(signal);
   }
  }
  abortCheck(signal);if(!r)throw Error('QC_NO_CAPTURE_BLOB');"""),
 ("     /^(MEDIA_TIMEOUT|INVALID_DIMENSIONS|NO_CANVAS|CORS|FRAME_TOO_LARGE|IMAGE_LOAD_FAILED|VIDEO_LOAD_FAILED|INVALID_DURATION|SEEK_FAILED|TIMEOUT|MEDIA_FAILED|PROJECT_ISOLATION|CANCELLED|UI_NOT_READY)$/.test(code)?code:\n     /NO_CAPTURE_BLOB|exact clip capture did not get an accessible Flow blob/i.test(reason)?'QC_NO_CAPTURE_BLOB':","     /NO_CAPTURE_BLOB|exact clip capture did not get an accessible Flow blob/i.test(reason)?'QC_NO_CAPTURE_BLOB':\n     /Provider blob capture|Failed to fetch/i.test(reason)&&stage==='capture'?'QC_BLOB_UNREADABLE':\n     /^(MEDIA_TIMEOUT|INVALID_DIMENSIONS|NO_CANVAS|CORS|FRAME_TOO_LARGE|IMAGE_LOAD_FAILED|VIDEO_LOAD_FAILED|INVALID_DURATION|SEEK_FAILED|TIMEOUT|MEDIA_FAILED|PROJECT_ISOLATION|CANCELLED|UI_NOT_READY)$/.test(code)?code:"),
 (" snapshot:()=>QcSnapshot;nodeIds?:string[];limit?:number;signal?:AbortSignal;"," snapshot:()=>QcSnapshot;nodeIds?:string[];limit?:number;signal?:AbortSignal;fresh?:boolean;"),
 ("  if(isCurrentAutoReview(cached,n,initial))","  if(!args.fresh&&isCurrentAutoReview(cached,n,initial))"),
])
edit('src/ui/studio/VisualQcPanel.tsx',[
 (" const scanVideos=async(nodeIds?:string[])=>{"," const scanVideos=async(nodeIds?:string[],fresh=false)=>{"),
 ("    nodeIds,signal:controller.signal,limit:4,","    nodeIds,signal:controller.signal,limit:4,fresh,"),
 ("map(i=>i.nodeId+': '+i.reason)","map(i=>i.nodeId+': '+(i.stage?i.stage+'/':'')+i.reason)"),
 ("  <MasterDeliveryPanel projectId={projectId}","  <button type=\"button\" className=\"director-qc-vision-button director-qc-fresh-button\" disabled={Boolean(working)||nodes.some(n=>n.data.status==='running'||n.data.status==='queued')||!nodes.some(n=>SHOT_KINDS.has(n.data.kind)&&n.data.status==='success'&&n.data.result?.projectId===projectId&&!!n.data.result.mediaId)} onClick={()=>void scanVideos(nodes.filter(n=>SHOT_KINDS.has(n.data.kind)).map(n=>n.id),true)}>Quét mới 4 cảnh (không dùng cache)</button>\n  <MasterDeliveryPanel projectId={projectId}")
])
edit('src/runtime/post/MasterAudioMixer.ts',[
 ("import { stitchYield } from '../stitch/StitchAsync';","import { stitchYield } from '../stitch/StitchAsync';\nimport { normalizeMasterLoudness } from './MasterLoudness';"),
 ("stems:MixStem[]};","stems:MixStem[];normalizeLoudness?:boolean;pcmCeiling?:number};"),
 ("stems:number};","stems:number;loudness?:Awaited<ReturnType<typeof normalizeMasterLoudness>>};"),
 (" const cap=gain(-1),scale=peakBefore>cap?cap/peakBefore:1;"," if(options.normalizeLoudness){\n const loudness=await normalizeMasterLoudness(pcm,signal,options.pcmCeiling??-1.7);\n return {peakBefore,peakAfter:loudness.after.samplePeak,attenuationDb:loudness.appliedGainDb,sampleRate:rate,samples:len,stems:stems.length,loudness};\n }\n const cap=gain(-1),scale=peakBefore>cap?cap/peakBefore:1;")
])
edit('src/runtime/post/MasterDelivery.ts',[
 ("import type { AudioRole, MasterMixOptions, MixMetrics }","import { measureMasterLoudness, type LoudnessReading, MASTER_TARGET_LUFS, MASTER_MAX_DBTP } from './MasterLoudness';\nimport type { AudioRole, MasterMixOptions, MixMetrics }"),
 ("mimeType:string;mix?:MixMetrics};","mimeType:string;mix?:MixMetrics;encodedLoudness?:LoudnessReading;loudnessTargetMet?:boolean};"),
 ("duckMusicDb:number;signal?:AbortSignal}","duckMusicDb:number;normalizeLoudness?:boolean;signal?:AbortSignal}"),
 (" let output=source,mediaId=sourceMediaId,metrics:MixMetrics|undefined;\n if(stems.length||input.nativeGainDb!==0){"," let output=source,mediaId=sourceMediaId,metrics:MixMetrics|undefined,encodedLoudness:LoudnessReading|undefined;\n if(stems.length||input.nativeGainDb!==0||input.normalizeLoudness){"),
 ("duckMusicDb:input.duckMusicDb,stems:[]};","duckMusicDb:input.duckMusicDb,stems:[],normalizeLoudness:input.normalizeLoudness};"),
 ("     check(signal);mediaId=await saveStitchArtifact(projectId,output,signal);","""     if(input.normalizeLoudness){
       // Verify decoded final Opus, not only pre-encode PCM. Chrome decoder may reject unsupported media.
       const inspect=async(blob:Blob)=>{
         const decoder=new AudioContext({sampleRate:48000});
         try{return await measureMasterLoudness(await stitchWait(decoder.decodeAudioData(await blob.arrayBuffer()),signal,30000),signal);}
         finally{void decoder.close().catch(()=>undefined);}
       };
       encodedLoudness=await inspect(output.blob);
       if(encodedLoudness.truePeakDbtp!==null&&encodedLoudness.truePeakDbtp>MASTER_MAX_DBTP){
         mix.pcmCeiling=-2.5;
         output=await stitchInBrowser([url],{transition:'cut',fps,clipDurationsSeconds:JSON.stringify([source.duration]),expectedDurationSeconds:source.duration},signal,{options:mix,onMetrics:m=>{metrics=m;}});
         encodedLoudness=await inspect(output.blob);
       }
       if(encodedLoudness.integratedLufs===null||encodedLoudness.truePeakDbtp===null||encodedLoudness.truePeakDbtp>MASTER_MAX_DBTP)throw Error('MASTER_ENCODED_TRUE_PEAK_UNVERIFIED');
       if(output.width!==source.width||output.height!==source.height||Math.abs(output.duration-source.duration)>.001)throw Error('MASTER_OUTPUT_MISMATCH');
     }
     check(signal);mediaId=await saveStitchArtifact(projectId,output,signal);"""),
 ("...(metrics?{mix:metrics}:{})};","...(metrics?{mix:metrics}:{}),...(encodedLoudness?{encodedLoudness,loudnessTargetMet:encodedLoudness.integratedLufs!==null&&Math.abs(encodedLoudness.integratedLufs-MASTER_TARGET_LUFS)<=.5&&encodedLoudness.truePeakDbtp!==null&&encodedLoudness.truePeakDbtp<=MASTER_MAX_DBTP}:{})};")
])
edit('src/ui/studio/MasterDeliveryPanel.tsx',[
 ("duckMusicDb:duck,signal:c.signal","duckMusicDb:duck,normalizeLoudness:true,signal:c.signal"),
 ("setMessage('Master đã kiểm tra coverage và SHA-256. Chưa tải xuống.');","setMessage(out.loudnessTargetMet?'Master đã xác minh loudness, coverage và SHA-256. Chưa tải xuống.':'Master đã kiểm tra coverage và SHA-256; loudness chưa đạt mục tiêu.');"),
 ("{receipt.mix.stems} stem bổ sung (không đo LUFS)","{receipt.mix.stems} stem bổ sung"),
 ("     <code title={receipt.sha256}>","     {receipt.encodedLoudness&&<p>Decoded Opus: {receipt.encodedLoudness.integratedLufs?.toFixed(2)} LUFS · {receipt.encodedLoudness.truePeakDbtp?.toFixed(2)} dBTP · {receipt.loudnessTargetMet?'Đạt mục tiêu':'Chưa đạt mục tiêu'}</p>}\n     <code title={receipt.sha256}>"),
 ("disabled={busy||locked} onClick={()=>void download()}","disabled={busy||locked||receipt.loudnessTargetMet===false} onClick={()=>void download()}")
])
print('Integrated compressor, exact capture read retry, full brief, loudness and encoded acceptance:',backup)
