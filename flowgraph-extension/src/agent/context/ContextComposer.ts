import { CORE_SYSTEM, CORE_RULES } from '../core/SYSTEM';
import { isSkillId, skillRegistry, type SkillId } from '../skills/registry';
import { routeDirectorIntent } from '../router/IntentRouter';
import { selectMatchingCustomSkills } from '../skills/CustomSkillStore';
import { summarizeStoryDnasForContext } from '../story/UniversalStoryEngine';
export const MAX_SKILL_CHARS=7500;
export function loadDirectorSkills(ids: unknown, already: ReadonlySet<SkillId> = new Set(), budget = MAX_SKILL_CHARS) {
 if(!Array.isArray(ids)||ids.length>27||ids.some(id=>!isSkillId(id))) throw new Error('INVALID_DIRECTOR_SKILL_IDS');
 const loaded:SkillId[]=[], deferred:SkillId[]=[]; const chunks:string[]=[]; let chars=0;
 for(const id of new Set(ids as SkillId[])){if(already.has(id))continue;const chunk='## '+id+'\n'+skillRegistry[id].instruction;if(chars+chunk.length>budget){deferred.push(id);continue;}loaded.push(id);chunks.push(chunk);chars+=chunk.length;}
 return {loaded,deferred,instructions:chunks.join('\n\n'),chars};
}
export function composeDirectorContext(prompt:string,hasMedia=false){
 const route=routeDirectorIntent(prompt,hasMedia);const active=loadDirectorSkills(route.skills);
 const custom=selectMatchingCustomSkills(prompt,active.loaded);
 const storyDnaBlock=summarizeStoryDnasForContext();
 const systemPrompt=[CORE_SYSTEM,CORE_RULES,'Skill catalog: '+Object.keys(skillRegistry).join(', '),'Current route (advisory): '+route.route,active.instructions,custom.block,storyDnaBlock].filter(Boolean).join('\n\n');
 return {...active,customLoaded:custom.ids,route:route.route,systemPrompt};
}
