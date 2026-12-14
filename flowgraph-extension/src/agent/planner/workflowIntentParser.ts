import type { PromptRole } from './PromptContradictionDetector';

export type EntityDna={ageGender?:string;face?:string;hair?:string;wardrobe?:string;proportions?:string;accessories?:string;personality?:string;forbiddenDrift?:string};
export type AnchorMode='auto'|'single_hero'|'dna_sheet'|'dna_sheet_to_hero';
export type Entity={id:string;description:string;consistency:string;voice?:string;dna?:EntityDna;anchorMode?:AnchorMode;referenceNodeId?:string};
export type Shot={
 id:string;
 action:string;
 camera?:string;
 lighting?:string;
 environment?:string;
 spatial?:string;
 initialContainment?:string;
 dialogue?:string;
 speakerIds?:string[];
 audio?:string;
 durationSeconds:number;
 entityIds:string[];
 boundary:string;
 startFrame?:string;
 endFrame?:string;
 strategy?:'auto'|'t2v'|'reference'|'keyframe_i2v';
 promptRole?:PromptRole;
 mediumLock?:string;
 hardConstraints?:string[];
 atomicActions?:Record<string,unknown>[];
 objectLedger?:Record<string,unknown>[]|Record<string,unknown>;
 enhancePrompt?:boolean;
};
export type Intent={
 genre:string;
 genreId?:string;
 durationSeconds:number;
 aspectRatio:string;
 fps?:number;
 style?:string;
 mediumLock?:string;
 hardConstraints?:string[];
 serviceTier?:string;
 qualityTarget?:'draft'|'standard'|'master';
 enhancePrompts?:boolean;
 enhanceStyle?:string;
 entities:Entity[];
 shots:Shot[];
 crossfadeSeconds?:number;
 atomicActions?:Record<string,unknown>[];
 objectLedger?:Record<string,unknown>[]|Record<string,unknown>;
};

const idPattern=/^[A-Za-z][\w-]{0,39}$/;
const allowedBoundary=new Set(['initial','hard_cut','match_cut','cut_on_action','beat_cut','whip_pan','continuous','extend','morph','crossfade']);
const ALLOWED_PROMPT_ROLES:readonly PromptRole[]=['image','video','reference','start_frame','end_frame','repair'];
export const requireOk=(ok:unknown,reason:string)=>{if(!ok)throw new Error(reason);};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const string=(v:unknown,max=800):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const absent=(v:unknown):boolean=>v===undefined||v===null||(typeof v==='string'&&!v.trim());
const optionalText=(v:unknown,max:number):boolean=>v===undefined||v===null||(typeof v==='string'&&v.length<=max);
const optionalStringArray=(v:unknown,maxItems:number,maxLen:number):v is string[]|undefined|null=>
 v===undefined||v===null||(Array.isArray(v)&&v.length<=maxItems&&v.every(item=>typeof item==='string'&&item.trim().length>0&&item.length<=maxLen));
const optionalRecordArray=(v:unknown,maxItems:number):v is Record<string,unknown>[]|undefined|null=>
 v===undefined||v===null||(Array.isArray(v)&&v.length<=maxItems&&v.every(record));
const optionalLedger=(v:unknown,maxItems:number):v is Record<string,unknown>[]|Record<string,unknown>|undefined|null=>
 v===undefined||v===null||record(v)||(Array.isArray(v)&&v.length<=maxItems&&v.every(record));

const ALLOWED_INTENT_KEYS=[
 'genre','genreId','durationSeconds','aspectRatio','fps','style','mediumLock','hardConstraints',
 'serviceTier','qualityTarget','enhancePrompts','enhanceStyle','entities','shots','crossfadeSeconds','atomicActions','objectLedger',
];
const ALLOWED_ENTITY_KEYS=['id','description','consistency','voice','dna','anchorMode','referenceNodeId'];
const ALLOWED_DNA_KEYS=['ageGender','face','hair','wardrobe','proportions','accessories','personality','forbiddenDrift'] as const;
const ALLOWED_ANCHOR_MODES=['auto','single_hero','dna_sheet','dna_sheet_to_hero'];
const ALLOWED_SHOT_KEYS=[
 'id','action','camera','lighting','environment','spatial','initialContainment','dialogue','speakerIds','audio',
 'durationSeconds','entityIds','boundary','startFrame','endFrame','visualStart','visualEnd','strategy','promptRole','mediumLock',
 'hardConstraints','atomicActions','objectLedger','enhancePrompt',
];

