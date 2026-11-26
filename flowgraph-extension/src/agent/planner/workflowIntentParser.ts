export type Entity={id:string;description:string;consistency:string;referenceNodeId?:string};
export type Shot={id:string;action:string;camera?:string;lighting?:string;environment?:string;audio?:string;durationSeconds:number;entityIds:string[];boundary:string;startFrame?:string;endFrame?:string;strategy?:'auto'|'t2v'|'reference'|'keyframe_i2v'};
export type Intent={genre:string;durationSeconds:number;aspectRatio:string;fps?:number;style?:string;serviceTier?:string;qualityTarget?:'draft'|'standard'|'master';entities:Entity[];shots:Shot[];crossfadeSeconds?:number};
const idPattern=/^[A-Za-z][\w-]{0,39}$/;
const allowedBoundary=new Set(['initial','hard_cut','match_cut','cut_on_action','beat_cut','whip_pan','continuous','morph','crossfade']);
export const requireOk=(ok:unknown,reason:string)=>{if(!ok)throw new Error(reason);};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const string=(v:unknown,max=800):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const absent=(v:unknown):boolean=>v===undefined||v===null||(typeof v==='string'&&!v.trim());
const optionalText=(v:unknown,max:number):boolean=>v===undefined||v===null||(typeof v==='string'&&v.length<=max);
export function parseVideoIntent(input:unknown):Intent{
 requireOk(record(input),'INVALID_INTENT');
 const v=input as Intent;
 requireOk(Object.keys(v).every(k=>['genre','durationSeconds','aspectRatio','fps','style','serviceTier','qualityTarget','entities','shots','crossfadeSeconds'].includes(k)),'UNKNOWN_INTENT_FIELD');
 requireOk(string(v.genre,100)&&finite(v.durationSeconds)&&v.durationSeconds>=1&&v.durationSeconds<=180,'INVALID_DELIVERY');
 requireOk(['9:16','16:9','1:1'].includes(v.aspectRatio)&&[24,25,30,60].includes(v.fps??24),'INVALID_FORMAT');
 requireOk(optionalText(v.style,500),'INVALID_STYLE');
 requireOk(v.serviceTier===undefined||['SERVICE_TIER_ENTRY','SERVICE_TIER_INTERMEDIATE','SERVICE_TIER_ADVANCED'].includes(v.serviceTier),'INVALID_SERVICE_TIER');
 requireOk(v.qualityTarget===undefined||['draft','standard','master'].includes(v.qualityTarget),'INVALID_QUALITY_TARGET');
 requireOk(Array.isArray(v.entities)&&v.entities.length<=12&&Array.isArray(v.shots)&&v.shots.length>0&&v.shots.length<=24,'INVALID_ENTITIES_OR_SHOTS');
 const ids=new Set<string>(), shotIds=new Set<string>();
 for(const e of v.entities){requireOk(record(e)&&Object.keys(e).every(k=>['id','description','consistency','referenceNodeId'].includes(k)),'UNKNOWN_ENTITY_FIELD');requireOk(record(e)&&string(e.id,40)&&idPattern.test(e.id)&&!ids.has(e.id)&&string(e.description,650)&&['strict','flexible','off'].includes(e.consistency),'INVALID_OR_DUPLICATE_ENTITY');requireOk(e.referenceNodeId===undefined||e.referenceNodeId===null||(typeof e.referenceNodeId==='string'&&e.referenceNodeId.length<=128&&(!e.referenceNodeId.trim()||string(e.referenceNodeId,128))),'INVALID_REFERENCE_NODE');ids.add(e.id);}
 for(const [i,s] of v.shots.entries()){
  requireOk(record(s)&&Object.keys(s).every(k=>['id','action','camera','lighting','environment','audio','durationSeconds','entityIds','boundary','startFrame','endFrame','strategy'].includes(k)),'UNKNOWN_SHOT_FIELD');
  requireOk(record(s)&&string(s.id,40)&&idPattern.test(s.id)&&!shotIds.has(s.id)&&string(s.action,850)&&finite(s.durationSeconds)&&s.durationSeconds>=1&&s.durationSeconds<=15,'INVALID_OR_DUPLICATE_SHOT');
  requireOk(Array.isArray(s.entityIds)&&s.entityIds.every(x=>typeof x==='string'&&ids.has(x))&&new Set(s.entityIds).size===s.entityIds.length,'UNKNOWN_OR_DUPLICATE_ENTITY');
  requireOk(allowedBoundary.has(s.boundary)&&(i===0?s.boundary==='initial'||s.boundary==='morph':s.boundary!=='initial'),'INVALID_BOUNDARY');
  for(const k of ['camera','lighting','environment','audio','startFrame','endFrame'] as const)requireOk(optionalText(s[k],800),'INVALID_SHOT_FIELD_'+k.toUpperCase());
  requireOk(s.strategy===undefined||['auto','t2v','reference','keyframe_i2v'].includes(s.strategy),'INVALID_SHOT_STRATEGY');
  if(s.boundary==='morph')requireOk(string(s.startFrame)&&string(s.endFrame),'MORPH_ENDPOINTS_REQUIRED');
  shotIds.add(s.id);
 }
 const cross=v.shots.slice(1).filter(s=>s.boundary==='crossfade').length;
 requireOk(!cross||cross===v.shots.length-1,'MIXED_CROSSFADE_UNSUPPORTED');
 const overlap=cross?v.crossfadeSeconds??0.5:0;
 requireOk(finite(overlap)&&overlap>=0&&overlap<=2&&(!cross||(overlap>0&&v.shots.every(s=>s.durationSeconds>overlap))),'INVALID_CROSSFADE');
 requireOk(Math.abs(v.shots.reduce((a,s)=>a+s.durationSeconds,0)-cross*overlap-v.durationSeconds)<0.01,'TIMELINE_DURATION_MISMATCH');
 // Null/blank means no attached reference; never coerce an actual ID or bypass receipt validation.
 const {style,...base}=v;
 return {...base,...(!absent(style)?{style}:{}),
  entities:v.entities.map(e=>{const {referenceNodeId,...rest}=e;return absent(referenceNodeId)?rest:e;}),
  shots:v.shots.map(s=>{const {camera,lighting,environment,audio,startFrame,endFrame,strategy,...rest}=s;return {...rest,...(!absent(camera)?{camera}:{}),...(!absent(lighting)?{lighting}:{}),...(!absent(environment)?{environment}:{}),...(!absent(audio)?{audio}:{}),...(!absent(startFrame)?{startFrame}:{}),...(!absent(endFrame)?{endFrame}:{}),...(strategy?{strategy}:{})};})};
}
