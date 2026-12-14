import { palette } from '../../ui/studio/model';
import { runtimeCapabilityMatrix } from '../../ui/studio/capabilities';
import { checkNodeConnectionSemantics, nodePortCatalog, portTypesCompatible } from '../../ui/studio/ports';
import type { FlowNode, FlowEdge } from '../../ui/studio/model';
import { buildRunModePlan, type RunReceipt } from '../../ui/studio/workflowRunMode';
import { parseVideoIntent, requireOk, type AnchorMode, type Entity, type Intent, type Shot } from './workflowIntentParser';
import { chooseConfig, type Config } from './CapabilityResolver';
import { canonical, compileShotPrompt, type PromptBudgetResult } from './PromptCompiler';
import { detectPromptContradictions, type PromptContradiction, type PromptRole } from './PromptContradictionDetector';
import { resolveGenreProfile } from '../genre/GenreIntelligence';
import { validateCanonAgainstIntentLock, type CreativeBriefLock } from '../brief/CreativeBriefLock';
import {
 composeKeyframeInitialStateClause,
 isObjectLedgerEntry,
 isObjectStateLedger,
 type ObjectLedgerEntry,
} from '../screenplay/ObjectStateLedger';
import { validateCompiledDag } from '../DirectorWorkflowArchitect';
import { checkDocumentedNodeCapability } from '../knowledge/flowCapabilitySnapshot';
export { parseVideoIntent } from './workflowIntentParser';
type PlanNode={alias:string;kind:string;title:string;config:Config;x:number;y:number};
type PlanEdge={source:string;sourceHandle:string;target:string;targetHandle:string};
export type CompiledPromptContradiction={nodeAlias:string;shotId?:string;promptRole:PromptRole;contradiction:PromptContradiction};

const STYLIZED_MEDIUM_EXTRACT_RE =
 /\b(?:3d\s*anime|2d\s*anime|claymation|stop[- ]motion|stylized\s*3d(?:\s+animat(?:ion|ed)|\s+pixar(?:-like)?)?|cel[- ]shaded(?:\s+anime)?)\b/i;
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

const isPromptBudgetError=(err:unknown):err is Error=>err instanceof Error&&err.message.startsWith('PROMPT_BUDGET_EXCEEDED');

function rethrowWithPromptLabel(err:unknown,label?:string):never{
 if(label&&isPromptBudgetError(err)){
  const msg=err.message;
  throw new Error(msg.includes(`[${label}]`)?msg:msg.replace(/^PROMPT_BUDGET_EXCEEDED:\s*/,`PROMPT_BUDGET_EXCEEDED: [${label}] `));
 }
 throw err;
}

function fitEntitiesAndCompile(
 activeEntities:Entity[],
 compileWithEntities:(entities:Array<{id:string;description:string}>)=>PromptBudgetResult,
 contextLabel?:string,
):PromptBudgetResult{
 const driftEntities=activeEntities.map(e=>formatEntityShotLock(e,true));
 let compiledWithDrift:PromptBudgetResult|undefined;
 let driftThrew=false;
 try{
  compiledWithDrift=compileWithEntities(driftEntities);
  if(!compiledWithDrift.compacted)return compiledWithDrift;
 }catch(err){
  if(!isPromptBudgetError(err))throw err;
  driftThrew=true;
 }

 const plainEntities=activeEntities.map(e=>formatEntityShotLock(e,false));
 let compiledPlain:PromptBudgetResult;
 try{
  compiledPlain=compileWithEntities(plainEntities);
 }catch(err){
  if(compiledWithDrift)return compiledWithDrift;
  return rethrowWithPromptLabel(err,contextLabel);
 }
 // If full drift compiled cleanly into budget and plain still needed compaction, keep the drift-bearing result.
 if(!driftThrew&&compiledWithDrift&&compiledPlain.compacted)return compiledWithDrift;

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
   try{
    const candidateCompiled=compileWithEntities(candidateEntities);
    if(!candidateCompiled.compacted||driftThrew){
     chosenClauses[idx]=nextChosen;
     bestEntities=candidateEntities;
     bestCompiled=candidateCompiled;
    }
   }catch(err){
    if(!isPromptBudgetError(err))throw err;
   }
  }
 }
 return bestCompiled;
}

function dnaFacetList(entity:Entity,includeAntiDrift=true,driftOverride?:string):Array<{id:string;description:string}>{
 const d=entity.dna;
 if(!d)return [];
 const driftVal=driftOverride??(includeAntiDrift?d.forbiddenDrift:undefined);
 const pairs:Array<[string,string|undefined]>=[
  ['Identity',d.ageGender],
  ['Face',d.face],
  ['Hair',d.hair],
  ['Wardrobe',d.wardrobe],
  ['Proportions',d.proportions],
  ['Accessories',d.accessories],
  ['Expression',d.personality],
  ['Anti-drift',driftVal],
 ];
 return pairs.filter(([,v])=>Boolean(v?.trim())).map(([k,v])=>({id:k,description:v!.trim()}));
}