function normalizeShotStrategy(raw: unknown, boundary: string): Shot['strategy'] | string | undefined {
 if (absent(raw)) return undefined;
 if (typeof raw !== 'string') return String(raw);
 const clean = raw.trim().toLowerCase();
 if (clean === 'auto' || clean === 't2v' || clean === 'reference' || clean === 'keyframe_i2v') return clean;
 if (clean === 'i2v' || clean === 'image_to_video' || clean === 'image-to-video' || clean === 'first_frame' || clean === 'keyframe') return 'keyframe_i2v';
 if (clean === 'references' || clean === 'ref' || clean === 'ingredients' || clean === 'ingredient' || clean === 'r2v') return 'reference';
 if (clean === 'text_to_video' || clean === 'text-to-video') return 't2v';
 if ((boundary === 'morph' && (clean === 'morph' || clean === 'interpolation' || clean === 'start_end' || clean === 'first_last'))
   || (boundary === 'extend' && clean === 'extend')
   || (boundary === 'continuous' && (clean === 'continuous' || clean === 'last_frame'))) {
  return 'auto';
 }
 return raw.trim();
}

export function parseVideoIntent(input:unknown):Intent{
 requireOk(record(input),'INVALID_INTENT — intent must be a JSON object.');
 const v=input as Intent;
 const badIntentKeys=Object.keys(v).filter(k=>!ALLOWED_INTENT_KEYS.includes(k));
 requireOk(!badIntentKeys.length,`UNKNOWN_INTENT_FIELD — Unexpected intent key(s): [${badIntentKeys.join(', ')}]. Allowed: ${ALLOWED_INTENT_KEYS.join(', ')}.`);
 requireOk(string(v.genre,100)&&finite(v.durationSeconds)&&v.durationSeconds>=1&&v.durationSeconds<=180,`INVALID_DELIVERY — genre (1..100 chars) and durationSeconds (1..180) required; got genre=${JSON.stringify(v.genre)}, durationSeconds=${JSON.stringify(v.durationSeconds)}.`);
 requireOk(optionalText(v.genreId,80),`INVALID_GENRE_ID — genreId must be a string <= 80 chars.`);
 requireOk(['9:16','16:9','1:1'].includes(v.aspectRatio)&&[24,25,30,60].includes(v.fps??60),`INVALID_FORMAT — aspectRatio must be 9:16, 16:9, or 1:1 (got ${JSON.stringify(v.aspectRatio)}); fps must be 24, 25, 30, or 60.`);
 requireOk(optionalText(v.style,4000),`INVALID_STYLE — style must be a string <= 4000 chars (got length ${typeof v.style==='string'?v.style.length:typeof v.style}).`);
 requireOk(optionalText(v.mediumLock,1000),`INVALID_MEDIUM_LOCK — mediumLock must be a string <= 1000 chars.`);
 requireOk(optionalStringArray(v.hardConstraints,32,1000),`INVALID_HARD_CONSTRAINTS — hardConstraints must be an array(0..32) of non-empty strings <= 1000 chars.`);
 requireOk(optionalRecordArray(v.atomicActions,64),`INVALID_ATOMIC_ACTIONS — atomicActions must be an array(0..64) of action objects.`);
 requireOk(optionalLedger(v.objectLedger,64),`INVALID_OBJECT_LEDGER — objectLedger must be an object or array(0..64) of ledger entry objects.`);
 const normTier=absent(v.serviceTier)?undefined:v.serviceTier;
 requireOk(normTier===undefined||['SERVICE_TIER_ENTRY','SERVICE_TIER_INTERMEDIATE','SERVICE_TIER_ADVANCED'].includes(normTier),`INVALID_SERVICE_TIER — got ${JSON.stringify(v.serviceTier)}.`);
 const normQuality=absent(v.qualityTarget)?undefined:v.qualityTarget;
 requireOk(normQuality===undefined||['draft','standard','master'].includes(normQuality),`INVALID_QUALITY_TARGET — qualityTarget must be draft, standard, or master (got ${JSON.stringify(v.qualityTarget)}).`);
 requireOk(v.enhancePrompts===undefined||v.enhancePrompts===null||typeof v.enhancePrompts==='boolean',`INVALID_ENHANCE_PROMPTS — enhancePrompts must be boolean.`);
 requireOk(optionalText(v.enhanceStyle,80),`INVALID_ENHANCE_STYLE — enhanceStyle must be a string <= 80 chars.`);
 requireOk(Array.isArray(v.entities)&&v.entities.length<=12&&Array.isArray(v.shots)&&v.shots.length>0&&v.shots.length<=24,`INVALID_ENTITIES_OR_SHOTS — entities must be array(0..12) and shots must be array(1..24).`);
 const ids=new Set<string>(), shotIds=new Set<string>();
 for(const [idx,e] of v.entities.entries()){
  requireOk(record(e),`INVALID_OR_DUPLICATE_ENTITY — entities[${idx}] must be an object.`);
  const badEntityKeys=Object.keys(e).filter(k=>!ALLOWED_ENTITY_KEYS.includes(k));
  requireOk(!badEntityKeys.length,`UNKNOWN_ENTITY_FIELD — entities[${idx}] has unexpected key(s): [${badEntityKeys.join(', ')}]. Allowed: ${ALLOWED_ENTITY_KEYS.join(', ')}.`);
  requireOk(string(e.id,40)&&idPattern.test(e.id)&&!ids.has(e.id)&&string(e.description,4000)&&['strict','flexible','off'].includes(e.consistency),`INVALID_OR_DUPLICATE_ENTITY — entities[${idx}] (id=${JSON.stringify(e.id)}) requires unique ASCII id /^[A-Za-z][\\w-]{0,39}$/, description 1..4000 chars, consistency in [strict, flexible, off].`);
  requireOk(optionalText(e.voice,1000),`INVALID_ENTITY_VOICE — entities[${idx}].voice must be a string <= 1000 chars.`);
  if(!absent(e.dna)){
   requireOk(record(e.dna),`INVALID_ENTITY_DNA — entities[${idx}].dna must be an object, e.g. {"face":"orange tabby, green eyes","wardrobe":"red apron"}.`);
   const dnaObj=e.dna as Record<string,unknown>;
   const badDnaKeys=Object.keys(dnaObj).filter(k=>!(ALLOWED_DNA_KEYS as readonly string[]).includes(k));
   requireOk(!badDnaKeys.length,`INVALID_ENTITY_DNA — entities[${idx}].dna has unexpected key(s): [${badDnaKeys.join(', ')}]. Allowed: ${ALLOWED_DNA_KEYS.join(', ')}.`);
   const invalidDna = ALLOWED_DNA_KEYS.filter(dk=>!optionalText(dnaObj[dk],300));
   requireOk(!invalidDna.length,`INVALID_ENTITY_DNA — ${invalidDna.map(dk=>`entities[${idx}].dna.${dk}: expected string <= 300 chars (or omit); got ${typeof dnaObj[dk]==='string'?(dnaObj[dk] as string).length+' chars':Array.isArray(dnaObj[dk])?'array':typeof dnaObj[dk]}`).join('; ')}. Example: {"face":"orange tabby, green eyes","wardrobe":"red apron"}.`);
  }
  const normAnchorMode=absent(e.anchorMode)?undefined:e.anchorMode;
  requireOk(normAnchorMode===undefined||ALLOWED_ANCHOR_MODES.includes(normAnchorMode),`INVALID_ANCHOR_MODE — entities[${idx}].anchorMode=${JSON.stringify(e.anchorMode)} must be one of [${ALLOWED_ANCHOR_MODES.join(', ')}].`);
  requireOk(e.referenceNodeId===undefined||e.referenceNodeId===null||(typeof e.referenceNodeId==='string'&&e.referenceNodeId.length<=128&&(!e.referenceNodeId.trim()||string(e.referenceNodeId,128))),`INVALID_REFERENCE_NODE — entities[${idx}].referenceNodeId must be an existing image node ID string or omitted.`);
  ids.add(e.id);
 }
 for(const [i,s] of v.shots.entries()){
  requireOk(record(s),`INVALID_OR_DUPLICATE_SHOT — shots[${i}] must be an object.`);
  const badShotKeys=Object.keys(s).filter(k=>!ALLOWED_SHOT_KEYS.includes(k));
  requireOk(!badShotKeys.length,`UNKNOWN_SHOT_FIELD — shots[${i}] has unexpected key(s): [${badShotKeys.join(', ')}]. Allowed: ${ALLOWED_SHOT_KEYS.join(', ')}.`);
  const shotProblems = [
   !string(s.id,40)||!idPattern.test(s.id) ? 'id: use ASCII letter followed by up to 39 letters/digits/_/-' : shotIds.has(s.id) ? 'id: duplicate; use a unique ID and update screenplay references' : '',
   !string(s.action,4000) ? 'action: non-empty string, maximum 4000 characters (actual length '+(typeof (s as {action?:unknown}).action==='string'?((s as {action:string}).action).length:typeof (s as {action?:unknown}).action)+')' : '',
   !finite(s.durationSeconds)||s.durationSeconds<1||s.durationSeconds>15 ? 'durationSeconds: number from 1 to 15; split an overloaded shot instead of truncating its action' : '',
  ].filter(Boolean);
  requireOk(!shotProblems.length,`INVALID_OR_DUPLICATE_SHOT — shots[${i}]: ${shotProblems.join('; ')}.`);
  requireOk(Array.isArray(s.entityIds)&&s.entityIds.every(x=>typeof x==='string'&&ids.has(x))&&new Set(s.entityIds).size===s.entityIds.length,`UNKNOWN_OR_DUPLICATE_ENTITY — shots[${i}] (${s.id}) entityIds=${JSON.stringify(s.entityIds)} must only reference unique declared entity ids=[${[...ids].join(', ')}].`);
  requireOk(s.speakerIds===undefined||s.speakerIds===null||(Array.isArray(s.speakerIds)&&s.speakerIds.every(x=>typeof x==='string'&&s.entityIds.includes(x))&&new Set(s.speakerIds).size===s.speakerIds.length),`INVALID_SPEAKER_IDS — shots[${i}] (${s.id}) speakerIds=${JSON.stringify(s.speakerIds)} must be a unique subset of this shot's entityIds=[${s.entityIds.join(', ')}] (use [] for a silent closed-mouth shot).`);
  requireOk(allowedBoundary.has(s.boundary)&&(i===0?s.boundary==='initial'||s.boundary==='morph':s.boundary!=='initial'),`INVALID_BOUNDARY — shots[${i}] (${s.id}) boundary=${JSON.stringify(s.boundary)} invalid (shot 0 must be "initial" or "morph"; shots 1+ cannot be "initial").`);
  for(const k of ['camera','lighting','environment','audio','startFrame','endFrame'] as const)requireOk(optionalText(s[k],4000),`INVALID_SHOT_FIELD_${k.toUpperCase()} — shots[${i}].${k} must be string <= 4000 chars.`);
  const rawRec=s as unknown as Record<string,unknown>;
  requireOk(optionalText(rawRec.visualStart,4000),`INVALID_SHOT_FIELD_STARTFRAME — shots[${i}].visualStart must be string <= 4000 chars.`);
  requireOk(optionalText(rawRec.visualEnd,4000),`INVALID_SHOT_FIELD_ENDFRAME — shots[${i}].visualEnd must be string <= 4000 chars.`);
  const resolvedStartFrame=!absent(s.startFrame)?s.startFrame:(!absent(rawRec.visualStart)?String(rawRec.visualStart):undefined);
  const resolvedEndFrame=!absent(s.endFrame)?s.endFrame:(!absent(rawRec.visualEnd)?String(rawRec.visualEnd):undefined);
  requireOk(optionalText(s.spatial,2000),`INVALID_SHOT_FIELD_SPATIAL — shots[${i}].spatial must be string <= 2000 chars.`);
  requireOk(optionalText(s.initialContainment,2000),`INVALID_SHOT_FIELD_INITIAL_CONTAINMENT — shots[${i}].initialContainment must be string <= 2000 chars.`);
  requireOk(optionalText(s.dialogue,2000),`INVALID_SHOT_FIELD_DIALOGUE — shots[${i}].dialogue must be string <= 2000 chars.`);
  requireOk(optionalText(s.mediumLock,1000),`INVALID_SHOT_FIELD_MEDIUM_LOCK — shots[${i}].mediumLock must be string <= 1000 chars.`);
  requireOk(optionalStringArray(s.hardConstraints,24,1000),`INVALID_SHOT_HARD_CONSTRAINTS — shots[${i}].hardConstraints must be an array(0..24) of non-empty strings <= 1000 chars.`);
  requireOk(optionalRecordArray(s.atomicActions,24),`INVALID_SHOT_ATOMIC_ACTIONS — shots[${i}].atomicActions must be an array(0..24) of action objects.`);
  requireOk(optionalLedger(s.objectLedger,48),`INVALID_SHOT_OBJECT_LEDGER — shots[${i}].objectLedger must be an object or array(0..48) of ledger entry objects.`);
 requireOk(s.enhancePrompt===undefined||s.enhancePrompt===null||typeof s.enhancePrompt==='boolean',`INVALID_SHOT_ENHANCE_PROMPT — shots[${i}].enhancePrompt must be boolean.`);
  const normRole=absent(s.promptRole)?undefined:s.promptRole;
  requireOk(normRole===undefined||ALLOWED_PROMPT_ROLES.includes(normRole),`INVALID_SHOT_PROMPT_ROLE — shots[${i}].promptRole=${JSON.stringify(s.promptRole)} must be one of [${ALLOWED_PROMPT_ROLES.join(', ')}].`);
  const normStrategy=normalizeShotStrategy(s.strategy,s.boundary);
  requireOk(normStrategy===undefined||['auto','t2v','reference','keyframe_i2v'].includes(normStrategy),`INVALID_SHOT_STRATEGY — shots[${i}].strategy=${JSON.stringify(s.strategy)} must be auto, t2v, keyframe_i2v, or reference.`);
  if(s.boundary==='morph')requireOk(string(resolvedStartFrame)&&string(resolvedEndFrame),`MORPH_ENDPOINTS_REQUIRED — shots[${i}] (${s.id}) with boundary="morph" requires non-empty startFrame and endFrame.`);
  shotIds.add(s.id);
 }
 const crossShots=v.shots.slice(1).filter(s=>s.boundary==='crossfade').map(s=>s.id);
 const nonCrossShots=v.shots.slice(1).filter(s=>s.boundary!=='crossfade').map(s=>s.id);
 const cross=crossShots.length;
 requireOk(!cross||cross===v.shots.length-1,`MIXED_CROSSFADE_UNSUPPORTED — either all non-initial shots use "crossfade" or none do (crossfade shots=[${crossShots.join(', ')}], non-crossfade shots=[${nonCrossShots.join(', ')}]). Switch those crossfade shots to "hard_cut"/"continuous" or use "crossfade" on every shot after shot 0.`);
 const overlap=cross?(absent(v.crossfadeSeconds)?0.5:(typeof v.crossfadeSeconds==='number'?v.crossfadeSeconds:NaN)):0;
 requireOk(finite(overlap)&&overlap>=0&&overlap<=2&&(!cross||(overlap>0&&v.shots.every((s,idx)=>s.durationSeconds>(idx>0&&idx<v.shots.length-1?2*overlap:overlap)))),'INVALID_CROSSFADE — crossfadeSeconds must be 0..2 and shorter than endpoint shots (and < half of middle shots).');
 const shotSum=v.shots.reduce((a,s)=>a+s.durationSeconds,0);
 requireOk(Math.abs(shotSum-cross*overlap-v.durationSeconds)<0.01,`TIMELINE_DURATION_MISMATCH — shots.durationSeconds=[${v.shots.map(s=>s.durationSeconds).join(', ')}], sum=${shotSum}s, crossfadeOverlap=${cross*overlap}s, computed total=${shotSum-cross*overlap}s, declared total=${v.durationSeconds}s. Preserve any user-requested duration: reallocate or split shots within physical action timing limits; otherwise set durationSeconds to the computed total. Do not silently shorten required actions.`);
 // Null/blank means no attached reference; never coerce an actual ID or bypass receipt validation.
 const {style,genreId,mediumLock,hardConstraints,atomicActions,objectLedger,enhancePrompts,enhanceStyle,serviceTier:_st,qualityTarget:_qt,...base}=v;
 void _st; void _qt;
 const cleanIntentHard=Array.isArray(hardConstraints)?hardConstraints.map(c=>c.trim()).filter(Boolean):undefined;
 return {
  ...base,
  ...(!absent(genreId)?{genreId:genreId!.trim()}:{}),
  ...(!absent(style)?{style}:{}),
  ...(!absent(mediumLock)?{mediumLock:mediumLock!.trim()}:{}),
  ...(cleanIntentHard?.length?{hardConstraints:cleanIntentHard}:{}),
  ...(Array.isArray(atomicActions)&&atomicActions.length?{atomicActions}:{}),
  ...(objectLedger!==undefined&&objectLedger!==null?{objectLedger}:{}),
  ...(normTier?{serviceTier:normTier}:{}),
  ...(normQuality?{qualityTarget:normQuality}:{}),
  ...(typeof enhancePrompts==='boolean'?{enhancePrompts}:{}),
  ...(!absent(enhanceStyle)?{enhanceStyle:enhanceStyle!.trim()}:{}),
  entities:v.entities.map(e=>{
   const {voice,dna,anchorMode,referenceNodeId,...rest}=e;
   const cleanDna=record(dna)?Object.fromEntries(ALLOWED_DNA_KEYS.map(k=>[k,typeof dna[k]==='string'?dna[k]!.trim():'']).filter(([,val])=>Boolean(val))) as EntityDna:undefined;
   const am=absent(anchorMode)?undefined:anchorMode;
   return {...rest,...(!absent(voice)?{voice}:{}),...(cleanDna&&Object.keys(cleanDna).length?{dna:cleanDna}:{}),...(am?{anchorMode:am}:{}),...(!absent(referenceNodeId)?{referenceNodeId}:{})};
  }),
  shots:v.shots.map(s=>{
   const rawShot=s as Shot&{visualStart?:string;visualEnd?:string};
   const {camera,lighting,environment,spatial,initialContainment,dialogue,speakerIds,audio,startFrame,endFrame,visualStart,visualEnd,strategy,promptRole,mediumLock:shotMediumLock,hardConstraints:shotHard,atomicActions:shotActions,objectLedger:shotLedger,enhancePrompt,...rest}=rawShot;
   const effStart=!absent(startFrame)?startFrame:(!absent(visualStart)?visualStart:undefined);
   const effEnd=!absent(endFrame)?endFrame:(!absent(visualEnd)?visualEnd:undefined);
   const st=normalizeShotStrategy(strategy,s.boundary) as Shot['strategy']|undefined;
   const pr=absent(promptRole)?undefined:promptRole;
   const cleanShotHard=Array.isArray(shotHard)?shotHard.map(c=>c.trim()).filter(Boolean):undefined;
   return {
    ...rest,
    ...(!absent(camera)?{camera}:{}),
    ...(!absent(lighting)?{lighting}:{}),
    ...(!absent(environment)?{environment}:{}),
    ...(!absent(spatial)?{spatial}:{}),
    ...(!absent(initialContainment)?{initialContainment:initialContainment!.trim()}:{}),
    ...(!absent(dialogue)?{dialogue}:{}),
    ...(Array.isArray(speakerIds)?{speakerIds}:{}),
    ...(!absent(audio)?{audio}:{}),
    ...(effStart?{startFrame:effStart}:{}),
    ...(effEnd?{endFrame:effEnd}:{}),
    ...(st?{strategy:st}:{}),
    ...(pr?{promptRole:pr}:{}),
    ...(!absent(shotMediumLock)?{mediumLock:shotMediumLock!.trim()}:{}),
    ...(cleanShotHard?.length?{hardConstraints:cleanShotHard}:{}),
    ...(Array.isArray(shotActions)&&shotActions.length?{atomicActions:shotActions}:{}),
    ...(shotLedger!==undefined&&shotLedger!==null?{objectLedger:shotLedger}:{}),
    ...(typeof enhancePrompt==='boolean'?{enhancePrompt}:{}),
   };
  }),
 };
}
