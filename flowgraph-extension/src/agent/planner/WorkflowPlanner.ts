import { palette } from '../../ui/studio/model';
import { runtimeCapabilityMatrix } from '../../ui/studio/capabilities';
import { nodePortCatalog, portTypesCompatible } from '../../ui/studio/ports';
import type { FlowNode, FlowEdge } from '../../ui/studio/model';
import { buildRunModePlan, type RunReceipt } from '../../ui/studio/workflowRunMode';
import { parseVideoIntent, requireOk, type AnchorMode, type Entity, type Intent } from './workflowIntentParser';
import { chooseConfig, type Config } from './CapabilityResolver';
import { canonical, compileShotPrompt, type PromptBudgetResult } from './PromptCompiler';
import { validateCompiledDag } from '../DirectorWorkflowArchitect';
export { parseVideoIntent } from './workflowIntentParser';
type PlanNode={alias:string;kind:string;title:string;config:Config;x:number;y:number};
type PlanEdge={source:string;sourceHandle:string;target:string;targetHandle:string};

const COOKING_INTENT_RE =
 /\b(?:cook(?:ing)?|recipe|culinary|wok|stir[- ]?fry|marinat\w*|chopping|sizzl\w*|plating|process_asmr)\b|(?:nấu\s*ăn|ẩm\s*thực|món\s*ăn|xào|chiên|nướng|ướp|phi\s*thơm|chảo|(?:cá|thịt|gà|tôm|sườn|trứng)\s+kho|kho\s+(?:tộ|tàu|tiêu|gừng|sả|nghệ|quẹt))/i;
const NEGATED_BGM_RE =
 /\b(?:no|without|avoid)\s+(?:background\s+)?(?:music|bgm|soundtrack|score|melody|piano)\b|không\s+(?:có\s+)?(?:nhạc\s*nền|giai\s*điệu|nhạc\s+du\s+dương|nhạc\s+acoustic)/gi;
const CHARACTER_ENTITY_RE =
 /\b(?:character|person|people|human|woman|man|girl|boy|child|kid|baby|elder|grandpa|grandfather|grandma|grandmother|mother|mom|father|dad|stepmother|sister|brother|friend|king|queen|prince|princess|guard|soldier|servant|maid|villager|monk|wizard|witch|fairy|chef|cook|host|presenter|model|actor|actress|protagonist|hero|heroine|villain|warrior|knight|astronaut|doctor|nurse|teacher|student|singer|dancer|barista|bartender|athlete|pilot|cat|dog|puppy|kitten|pet|fox|wolf|horse|bird|dragon|creature|mascot|portrait|face|eyes|hair|beard|wearing|jacket|coat|dress|shirt|hoodie|suit|uniform|costume|outfit|wardrobe|robe|armor)\b|(?:nhân\s*vật|cô\s*gái|chàng\s*trai|người\s*phụ\s*nữ|người\s*đàn\s*ông|em\s*bé|đầu\s*bếp|bác\s*sĩ|học\s*sinh|sinh\s*viên|khuôn\s*mặt|mái\s*tóc|mặc\s+áo|trang\s*phục|hoàng\s*tử|nhà\s*vua|công\s*chúa|dì\s*ghẻ|lính\s*gác|ông\s*nội|bà\s*nội)/i;
