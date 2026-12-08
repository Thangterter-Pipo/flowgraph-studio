import type {Intent} from '../planner/workflowIntentParser';
import {storyCharacterBindings,type UniversalStoryDna} from '../story/UniversalStoryEngine';
export type StateFact={key:string;value:string};
export type StateChange={key:string;before:string;after:string};
export const SHOT_SCALES=['extreme wide','wide','medium full','medium','medium close-up','close-up','extreme close-up','insert'] as const;
export const CAMERA_MOVES=['static','pan','tilt','dolly in','dolly out','tracking','orbit','crane','handheld','zoom'] as const;
export type Cinematography={scale:typeof SHOT_SCALES[number];movement:typeof CAMERA_MOVES[number];angle?:string;framing?:string;focus?:string;lighting?:string};
export type ActionBeat={action:string;minimumSeconds:number;repetitions?:number;secondsPerRepetition?:number};
export type ScriptShot={actionBeats?:ActionBeat[];shotId:string;sceneId:string;beatIds:string[];purpose:string;preconditions:StateFact[];changes:StateChange[];acceptanceCriteria:string[];timeJump?:string;emotionalPurpose?:string;visualStart?:string;visualEnd?:string;cinematography?:Cinematography};
export type Screenplay={version:1;brief:string;audience:string;message:string;initialState:StateFact[];finalState:StateFact[];shots:ScriptShot[]};
export type ScriptIssue={code:string;detail:string;severity:'error'|'warning';shotId?:string};
export type ScriptReport={status:'PASS'|'BLOCKED'|'REVIEW_REQUIRED'|'UNVERIFIED';issues:ScriptIssue[];coverage:{shots:number;beats:number;stateChanges:number};semanticQuality:'UNVERIFIED'};
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const txt=(v:unknown,max=600):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const key=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(v);
const strings=(v:unknown,max:number):v is string[]=>Array.isArray(v)&&v.length<=max&&v.every(x=>txt(x));
const facts=(v:unknown):v is StateFact[]=>Array.isArray(v)&&v.length<=80&&v.every(x=>rec(x)&&exact(x,['key','value'])&&key(x.key)&&txt(x.value));
const changes=(v:unknown):v is StateChange[]=>Array.isArray(v)&&v.length<=40&&v.every(x=>rec(x)&&exact(x,['key','before','after'])&&key(x.key)&&txt(x.before)&&txt(x.after));
const norm=(s:string)=>s.trim().normalize('NFC');
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).every(k=>keys.includes(k));
const optional=(v:unknown,max=600)=>v===undefined||txt(v,max);
// Tool clients may serialize an omitted optional string as an empty string or a no-jump sentinel.
const validTimeJump=(v:unknown):v is string|undefined=>v===undefined||(typeof v==='string'&&v.length<=600);
const hasTimeJump=(v:string|undefined)=>v!==undefined&&!['','none','continuous','no jump','no time jump'].includes(v.trim().toLowerCase());
const actionBeats=(v:unknown):v is ActionBeat[]=>Array.isArray(v)&&v.length>=1&&v.length<=12&&v.every(b=>rec(b)&&exact(b,['action','minimumSeconds','repetitions','secondsPerRepetition'])&&txt(b.action,240)&&typeof b.minimumSeconds==='number'&&Number.isFinite(b.minimumSeconds)&&b.minimumSeconds>=0.25&&b.minimumSeconds<=15&&(
 (b.repetitions===undefined&&b.secondsPerRepetition===undefined)||
 (typeof b.repetitions==='number'&&Number.isInteger(b.repetitions)&&b.repetitions>=1&&b.repetitions<=100&&typeof b.secondsPerRepetition==='number'&&Number.isFinite(b.secondsPerRepetition)&&b.secondsPerRepetition>=0.25&&b.secondsPerRepetition<=15)
));
const cinema=(v:unknown):v is Cinematography=>rec(v)&&exact(v,['scale','movement','angle','framing','focus','lighting'])&&(SHOT_SCALES as readonly unknown[]).includes(v.scale)&&(CAMERA_MOVES as readonly unknown[]).includes(v.movement)&&['angle','framing','focus','lighting'].every(k=>optional(v[k],200));
export function cinematicDirection(c:Cinematography){return {camera:[c.scale+' shot',c.movement==='static'?'locked-off camera':c.movement,c.angle,c.framing,c.focus].filter(Boolean).join(', '),lighting:c.lighting};}
export function evaluateScript(intent:Intent,input:unknown,story?:UniversalStoryDna,warnings:readonly string[]=[]):ScriptReport{
 const issues:ScriptIssue[]=[];const coverage={shots:0,beats:0,stateChanges:0};
 const add=(code:string,detail:string,shotId?:string,severity:'error'|'warning'='error')=>issues.push({code,detail,severity,...(shotId?{shotId}:{})});
 const finish=(status?:ScriptReport['status']):ScriptReport=>({status:status??(issues.some(x=>x.severity==='error')?'BLOCKED':issues.length?'REVIEW_REQUIRED':'PASS'),issues,coverage,semanticQuality:'UNVERIFIED'});
 if(input===undefined&&!story)return finish('UNVERIFIED');
 if(!rec(input)||!exact(input,['version','brief','audience','message','initialState','finalState','shots'])||JSON.stringify(input).length>60000||input.version!==1||!txt(input.brief,2000)||!txt(input.audience)||!txt(input.message)||!facts(input.initialState)||!facts(input.finalState)||!Array.isArray(input.shots)||input.shots.length!==intent.shots.length){add('INVALID_SCREENPLAY','Provide version 1, brief, audience, message, initial/final facts and one specification per shot.');return finish();}
 const state=new Map<string,string>();
 for(const f of input.initialState){if(state.has(f.key))add('DUPLICATE_INITIAL_FACT',f.key);state.set(f.key,norm(f.value));}
 const order=new Map((story?.structure.beats??[]).map((b,i)=>[b.id,i]));
 const seen=new Set<string>(),completed=new Set<string>(),changedKeys=new Set<string>();let last=-1,scene='';
 let bindings:ReturnType<typeof storyCharacterBindings>|undefined;
 if(story){try{bindings=storyCharacterBindings(story);}catch(e){add('INVALID_STORY_CHARACTER_BINDINGS',String(e));}}
 const beatEntities=new Map<string,Set<string>>();
 for(const [i,raw] of input.shots.entries()){
  const shot=intent.shots[i];
  if(!rec(raw)||!exact(raw,['shotId','sceneId','beatIds','purpose','preconditions','changes','acceptanceCriteria','timeJump','emotionalPurpose','visualStart','visualEnd','cinematography','actionBeats'])||!optional(raw.visualStart,240)||!optional(raw.visualEnd,240)||(raw.cinematography!==undefined&&!cinema(raw.cinematography))||raw.shotId!==shot.id||!key(raw.sceneId)||!strings(raw.beatIds,24)||!txt(raw.purpose)||!facts(raw.preconditions)||!changes(raw.changes)||!strings(raw.acceptanceCriteria,12)||!raw.acceptanceCriteria.length||!validTimeJump(raw.timeJump)||(raw.emotionalPurpose!==undefined&&!txt(raw.emotionalPurpose))){add('INVALID_SHOT_SPEC','Match ordered shot IDs and supply scene, purpose, facts and acceptance criteria.',shot.id);continue;}
  coverage.shots++;
  // Estimates are authored lower bounds, not guarantees of generation quality.
  if(raw.actionBeats!==undefined){
   if(!actionBeats(raw.actionBeats))add('INVALID_ACTION_BEATS','Declare sequential visible actions and positive minimum seconds.',shot.id);
   else{
    // Do not let a low aggregate estimate erase the cost of repeated visible operations.
    const needed=raw.actionBeats.reduce((sum,b)=>sum+Math.max(b.minimumSeconds,(b.repetitions??0)*(b.secondsPerRepetition??0)),0);
    if(needed>shot.durationSeconds+0.001)add('SHOT_ACTION_BUDGET_EXCEEDED','Declared action minimum '+needed.toFixed(2)+'s exceeds '+shot.durationSeconds+'s. Split into supported clips or increase duration; do not speed up physical actions.',shot.id);
   }
  }
  if(scene!==raw.sceneId){if(scene)completed.add(scene);if(completed.has(raw.sceneId))add('NONCONTIGUOUS_SCENE',raw.sceneId,shot.id);if(scene&&['continuous','extend'].includes(shot.boundary))add('CONTINUOUS_SCENE_CHANGE',raw.sceneId,shot.id);scene=raw.sceneId;}
  if(hasTimeJump(raw.timeJump)&&['continuous','extend'].includes(shot.boundary))add('CONTINUOUS_TIME_JUMP','Use an explicit cut.',shot.id);
  if(story&&!raw.beatIds.length)add('MISSING_BEAT_LINK','Link every shot to saved beats.',shot.id);
  for(const id of raw.beatIds){if(story){const pos=order.get(id);if(pos===undefined){add('UNKNOWN_BEAT',id,shot.id);continue;}if(pos<last)add('BEAT_ORDER_REGRESSION',id,shot.id);last=Math.max(last,pos);}seen.add(id);const visible=beatEntities.get(id)??new Set<string>();for(const entityId of shot.entityIds)visible.add(entityId);beatEntities.set(id,visible);}
  const required=new Set<string>();
  for(const f of raw.preconditions){if(required.has(f.key))add('DUPLICATE_PRECONDITION',f.key,shot.id);required.add(f.key);if(state.get(f.key)!==norm(f.value))add('STATE_PRECONDITION_FAILED',f.key+': expected '+f.value+', actual '+(state.get(f.key)??'(undeclared)'),shot.id);}
  const touched=new Set<string>();
  for(const c of raw.changes){if(touched.has(c.key)){add('DUPLICATE_STATE_CHANGE',c.key,shot.id);continue;}touched.add(c.key);if(state.get(c.key)!==norm(c.before)){add('STATE_TRANSITION_FAILED',c.key+': expected '+c.before+', actual '+(state.get(c.key)??'(undeclared)'),shot.id);continue;}state.set(c.key,norm(c.after));changedKeys.add(c.key);coverage.stateChanges++;}
  if(shot.dialogue?.trim()&&shot.speakerIds?.length===0)add('SILENT_DIALOGUE_CONFLICT','Dialogue on explicitly silent shot.',shot.id);
 }
 coverage.beats=seen.size;
 if(story){for(const id of order.keys())if(!seen.has(id))add('UNCOVERED_STORY_BEAT',id);
  if(bindings)for(const beat of story.structure.beats)for(const ref of beat.characterIds??[]){
   const id=bindings.aliases.get(ref)??(bindings.ids.includes(ref)?ref:undefined);
   if(!id)add('UNKNOWN_STORY_CHARACTER',ref+' in '+beat.id);
   else if(!beatEntities.get(beat.id)?.has(id))add('STORY_CHARACTER_NOT_IN_SHOT',id+' in '+beat.id);
  }if(story.presentation.duration!==undefined&&Math.abs(story.presentation.duration-intent.durationSeconds)>.01)add('STORY_DURATION_MISMATCH','Saved story duration differs.');if(story.presentation.aspect_ratio&&story.presentation.aspect_ratio!==intent.aspectRatio)add('STORY_ASPECT_MISMATCH','Saved story aspect differs.');}
 const finalKeys=new Set<string>();
 for(const f of input.finalState){if(finalKeys.has(f.key))add('DUPLICATE_FINAL_FACT',f.key);finalKeys.add(f.key);if(state.get(f.key)!==norm(f.value))add('FINAL_STATE_MISMATCH',f.key+': expected '+f.value);}
 for(const k of changedKeys)if(!finalKeys.has(k))add('MISSING_FINAL_STATE',k);
 if(intent.shots.length>1&&!input.initialState.length)add('NO_DECLARED_CONTINUITY_STATE','Declare invariant or changing facts.',undefined,'warning');
 for(const warning of warnings)add('PLANNER_REVIEW_WARNING',warning,undefined,'warning');
 return finish();
}
