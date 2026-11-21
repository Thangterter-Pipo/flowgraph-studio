export const STORY_DNA_KEY = 'flowgraph.storyDna.v1';
export const MAX_STORY_DNAS = 40;
export type StoryStructureType = 'linear' | 'three_act' | 'loop' | 'hero_journey' | 'slice_of_life' | 'twist' | 'process_asmr';
export interface StoryCharacter { id: string; name: string; role: 'protagonist' | 'supporting' | 'antagonist' | 'helper' | 'object'; traits: string; }
export interface StoryBeat { id: string; phase: 'initial' | 'trigger' | 'progression' | 'obstacle' | 'turning_point' | 'climax' | 'outcome' | 'final_state'; summary: string; characterIds?: string[]; transitionHint?: 'cut' | 'continuous' | 'morph' | 'crossfade'; }
export interface UniversalStoryDna {
  template_id: 'universal_story_v1';
  id: string;
  projectId?: string;
  story: { theme: string; genre: string; world?: string; characters: StoryCharacter[]; setting: string; timeframe?: string; initial_state: string; motivation?: string; goal?: string; trigger?: string; actions: string[]; objects?: string[]; interactions?: string[]; obstacles?: string[]; turning_points?: string[]; climax?: string; outcome: string; final_state?: string; };
  structure: { type: StoryStructureType; beats: StoryBeat[]; scene_count: 'auto'; shot_count: 'auto'; };
  presentation: { visual_style?: string; camera_style?: string; audio_style?: string; duration?: number; aspect_ratio?: '16:9' | '9:16' | '1:1'; };
  variation: { locked_fields: string[]; variable_fields: string[]; dependent_fields: string[]; consistency_rules: string[]; };
  updatedAt: string;
}
const ALLOWED_STRUCTURES = new Set<StoryStructureType>(['linear','three_act','loop','hero_journey','slice_of_life','twist','process_asmr']);
function slugify(s: string): string { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || ('story-' + Date.now()); }
function tokens(s: string): Set<string> { return new Set(s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1)); }
function jaccard(a: Set<string>, b: Set<string>): number { if (!a.size && !b.size) return 1; let inter = 0; for (const x of a) if (b.has(x)) inter += 1; return inter / (a.size + b.size - inter); }
function dnaSignature(d: UniversalStoryDna): Set<string> { return tokens([d.story.theme, d.story.setting, d.story.initial_state, d.story.outcome, ...d.structure.beats.map((b) => b.summary)].join(' ')); }
export function loadStoryDnas(projectId?: string, storage?: Pick<Storage, 'getItem'>): UniversalStoryDna[] { try { const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined); if (!st) return []; const raw = st.getItem(STORY_DNA_KEY); const parsed = raw ? JSON.parse(raw) : []; if (!Array.isArray(parsed)) return []; const all = parsed.filter((x): x is UniversalStoryDna => Boolean(x && x.template_id === 'universal_story_v1' && typeof x.id === 'string')); return projectId ? all.filter((x) => !x.projectId || x.projectId === projectId) : all; } catch { return []; } }
function persistStoryDnas(list: UniversalStoryDna[], storage?: Pick<Storage, 'setItem'>): void { const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined); if (st) st.setItem(STORY_DNA_KEY, JSON.stringify(list.slice(0, MAX_STORY_DNAS))); }
export function saveStoryDna(input: Omit<Partial<UniversalStoryDna>, 'structure' | 'variation'> & { story: UniversalStoryDna['story']; structure: { type: StoryStructureType; beats: StoryBeat[] }; presentation?: UniversalStoryDna['presentation']; variation?: Partial<UniversalStoryDna['variation']> }, projectId?: string, storage?: Pick<Storage, 'getItem' | 'setItem'>): UniversalStoryDna {
  if (!input?.story?.theme?.trim() || !input.story.genre?.trim() || !input.story.initial_state?.trim() || !input.story.outcome?.trim()) throw new Error('STORY_DNA_CORE_FIELDS_REQUIRED');
  if (!ALLOWED_STRUCTURES.has(input.structure?.type)) throw new Error('INVALID_STORY_STRUCTURE');
  if (!Array.isArray(input.structure.beats) || input.structure.beats.length < 2) throw new Error('STORY_DNA_MIN_TWO_BEATS_REQUIRED');
  const id = input.id?.trim() || ('dna:' + slugify(input.story.theme));
  const dna: UniversalStoryDna = {
    template_id: 'universal_story_v1',
    id,
    ...(projectId ? { projectId } : {}),
    story: { ...input.story, characters: Array.isArray(input.story.characters) ? input.story.characters : [], actions: Array.isArray(input.story.actions) ? input.story.actions : [] },
    structure: { type: input.structure.type, beats: input.structure.beats, scene_count: 'auto', shot_count: 'auto' },
    presentation: input.presentation ?? {},
    variation: { locked_fields: input.variation?.locked_fields ?? [], variable_fields: input.variation?.variable_fields ?? [], dependent_fields: input.variation?.dependent_fields ?? [], consistency_rules: input.variation?.consistency_rules ?? [] },
    updatedAt: new Date().toISOString(),
  };
  const all = loadStoryDnas(undefined, storage);
  const idx = all.findIndex((x) => x.id === id);
  const next = idx >= 0 ? all.map((x, i) => (i === idx ? dna : x)) : [dna, ...all];
  persistStoryDnas(next, storage);
  return dna;
}
export function createStoryVariation(baseId: string, overrides: { id?: string; story?: Partial<UniversalStoryDna['story']>; beats?: StoryBeat[]; presentation?: Partial<UniversalStoryDna['presentation']> }, projectId?: string, storage?: Pick<Storage, 'getItem' | 'setItem'>): { dna: UniversalStoryDna; similarity: number; reviewDependentFields: string[] } {
  const all = loadStoryDnas(undefined, storage);
  const base = all.find((x) => x.id === baseId);
  if (!base) throw new Error('STORY_DNA_NOT_FOUND');
  const locked = new Set(base.variation.locked_fields);
  for (const key of Object.keys(overrides.story ?? {})) { if (locked.has(key) || locked.has('story.' + key)) throw new Error('LOCKED_FIELD_MUTATION:' + key); }
  for (const key of Object.keys(overrides.presentation ?? {})) { if (locked.has(key) || locked.has('presentation.' + key)) throw new Error('LOCKED_FIELD_MUTATION:' + key); }
  const nextStory = { ...base.story, ...(overrides.story ?? {}) };
  const nextBeats = overrides.beats?.length ? overrides.beats : base.structure.beats;
  const candidate: UniversalStoryDna = { ...base, id: overrides.id?.trim() || (base.id + '-var-' + Date.now().toString(36)), ...(projectId ? { projectId } : {}), story: nextStory, structure: { ...base.structure, beats: nextBeats }, presentation: { ...base.presentation, ...(overrides.presentation ?? {}) }, updatedAt: new Date().toISOString() };
  const similarity = Number(jaccard(dnaSignature(base), dnaSignature(candidate)).toFixed(2));
  if (similarity >= 0.92) throw new Error('VARIATION_TOO_SIMILAR');
  const saved = saveStoryDna(candidate, projectId, storage);
  return { dna: saved, similarity, reviewDependentFields: base.variation.dependent_fields };
}