function fitDnaFacetsAndCompile(
 entity:Entity,
 compileWithFacets:(facets:Array<{id:string;description:string}>)=>PromptBudgetResult,
 contextLabel?:string,
):PromptBudgetResult{
 const fullFacets=dnaFacetList(entity,true);
 let compiledFull:PromptBudgetResult|undefined;
 let fullThrew=false;
 try{
  compiledFull=compileWithFacets(fullFacets);
  if(!compiledFull.compacted)return compiledFull;
 }catch(err){
  if(!isPromptBudgetError(err))throw err;
  fullThrew=true;
 }

 const plainFacets=dnaFacetList(entity,false);
 let compiledPlain:PromptBudgetResult|undefined;
 let activePlainFacets=plainFacets;
 let facetsTrimmed=false;
 try{
  compiledPlain=compileWithFacets(plainFacets);
 }catch(err){
  if(!isPromptBudgetError(err))throw err;
  if(compiledFull)return compiledFull;
  // Progressive fallback: keep core entity description and pack highest-signal DNA facets that fit.
  let baseCompiled:PromptBudgetResult;
  try{
   baseCompiled=compileWithFacets([]);
  }catch(baseErr){
   return rethrowWithPromptLabel(baseErr,contextLabel);
  }
  const priorityOrder=['Face','Wardrobe','Hair','Identity','Proportions','Accessories','Expression'];
  const orderedPlain=[...plainFacets].sort((a,b)=>{
   const ai=priorityOrder.indexOf(a.id), bi=priorityOrder.indexOf(b.id);
   return (ai<0?99:ai)-(bi<0?99:bi);
  });
  const packed:Array<{id:string;description:string}>=[];
  let bestPacked=baseCompiled;
  for(const facet of orderedPlain){
   try{
    const candidate=compileWithFacets([...packed,facet]);
    packed.push(facet);
    bestPacked=candidate;
   }catch(facetErr){
    if(!isPromptBudgetError(facetErr))throw facetErr;
   }
  }
  activePlainFacets=packed;
  facetsTrimmed=packed.length<plainFacets.length;
  compiledPlain={...bestPacked,compacted:true};
 }
 if(!fullThrew&&compiledFull&&compiledPlain.compacted)return compiledFull;

 const rawDrift=entity.dna?.forbiddenDrift?.trim();
 if(!rawDrift)return compiledPlain;
 const ranked=splitAndRankDriftClauses(rawDrift);
 const chosen:string[]=[];
 let best=compiledPlain;
 for(const clause of ranked){
  const nextChosen=[...chosen,clause];
  const nextFacets=[...activePlainFacets,{id:'Anti-drift',description:nextChosen.join('; ')}];
  try{
   const candidate=compileWithFacets(nextFacets);
   if(!candidate.compacted||fullThrew){
    chosen.push(clause);
    best=facetsTrimmed?{...candidate,compacted:true}:candidate;
   }
  }catch(err){
   if(!isPromptBudgetError(err))throw err;
  }
 }
 return best;
}

function resolveEffectiveMediumLock(intent:Intent,shot?:Shot):string|undefined{
 const explicit=shot?.mediumLock?.trim()||intent.mediumLock?.trim();
 if(explicit)return explicit;
 const probe=[
  intent.style,
  intent.genre,
  ...(intent.hardConstraints??[]),
  ...(shot?.hardConstraints??[]),
 ].filter(Boolean).join(' ');
 const match=probe.match(STYLIZED_MEDIUM_EXTRACT_RE);
 return match?match[0].trim():undefined;
}

const KEYFRAME_CONTAINMENT_RE =
 /\b(?:every\s+|all\s+)?(?:raw\s+|cut\s+|diced\s+|sliced\s+|chopped\s+|fresh\s+|folded\s+|unfolded\s+|marinated\s+|whole\s+)*(?:[A-Za-z][A-Za-z0-9-]*\s+){0,3}(?:chicken|beef|pork|meat|fish|shrimp|tofu|eggs?|garlic|chili|lemongrass|ginger|onion|scallions?|vegetables?|noodles|rice|sauce|seasoning|marinade|liquid|water|broth|oil|paper|origami|sheet|pieces?|chunks?|slices?|ingredients?)(?:\s+(?:pieces?|chunks?|slices?|strips?|cubes?))?\s+(?:is\s+|are\s+)?(?:already\s+)?(?:resting\s+|sitting\s+|placed\s+|arranged\s+)?(?:inside|within)\s+(?:the\s+|a\s+|an\s+)?(?:[A-Za-z0-9-]+\s+){0,4}(?:bowl|cup|mug|jar|dish|plate|tray|wok|pan|skillet|pot|basket|box|drawer|container)\b/gi;
const KEYFRAME_EMPTY_SURFACE_RE =
 /\b(?:(?:the|a)\s+)?(?:[\w-]+\s+){0,2}(?:cutting\s+board|chopping\s+board|board|bowl|cup|plate|table|counter)\s+is\s+(?:completely\s+|strictly\s+)?empty\b|\bempty\s+(?:cutting\s+board|chopping\s+board)\b/gi;
const KEYFRAME_VESSEL_MATERIAL_RE =
 /\b(?:(?:clear|transparent|frosted|opaque|small|large)\s+){0,2}(?:glass|ceramic|porcelain|stoneware|wooden|bamboo|oak|stainless[- ]steel|cast[- ]iron|metal|copper|clay|plastic)\s+(?:[\w-]+\s+){0,2}(?:bowl|cup|mug|jar|dish|plate|tray|cutting\s+board|chopping\s+board|board|wok|pan|skillet|pot|basket|mat|box|container)s?\b/gi;

function normalizeLedgerEntries(rawEntries:unknown[]):ObjectLedgerEntry[]{
 const out:ObjectLedgerEntry[]=[];
 for(let i=0;i<rawEntries.length;i+=1){
  const item=rawEntries[i];
  if(!item||typeof item!=='object'||Array.isArray(item))continue;
  if(isObjectLedgerEntry(item)){
   out.push(item);
   continue;
  }
  const rec=item as Record<string,unknown>;
  const id=typeof rec.id==='string'&&rec.id.trim()?rec.id.trim():`obj_${i}`;
  const label=typeof rec.label==='string'&&rec.label.trim()?rec.label.trim():typeof rec.identity==='string'&&rec.identity.trim()?rec.identity.trim():id;
  const identity=typeof rec.identity==='string'&&rec.identity.trim()?rec.identity.trim():label;
  const container=typeof rec.container==='string'&&rec.container.trim()?rec.container.trim():undefined;
  const location=typeof rec.location==='string'&&rec.location.trim()?rec.location.trim():container?`inside ${container}`:'center';
  const processingState=typeof rec.processingState==='string'&&rec.processingState.trim()?rec.processingState.trim():'ready';
  const candidate:ObjectLedgerEntry={
   id,
   label,
   identity,
   location,
   processingState,
   ...(container?{container}:{}),
   ...(rec.quantity==='unverified'||(typeof rec.quantity==='number'&&Number.isFinite(rec.quantity)&&rec.quantity>=0)?{quantity:rec.quantity}:{}),
   ...(typeof rec.unit==='string'&&rec.unit.trim()?{unit:rec.unit.trim()}:{}),
   ...(typeof rec.shape==='string'&&rec.shape.trim()?{shape:rec.shape.trim()}:{}),
   ...(typeof rec.material==='string'&&rec.material.trim()?{material:rec.material.trim()}:{}),
   ...(typeof rec.color==='string'&&rec.color.trim()?{color:rec.color.trim()}:{}),
   ...(typeof rec.ownership==='string'&&rec.ownership.trim()?{ownership:rec.ownership.trim()}:{}),
   ...(rec.visibility==='visible'||rec.visibility==='occluded'||rec.visibility==='offscreen'?{visibility:rec.visibility}:{}),
   ...(typeof rec.orientation==='string'&&rec.orientation.trim()?{orientation:rec.orientation.trim()}:{}),
  };
  if(isObjectLedgerEntry(candidate))out.push(candidate);
 }
 return out;
}

