import { palette } from '../../ui/studio/model';
import { runtimeCapabilityMatrix } from '../../ui/studio/capabilities';
import { nodePortCatalog, portTypesCompatible } from '../../ui/studio/ports';
import type { FlowNode, FlowEdge } from '../../ui/studio/model';
import { buildRunModePlan, type RunReceipt } from '../../ui/studio/workflowRunMode';
import { parseVideoIntent, requireOk } from './workflowIntentParser';
import { chooseConfig, type Config } from './CapabilityResolver';
import { canonical, compileShotPrompt } from './PromptCompiler';
import { validateCompiledDag } from '../DirectorWorkflowArchitect';
export { parseVideoIntent } from './workflowIntentParser';
type PlanNode={alias:string;kind:string;title:string;config:Config;x:number;y:number};
type PlanEdge={source:string;sourceHandle:string;target:string;targetHandle:string};

function boundaryContinuityCue(boundary:string,nextBoundary?:string):string|undefined{
 const cues:string[]=[];
 if(boundary==='continuous')cues.push('Seamless motion carry-over from the starting frame, maintaining exact subject momentum, camera trajectory and lighting.');
 else if(boundary==='match_cut')cues.push('Match visual geometry, framing scale and centered subject placement across the cut.');
 else if(boundary==='cut_on_action')cues.push('Open mid-motion matching active physical momentum and consistent screen direction.');
 else if(boundary==='whip_pan')cues.push('Enter with a fast directional whip-pan motion blur settling cleanly onto the subject.');
 if(nextBoundary==='whip_pan')cues.push('End shot with a fast directional whip-pan motion blur.');
 return cues.length?cues.join(' '):undefined;
}

