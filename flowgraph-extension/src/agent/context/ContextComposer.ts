import { CORE_SYSTEM, CORE_RULES } from '../core/SYSTEM';
import { isSkillId, skillRegistry, type SkillId } from '../skills/registry';
import { routeDirectorIntent } from '../router/IntentRouter';
import { selectMatchingCustomSkills } from '../skills/CustomSkillStore';
import { parseSlashSkillPrompt } from '../skills/slashSkills';
import { summarizeStoryDnasForContext } from '../story/UniversalStoryEngine';
import { formatDirectorProfileForSystemPrompt } from './DirectorProfileStore';
import {
  formatGenreDirective,
  resolveGenreProfile,
  type GenreId,
  type GenreProfile,
} from '../genre/GenreIntelligence';
import {
  formatCreativeBriefLockForContext,
  hasUserBriefConstraints,
  type CreativeBriefLock,
} from '../brief/CreativeBriefLock';

export const MAX_SKILL_CHARS = 21000;

export interface ComposeDirectorContextOptions {
  genre?: string;
  genreProfile?: GenreProfile;
  creativeBriefLock?: CreativeBriefLock | null;
}

export function loadDirectorSkills(ids: unknown, already: ReadonlySet<SkillId> = new Set(), budget = MAX_SKILL_CHARS) {
  if (!Array.isArray(ids)) throw new Error('INVALID_DIRECTOR_SKILL_IDS');
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length > Object.keys(skillRegistry).length || uniqueIds.some((id) => !isSkillId(id))) {
    throw new Error('INVALID_DIRECTOR_SKILL_IDS');
  }
  const loaded: SkillId[] = [], deferred: SkillId[] = [];
  const chunks: string[] = [];
  let chars = 0;
  for (const id of uniqueIds as SkillId[]) {
    if (already.has(id)) continue;
    const chunk = '## ' + id + '\n' + skillRegistry[id].instruction;
    if (chars + chunk.length > budget) {
      deferred.push(id);
      continue;
    }
    loaded.push(id);
    chunks.push(chunk);
    chars += chunk.length;
  }
  return { loaded, deferred, instructions: chunks.join('\n\n'), chars };
}

export function composeDirectorContext(
  prompt: string,
  hasMedia = false,
  projectId?: string,
  options?: ComposeDirectorContextOptions,
) {
  const parsed = parseSlashSkillPrompt(prompt);
  const routingPrompt = parsed.cleanPrompt || prompt;
  const route = routeDirectorIntent(routingPrompt, hasMedia);
  const active = loadDirectorSkills([...parsed.coreSkillIds, ...route.skills]);
  const custom = selectMatchingCustomSkills(routingPrompt, active.loaded, undefined, undefined, parsed.customSkillIds);
  const storyDnaBlock = projectId && route.route !== 'chat' ? summarizeStoryDnasForContext(projectId) : '';
  const directorProfile = formatDirectorProfileForSystemPrompt();
  const invokedLine = parsed.invokedCommands.length
    ? 'Explicitly invoked skills (user requested via slash command — apply with top priority): ' + parsed.invokedCommands.join(', ')
    : '';

  const explicitGenreProvided = Boolean(options?.genreProfile || (options?.genre && options.genre.trim()));
  const nonEmptyBriefLock = hasUserBriefConstraints(options?.creativeBriefLock) ? options!.creativeBriefLock! : undefined;

  const resolvedGenreProfile: GenreProfile =
    options?.genreProfile
    ?? (options?.genre && options.genre.trim()
      ? resolveGenreProfile({ genre: options.genre, prompt: routingPrompt })
      : nonEmptyBriefLock
        ? resolveGenreProfile({ genre: nonEmptyBriefLock.genreId, prompt: routingPrompt })
        : route.genreProfile);

  // CRITICAL: Only append Genre Intelligence / Creative Brief Lock blocks when explicitly supplied
  // so legacy default calls with no lock/genre remain 100% byte-identical for Phase-3 cassettes.
  const genreBlock =
    explicitGenreProvided || nonEmptyBriefLock
      ? formatGenreDirective(resolvedGenreProfile)
      : '';
  const briefLockBlock = nonEmptyBriefLock ? formatCreativeBriefLockForContext(nonEmptyBriefLock) : '';

  const systemPrompt = [
    CORE_SYSTEM,
    CORE_RULES,
    directorProfile.block,
    'Skill catalog: ' + Object.keys(skillRegistry).join(', '),
    'Current route (advisory): ' + route.route,
    invokedLine,
    active.instructions,
    custom.block,
    storyDnaBlock,
    genreBlock,
    briefLockBlock,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    ...active,
    customLoaded: custom.ids,
    invokedSkills: parsed.invokedCommands,
    profileLoaded: directorProfile.loadedFiles,
    cleanPrompt: parsed.cleanPrompt,
    route: route.route,
    genreId: resolvedGenreProfile.id as GenreId,
    genreProfile: resolvedGenreProfile,
    ...(nonEmptyBriefLock ? { creativeBriefLock: nonEmptyBriefLock } : {}),
    systemPrompt,
  };
}
