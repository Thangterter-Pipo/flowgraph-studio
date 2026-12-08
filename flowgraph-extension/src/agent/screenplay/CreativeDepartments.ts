import type {Intent} from '../planner/workflowIntentParser';
import type {Screenplay,ScriptReport} from './ScriptQualityGate';
import type {UniversalStoryDna} from '../story/UniversalStoryEngine';

export type DepartmentStatus='PASS'|'BLOCKED'|'REVIEW_REQUIRED'|'UNVERIFIED';
export type DepartmentReceipt={department:string;status:DepartmentStatus;output:Record<string,unknown>;issues:string[]};
export type CreativeDepartmentReport={version:1;departments:DepartmentReceipt[];semanticReview:'UNVERIFIED'};

/** Independent, deterministic department receipts. They verify declared contracts, not model creativity. */
export function reviewCreativeDepartments(intent:Intent,script:Screenplay|undefined,report:ScriptReport,story?:UniversalStoryDna):CreativeDepartmentReport{
 const out:DepartmentReceipt[]=[];
 const receipt=(department:string,output:Record<string,unknown>,issues:string[]=[],status?:DepartmentStatus)=>{
  out.push({department,status:status??(script?(issues.length?'REVIEW_REQUIRED':'PASS'):'UNVERIFIED'),output,issues});
 };
 receipt('creative-brief',{brief:script?.brief,audience:script?.audience,message:script?.message,genre:intent.genre,durationSeconds:intent.durationSeconds,aspectRatio:intent.aspectRatio});
 receipt('story-architecture',{storyDnaId:story?.id,beatCount:story?.structure.beats.length??0,coveredBeats:report.coverage.beats},report.issues.filter(x=>/BEAT|STORY_/.test(x.code)).map(x=>x.code),story?(report.issues.some(x=>/BEAT|STORY_/.test(x.code))?'BLOCKED':'PASS'):'UNVERIFIED');
 receipt('screenwriting',{sceneIds:[...new Set(script?.shots.map(s=>s.sceneId)??[])],shotCount:intent.shots.length,criteriaCount:script?.shots.reduce((a,s)=>a+s.acceptanceCriteria.length,0)??0},report.issues.filter(x=>/SCREENPLAY|SHOT_SPEC/.test(x.code)).map(x=>x.code),report.status);
 receipt('art-direction',{entityIds:intent.entities.map(e=>e.id),strictIds:intent.entities.filter(e=>e.consistency==='strict').map(e=>e.id),style:intent.style,visibleStates:script?.shots.filter(s=>s.visualStart&&s.visualEnd).length??0},[],'UNVERIFIED');
 receipt('cinematography',{structuredShots:script?.shots.filter(s=>s.cinematography).length??0,totalShots:intent.shots.length},script?.shots.filter(s=>!s.cinematography).map(s=>'UNSPECIFIED_CAMERA:'+s.shotId)??[]);
 receipt('continuity',{stateChanges:report.coverage.stateChanges,initialFacts:script?.initialState.length??0,finalFacts:script?.finalState.length??0},report.issues.filter(x=>/STATE|PRECONDITION|CONTINUOUS|SCENE_CHANGE/.test(x.code)).map(x=>x.code),report.status==='UNVERIFIED'?'UNVERIFIED':report.issues.some(x=>/STATE|PRECONDITION|CONTINUOUS|SCENE_CHANGE/.test(x.code))?'BLOCKED':'PASS');
 receipt('audio-editorial',{dialogueShots:intent.shots.filter(s=>s.dialogue).length,audioSpecified:intent.shots.filter(s=>s.audio).length,cutTypes:intent.shots.map(s=>s.boundary),targetSeconds:intent.durationSeconds},report.issues.filter(x=>/DIALOGUE|SPEAKER|AUDIO/.test(x.detail+' '+x.code)).map(x=>x.code), 'UNVERIFIED');
 receipt('script-supervisor',{coverage:report.coverage,semanticQuality:report.semanticQuality},report.issues.map(x=>x.code),report.status);
 return {version:1,departments:out,semanticReview:'UNVERIFIED'};
}
