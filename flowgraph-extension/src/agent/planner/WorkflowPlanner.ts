import { palette } from '../../ui/studio/model';
import { runtimeCapabilityMatrix } from '../../ui/studio/capabilities';
import { nodePortCatalog, portTypesCompatible } from '../../ui/studio/ports';
import type { FlowNode, FlowEdge } from '../../ui/studio/model';
import { buildRunModePlan, type RunReceipt } from '../../ui/studio/workflowRunMode';
import { parseVideoIntent, requireOk } from './workflowIntentParser';
import { chooseConfig, type Config } from './CapabilityResolver';
import { canonical } from './PromptCompiler';
import { validateCompiledDag } from '../DirectorWorkflowArchitect';
export { parseVideoIntent } from './workflowIntentParser';
type PlanNode={alias:string;kind:string;title:string;config:Config;x:number;y:number};
type PlanEdge={source:string;sourceHandle:string;target:string;targetHandle:string};
export function compileVideoIntent(input:unknown,projectId:string,existing:FlowNode[]=[],existingEdges:FlowEdge[]=[],options:{allowMissingReferenceFallback?:boolean;allowPendingReferenceSource?:boolean}={}){
 requireOk(projectId,'PROJECT_REQUIRED');
 const intent=parseVideoIntent(input),tier=intent.serviceTier??'SERVICE_TIER_INTERMEDIATE';
 const nodes:PlanNode[]=[],edges:PlanEdge[]=[],warnings:string[]=['Model registry is local; actual provider entitlement and visual identity require live verification.'];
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
  const c=chooseConfig('t2i',intent.aspectRatio,tier);requireOk(c,'NO_IMAGE_MODEL_FOR_ASPECT');
  const p=prompt(alias+'p',text,x-300,y);add(alias,'t2i','Keyframe · '+alias,c!,x,y);connect(p,'prompt',alias,'prompt');
  anchors.forEach(r=>connect(r,'image',alias,'references'));return alias;
 };
 const used=new Set(intent.shots.flatMap(s=>s.entityIds));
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
   image(alias,canonical([e.description,intent.style,'Stable master reference of the subject, neutral pose, clear distinguishing features.']),360,refs.size*340);
   warnings.push('Prepare and review generated identity reference '+e.id+' before relying on strict visual continuity.');
  }
  refs.set(e.id,alias);
 }
 const methods:string[]=[],clips:string[]=[],generationDurations:number[]=[];
 for(const [index,s] of intent.shots.entries()){
  const a='shot'+index,y=(refs.size+index)*340,x=1140+index*40;
  const entities=s.entityIds.map(id=>intent.entities.find(e=>e.id===id)!);
  const anchors=[...new Set(s.entityIds.flatMap(id=>refs.has(id)?[refs.get(id)!]:[]))];
  requireOk(anchors.length<=3,'REFERENCE_LIMIT_UNVERIFIED: more than 3 required anchors');
  let method='t2v',c:Config|undefined, start:string|undefined,end:string|undefined;
  const text=canonical([s.action,s.camera,s.audio,intent.style,...entities.filter(e=>e.consistency!=='off').map(e=>e.id+': '+e.description),s.boundary==='continuous'?'Continue the previous shot action and camera trajectory from its actual last frame.':undefined]);
  if(s.boundary==='morph'){
   method='interpolation';c=chooseConfig(method,intent.aspectRatio,tier,s.durationSeconds);
   requireOk(c,'INTERPOLATION_DURATION_UNSUPPORTED');
   start=image(a+'start',canonical([s.startFrame,intent.style,...entities.map(e=>e.description)]),x-330,y,anchors);
   end=image(a+'end',canonical([s.endFrame,intent.style,...entities.map(e=>e.description)]),x-330,y+165,anchors.length?anchors:[start]);
  }else if(s.boundary==='continuous'){
   method='i2v';c=chooseConfig(method,intent.aspectRatio,tier,s.durationSeconds);requireOk(c,'CONTINUATION_UNSUPPORTED');
   requireOk(clips.length>0,'PREVIOUS_CLIP_REQUIRED');
   const prev=intent.shots[index-1];
   requireOk(generationDurations[index-1]===prev.durationSeconds,'CONTINUATION_AFTER_TRIM_UNSUPPORTED');
   requireOk(entities.filter(e=>e.consistency==='strict').every(e=>prev.entityIds.includes(e.id)),'CONTINUATION_NEW_STRICT_ENTITY_UNSUPPORTED');
   start=add(a+'frame','videoLastFrame','Last Frame · '+s.id,{},x-330,y);connect(clips[clips.length-1],'video',start,'video');
   if(anchors.length)warnings.push(s.id+': last-frame continuation carries identity via actual frame and canonical descriptor; additional independent anchors are not bound to i2v.');
  }else if(s.strategy==='keyframe_i2v'){
   method='i2v';c=chooseConfig(method,intent.aspectRatio,tier,s.durationSeconds);requireOk(c,'KEYFRAME_I2V_UNSUPPORTED');
   start=image(a+'key',canonical([text,'Composed starting keyframe locking exact subject placement, wardrobe and environment before motion.']),x-330,y,anchors);
  }else if(anchors.length){
   method='reference';c=chooseConfig(method,intent.aspectRatio,tier,s.durationSeconds);
   if(!c){method='i2v';c=chooseConfig(method,intent.aspectRatio,tier,s.durationSeconds);requireOk(c,'STRICT_IDENTITY_UNSUPPORTED');start=image(a+'key',canonical([text,'Single still keyframe before the motion.']),x-330,y,anchors);}
  }else{c=chooseConfig(method,intent.aspectRatio,tier,s.durationSeconds);requireOk(c,'T2V_DURATION_UNSUPPORTED');}
  const actual=Number.parseInt(c!.duration,10);
  requireOk(Number.isFinite(actual)&&actual>=s.durationSeconds,'UNSUPPORTED_GENERATION_DURATION');
  if(actual>s.durationSeconds&&intent.shots.length===1)throw new Error('SINGLE_CLIP_TRIM_UNSUPPORTED');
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
 const descriptor={genre:intent.genre,targetDurationSeconds:intent.durationSeconds,aspectRatio:intent.aspectRatio,fps:intent.fps??24,
  shots:intent.shots.map((s,i)=>({id:s.id,alias:clips[i],method:methods[i],durationSeconds:s.durationSeconds,boundary:s.boundary}))};
 return {nodes,edges,methods,warnings,targetDurationSeconds:intent.durationSeconds,shotCount:intent.shots.length,descriptor,atomic:true as const};
}