function resolveLedgerInitialClause(ledgerInput:unknown,shotId?:string):string{
 if(!ledgerInput)return '';
 if(isObjectStateLedger(ledgerInput)){
  return composeKeyframeInitialStateClause(ledgerInput,{shotId,phase:'beforeShot'}).replace(/[.]+$/,'').trim();
 }
 const rawList=Array.isArray(ledgerInput)
  ?ledgerInput
  :typeof ledgerInput==='object'&&Array.isArray((ledgerInput as {initialObjects?:unknown}).initialObjects)
    ?(ledgerInput as {initialObjects:unknown[]}).initialObjects
    :typeof ledgerInput==='object'&&Array.isArray((ledgerInput as {entries?:unknown}).entries)
      ?(ledgerInput as {entries:unknown[]}).entries
      :[];
 const normalized=normalizeLedgerEntries(rawList);
 if(normalized.length>0){
  return composeKeyframeInitialStateClause(normalized,{shotId,phase:'beforeShot'}).replace(/[.]+$/,'').trim();
 }
 return '';
}

function extractLedgerInitialFacts(ledgerInput:unknown):string[]{
 const entries=Array.isArray(ledgerInput)
  ?ledgerInput
  :ledgerInput&&typeof ledgerInput==='object'&&Array.isArray((ledgerInput as {initialObjects?:unknown}).initialObjects)
    ?(ledgerInput as {initialObjects:unknown[]}).initialObjects
    :ledgerInput&&typeof ledgerInput==='object'&&Array.isArray((ledgerInput as {entries?:unknown}).entries)
      ?(ledgerInput as {entries:unknown[]}).entries
      :[];
 const facts:string[]=[];
 for(const item of entries){
  if(!item||typeof item!=='object')continue;
  const rec=item as Record<string,unknown>;
  const label=typeof rec.label==='string'?rec.label.trim():typeof rec.identity==='string'?rec.identity.trim():'';
  const state=typeof rec.processingState==='string'?rec.processingState.trim():'';
  const container=typeof rec.container==='string'?rec.container.trim():'';
  const material=typeof rec.material==='string'?rec.material.trim():'';
  const color=typeof rec.color==='string'?rec.color.trim():'';
  if(label&&container){
   const subj=[state,color,material,label].filter(Boolean).join(' ');
   facts.push(`${subj} inside ${container}`);
  }else if(label&&material){
   facts.push([color,material,label].filter(Boolean).join(' '));
  }
 }
 return facts;
}