const QUOTED_SPEECH_RE =
 /[“"]([^”"\n]{4,240})[”"]|\b(?:says?|asks?|whispers?|replies?|shouts?|dialogue|spoken\s+line)\s*:/i;
const VN_SPEECH_RE =
 /(?:^|[\s,.;])(?:nói|hỏi|đáp|thì\s+thầm|quát|lời\s+thoại|thoại)\s*:/i;
const NO_SUBTITLE_RE =
 /\b(?:no\s+subtitles?|no\s+captions?|no\s+on[- ]screen\s+text)\b|không\s+phụ\s+đề|không\s+chữ\s+trên\s+màn\s+hình/i;

const PROP_ENTITY_RE =
 /\b(?:machine|sorter|device|gadget|appliance|prop|object|artifact|vehicle|car|watch|phone|bottle|table|chair|basket|tray|bowl|plate|pot|pan|wok|lamp|lantern|sword|broom|book|box|chest)\b|(?:máy\s*phân\s*loại|cỗ\s*máy|thiết\s*bị|đạo\s*cụ|vật\s*thể|chiếc\s*máy|cái\s*bàn|cái\s*nia|cái\s*thúng)/i;
const DNA_SHEET_CHAR_CUE =
 'Clean text-free Studio Character DNA Reference Sheet on neutral studio backdrop: left large high-detail close-up face & bust portrait, center 3-view full-body turnaround (front, 3/4 side, back), right 4 consistent expression busts (neutral, happy, worried, surprised). Identical facial geometry, hair, wardrobe, sleeves and proportions across every panel; strictly NO text, NO labels, NO numbers, NO watermarks.';
const DNA_SHEET_PROP_CUE =
 'Clean text-free Studio Prop DNA Reference Sheet on neutral studio backdrop: large 3/4 hero view plus front and functional detail views showing exact material texture, left/right geometry, silhouette and proportions identically across panels; strictly NO text, NO labels, NO logos, NO watermarks.';
const HERO_FROM_DNA_CUE =
 'Solo studio full-body photograph of ONE single centered individual standing alone in a natural front three-quarter pose against a plain solid soft-gray studio backdrop, full single uninterrupted composition, sharp clear face, exact hairstyle, wardrobe, sleeves and proportions identical to the reference subject. Strictly one standalone figure only, no inset views, no collage, no split panels, no text.';

function isCharacterEntity(entity:{id:string;description:string;voice?:string;dna?:Entity['dna']}):boolean{
 if(entity.voice?.trim())return true;
 const probe=`${entity.id} ${entity.description}`;
 const explicitHuman=CHARACTER_ENTITY_RE.test(probe);
 if(PROP_ENTITY_RE.test(probe)&&!explicitHuman)return false;
 return explicitHuman||Boolean(entity.dna?.face||entity.dna?.hair);
}

const DYNAMIC_DRIFT_RE=
 /\b(?:camera|profile|behind|front|facing|move|movement|motion|fast|slow|speed|limb|limbs|humanoid|adult|clone|duplicate|split|collage|speech|mouth|text|photoreal|photorealistic|hands?|eyes?|wings?|dots?)\b/i;

function formatEntityShotLock(entity:Entity,includeAntiDrift=true,driftOverride?:string):{id:string;description:string}{
 const baseRaw=entity.description.trim();
 const base=baseRaw.replace(/[.!?;:\s]+$/,'');
 const rawDrift=driftOverride??(includeAntiDrift?entity.dna?.forbiddenDrift:undefined);
 const drift=rawDrift?.trim().replace(/[.!?;:\s]+$/,'');
 if(!drift||!base||base.toLowerCase().includes(drift.toLowerCase())){
  return {id:entity.id,description:baseRaw};
 }
 return {id:entity.id,description:`${base}; Anti-drift: ${drift}`};
}

function splitAndRankDriftClauses(rawDrift:string):string[]{
 const clauses=rawDrift.split(/[;,\n]+/).map(c=>c.trim().replace(/[.!?;:\s]+$/,'')).filter(Boolean);
 const dynamic:string[]=[];
 const staticFallback:string[]=[];
 for(const clause of clauses){
  if(DYNAMIC_DRIFT_RE.test(clause))dynamic.push(clause);
  else staticFallback.push(clause);
 }
 return [...dynamic,...staticFallback];
}

function fitEntitiesAndCompile(
 activeEntities:Entity[],
 compileWithEntities:(entities:Array<{id:string;description:string}>)=>PromptBudgetResult,
):PromptBudgetResult{
 const driftEntities=activeEntities.map(e=>formatEntityShotLock(e,true));
 const compiledWithDrift=compileWithEntities(driftEntities);
 if(!compiledWithDrift.compacted)return compiledWithDrift;

 const plainEntities=activeEntities.map(e=>formatEntityShotLock(e,false));
 const compiledPlain=compileWithEntities(plainEntities);
 // Only auto-compact anti-drift clauses when anti-drift alone pushed the shot past 1150 chars.
 if(compiledPlain.compacted)return compiledWithDrift;

 const clausePools=activeEntities.map(e=>{
  const drift=e.dna?.forbiddenDrift?.trim();
  if(!drift)return [];
  const baseLower=e.description.toLowerCase();
  return splitAndRankDriftClauses(drift).filter(c=>!baseLower.includes(c.toLowerCase()));
 });
 const chosenClauses:string[][]=activeEntities.map(()=>[]);
 let bestCompiled=compiledPlain;
 let bestEntities=plainEntities;
 const maxRounds=Math.max(0,...clausePools.map(p=>p.length));
 for(let round=0;round<maxRounds;round+=1){
  for(let idx=0;idx<activeEntities.length;idx+=1){
   const clause=clausePools[idx][round];
   if(!clause)continue;
   const nextChosen=[...chosenClauses[idx],clause];
   const candidateEntities=bestEntities.map((ent,j)=>
    j===idx?formatEntityShotLock(activeEntities[j],true,nextChosen.join('; ')):ent,
   );
   const candidateCompiled=compileWithEntities(candidateEntities);
   if(!candidateCompiled.compacted){
    chosenClauses[idx]=nextChosen;
    bestEntities=candidateEntities;
    bestCompiled=candidateCompiled;
   }
  }
 }
 return bestCompiled;
}

function dnaFacetList(entity:Entity):Array<{id:string;description:string}>{
 const d=entity.dna;
 if(!d)return [];
 const pairs:Array<[string,string|undefined]>=[
  ['Identity',d.ageGender],
  ['Face',d.face],
  ['Hair',d.hair],
  ['Wardrobe',d.wardrobe],
  ['Proportions',d.proportions],
  ['Accessories',d.accessories],
  ['Expression',d.personality],
  ['Anti-drift',d.forbiddenDrift],
 ];
 return pairs.filter(([,v])=>Boolean(v?.trim())).map(([k,v])=>({id:k,description:v!.trim()}));
}

function resolveAnchorMode(entity:Entity,intent:Intent):Exclude<AnchorMode,'auto'>{
 if(entity.anchorMode&&entity.anchorMode!=='auto')return entity.anchorMode;
 const dnaCount=dnaFacetList(entity).length;
 if(dnaCount<2)return 'single_hero';
 if(!isCharacterEntity(entity))return 'dna_sheet';
 const feedsR2v=intent.shots.some(s=>s.entityIds.includes(entity.id)&&(s.strategy==='reference'||((!s.strategy||s.strategy==='auto')&&s.boundary!=='morph'&&s.boundary!=='continuous'&&s.boundary!=='extend')));
 return feedsR2v?'dna_sheet_to_hero':'dna_sheet';
}

function countDialogueWords(dialogue:string):number{
 const stripped=dialogue
  .replace(/(?:^|[;\n/])\s*[A-Za-zÀ-ỹ][\wÀ-ỹ\s-]{0,20}:\s*/g,' ')
  .replace(/[“”"'()[\]]/g,' ')
  .trim();
 return stripped?stripped.split(/\s+/).filter(Boolean).length:0;
}

function speakerLabel(entity:{id:string;voice?:string}):string{
 return entity.voice?.trim()?`${entity.id} (${entity.voice.trim()})`:entity.id;
}

function anchorContinuityCue(entity:{id:string;description:string;voice?:string;dna?:Entity['dna']}):string{
 return isCharacterEntity(entity)
  ?'Clean master reference portrait of ONE single subject only, front 3/4 neutral pose, clear face, silhouette and wardrobe details on an uncluttered background; strictly single figure only, NOT a turnaround sheet, no multiple poses, no split panels, no text.'
  :'Clean master reference of ONE exact subject only, sharp material texture, accurate proportions, silhouette and physical details on an uncluttered background, no text.';
}

function boundaryContinuityCue(boundary:string,nextBoundary?:string):string|undefined{
 const cues:string[]=[];
 if(boundary==='continuous')cues.push('Seamless motion carry-over from the starting frame, maintaining exact subject momentum, camera trajectory and lighting.');
 else if(boundary==='extend')cues.push('Direct Extend Forward continuation from the exact ending frame, voice acoustics, lighting and blocking of the prior 8s clip.');
 else if(boundary==='match_cut')cues.push('Match visual geometry, framing scale and centered subject placement across the cut.');
 else if(boundary==='cut_on_action')cues.push('Open mid-motion matching active physical momentum and consistent screen direction.');
 else if(boundary==='whip_pan')cues.push('Enter with a fast directional whip-pan motion blur settling cleanly onto the subject.');
 if(nextBoundary==='whip_pan')cues.push('End shot with a fast directional whip-pan motion blur.');
 return cues.length?cues.join(' '):undefined;
}

export function compileVideoIntent(input:unknown,projectId:string,existing:FlowNode[]=[],existingEdges:FlowEdge[]=[],options:{allowMissingReferenceFallback?:boolean;allowPendingReferenceSource?:boolean;shotVisuals?:ReadonlyMap<string,{visualStart?:string;visualEnd?:string}>}={}){
 requireOk(projectId,'PROJECT_REQUIRED');
 const intent=parseVideoIntent(input),tier=intent.serviceTier??'SERVICE_TIER_INTERMEDIATE',qualityTarget=intent.qualityTarget??'standard';
 const isSquareRequested=intent.aspectRatio==='1:1';
 const effectiveAspect=isSquareRequested?'16:9':intent.aspectRatio;
 const squareSafeCue=isSquareRequested?'Center-framed main subject within a 1:1 square-safe central composition.':undefined;
 const nodes:PlanNode[]=[],edges:PlanEdge[]=[],warnings:string[]=['Model registry is local; actual provider entitlement and visual identity require live verification.'];
 if(isSquareRequested){
  warnings.push('1:1 square video is not natively supported by Google Flow video models; planned 16:9 generation with center-safe 1:1 framing for post-crop.');
 }
 const names=new Set<string>(), refs=new Map<string,string>(), dnaRefs=new Map<string,string>();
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
 const image=(alias:string,text:string,x:number,y:number,anchors:string[]=[],titleOverride?:string,aspectOverride?:string)=>{
  const c=chooseConfig('t2i',aspectOverride??effectiveAspect,tier,undefined,qualityTarget);requireOk(c,'NO_IMAGE_MODEL_FOR_ASPECT');
  const p=prompt(alias+'p',text,x-300,y);add(alias,'t2i',titleOverride??('Keyframe · '+alias),c!,x,y);connect(p,'prompt',alias,'prompt');
  anchors.forEach(r=>connect(r,'image',alias,'references'));return alias;
 };
 const anchorConsumers=intent.shots.filter(s=>s.boundary==='morph'||(s.boundary!=='continuous'&&s.boundary!=='extend'&&s.strategy!=='t2v'));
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
   const mode=resolveAnchorMode(e,intent);
   const dnaFacets=dnaFacetList(e);
   const isChar=isCharacterEntity(e);
   if(intent.shots.length>=2&&isChar&&dnaFacets.length<2){
    warnings.push(`SPARSE_CHARACTER_DNA:${e.id} — strict character "${e.id}" uses only a brief flat description without structured Character DNA (entities[].dna: ageGender, face, hair, wardrobe, proportions, accessories, personality, forbiddenDrift); add structured dna so Stage 1 builds a Studio Character DNA Sheet (close-up face + 3-view turnaround + 4 expressions) and clean single-subject Hero Ref.`);
   }
   if(mode==='dna_sheet_to_hero'){
    const dnaAlias=alias+'_dna';
    const dnaPrompt=compileShotPrompt({
     core:[e.description],
     style:intent.style,
     entities:dnaFacets,
     continuity:isChar?DNA_SHEET_CHAR_CUE:DNA_SHEET_PROP_CUE,
     isStillKeyframe:true,
    });
    if(dnaPrompt.compacted)warnings.push(dnaAlias+': Character DNA sheet descriptors were auto-compacted to stay within Flow\'s 1150-char prompt limit.');
    image(dnaAlias,dnaPrompt.text,180,refs.size*340,[],'DNA Sheet · '+e.id,'16:9');
    const heroPrompt=compileShotPrompt({
     core:[e.description],
     style:intent.style,
     entities:dnaFacets.slice(0,4),
     continuity:HERO_FROM_DNA_CUE,
     isStillKeyframe:true,
    });
    if(heroPrompt.compacted)warnings.push(alias+': Hero reference descriptors were auto-compacted to stay within Flow\'s 1150-char prompt limit.');
    image(alias,heroPrompt.text,560,refs.size*340,[dnaAlias],'Hero Ref · '+e.id,effectiveAspect);
    dnaRefs.set(e.id,dnaAlias);
    warnings.push('Prepare and review generated Character DNA Sheet and single-subject Hero Ref for '+e.id+' in Stage 1 before rendering video.');
   }else if(mode==='dna_sheet'){
    const dnaPrompt=compileShotPrompt({
     core:[e.description],
     style:intent.style,
     entities:dnaFacets,
     continuity:isChar?DNA_SHEET_CHAR_CUE:DNA_SHEET_PROP_CUE,
     isStillKeyframe:true,
    });
    if(dnaPrompt.compacted)warnings.push(alias+': Character/Prop DNA sheet descriptors were auto-compacted to stay within Flow\'s 1150-char prompt limit.');
    image(alias,dnaPrompt.text,360,refs.size*340,[],'DNA Sheet · '+e.id,'16:9');
    dnaRefs.set(e.id,alias);
    warnings.push('Prepare and review generated DNA Sheet '+e.id+' before relying on strict visual continuity.');
   }else{
    const anchorPrompt=compileShotPrompt({
     core:[e.description],
     style:intent.style,
     entities:dnaFacets,
     continuity:anchorContinuityCue(e),
     isStillKeyframe:true,
    });
    if(anchorPrompt.compacted)warnings.push(alias+': anchor style/descriptor was auto-compacted to stay within Flow\'s 1150-char prompt limit.');
    image(alias,anchorPrompt.text,360,refs.size*340);
    warnings.push('Prepare and review generated identity reference '+e.id+' before relying on strict visual continuity.');
   }
  }
  refs.set(e.id,alias);
 }
 const isCookingWorkflow=intent.shots.length>1&&COOKING_INTENT_RE.test(intent.genre+' '+(intent.style??'')+' '+intent.shots.map(s=>s.action+' '+(s.environment??'')).join(' '));
 const methods:string[]=[],clips:string[]=[],generationDurations:number[]=[];
 const spokenEntityIds=new Set<string>();
 for(const [index,s] of intent.shots.entries()){
  const a='shot'+index,y=(refs.size+index)*340,x=1140+index*40;
  const entities=s.entityIds.map(id=>intent.entities.find(e=>e.id===id)!);
  const anchors=[...new Set(s.entityIds.flatMap(id=>refs.has(id)?[refs.get(id)!]:[]))];
  const keyframeAnchors=[...new Set(s.entityIds.flatMap(id=>dnaRefs.has(id)?[dnaRefs.get(id)!]:refs.has(id)?[refs.get(id)!]:[]))];
  if(s.boundary==='morph'||(s.boundary!=='continuous'&&s.boundary!=='extend'&&s.strategy!=='t2v'))requireOk(anchors.length<=3,'REFERENCE_LIMIT_UNVERIFIED: more than 3 required anchors');
  if(intent.shots.length>1&&s.audio&&/\b(bgm|background music|soundtrack|score|melody|nhạc nền|giai điệu|nhạc du dương|nhạc acoustic)\b/i.test(s.audio.replace(NEGATED_BGM_RE,''))){
   warnings.push(s.id+': avoid per-shot background music/melody in multi-shot videoConcat workflows; keep shot audio to SFX/ASMR/dialogue and mix BGM in post.');
  }
  let method='t2v',c:Config|undefined, start:string|undefined,end:string|undefined;
  const activeEntities=entities.filter(e=>e.consistency!=='off');
  const visibleChars=activeEntities.filter(e=>isCharacterEntity(e)||Boolean(s.speakerIds?.includes(e.id)));
  const hasDialogue=Boolean(s.dialogue?.trim())||Boolean(s.speakerIds?.length)||QUOTED_SPEECH_RE.test(s.action)||VN_SPEECH_RE.test(s.action)||QUOTED_SPEECH_RE.test(s.audio??'')||VN_SPEECH_RE.test(s.audio??'');
  let lipSyncDirective:string|undefined;
  if(s.speakerIds!==undefined){
   for(const spId of s.speakerIds)spokenEntityIds.add(spId);
   if(s.speakerIds.length===0){
    if(visibleChars.length>0){
     lipSyncDirective='All visible characters ('+visibleChars.map(e=>e.id).join(', ')+') stay completely closed-mouth with silent expression only, no speech.';
    }
   }else if(s.speakerIds.length===1){
    const sp=entities.find(e=>e.id===s.speakerIds![0])!;
    const silentOthers=visibleChars.filter(e=>e.id!==sp.id).map(e=>e.id);
    lipSyncDirective=silentOthers.length
     ?`Natural lip-sync strictly on ${speakerLabel(sp)}; ${silentOthers.join(', ')} ${silentOthers.length===1?'remains':'remain'} completely closed-mouth reacting silently, no overlapping speech.`
     :`Natural lip-sync matched strictly to ${speakerLabel(sp)} with clear natural mouth movement, no overlapping speech.`;
   }else if(s.speakerIds.length===2){
    const spA=entities.find(e=>e.id===s.speakerIds![0])!;
    const spB=entities.find(e=>e.id===s.speakerIds![1])!;
    const silentOthers=visibleChars.filter(e=>e.id!==spA.id&&e.id!==spB.id).map(e=>e.id);
    lipSyncDirective=`Natural alternating lip-sync with a 1-second closed-mouth pause between turns: ${speakerLabel(spA)} speaks first while ${spB.id} stays closed-mouth, then ${spA.id} closes mouth before ${speakerLabel(spB)} replies${silentOthers.length?`; ${silentOthers.join(', ')} stay completely closed-mouth`:''}; no overlapping speech.`;
   }else{
    const labels=s.speakerIds.map(id=>speakerLabel(entities.find(e=>e.id===id)!));
    lipSyncDirective=`Sequential non-overlapping lip-sync in strict turn order (${labels.join(' -> ')}) with silent closed-mouth listeners between turns.`;
    warnings.push(`TOO_MANY_SPEAKERS_PER_SHOT:${s.id} — ${s.speakerIds.length} speakers in one ${s.durationSeconds}s shot degrades native Veo/Omni lip-sync; prefer 1 speaker per 8s shot (max 2 alternating with 1s pause) or split into a boundary="extend" 16s pair.`);
   }
  }else if(hasDialogue){
   if(visibleChars.length===1){
    const sp=visibleChars[0];
    spokenEntityIds.add(sp.id);
    lipSyncDirective=`Natural lip-sync matched strictly to ${speakerLabel(sp)} with clear natural mouth movement, no overlapping speech.`;
   }else if(visibleChars.length>=2){
    warnings.push(`UNSPECIFIED_LIPSYNC_SPEAKER:${s.id} — multi-character dialogue shot does not specify speakerIds; declare speakerIds (1 speaker or max 2 alternating with 1s pause) so Veo locks lip-sync to the speaker and keeps listeners closed-mouth.`);
    lipSyncDirective='Natural lip-sync strictly on the active speaker only; non-speaking characters remain completely closed-mouth reacting silently, no overlapping speech.';
   }
  }
  if(s.dialogue?.trim()){
   const wordCount=countDialogueWords(s.dialogue);
   const maxWords=Math.max(8,Math.floor(s.durationSeconds*3)-(s.speakerIds&&s.speakerIds.length>=2?3:0));
   if(wordCount>maxWords){
    warnings.push(`DIALOGUE_TOO_LONG_FOR_DURATION:${s.id} — dialogue has ${wordCount} words in ${s.durationSeconds}s (recommended <= ${maxWords} words for crisp lip-sync with reaction beat); shorten the line or chain a boundary="extend" 8s continuation.`);
   }
  }
  const transitionCue=boundaryContinuityCue(s.boundary,intent.shots[index+1]?.boundary);
  const rawShotProbe=`${intent.style??''} ${s.camera??''} ${s.action} ${s.environment??''}`;
  const cookingFrameGuard=isCookingWorkflow&&!/\bno\s+tripod\b/i.test(rawShotProbe)
   ?'No tripod, no camera gear, no hands from opposite sides.'
   :undefined;
  const cleanFrameDialogueGuard=hasDialogue&&!NO_SUBTITLE_RE.test(`${s.action} ${s.audio??''}`)
   ?'Clean frame, no subtitles, no on-screen text, no narrator voiceover.'
   :undefined;
  const cookingAudio=isCookingWorkflow
   ?(/\bno\s+(?:background\s+)?music\b|không\s+nhạc\s+nền/i.test(s.audio??'')
     ?s.audio
     :[s.audio,'Pure natural kitchen ASMR sound only, NO background music, NO voiceover.'].filter(Boolean).join(' '))
   :intent.shots.length>1
     ?(/\bno\s+(?:background\s+)?music\b|không\s+nhạc\s+nền/i.test(s.audio??'')
       ?s.audio
       :[s.audio,hasDialogue?'Consistent quiet natural room ambience and clean spoken dialogue only, NO background music, NO sudden stock laughter.':'Consistent quiet natural room ambience and diegetic sound only, NO background music, NO sudden stock laughter.'].filter(Boolean).join(' '))
     :s.audio;
  const visual=options.shotVisuals?.get(s.id);
  const stateCue=[visual?.visualStart?'Opening visible state: '+visual.visualStart:undefined,visual?.visualEnd?'Ending visible state: '+visual.visualEnd:undefined].filter(Boolean).join('. ');
  const shotContinuity=[transitionCue,squareSafeCue,cookingFrameGuard,cleanFrameDialogueGuard,stateCue].filter(Boolean).join(' ')||undefined;
  const compiledShot=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({
   camera:s.camera,
   core:[s.action],
   spatial:s.spatial,
   environment:s.environment,
   lighting:s.lighting,
   dialogue:s.dialogue,
   lipSync:lipSyncDirective,
   audio:cookingAudio,
   style:intent.style,
   entities:shotEntities,
   continuity:shotContinuity,
  }));
  if(compiledShot.compacted)warnings.push(s.id+': entity/style descriptors were auto-compacted to stay within Flow\'s 1150-char prompt limit.');
  const text=compiledShot.text;
  if(s.boundary==='morph'){
   method='interpolation';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);
   requireOk(c,'INTERPOLATION_DURATION_UNSUPPORTED');
   const morphCue=[squareSafeCue,'Full-bleed edge-to-edge frame with no white borders, letterbox bars, decorative frames, or text.'].filter(Boolean).join(' ');
   const startRes=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({camera:s.camera,core:[s.startFrame,visual?.visualStart],spatial:s.spatial,environment:s.environment,lighting:s.lighting,style:intent.style,entities:shotEntities,continuity:morphCue,isStillKeyframe:true}));
   const endRes=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({camera:s.camera,core:[s.endFrame,visual?.visualEnd],spatial:s.spatial,environment:s.environment,lighting:s.lighting,style:intent.style,entities:shotEntities,continuity:morphCue,isStillKeyframe:true}));
   start=image(a+'start',startRes.text,x-330,y,keyframeAnchors);
   end=image(a+'end',endRes.text,x-330,y+165,keyframeAnchors.length?keyframeAnchors:[start]);
  }else if(s.boundary==='extend'){
   method='extend';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,`EXTEND_UNSUPPORTED — Extend Forward supports up to 8s per segment (got ${s.durationSeconds}s); use durationSeconds=8 for an 8s+8s=16s extend pair or boundary="hard_cut".`);
   c={...c!,mode:'Extend Forward'};
   requireOk(clips.length>0,'PREVIOUS_CLIP_REQUIRED');
   const prev=intent.shots[index-1];
   requireOk(generationDurations[index-1]===prev.durationSeconds,`EXTEND_AFTER_TRIM_UNSUPPORTED — ${s.id} cannot chain boundary="extend" after ${prev.id} because ${prev.id} is trimmed (${prev.durationSeconds}s < generated ${generationDurations[index-1]}s); set ${prev.id}.durationSeconds=${generationDurations[index-1]} or use boundary="hard_cut".`);
   requireOk(entities.filter(e=>e.consistency==='strict').every(e=>prev.entityIds.includes(e.id)),`EXTEND_NEW_STRICT_ENTITY_UNSUPPORTED — ${s.id} introduces a strict entity not in ${prev.id}.entityIds; use boundary="hard_cut" or strategy="keyframe_i2v".`);
  }else if(s.boundary==='continuous'){
   method='i2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'CONTINUATION_UNSUPPORTED');
   requireOk(clips.length>0,'PREVIOUS_CLIP_REQUIRED');
   const prev=intent.shots[index-1];
   requireOk(generationDurations[index-1]===prev.durationSeconds,`CONTINUATION_AFTER_TRIM_UNSUPPORTED — ${s.id} cannot chain boundary="continuous" after ${prev.id} because ${prev.id} is trimmed (${prev.durationSeconds}s < generated ${generationDurations[index-1]}s); set ${prev.id}.durationSeconds=${generationDurations[index-1]} or use boundary="hard_cut".`);
   requireOk(entities.filter(e=>e.consistency==='strict').every(e=>prev.entityIds.includes(e.id)),`CONTINUATION_NEW_STRICT_ENTITY_UNSUPPORTED — ${s.id} introduces a strict entity not in ${prev.id}.entityIds; use boundary="hard_cut" or strategy="keyframe_i2v".`);
   start=add(a+'frame','videoLastFrame','Last Frame · '+s.id,{},x-330,y);connect(clips[clips.length-1],'video',start,'video');
   if(anchors.length)warnings.push(s.id+': last-frame continuation carries identity via actual frame and canonical descriptor; additional independent anchors are not bound to i2v.');
  }else if(s.strategy==='t2v'){
   method='t2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'T2V_DURATION_UNSUPPORTED');
  }else if(s.strategy==='keyframe_i2v'){
   method='i2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'KEYFRAME_I2V_UNSUPPORTED');
   const keyPrompt=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({
    camera:s.camera,
    core:[visual?.visualStart??s.action],
    spatial:s.spatial,
    environment:s.environment,
    lighting:s.lighting,
    style:intent.style,
    entities:shotEntities,
    continuity:[
     activeEntities.some(isCharacterEntity)
      ?'Composed starting keyframe locking exact subject placement, wardrobe and environment before motion, full-bleed edge-to-edge with no white borders, letterbox bars, decorative frames, or text.'
      :'Composed starting keyframe locking exact subject placement, physical surface details and environment before motion, full-bleed edge-to-edge with no white borders, letterbox bars, decorative frames, or text.',
     squareSafeCue,
    ].filter(Boolean).join(' '),
    isStillKeyframe:true,
   }));
   start=image(a+'key',keyPrompt.text,x-330,y,keyframeAnchors);
  }else if(s.strategy==='reference'||anchors.length){
   if(s.strategy==='reference')requireOk(anchors.length>0,'REFERENCE_REQUIRES_STRICT_ENTITY');
   method='reference';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);
   if(!c){
    method='i2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'STRICT_IDENTITY_UNSUPPORTED');
    const keyPrompt=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({
     camera:s.camera,
     core:[visual?.visualStart??s.action],
     spatial:s.spatial,
     environment:s.environment,
     lighting:s.lighting,
     style:intent.style,
     entities:shotEntities,
     continuity:['Single still keyframe before the motion, full-bleed edge-to-edge with no white borders, letterbox bars, decorative frames, or text.',squareSafeCue].filter(Boolean).join(' '),
     isStillKeyframe:true,
    }));
    start=image(a+'key',keyPrompt.text,x-330,y,keyframeAnchors);
   }
  }else{c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'T2V_DURATION_UNSUPPORTED');}
  const actual=Number.parseInt(c!.duration,10);
  requireOk(Number.isFinite(actual)&&actual>=s.durationSeconds,'UNSUPPORTED_GENERATION_DURATION');
  if(actual>s.durationSeconds&&intent.shots.length===1)throw new Error('SINGLE_CLIP_TRIM_UNSUPPORTED: minimum standalone Google Flow clip duration is '+actual+'s; use '+actual+'-15s or plan multiple shots with Stitch.');
  if(intent.shots.length>1&&actual>s.durationSeconds)warnings.push(s.id+': generate '+actual+'s, use '+s.durationSeconds+'s in Stitch.');
  prompt(a+'p',text,x-330,y+110);add(a,method,s.id+' · '+s.action.slice(0,55),c!,x,y);connect(a+'p','prompt',a,'prompt');
  if(method==='reference')anchors.forEach(r=>connect(r,'image',a,'references'));
  if(method==='i2v')connect(start!,'image',a,'image');
  if(method==='extend')connect(clips[clips.length-1],'video',a,'video');
  if(method==='interpolation'){connect(start!,'image',a,'startImage');connect(end!,'image',a,'endImage');}
  if(index>0&&s.boundary==='hard_cut'&&/(?:one.?shot|continuous|seamless|liền mạch|tiếp nối|from previous frame)/i.test((s.action+' '+(s.camera||'')).toLowerCase())){warnings.push(s.id+': action/camera implies continuous motion but boundary is hard_cut; consider boundary="continuous" for videoLastFrame->i2v or boundary="extend" for 16s Extend Forward.');}
  if(refs.size>0&&method==='t2v'&&anchors.length===0&&s.boundary!=='continuous'&&s.boundary!=='extend'){warnings.push(s.id+': unanchored t2v shot inside a character/anchor-driven workflow risks wardrobe/sleeve/table/prop drift; bind relevant strict entityIds or use strategy="keyframe_i2v" with matching sleeve, surface, lighting, and cooked-dish details.');}
  const lightWeatherProbe=`${s.lighting??''} ${s.environment??''} ${s.action} ${intent.style??''}`.toLowerCase();
  if(/\b(?:golden\s+hour|bright\s+sunlight|harsh\s+noon\s+sun|sunny\s+midday)\b/i.test(lightWeatherProbe)&&/\b(?:heavy\s+downpour|torrential\s+rain|pitch\s+dark|midnight|blizzard|thick\s+storm\s+night)\b/i.test(lightWeatherProbe)){
   warnings.push(`CONFLICTING_LIGHTING_WEATHER:${s.id} — shot mixes contradictory lighting and weather/time cues; align lighting with the physical scene so Google Flow Veo renders consistent light.`);
  }
  const camProbe=`${s.camera??''} ${s.action}`.toLowerCase();
  const camMoveMatches=[
   /\bdolly\s*(?:in|out|zoom|back|forward)\b/i,
   /\borbit(?:ing)?\b|\b360[- ]?degree\b/i,
   /\b(?:whip\s+)?pan\s*(?:left|right|across)\b/i,
   /\btilt\s*(?:up|down)\b/i,
   /\bcrane\s*(?:up|down|shot)\b|\bjib\b/i,
   /\bzoom\s*(?:in|out)\b/i,
   /\bdrone\s+(?:fly[- ]?through|pull[- ]?back|sweep)\b/i,
  ].filter(re=>re.test(camProbe)).length;
  if(camMoveMatches>=2){
   warnings.push(`MULTI_CAMERA_MOVE_IN_SHOT:${s.id} — shot stacks ${camMoveMatches} distinct camera movements in one ${s.durationSeconds}s Google Flow clip; keep at most 1 smooth camera move per clip or split into separate shots.`);
  }
  const buzzwordProbe=`${s.action} ${s.lighting??''} ${s.camera??''} ${intent.style??''}`;
  const buzzwords=new Set((buzzwordProbe.match(/\b(?:epic|stunning|masterpiece|ultra\s*hd|8k|gorgeous|perfect|awesome|incredible|film[- ]look|high\s+quality|award[- ]winning)\b/gi)??[]).map(w=>w.toLowerCase()));
  if(buzzwords.size>=3){
   warnings.push(`ABSTRACT_BUZZWORD_OVERLOAD:${s.id} — shot uses ${buzzwords.size} abstract buzzwords (${[...buzzwords].slice(0,5).join(', ')}); replace vague adjectives with concrete physical lighting, lens, texture, and action cues tailored for Google Flow.`);
  }
  clips.push(a);methods.push(method);generationDurations.push(actual);
 }
 if(intent.shots.length>1){
  for(const spId of spokenEntityIds){
   const ent=intent.entities.find(e=>e.id===spId);
   if(ent&&!ent.voice?.trim()){
    warnings.push(`MISSING_VOICE_PROFILE:${ent.id} — speaking character "${ent.id}" has no canonical voice profile; set entities[].voice (region/accent, age, timbre, pace) so voice stays consistent across shots.`);
   }
  }
 }
 const strictIds=intent.entities.filter(e=>e.consistency==='strict').map(e=>e.id);
 if(strictIds.length>=2&&intent.shots.length>=3&&intent.shots.every(s=>strictIds.every(id=>s.entityIds.includes(id)))){warnings.push('All shots bind every strict entity; verify whether solo shots should list only on-screen entityIds for cleaner identity consistency.');}
 if(intent.shots.length>=3&&refs.size===1&&methods.every(m=>m==='reference')&&/(?:cook|recipe|tutorial|how.?to|process|step|diy|timelapse|transform|nấu|ẩm thực|món ăn|hướng dẫn|quy trình|biến hình)/i.test(intent.genre+' '+(intent.style??'')+' '+intent.shots.map(s=>s.action).join(' '))){
  warnings.push('All shots in this process/transformation video share one static reference anchor; consider mixing strategy="t2v", strategy="keyframe_i2v", boundary="continuous", or boundary="morph" so early stages are not locked to the final state.');
 }
 if(isCookingWorkflow&&intent.shots.length>=5&&!intent.shots.some(s=>s.boundary==='continuous')){
  warnings.push('Multi-shot cooking workflow has no boundary="continuous" (videoLastFrame->i2v) chains; chain same-space wok/pan stages and plating->hero shots with boundary="continuous" for consistent cookware and dish progression.');
 }
 const narrativeProbe=`${intent.genre} ${intent.style??''} ${intent.shots.map(s=>s.action).join(' ')}`;
 const isPureSceneryOrAbstract=/\b(?:landscape|scenery|montage|abstract|timelapse|time-lapse|nature|b-roll|architecture|phong cảnh|thiên nhiên|kiến trúc)\b/i.test(intent.genre+' '+(intent.style??''))&&!CHARACTER_ENTITY_RE.test(narrativeProbe);
 if(!isCookingWorkflow&&!isPureSceneryOrAbstract&&intent.shots.length>=2&&refs.size===0&&(CHARACTER_ENTITY_RE.test(narrativeProbe)||/\b(?:story|drama|short\s*film|narrative|family|emotional|romance|comedy|sitcom|commercial|ad|product|animation|anime|phim|câu\s*chuyện|cảm\s*động|gia\s*đình|quảng\s*cáo|hoạt\s*hình)\b/i.test(intent.genre+' '+(intent.style??'')))){
  warnings.push('NO_STRICT_ANCHOR_IN_NARRATIVE: this multi-shot story/character/product workflow has 0 strict anchors, so every shot risks drifting faces, outfits, and props; declare 1-2 consistency="strict" entities (with exact face, hair, outfit & sleeves or product materials) and bind them across shots before building.');
 }
 const hasCharacterAnchor=intent.entities.some(e=>e.consistency==='strict'&&refs.has(e.id)&&isCharacterEntity(e));
 if(!isCookingWorkflow&&hasCharacterAnchor&&intent.shots.length>=3&&!intent.shots.some(s=>/\b(?:close[- ]?up|cu\b|ecu\b|macro|intimate|eyes|gaze|eyeline|reaction|expression|portrait|tight\s+shot|cận\s*cảnh|ánh\s*mắt|biểu\s*cảm)\b/i.test(`${s.camera??''} ${s.action}`))){
  warnings.push('MISSING_EMOTIONAL_CLOSEUP: this 3+ shot character film has no close-up reaction/eyeline beat; add at least one intimate close-up on the character\'s eyes or subtle expression so the story lands emotionally.');
 }
 let target=clips[0];
 if(clips.length>1){
  const cross=intent.shots[1].boundary==='crossfade';
  // Extend Forward outputs carry source lineage (`segments: [source, extension, ...]`),
  // so Stitch connects only each chain's terminal video node while clipDurationsSeconds
  // preserves every expanded shot duration in order.
  const stitchInputs=clips.filter((_,i)=>intent.shots[i+1]?.boundary!=='extend');
  target=add('timeline','videoConcat','Stitch · '+intent.durationSeconds+'s',{transition:cross?'crossfade':'cut',transitionDuration:cross?(intent.crossfadeSeconds??0.5)+'s':'0s',fps:String(intent.fps??24),expectedClipCount:String(stitchInputs.length),clipDurationsSeconds:JSON.stringify(intent.shots.map(s=>s.durationSeconds)),audioCrossfadeSeconds:'0.2',normalizeAudioLoudness:'true'},2100,refs.size*340);
  stitchInputs.forEach(c=>connect(c,'video',target,'videos'));
 }
 add('download','download','Final Download',{},2450,refs.size*340);connect(target,'video','download','media');
 requireOk(nodes.length<=100&&edges.length<=300,'PLAN_GRAPH_LIMIT');
 const issues=validateCompiledDag(nodes,edges,existing);
 requireOk(!issues.length,'COMPILED_DAG_INVALID:'+(issues[0]?.code??''));
 const descriptor={genre:intent.genre,targetDurationSeconds:intent.durationSeconds,aspectRatio:effectiveAspect,fps:intent.fps??24,
  shots:intent.shots.map((s,i)=>({id:s.id,alias:clips[i],method:methods[i],durationSeconds:s.durationSeconds,boundary:s.boundary}))};
 return {nodes,edges,methods,warnings,targetDurationSeconds:intent.durationSeconds,shotCount:intent.shots.length,descriptor,atomic:true as const};
}