export function compileVideoIntent(input:unknown,projectId:string,existing:FlowNode[]=[],existingEdges:FlowEdge[]=[],options:{allowMissingReferenceFallback?:boolean;allowPendingReferenceSource?:boolean}={}){
 requireOk(projectId,'PROJECT_REQUIRED');
 const intent=parseVideoIntent(input),tier=intent.serviceTier??'SERVICE_TIER_INTERMEDIATE',qualityTarget=intent.qualityTarget??'standard';
 const isSquareRequested=intent.aspectRatio==='1:1';
 const effectiveAspect=isSquareRequested?'16:9':intent.aspectRatio;
 const squareSafeCue=isSquareRequested?'Center-framed main subject within a 1:1 square-safe central composition.':undefined;
 const nodes:PlanNode[]=[],edges:PlanEdge[]=[],warnings:string[]=['Model registry is local; actual provider entitlement and visual identity require live verification.'];
 if(isSquareRequested){
  warnings.push('1:1 square video is not natively supported by Google Flow video models; planned 16:9 generation with center-safe 1:1 framing for post-crop.');
 }
 const names=new Set<string>(), refs=new Map<string,string>();
 if(intent.shots.length===1)warnings.push('Single clip bypasses Stitch; output FPS and exact duration must be measured after generation.');
 const runnable=new Set(palette.filter(p=>!p.paletteDisabled&&runtimeCapabilityMatrix.some(c=>c.kind===p.kind&&c.executor)).map(p=>p.kind));
 const add=(alias:string,kind:string,title:string,config:Config={},x=0,y=0)=>{
  requireOk(runnable.has(kind),'UNSUPPORTED_NODE:'+kind);requireOk(!names.has(alias),'DUPLICATE_ALIAS:'+alias);
  names.add(alias);nodes.push({alias,kind,title,config,x,y});return alias;
 };
 const connect=(source:string,sourceHandle:string,target:string,targetHandle:string)=>{
  const a=nodes.find(n=>n.alias===source),b=nodes.find(n=>n.alias===target);
  const existingSource=source.startsWith('existing:')?existing.find(n=>n.id===source.slice(9)):undefined;
  const sourceKind=a?.kind??existingSource?.data.kind;
  const o=sourceKind&&nodePortCatalog[sourceKind]?.outputs.find(p=>p.id===sourceHandle&&p.connectable!==false);
  const i=b&&nodePortCatalog[b.kind]?.inputs.find(p=>p.id===targetHandle&&p.connectable!==false);
  requireOk(o&&i&&portTypesCompatible(o.type,i.type),'INVALID_PORT:'+source+'>'+target);
  edges.push({source,sourceHandle,target,targetHandle});
 };
 const prompt=(alias:string,text:string,x:number,y:number)=>add(alias,'prompt','Prompt · '+alias,{prompt:canonical([text])},x,y);
 const image=(alias:string,text:string,x:number,y:number,anchors:string[]=[])=>{
  const c=chooseConfig('t2i',effectiveAspect,tier,undefined,qualityTarget);requireOk(c,'NO_IMAGE_MODEL_FOR_ASPECT');
  const p=prompt(alias+'p',text,x-300,y);add(alias,'t2i','Keyframe · '+alias,c!,x,y);connect(p,'prompt',alias,'prompt');
  anchors.forEach(r=>connect(r,'image',alias,'references'));return alias;
 };
 const anchorConsumers=intent.shots.filter(s=>s.boundary==='morph'||(s.boundary!=='continuous'&&s.strategy!=='t2v'));
 const used=new Set(anchorConsumers.flatMap(s=>s.entityIds));
 for(const e of intent.entities.filter(e=>e.consistency==='strict'&&used.has(e.id))){
  const alias='anchor'+refs.size;
  const reference=e.referenceNodeId?existing.find(n=>n.id===e.referenceNodeId):undefined;
  // An explicit existing idle T2I can be a dependency, not a verified media receipt.
  // Require a connected real prompt or a nonempty Custom prompt and single-image output.
  if(options.allowPendingReferenceSource&&reference?.data.kind==='t2i'&&reference.data.status==='idle'&&!reference.data.result&&!reference.data.runReceipt){
   const cfg=reference.data.config;
   const promptEdges=existingEdges.filter(x=>x.target===reference.id&&x.targetHandle==='prompt');
   const connected=promptEdges.length===1&&existing.some(n=>n.id===promptEdges[0].source&&n.data.kind==='prompt'&&promptEdges[0].sourceHandle==='prompt'&&!!n.data.config.prompt?.trim());
   const custom=promptEdges.length===0&&cfg.promptSource==='Custom'&&!!cfg.customPrompt?.trim();
   if(Number(String(cfg.batchCount??'1').replace(/^x/i,''))===1&&(connected||custom)){
    refs.set(e.id,'existing:'+reference.id);
    warnings.push('PENDING_REFERENCE_SOURCE:'+e.id+' — existing T2I dependency; image must be generated and reviewed before identity claims.');
    continue;
   }
  }
  if(e.referenceNodeId&&!reference&&options.allowMissingReferenceFallback){
   warnings.push('REFERENCE_FALLBACK_GENERATED:'+e.id+' — requested reference node is absent; review the new identity anchor before rendering.');
  }
  if(e.referenceNodeId&&(reference||!options.allowMissingReferenceFallback)){
   const n=reference,r=n?.data.result;
   const receipt=n?.data.runReceipt as RunReceipt|undefined;
   const output=receipt?.outputs.image;
   const media=!Array.isArray(output)&&output?.type==='image'?output.value as {mediaId?:string;projectId?:string;provider?:string;type?:string}:undefined;
   requireOk(n?.data.status==='success'&&r?.type==='image'&&r.projectId===projectId&&typeof r.mediaId==='string'&&/^[a-zA-Z0-9_-]{8,150}$/.test(r.mediaId)
     &&media?.mediaId===r.mediaId&&media?.projectId===projectId&&media?.provider==='GOOGLE_FLOW'&&media?.type==='IMAGE'
     &&buildRunModePlan('continue',existing,existingEdges,projectId).reuse.includes(n!.id),'UNVERIFIED_REFERENCE:'+e.id);
   add(alias,'imageInput','Pinned · '+e.id,{mediaId:r!.mediaId!,mediaType:'IMAGE',projectId},360,refs.size*340);
  }else{
   const anchorPrompt=compileShotPrompt({
    core:[e.description],
    style:intent.style,
    continuity:'Clean master reference of the subject, neutral pose, clear face, silhouette and wardrobe details on an uncluttered background, no text.',
    isStillKeyframe:true,
   });
   if(anchorPrompt.compacted)warnings.push(alias+': anchor style/descriptor was auto-compacted to stay within Flow\'s 1150-char prompt limit.');
   image(alias,anchorPrompt.text,360,refs.size*340);
   warnings.push('Prepare and review generated identity reference '+e.id+' before relying on strict visual continuity.');
  }
  refs.set(e.id,alias);
 }
 const methods:string[]=[],clips:string[]=[],generationDurations:number[]=[];
 for(const [index,s] of intent.shots.entries()){
  const a='shot'+index,y=(refs.size+index)*340,x=1140+index*40;
  const entities=s.entityIds.map(id=>intent.entities.find(e=>e.id===id)!);
  const anchors=[...new Set(s.entityIds.flatMap(id=>refs.has(id)?[refs.get(id)!]:[]))];
  if(s.boundary==='morph'||(s.boundary!=='continuous'&&s.strategy!=='t2v'))requireOk(anchors.length<=3,'REFERENCE_LIMIT_UNVERIFIED: more than 3 required anchors');
  if(intent.shots.length>1&&s.audio&&/\b(bgm|background music|soundtrack|score|melody|nhạc nền|giai điệu|nhạc du dương|nhạc acoustic)\b/i.test(s.audio)){
   warnings.push(s.id+': avoid per-shot background music/melody in multi-shot videoConcat workflows; keep shot audio to SFX/ASMR/dialogue and mix BGM in post.');
  }
  let method='t2v',c:Config|undefined, start:string|undefined,end:string|undefined;
  const visibleEntities=entities.filter(e=>e.consistency!=='off').map(e=>({id:e.id,description:e.description}));
  const transitionCue=boundaryContinuityCue(s.boundary,intent.shots[index+1]?.boundary);
  const shotContinuity=[transitionCue,squareSafeCue].filter(Boolean).join(' ')||undefined;
  const compiledShot=compileShotPrompt({
   camera:s.camera,
   core:[s.action],
   environment:s.environment,
   lighting:s.lighting,
   audio:s.audio,
   style:intent.style,
   entities:visibleEntities,
   continuity:shotContinuity,
  });
  if(compiledShot.compacted)warnings.push(s.id+': entity/style descriptors were auto-compacted to stay within Flow\'s 1150-char prompt limit.');
  const text=compiledShot.text;
  if(s.boundary==='morph'){
   method='interpolation';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);
   requireOk(c,'INTERPOLATION_DURATION_UNSUPPORTED');
   const startRes=compileShotPrompt({camera:s.camera,core:[s.startFrame],environment:s.environment,lighting:s.lighting,style:intent.style,entities:entities.map(e=>({id:e.id,description:e.description})),continuity:squareSafeCue,isStillKeyframe:true});
   const endRes=compileShotPrompt({camera:s.camera,core:[s.endFrame],environment:s.environment,lighting:s.lighting,style:intent.style,entities:entities.map(e=>({id:e.id,description:e.description})),continuity:squareSafeCue,isStillKeyframe:true});
   start=image(a+'start',startRes.text,x-330,y,anchors);
   end=image(a+'end',endRes.text,x-330,y+165,anchors.length?anchors:[start]);
  }else if(s.boundary==='continuous'){
   method='i2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'CONTINUATION_UNSUPPORTED');
   requireOk(clips.length>0,'PREVIOUS_CLIP_REQUIRED');
   const prev=intent.shots[index-1];
   requireOk(generationDurations[index-1]===prev.durationSeconds,'CONTINUATION_AFTER_TRIM_UNSUPPORTED');
   requireOk(entities.filter(e=>e.consistency==='strict').every(e=>prev.entityIds.includes(e.id)),'CONTINUATION_NEW_STRICT_ENTITY_UNSUPPORTED');
   start=add(a+'frame','videoLastFrame','Last Frame · '+s.id,{},x-330,y);connect(clips[clips.length-1],'video',start,'video');
   if(anchors.length)warnings.push(s.id+': last-frame continuation carries identity via actual frame and canonical descriptor; additional independent anchors are not bound to i2v.');
  }else if(s.strategy==='t2v'){
   method='t2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'T2V_DURATION_UNSUPPORTED');
  }else if(s.strategy==='keyframe_i2v'){
   method='i2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'KEYFRAME_I2V_UNSUPPORTED');
   const keyPrompt=compileShotPrompt({
    camera:s.camera,
    core:[s.action],
    environment:s.environment,
    lighting:s.lighting,
    style:intent.style,
    entities:visibleEntities,
    continuity:['Composed starting keyframe locking exact subject placement, wardrobe and environment before motion, no text.',squareSafeCue].filter(Boolean).join(' '),
    isStillKeyframe:true,
   });
   start=image(a+'key',keyPrompt.text,x-330,y,anchors);
  }else if(s.strategy==='reference'||anchors.length){
   if(s.strategy==='reference')requireOk(anchors.length>0,'REFERENCE_REQUIRES_STRICT_ENTITY');
   method='reference';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);
   if(!c){
    method='i2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'STRICT_IDENTITY_UNSUPPORTED');
    const keyPrompt=compileShotPrompt({
     camera:s.camera,
     core:[s.action],
     environment:s.environment,
     lighting:s.lighting,
     style:intent.style,
     entities:visibleEntities,
     continuity:['Single still keyframe before the motion, no text.',squareSafeCue].filter(Boolean).join(' '),
     isStillKeyframe:true,
    });
    start=image(a+'key',keyPrompt.text,x-330,y,anchors);
   }
  }else{c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'T2V_DURATION_UNSUPPORTED');}
  const actual=Number.parseInt(c!.duration,10);
  requireOk(Number.isFinite(actual)&&actual>=s.durationSeconds,'UNSUPPORTED_GENERATION_DURATION');
  if(actual>s.durationSeconds&&intent.shots.length===1)throw new Error('SINGLE_CLIP_TRIM_UNSUPPORTED: minimum standalone Google Flow clip duration is '+actual+'s; use '+actual+'-15s or plan multiple shots with Stitch.');
  if(intent.shots.length>1&&actual>s.durationSeconds)warnings.push(s.id+': generate '+actual+'s, use '+s.durationSeconds+'s in Stitch.');
  prompt(a+'p',text,x-330,y+110);add(a,method,s.id+' · '+s.action.slice(0,55),c!,x,y);connect(a+'p','prompt',a,'prompt');
  if(method==='reference')anchors.forEach(r=>connect(r,'image',a,'references'));
  if(method==='i2v')connect(start!,'image',a,'image');
  if(method==='interpolation'){connect(start!,'image',a,'startImage');connect(end!,'image',a,'endImage');}
  if(index>0&&s.boundary==='hard_cut'&&/(?:one.?shot|continuous|seamless|liền mạch|tiếp nối|from previous frame)/i.test((s.action+' '+(s.camera||'')).toLowerCase())){warnings.push(s.id+': action/camera implies continuous motion but boundary is hard_cut; consider boundary="continuous" for videoLastFrame->i2v.');}
  clips.push(a);methods.push(method);generationDurations.push(actual);
 }
 const strictIds=intent.entities.filter(e=>e.consistency==='strict').map(e=>e.id);
 if(strictIds.length>=2&&intent.shots.length>=3&&intent.shots.every(s=>strictIds.every(id=>s.entityIds.includes(id)))){warnings.push('All shots bind every strict entity; verify whether solo shots should list only on-screen entityIds for cleaner identity consistency.');}
 if(intent.shots.length>=3&&refs.size===1&&methods.every(m=>m==='reference')&&/(?:cook|recipe|tutorial|how.?to|process|step|diy|timelapse|transform|nấu|ẩm thực|món ăn|hướng dẫn|quy trình|biến hình)/i.test(intent.genre+' '+(intent.style??'')+' '+intent.shots.map(s=>s.action).join(' '))){
  warnings.push('All shots in this process/transformation video share one static reference anchor; consider mixing strategy="t2v", strategy="keyframe_i2v", boundary="continuous", or boundary="morph" so early stages are not locked to the final state.');
 }
 let target=clips[0];
 if(clips.length>1){
  const cross=intent.shots[1].boundary==='crossfade';
  target=add('timeline','videoConcat','Stitch · '+intent.durationSeconds+'s',{transition:cross?'crossfade':'cut',transitionDuration:cross?(intent.crossfadeSeconds??0.5)+'s':'0s',fps:String(intent.fps??24),expectedClipCount:String(clips.length),clipDurationsSeconds:JSON.stringify(intent.shots.map(s=>s.durationSeconds))},2100,refs.size*340);
  clips.forEach(c=>connect(c,'video',target,'videos'));
 }
 add('preview','preview','Final Preview',{},2450,refs.size*340);connect(target,'video','preview','media');
 add('download','download','Final Download',{},2770,refs.size*340);connect('preview','media','download','media');
 requireOk(nodes.length<=100&&edges.length<=300,'PLAN_GRAPH_LIMIT');
 const issues=validateCompiledDag(nodes,edges,existing);
 requireOk(!issues.length,'COMPILED_DAG_INVALID:'+(issues[0]?.code??''));
 const descriptor={genre:intent.genre,targetDurationSeconds:intent.durationSeconds,aspectRatio:effectiveAspect,fps:intent.fps??24,
  shots:intent.shots.map((s,i)=>({id:s.id,alias:clips[i],method:methods[i],durationSeconds:s.durationSeconds,boundary:s.boundary}))};
 return {nodes,edges,methods,warnings,targetDurationSeconds:intent.durationSeconds,shotCount:intent.shots.length,descriptor,atomic:true as const};
}
