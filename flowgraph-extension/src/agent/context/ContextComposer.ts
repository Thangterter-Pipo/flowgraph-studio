import { CORE_SYSTEM, CORE_RULES } from '../core/SYSTEM';
import { isSkillId, skillRegistry, type SkillId } from '../skills/registry';
import { routeDirectorIntent } from '../router/IntentRouter';
import { selectMatchingCustomSkills } from '../skills/CustomSkillStore';
import { parseSlashSkillPrompt } from '../skills/slashSkills';
import { summarizeStoryDnasForContext } from '../story/UniversalStoryEngine';
import { formatDirectorProfileForSystemPrompt } from './DirectorProfileStore';
export const MAX_SKILL_CHARS=21000;
export function loadDirectorSkills(ids: unknown, already: ReadonlySet<SkillId> = new Set(), budget = MAX_SKILL_CHARS) {
 if(!Array.isArray(ids)) throw new Error('INVALID_DIRECTOR_SKILL_IDS');
 const uniqueIds=[...new Set(ids)];
 if(uniqueIds.length>Object.keys(skillRegistry).length||uniqueIds.some(id=>!isSkillId(id))) throw new Error('INVALID_DIRECTOR_SKILL_IDS');
 const loaded:SkillId[]=[], deferred:SkillId[]=[]; const chunks:string[]=[]; let chars=0;
 for(const id of uniqueIds as SkillId[]){if(already.has(id))continue;const chunk='## '+id+'\n'+skillRegistry[id].instruction;if(chars+chunk.length>budget){deferred.push(id);continue;}loaded.push(id);chunks.push(chunk);chars+=chunk.length;}
 return {loaded,deferred,instructions:chunks.join('\n\n'),chars};
}
export function composeDirectorContext(prompt:string,hasMedia=false,projectId?:string){
 const parsed=parseSlashSkillPrompt(prompt);
 const routingPrompt=parsed.cleanPrompt||prompt;
 const route=routeDirectorIntent(routingPrompt,hasMedia);
 const active=loadDirectorSkills([...parsed.coreSkillIds,...route.skills]);
 const custom=selectMatchingCustomSkills(routingPrompt,active.loaded,undefined,undefined,parsed.customSkillIds);
 const storyDnaBlock=projectId&&route.route!=='chat'?summarizeStoryDnasForContext(projectId):'';
 const directorProfile=formatDirectorProfileForSystemPrompt();
 const invokedLine=parsed.invokedCommands.length?'Explicitly invoked skills (user requested via slash command — apply with top priority): '+parsed.invokedCommands.join(', '):'';
 const systemPrompt=[CORE_SYSTEM,CORE_RULES,directorProfile.block,'Skill catalog: '+Object.keys(skillRegistry).join(', '),'Current route (advisory): '+route.route,invokedLine,active.instructions,custom.block,storyDnaBlock].filter(Boolean).join('\n\n');
 return {...active,customLoaded:custom.ids,invokedSkills:parsed.invokedCommands,profileLoaded:directorProfile.loadedFiles,cleanPrompt:parsed.cleanPrompt,route:route.route,systemPrompt};
}