function buildStartKeyframeSlots(
 shot:Shot,
 intent:Intent,
 visualStart?:string,
):{startingState?:string;core:string[];spatial?:string}{
 const startingParts=[visualStart?.trim(),shot.startFrame?.trim()].filter((v):v is string=>Boolean(v));
 const startingState=startingParts.length>0?startingParts.join('. '):undefined;
 const core=startingState?[]:[shot.action];

 const extractedLocks:string[]=[];
 const pushLock=(raw?:string)=>{
  const trimmed=raw?.trim().replace(/^[.,;:\s]+|[.,;:\s]+$/g,'');
  if(!trimmed)return;
  const lower=trimmed.toLowerCase();
  if(extractedLocks.some(existing=>existing.toLowerCase().includes(lower)))return;
  for(let i=extractedLocks.length-1;i>=0;i-=1){
   if(lower.includes(extractedLocks[i].toLowerCase()))extractedLocks.splice(i,1);
  }
  extractedLocks.push(trimmed);
 };

 const activeLedger=shot.objectLedger??intent.objectLedger;
 const ledgerInitialClause=resolveLedgerInitialClause(activeLedger,shot.id);
 if(shot.spatial)pushLock(shot.spatial);
 if(shot.initialContainment)pushLock(shot.initialContainment);
 if(ledgerInitialClause){
  pushLock(ledgerInitialClause);
 }else{
  for(const fact of extractLedgerInitialFacts(activeLedger))pushLock(fact);
 }

 const actionAndSpatialProbe=[shot.initialContainment,shot.spatial,shot.action].filter(Boolean).join('. ');
 for(const re of [KEYFRAME_CONTAINMENT_RE,KEYFRAME_EMPTY_SURFACE_RE,KEYFRAME_VESSEL_MATERIAL_RE]){
  const clone=new RegExp(re.source,re.flags);
  let m:RegExpExecArray|null;
  while((m=clone.exec(actionAndSpatialProbe))!==null){
   pushLock(m[0]);
  }
 }

 const existingAnchorText=(startingState??shot.action).toLowerCase();
 const finalSpatialLocks=extractedLocks.filter((lock,idx)=>{
  // Always keep explicit spatial, initialContainment, and ObjectStateLedger initial clauses;
  // for auto-extracted locks from s.action, include whenever visualStart replaced s.action OR when stripFutureAction might trim s.action!
  if(idx===0&&shot.spatial&&lock===shot.spatial.trim().replace(/^[.,;:\s]+|[.,;:\s]+$/g,''))return true;
  if(shot.initialContainment&&lock===shot.initialContainment.trim().replace(/^[.,;:\s]+|[.,;:\s]+$/g,''))return true;
  if(ledgerInitialClause&&lock===ledgerInitialClause)return !existingAnchorText.includes(lock.toLowerCase());
  if(startingState)return !existingAnchorText.includes(lock.toLowerCase());
  return !shot.spatial?.toLowerCase().includes(lock.toLowerCase())&&Boolean(startingState||!existingAnchorText.includes(lock.toLowerCase()));
 });

 // When no startingState was passed, also preserve containment/vessel locks if stripFutureAction could remove a trailing clause.
 if(!startingState){
  for(const lock of extractedLocks){
   if(!finalSpatialLocks.some(f=>f.toLowerCase().includes(lock.toLowerCase()))){
    // Only add if s.action has sequential future clauses ("then", "until", "finally", multi-beat timestamps) that get stripped on start_frame.
    if(/\b(?:then|until|finally|gradually|\d+\s*-\s*\d+\s*s)\b/i.test(shot.action)){
     finalSpatialLocks.push(lock);
    }
   }
  }
 }

 return {
  startingState,
  core,
  spatial:finalSpatialLocks.length>0?finalSpatialLocks.join('; '):shot.spatial,
 };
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

function dedupeConstraints(lists:ReadonlyArray<readonly string[]|undefined>):string[]{
 const seen=new Set<string>();
 const out:string[]=[];
 for(const list of lists){
  if(!list)continue;
  for(const raw of list){
   const clean=raw.trim();
   if(!clean)continue;
   const key=clean.toLowerCase();
   if(!seen.has(key)){
    seen.add(key);
    out.push(clean);
   }
  }
 }
 return out;
}

export function compileVideoIntent(
 input:unknown,
 projectId:string,
 existing:FlowNode[]=[],
 existingEdges:FlowEdge[]=[],
 options:{
  allowMissingReferenceFallback?:boolean;
  allowPendingReferenceSource?:boolean;
  shotVisuals?:ReadonlyMap<string,{visualStart?:string;visualEnd?:string}>;
  creativeBriefLock?:CreativeBriefLock|null;
 }={},
){
 requireOk(projectId,'PROJECT_REQUIRED');
 const intent=parseVideoIntent(input),tier=intent.serviceTier??'SERVICE_TIER_INTERMEDIATE',qualityTarget=intent.qualityTarget??'standard';
 const activeLock=options.creativeBriefLock??undefined;
 if(activeLock){
  const lockCheck=validateCanonAgainstIntentLock(activeLock,{
   entities:intent.entities,
   prompts:intent.shots.map(s=>({
    id:s.id,
    text:[s.action,s.environment,s.spatial,s.initialContainment,s.startFrame,s.endFrame,intent.style].filter(Boolean).join(' . '),
   })),
  });
  const drift=lockCheck.violations.find(v=>v.code==='USER_INTENT_CANON_DRIFT'||v.code==='FORBIDDEN_ELEMENT_INTRODUCED');
  requireOk(!drift,`USER_INTENT_CANON_DRIFT — ${drift?.message??'Intent violates locked creative brief canon.'}`);
 }
 const effectiveIntentHardConstraints=dedupeConstraints([
  intent.hardConstraints,
  activeLock?.hardConstraints,
  activeLock?.forbiddenElements.map(f=>`no ${f}`),
 ]);
 const intentMediumLock=resolveEffectiveMediumLock(intent)??activeLock?.lockedMedium;
 const genreProbe=`${intent.genre} ${intent.style??''} ${intent.shots.map(s=>`${s.action} ${s.environment??''}`).join(' ')}`;
 const genreProfile=resolveGenreProfile({
  genre:intent.genreId??activeLock?.genreId??intent.genre,
  prompt:genreProbe,
 });
 const promptContradictions:CompiledPromptContradiction[]=[];
 const recordCompiledPromptCheck=(
  nodeAlias:string,
  compiledText:string,
  promptRole:PromptRole,
  checkOpts:{
   isStillKeyframe?:boolean;
   hardConstraints?:readonly string[];
   mediumLock?:string;
   style?:string;
   dialogue?:string;
   audio?:string;
   speakerIds?:readonly string[];
  },
  shotId?:string,
 )=>{
  const found=detectPromptContradictions(compiledText,{
   promptRole,
   isStillKeyframe:checkOpts.isStillKeyframe,
   hardConstraints:checkOpts.hardConstraints,
   mediumLock:checkOpts.mediumLock,
   style:checkOpts.style,
   dialogue:checkOpts.dialogue,
   audio:checkOpts.audio,
   speakerIds:checkOpts.speakerIds,
  });
  for(const contradiction of found){
   promptContradictions.push({nodeAlias, ...(shotId?{shotId}:{}), promptRole, contradiction});
  }
 };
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
  const sourceCfg=a?.config??existingSource?.data.config;
  const o=sourceKind&&nodePortCatalog[sourceKind]?.outputs.find(p=>p.id===sourceHandle&&p.connectable!==false);
  const i=b&&nodePortCatalog[b.kind]?.inputs.find(p=>p.id===targetHandle&&p.connectable!==false);
  requireOk(o&&i&&portTypesCompatible(o.type,i.type),'INVALID_PORT:'+source+'>'+target);
  if(sourceKind&&b){
   const sem=checkNodeConnectionSemantics({kind:sourceKind,config:sourceCfg},{kind:b.kind,config:b.config});
   requireOk(sem.compatible,(sem.code??'INCOMPATIBLE_NODE_CONNECTION')+':'+source+'>'+target);
  }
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
  // An explicit staged uploadImage node (created by import_chat_image / upload_media_to_canvas /
  // generate_reference_image) is a valid pending image reference dependency on canvas.
  if(reference?.data.kind==='uploadImage'&&reference.data.status==='idle'&&String(reference.data.config?.mediaId??'').trim().length>0){
   refs.set(e.id,'existing:'+reference.id);
   continue;
  }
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
    const dnaPrompt=fitDnaFacetsAndCompile(e,(facets)=>compileShotPrompt({
     core:[e.description],
     style:intent.style,
     mediumLock:intentMediumLock,
     hardConstraints:effectiveIntentHardConstraints,
     entities:facets,
     continuity:isChar?DNA_SHEET_CHAR_CUE:DNA_SHEET_PROP_CUE,
     promptRole:'reference',
     isStillKeyframe:true,
    }),`${dnaAlias}:${e.id}`);
    if(dnaPrompt.compacted)warnings.push(dnaAlias+': Character DNA sheet descriptors were auto-compacted to stay within Flow\'s 1150-char prompt limit.');
    recordCompiledPromptCheck(dnaAlias+'p',dnaPrompt.text,'reference',{isStillKeyframe:true,hardConstraints:effectiveIntentHardConstraints,mediumLock:intentMediumLock,style:intent.style});
    image(dnaAlias,dnaPrompt.text,180,refs.size*340,[],'DNA Sheet · '+e.id,'16:9');
    const heroPrompt=fitDnaFacetsAndCompile(e,(facets)=>compileShotPrompt({
     core:[e.description],
     style:intent.style,
     mediumLock:intentMediumLock,
     hardConstraints:effectiveIntentHardConstraints,
     entities:facets,
     continuity:HERO_FROM_DNA_CUE,
     promptRole:'reference',
     isStillKeyframe:true,
    }),`${alias}:${e.id}`);
    if(heroPrompt.compacted)warnings.push(alias+': Hero reference descriptors were auto-compacted to stay within Flow\'s 1150-char prompt limit.');
    recordCompiledPromptCheck(alias+'p',heroPrompt.text,'reference',{isStillKeyframe:true,hardConstraints:effectiveIntentHardConstraints,mediumLock:intentMediumLock,style:intent.style});
    image(alias,heroPrompt.text,560,refs.size*340,[dnaAlias],'Hero Ref · '+e.id,effectiveAspect);
    dnaRefs.set(e.id,dnaAlias);
    warnings.push('Prepare and review generated Character DNA Sheet and single-subject Hero Ref for '+e.id+' in Stage 1 before rendering video.');
   }else if(mode==='dna_sheet'){
    const dnaPrompt=fitDnaFacetsAndCompile(e,(facets)=>compileShotPrompt({
     core:[e.description],
     style:intent.style,
     mediumLock:intentMediumLock,
     hardConstraints:effectiveIntentHardConstraints,
     entities:facets,
     continuity:isChar?DNA_SHEET_CHAR_CUE:DNA_SHEET_PROP_CUE,
     promptRole:'reference',
     isStillKeyframe:true,
    }),`${alias}:${e.id}`);
    if(dnaPrompt.compacted)warnings.push(alias+': Character/Prop DNA sheet descriptors were auto-compacted to stay within Flow\'s 1150-char prompt limit.');
    recordCompiledPromptCheck(alias+'p',dnaPrompt.text,'reference',{isStillKeyframe:true,hardConstraints:effectiveIntentHardConstraints,mediumLock:intentMediumLock,style:intent.style});
    image(alias,dnaPrompt.text,360,refs.size*340,[],'DNA Sheet · '+e.id,'16:9');
    dnaRefs.set(e.id,alias);
    warnings.push('Prepare and review generated DNA Sheet '+e.id+' before relying on strict visual continuity.');
   }else{
    const anchorPrompt=fitDnaFacetsAndCompile(e,(facets)=>compileShotPrompt({
     core:[e.description],
     style:intent.style,
     mediumLock:intentMediumLock,
     hardConstraints:effectiveIntentHardConstraints,
     entities:facets,
     continuity:anchorContinuityCue(e),
     promptRole:'reference',
     isStillKeyframe:true,
    }),`${alias}:${e.id}`);
    if(anchorPrompt.compacted)warnings.push(alias+': anchor style/descriptor was auto-compacted to stay within Flow\'s 1150-char prompt limit.');
    recordCompiledPromptCheck(alias+'p',anchorPrompt.text,'reference',{isStillKeyframe:true,hardConstraints:effectiveIntentHardConstraints,mediumLock:intentMediumLock,style:intent.style});
    image(alias,anchorPrompt.text,360,refs.size*340);
    warnings.push('Prepare and review generated identity reference '+e.id+' before relying on strict visual continuity.');
   }
  }
  refs.set(e.id,alias);
 }
 const isCookingGenre=genreProfile.id==='cooking';
 const isCookingWorkflow=intent.shots.length>1&&isCookingGenre;
 const isStrictAtomicProcess=genreProfile.actionComplexityPolicy==='strict_atomic_physical';
 const isNonCookingStrictFoleyProcess=
  !isCookingGenre&&isStrictAtomicProcess&&genreProfile.audioPolicy.mode==='diegetic_foley_only';
 const methods:string[]=[],clips:string[]=[],generationDurations:number[]=[];
 const spokenEntityIds=new Set<string>();
 for(const [index,s] of intent.shots.entries()){
  const a='shot'+index,y=(refs.size+index)*340,x=1140+index*40;
  const entities=s.entityIds.map(id=>intent.entities.find(e=>e.id===id)!);
  const anchors=[...new Set(s.entityIds.flatMap(id=>refs.has(id)?[refs.get(id)!]:[]))];
  const keyframeAnchors=[...new Set(s.entityIds.flatMap(id=>dnaRefs.has(id)?[dnaRefs.get(id)!]:refs.has(id)?[refs.get(id)!]:[]))];
  const shotMediumLock=resolveEffectiveMediumLock(intent,s)??intentMediumLock;
  const mergedHardConstraints=dedupeConstraints([effectiveIntentHardConstraints,s.hardConstraints]);
  const strictEntityIds=[...new Set(s.entityIds.filter(id=>refs.has(id)))];
  if(s.boundary==='morph'||(s.boundary!=='continuous'&&s.boundary!=='extend'&&s.strategy!=='t2v'))requireOk(anchors.length<=3,`REFERENCE_LIMIT_UNVERIFIED: shot "${s.id}" references ${anchors.length} strict anchors (${strictEntityIds.join(', ')}), exceeding Google Flow's max 3 image references per shot. Keep <=3 strict character/prop entityIds on "${s.id}", describe locations/settings in shot.environment or shot.action (or set non-hero settings to consistency="flexible"), and retry plan_video_workflow.`);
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
    warnings.push(`TOO_MANY_SPEAKERS_PER_SHOT:${s.id} — ${s.speakerIds.length} speakers in one ${s.durationSeconds}s shot degrades native Veo/Omni lip-sync; prefer 1 speaker per 8s shot (max 2 alternating with 1s pause) or split into two shots with boundary="continuous" or boundary="hard_cut".`);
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
    warnings.push(`DIALOGUE_TOO_LONG_FOR_DURATION:${s.id} — dialogue has ${wordCount} words in ${s.durationSeconds}s (recommended <= ${maxWords} words for crisp lip-sync with reaction beat); shorten the line or split into a second shot with boundary="continuous" or boundary="hard_cut".`);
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
  const hasExplicitNoMusic=/\bno\s+(?:background\s+)?music\b|không\s+nhạc\s+nền/i.test(s.audio??'');
  const shotAudio=isCookingWorkflow
   ?(hasExplicitNoMusic
     ?s.audio
     :[s.audio,'Pure natural kitchen ASMR sound only, NO background music, NO voiceover.'].filter(Boolean).join(' '))
   :isNonCookingStrictFoleyProcess
     ?(s.audio?.trim()
       ?(intent.shots.length>1&&!hasExplicitNoMusic&&!genreProfile.audioPolicy.allowsBackgroundMusic?`${s.audio.trim().replace(/[.]+$/,'')}. NO background music.`:s.audio)
       :(intent.shots.length>1
         ?(genreProfile.audioPolicy.allowsVoiceover
           ?`${genreProfile.audioPolicy.primaryFoley}. NO background music.`
           :'Pure natural tactile foley and quiet room ambience only, NO background music, NO voiceover.')
         :s.audio))
     :intent.shots.length>1
       ?(hasExplicitNoMusic
         ?s.audio
         :[s.audio,hasDialogue?'Consistent quiet natural room ambience and clean spoken dialogue only, NO background music, NO sudden stock laughter.':'Consistent quiet natural room ambience and diegetic sound only, NO background music, NO sudden stock laughter.'].filter(Boolean).join(' '))
       :s.audio;
  const visual=options.shotVisuals?.get(s.id);
  const stateCue=[visual?.visualStart?'Opening visible state: '+visual.visualStart:undefined,visual?.visualEnd?'Ending visible state: '+visual.visualEnd:undefined].filter(Boolean).join('. ');
  const shotContinuity=[transitionCue,squareSafeCue,cookingFrameGuard,cleanFrameDialogueGuard,stateCue].filter(Boolean).join(' ')||undefined;
  const videoSpatial=[s.spatial,s.initialContainment].filter(Boolean).filter((v,idx,arr)=>arr.findIndex(x=>x!.toLowerCase()===v!.toLowerCase())===idx).join('; ')||undefined;
  const shotPromptRole:PromptRole=s.promptRole??'video';
  const compiledShot=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({
   camera:s.camera,
   core:[s.action],
   spatial:videoSpatial,
   environment:s.environment,
   lighting:s.lighting,
   dialogue:s.dialogue,
   lipSync:lipSyncDirective,
   audio:shotAudio,
   style:intent.style,
   mediumLock:shotMediumLock,
   hardConstraints:mergedHardConstraints,
   promptRole:shotPromptRole,
   entities:shotEntities,
   continuity:shotContinuity,
  }),`${a}:${s.id}`);
  if(compiledShot.compacted)warnings.push(s.id+': entity/style descriptors were auto-compacted to stay within Flow\'s 1150-char prompt limit.');
  const text=compiledShot.text;
  recordCompiledPromptCheck(a+'p',text,shotPromptRole,{
   hardConstraints:mergedHardConstraints,
   mediumLock:shotMediumLock,
   style:intent.style,
   dialogue:s.dialogue,
   audio:shotAudio,
   speakerIds:s.speakerIds,
  },s.id);
  if(s.boundary==='morph'){
   method='interpolation';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);
   requireOk(c,'INTERPOLATION_DURATION_UNSUPPORTED');
   const morphCue=[squareSafeCue,'Full-bleed edge-to-edge frame with no white borders, letterbox bars, decorative frames, or text.'].filter(Boolean).join(' ');
   const startSlots=buildStartKeyframeSlots(s,intent,visual?.visualStart);
   const startRes=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({camera:s.camera,startingState:startSlots.startingState,core:startSlots.core,spatial:startSlots.spatial,environment:s.environment,lighting:s.lighting,style:intent.style,mediumLock:shotMediumLock,hardConstraints:mergedHardConstraints,entities:shotEntities,continuity:morphCue,promptRole:'start_frame',isStillKeyframe:true}),`${a}start:${s.id}`);
   const endRes=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({camera:s.camera,endingState:[s.endFrame,visual?.visualEnd].filter(Boolean).join('. ')||undefined,spatial:s.spatial,environment:s.environment,lighting:s.lighting,style:intent.style,mediumLock:shotMediumLock,hardConstraints:mergedHardConstraints,entities:shotEntities,continuity:morphCue,promptRole:'end_frame',isStillKeyframe:true}),`${a}end:${s.id}`);
   recordCompiledPromptCheck(a+'startp',startRes.text,'start_frame',{isStillKeyframe:true,hardConstraints:mergedHardConstraints,mediumLock:shotMediumLock,style:intent.style},s.id);
   recordCompiledPromptCheck(a+'endp',endRes.text,'end_frame',{isStillKeyframe:true,hardConstraints:mergedHardConstraints,mediumLock:shotMediumLock,style:intent.style},s.id);
   start=image(a+'start',startRes.text,x-330,y,keyframeAnchors);
   end=image(a+'end',endRes.text,x-330,y+165,keyframeAnchors.length?keyframeAnchors:[start]);
  }else if(s.boundary==='extend'){
   method='extend';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,`EXTEND_UNSUPPORTED — Extend Forward supports up to 8s per segment (got ${s.durationSeconds}s); use durationSeconds=8 for an 8s+8s=16s extend pair or boundary="hard_cut".`);
   c={...c!,mode:'Extend Forward'};
   const extendCapBlock=checkDocumentedNodeCapability({kind:'extend',config:c});
   if(extendCapBlock)warnings.push(`CAPABILITY_UNAVAILABLE:${s.id} — ${extendCapBlock.message}`);
   requireOk(clips.length>0,'PREVIOUS_CLIP_REQUIRED');
   const prev=intent.shots[index-1];
   requireOk(generationDurations[index-1]===prev.durationSeconds,`EXTEND_AFTER_TRIM_UNSUPPORTED — ${s.id} cannot chain boundary="extend" after ${prev.id} because ${prev.id} is trimmed (${prev.durationSeconds}s < generated ${generationDurations[index-1]}s); set ${prev.id}.durationSeconds=${generationDurations[index-1]} or use boundary="hard_cut".`);
   requireOk(entities.filter(e=>e.consistency==='strict').every(e=>prev.entityIds.includes(e.id)),`EXTEND_NEW_STRICT_ENTITY_UNSUPPORTED — ${s.id} introduces a strict entity not in ${prev.id}.entityIds; use boundary="hard_cut" or strategy="keyframe_i2v".`);
  }else if(s.boundary==='continuous'){
   method='i2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'CONTINUATION_UNSUPPORTED');
   c={...c!,mode:'Khung hình'};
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
   c={...c!,mode:'Khung hình'};
   const startSlots=buildStartKeyframeSlots(s,intent,visual?.visualStart);
   const keyPrompt=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({
    camera:s.camera,
    startingState:startSlots.startingState,
    core:startSlots.core,
    spatial:startSlots.spatial,
    environment:s.environment,
    lighting:s.lighting,
    style:intent.style,
    mediumLock:shotMediumLock,
    hardConstraints:mergedHardConstraints,
    entities:shotEntities,
    continuity:[
     activeEntities.some(isCharacterEntity)
      ?'Composed starting keyframe locking exact subject placement, wardrobe and environment before motion, full-bleed edge-to-edge with no white borders, letterbox bars, decorative frames, or text.'
      :'Composed starting keyframe locking exact subject placement, physical surface details and environment before motion, full-bleed edge-to-edge with no white borders, letterbox bars, decorative frames, or text.',
     squareSafeCue,
    ].filter(Boolean).join(' '),
    promptRole:'start_frame',
    isStillKeyframe:true,
   }),`${a}key:${s.id}`);
   recordCompiledPromptCheck(a+'keyp',keyPrompt.text,'start_frame',{isStillKeyframe:true,hardConstraints:mergedHardConstraints,mediumLock:shotMediumLock,style:intent.style},s.id);
   start=image(a+'key',keyPrompt.text,x-330,y,keyframeAnchors);
  }else if(s.strategy==='reference'||anchors.length){
   if(s.strategy==='reference')requireOk(anchors.length>0,'REFERENCE_REQUIRES_STRICT_ENTITY');
   method='reference';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);
   if(!c){
    method='i2v';c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'STRICT_IDENTITY_UNSUPPORTED');
    c={...c!,mode:'Khung hình'};
    const startSlots=buildStartKeyframeSlots(s,intent,visual?.visualStart);
    const keyPrompt=fitEntitiesAndCompile(activeEntities,(shotEntities)=>compileShotPrompt({
     camera:s.camera,
     startingState:startSlots.startingState,
     core:startSlots.core,
     spatial:startSlots.spatial,
     environment:s.environment,
     lighting:s.lighting,
     style:intent.style,
     mediumLock:shotMediumLock,
     hardConstraints:mergedHardConstraints,
     entities:shotEntities,
     continuity:['Single still keyframe before the motion, full-bleed edge-to-edge with no white borders, letterbox bars, decorative frames, or text.',squareSafeCue].filter(Boolean).join(' '),
     promptRole:'start_frame',
     isStillKeyframe:true,
    }),`${a}key:${s.id}`);
    recordCompiledPromptCheck(a+'keyp',keyPrompt.text,'start_frame',{isStillKeyframe:true,hardConstraints:mergedHardConstraints,mediumLock:shotMediumLock,style:intent.style},s.id);
    start=image(a+'key',keyPrompt.text,x-330,y,keyframeAnchors);
   }
  }else{c=chooseConfig(method,effectiveAspect,tier,s.durationSeconds,qualityTarget);requireOk(c,'T2V_DURATION_UNSUPPORTED');}
  const actual=Number.parseInt(c!.duration,10);
  requireOk(Number.isFinite(actual)&&actual>=s.durationSeconds,'UNSUPPORTED_GENERATION_DURATION');
  if(actual>s.durationSeconds&&intent.shots.length===1)throw new Error('SINGLE_CLIP_TRIM_UNSUPPORTED: minimum standalone Google Flow clip duration is '+actual+'s; use '+actual+'-15s or plan multiple shots with Stitch.');
  if(intent.shots.length>1&&actual>s.durationSeconds)warnings.push(s.id+': generate '+actual+'s, use '+s.durationSeconds+'s in Stitch.');
  const useGeminiEnhance=Boolean(s.enhancePrompt??intent.enhancePrompts);
  if(useGeminiEnhance){
   prompt(a+'p',text,x-600,y+110);
   add(a+'gem','gemini','Gemini Enhance · '+s.id,{model:'Gemini 2.5 Pro',style:intent.enhanceStyle?.trim()||'Cinematic'},x-300,y+110);
   add(a,method,s.id+' · '+s.action.slice(0,55),c!,x,y);
   connect(a+'p','prompt',a+'gem','prompt');
   connect(a+'gem','enhancedPrompt',a,'prompt');
  }else{
   prompt(a+'p',text,x-330,y+110);add(a,method,s.id+' · '+s.action.slice(0,55),c!,x,y);connect(a+'p','prompt',a,'prompt');
  }
  if(method==='reference')anchors.forEach(r=>connect(r,'image',a,'references'));
  if(method==='i2v')connect(start!,'image',a,'image');
  if(method==='extend')connect(clips[clips.length-1],'video',a,'video');
  if(method==='interpolation'){connect(start!,'image',a,'startImage');connect(end!,'image',a,'endImage');}
  if(index>0&&s.boundary==='hard_cut'&&/(?:one.?shot|continuous|seamless|liền mạch|tiếp nối|from previous frame)/i.test((s.action+' '+(s.camera||'')).toLowerCase())){warnings.push(s.id+': action/camera implies continuous motion but boundary is hard_cut; consider boundary="continuous" for videoLastFrame->i2v.');}
  if(refs.size>0&&method==='t2v'&&anchors.length===0&&s.boundary!=='continuous'&&s.boundary!=='extend'){warnings.push(s.id+': unanchored t2v shot inside a character/anchor-driven workflow risks wardrobe/sleeve/table/prop drift; bind relevant strict entityIds or use strategy="keyframe_i2v" with matching sleeve, surface, lighting, and cooked-dish details.');}
  const lightWeatherProbe=`${s.lighting??''} ${s.environment??''} ${s.action} ${intent.style??''}`.toLowerCase();
  if(/\b(?:golden\s+hour|bright\s+sunlight|harsh\s+noon\s+sun|sunny\s+midday)\b/i.test(lightWeatherProbe)&&/\b(?:heavy\s+downpour|torrential\s+rain|pitch\s+dark|midnight|blizzard|thick\s+storm\s+night)\b/i.test(lightWeatherProbe)){
   warnings.push(`CONFLICTING_LIGHTING_WEATHER:${s.id} — shot mixes contradictory lighting and weather/time cues; align lighting with the physical scene so Google Flow Veo renders consistent light.`);
  }
  const shotContradictions=detectPromptContradictions(s.action,{
   promptRole:shotPromptRole,
   camera:s.camera,
   spatial:s.spatial,
   initialContainment:s.initialContainment,
   style:intent.style,
   mediumLock:shotMediumLock,
   dialogue:s.dialogue,
   audio:s.audio,
   speakerIds:s.speakerIds,
   hardConstraints:mergedHardConstraints,
  });
  for(const contradiction of shotContradictions){
   if(contradiction.code==='MULTI_CAMERA_MOVE_CONFLICT'){
    warnings.push(`MULTI_CAMERA_MOVE_IN_SHOT:${s.id} — ${contradiction.message} ${contradiction.suggestedFix}`);
   }else{
    warnings.push(`${contradiction.code}:${s.id} — ${contradiction.message} ${contradiction.suggestedFix}`);
   }
  }
  const buzzwordProbe=`${s.action} ${s.lighting??''} ${s.camera??''} ${intent.style??''}`;
  const buzzwords=new Set((buzzwordProbe.match(/\b(?:epic|stunning|masterpiece|ultra\s*hd|8k|gorgeous|perfect|awesome|incredible|film[- ]look|high\s+quality|award[- ]winning)\b/gi)??[]).map(w=>w.toLowerCase()));
  if(buzzwords.size>=3){
   warnings.push(`ABSTRACT_BUZZWORD_OVERLOAD:${s.id} — shot uses ${buzzwords.size} abstract buzzwords (${[...buzzwords].slice(0,5).join(', ')}); replace vague adjectives with concrete physical lighting, lens, texture, and action cues tailored for Google Flow.`);
  }
  clips.push(a);methods.push(method);generationDurations.push(actual);
 }
 const hasHardLockScope=effectiveIntentHardConstraints.length>0||intent.shots.some(s=>Boolean(s.hardConstraints?.length));
 if(hasHardLockScope){
  const firstCompiledError=promptContradictions.find(item=>item.contradiction.severity==='error');
  requireOk(
   !firstCompiledError,
   `PROMPT_CONTRADICTION_BLOCKED — ${firstCompiledError?.nodeAlias??'prompt'}: [${firstCompiledError?.contradiction.code??'CONTRADICTION'}] ${firstCompiledError?.contradiction.message??''}`,
  );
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
 if(intent.shots.length>=3&&refs.size===1&&methods.every(m=>m==='reference')&&(isStrictAtomicProcess||genreProfile.id==='before_after')){
  warnings.push('All shots in this process/transformation video share one static reference anchor; consider mixing strategy="t2v", strategy="keyframe_i2v", boundary="continuous", or boundary="morph" so early stages are not locked to the final state.');
 }
 if(isCookingWorkflow&&intent.shots.length>=5&&!intent.shots.some(s=>s.boundary==='continuous')){
  warnings.push('Multi-shot cooking workflow has no boundary="continuous" (videoLastFrame->i2v) chains; chain same-space wok/pan stages and plating->hero shots with boundary="continuous" for consistent cookware and dish progression.');
 }
 const narrativeProbe=`${intent.genre} ${intent.style??''} ${intent.shots.map(s=>s.action).join(' ')}`;
 const isPureSceneryOrAbstract=
  genreProfile.id==='abstract_experimental'||
  (/\b(?:landscape|scenery|montage|abstract|timelapse|time-lapse|nature|b-roll|architecture|phong cảnh|thiên nhiên|kiến trúc)\b/i.test(intent.genre+' '+(intent.style??''))&&!CHARACTER_ENTITY_RE.test(narrativeProbe));
 if(!isStrictAtomicProcess&&!isPureSceneryOrAbstract&&intent.shots.length>=2&&refs.size===0&&(CHARACTER_ENTITY_RE.test(narrativeProbe)||/\b(?:story|drama|short\s*film|narrative|family|emotional|romance|comedy|sitcom|commercial|ad|product|animation|anime|phim|câu\s*chuyện|cảm\s*động|gia\s*đình|quảng\s*cáo|hoạt\s*hình)\b/i.test(intent.genre+' '+(intent.style??'')))){
  warnings.push('NO_STRICT_ANCHOR_IN_NARRATIVE: this multi-shot story/character/product workflow has 0 strict anchors, so every shot risks drifting faces, outfits, and props; declare 1-2 consistency="strict" entities (with exact face, hair, outfit & sleeves or product materials) and bind them across shots before building.');
 }
 const hasCharacterAnchor=intent.entities.some(e=>e.consistency==='strict'&&refs.has(e.id)&&isCharacterEntity(e));
 if(!isStrictAtomicProcess&&hasCharacterAnchor&&intent.shots.length>=3&&!intent.shots.some(s=>/\b(?:close[- ]?up|cu\b|ecu\b|macro|intimate|eyes|gaze|eyeline|reaction|expression|portrait|tight\s+shot|cận\s*cảnh|ánh\s*mắt|biểu\s*cảm)\b/i.test(`${s.camera??''} ${s.action}`))){
  warnings.push('MISSING_EMOTIONAL_CLOSEUP: this 3+ shot character film has no close-up reaction/eyeline beat; add at least one intimate close-up on the character\'s eyes or subtle expression so the story lands emotionally.');
 }
 let target=clips[0];
 if(clips.length>1){
  const cross=intent.shots[1].boundary==='crossfade';
  // Extend Forward outputs carry source lineage (`segments: [source, extension, ...]`),
  // so Stitch connects only each chain's terminal video node while clipDurationsSeconds
  // preserves every expanded shot duration in order.
  const stitchInputs=clips.filter((_,i)=>intent.shots[i+1]?.boundary!=='extend');
  target=add('timeline','videoConcat','Stitch · '+intent.durationSeconds+'s',{transition:cross?'crossfade':'cut',transitionDuration:cross?(intent.crossfadeSeconds??0.5)+'s':'0s',fps:String(intent.fps??60),expectedClipCount:String(stitchInputs.length),clipDurationsSeconds:JSON.stringify(intent.shots.map(s=>s.durationSeconds)),audioCrossfadeSeconds:'0.2',normalizeAudioLoudness:'true'},2100,refs.size*340);
  stitchInputs.forEach(c=>connect(c,'video',target,'videos'));
 }
 add('download','download','Final Download',{},2450,refs.size*340);connect(target,'video','download','media');
 requireOk(nodes.length<=180&&edges.length<=540,`PLAN_GRAPH_LIMIT — compiled graph has ${nodes.length} nodes and ${edges.length} edges (max 180 nodes, 540 edges); reduce shot count or switch some shots from morph/keyframe_i2v to reference/continuous.`);
 const issues=validateCompiledDag(nodes,edges,existing);
 requireOk(!issues.length,'COMPILED_DAG_INVALID:'+(issues[0]?.code??''));
 const descriptor={genre:intent.genre,targetDurationSeconds:intent.durationSeconds,aspectRatio:effectiveAspect,fps:intent.fps??60,
  shots:intent.shots.map((s,i)=>({id:s.id,alias:clips[i],method:methods[i],durationSeconds:s.durationSeconds,boundary:s.boundary}))};
 return {nodes,edges,methods,warnings,targetDurationSeconds:intent.durationSeconds,shotCount:intent.shots.length,descriptor,genreProfile,promptContradictions,atomic:true as const};
}
