import { requireOk } from './workflowIntentParser';

const DEFAULT_MAX_PROMPT_CHARS = 1150;
const norm = (value?: string): string =>
  (value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

const STYLIZED_CANON_RE =
  /\b(?:stylized\s*3d|3d\s*animat(?:ion|ed)|pixar|disney|dreamworks|2d\s*(?:anime|animat(?:ion|ed))|anime|ghibli|cartoon|hoạt\s*hình|cel[- ]shad(?:ed|ing)|stop[- ]motion|claymation|watercolor|illustration)\b/i;
const SPAM_BUZZWORDS_RE =
  /\b(?:trending on artstation|artstation|award[- ]winning|masterpiece|best quality|octane render|v-?ray|unreal engine(?:\s*\d+)?|8k\s*uhd|ultra\s*hd|\b8k\b)\b/gi;
const PHOTOREAL_CONFLICT_RE =
  /\b(?:(?:non[- ]|not(?:\s+(?:a|an))?\s+|never\s+|no\s+|avoid\s+|without\s+)?(?:photo[- ]?real(?:istic)?|hyper[- ]?realistic|ultra[- ]?realistic|live[- ]action))\b/gi;

const KELVIN_ADJACENT_WORD = '(?:[Ww]arm|[Cc]ool|[Tt]ungsten|[Dd]aylight|[Ll]ighting|[Ll]ight)';
const KELVIN_TOKEN_RE = new RegExp(
  `\\b((?:${KELVIN_ADJACENT_WORD}\\s+)*)(\\d{3,5})\\s?K((?:\\s+${KELVIN_ADJACENT_WORD})*)\\b`,
  'g',
);
const CAMERA_HARDWARE_LEAK_RE =
  /\b(?:(?:no|without|avoid)\s+(?:(?:a|the|any|visible)\s+)?)?(?:(?:locked[- ]off|fixed|static|overhead|top[- ]down|smooth)\s+)?(?:(?:camera\s+)?mounted\s+on\s+(?:a\s+)?tripods?(?:\s+(?:stand|rig|mount|shot|angle|view))?|(?:on\s+a\s+|on\s+)?(?:camera\s+)?tripods?(?:\s+(?:shot|angle|camera|mount|rig|stand|legs?|view))?|(?:overhead|top[- ]down)\s+(?:camera\s+|boom\s+)?(?:rig|arm|mount)(?:\s+(?:shot|angle|view))?|camera\s+(?:rig|stand)(?:\s+(?:shot|angle|view))?|mounted\s+camera(?:\s+(?:shot|angle|view))?|light(?:ing)?\s+stand|c[- ]stand|softbox|monopod|gimbal(?:\s+(?:rig|mount|stabilizer))?)\b/gi;

function isInsideNegatedList(fullText: string, offset: number): boolean {
  const start = Math.max(0, fullText.lastIndexOf('.', offset), fullText.lastIndexOf(';', offset));
  const clause = fullText.slice(start, offset);
  return /\b(?:no|without|avoid)\s+[^.;]*$/i.test(clause) && !/\b(?:with|using|on\s+a)\s+[^.;,]*$/i.test(clause);
}

function rewriteCameraHardwareLeak(match: string, offset: number, fullText: string): string {
  if (/^(?:no|without|avoid)\b/i.test(match) || isInsideNegatedList(fullText, offset)) return match;
  if (/\b(?:overhead|top[- ]down)\b/i.test(match)) return 'clean top-down flat-lay framing';
  if (/\b(?:gimbal)\b/i.test(match)) return 'smooth stabilized tracking';
  if (/\b(?:locked[- ]off|fixed|static)\b/i.test(match)) return 'static locked-off framing';
  if (/\b(?:light(?:ing)?\s+stand|softbox)\b/i.test(match)) return 'soft diffused lighting';
  return 'unobstructed locked-off framing';
}

function kelvinToWords(kelvin: number, preferLightingNoun = false): string {
  const lightWord = preferLightingNoun ? 'lighting' : 'light';
  if (kelvin <= 3600) return `warm tungsten ${lightWord}`;
  if (kelvin <= 4500) return `warm golden ${lightWord}`;
  if (kelvin <= 5800) return 'natural daylight';
  return 'cool daylight';
}

export function sanitizeCinematicText(raw: string, stylizedCanon = false): { text: string; changed: boolean } {
  const original = norm(raw);
  if (!original) return { text: '', changed: false };
  let next = original;

  // Replace em dashes (—) so Google Flow does not mis-render them as caption glyphs.
  if (next.includes('\u2014')) {
    next = next.replace(/\s*\u2014\s*/g, ', ');
  }

  // Convert numeric Kelvin tokens (e.g. 3200K, 5600K) to descriptive lighting words,
  // absorbing adjacent redundant lighting words such as "Warm 3200K tungsten lighting".
  next = next.replace(KELVIN_TOKEN_RE, (_m, prefix: string, digits: string, suffix: string) => {
    const val = Number.parseInt(digits, 10);
    if (!Number.isFinite(val) || val < 1500 || val > 15000) return _m;
    const preferLightingNoun = /\blighting\b/i.test(`${prefix}${suffix}`);
    return kelvinToWords(val, preferLightingNoun);
  });

  // Remove raw #RRGGBB / #RRGGBBAA hex color codes that leak into frames as text.
  next = next.replace(/#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})\b/g, '');

  // Strip low-signal buzzword spam that wastes Flow's 1150-char budget.
  next = next.replace(SPAM_BUZZWORDS_RE, '');

  // Rewrite positive camera-hardware terms (tripod, overhead rig, camera stand)
  // into pure framing language so video models never render literal black rigs
  // inside the shot, while preserving explicit negations ("no tripod").
  next = next.replace(CAMERA_HARDWARE_LEAK_RE, rewriteCameraHardwareLeak);

  // When the canon is explicitly stylized (3D Pixar, anime, cartoon, stop-motion),
  // remove un-negated photorealistic/live-action contradictions while keeping negations.
  if (stylizedCanon) {
    next = next.replace(PHOTOREAL_CONFLICT_RE, (match) =>
      /^(?:non|not|never|no|avoid|without)\b/i.test(match) ? match : '',
    );
  }

  next = next
    .replace(/\(\s*\)/g, '')
    .replace(/\s*,\s*(?:,\s*)+/g, ', ')
    .replace(/([.:;])\s*,\s*/g, '$1 ')
    .replace(/^\s*[,;:]+\s*/, '')
    .replace(/\s*[,;:]+\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { text: next, changed: next !== original };
}

function ensureClause(segment: string): string {
  const trimmed = segment.trim();
  if (!trimmed) return '';
  return /[.!?;:…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function clipOnBoundary(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  if (maxLen <= 1) return text.slice(0, Math.max(0, maxLen));
  const slice = text.slice(0, maxLen - 1);
  const cut = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '), slice.lastIndexOf(', '), slice.lastIndexOf(' '));
  const trimmed = (cut > Math.floor(maxLen * 0.45) ? slice.slice(0, cut) : slice).replace(/[.,;:\s]+$/, '');
  return (trimmed || slice.trim()) + '…';
}

export function canonical(parts: (string | undefined)[], maxChars = DEFAULT_MAX_PROMPT_CHARS): string {
  const p = parts.map(norm).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  requireOk(p.length > 0 && p.length <= maxChars, 'PROMPT_BUDGET_EXCEEDED: shorten action or descriptors without removing identity constraints');
  return p;
}

export interface PromptBudgetResult {
  text: string;
  compacted: boolean;
  sanitized?: boolean;
}

export interface CompileShotPromptInput {
  core: (string | undefined)[];
  camera?: string;
  spatial?: string;
  environment?: string;
  lighting?: string;
  dialogue?: string;
  lipSync?: string;
  audio?: string;
  style?: string;
  entities?: Array<{ id: string; description: string }>;
  continuity?: string;
  isStillKeyframe?: boolean;
  maxChars?: number;
}

/**
 * Compile a shot or keyframe prompt within Flow's 1150-char limit in cinema-grade order:
 * [Camera/Framing] -> [Core Action] -> [Spatial Blocking] -> [Environment & Lighting] -> [Style] -> [Entity Locks] -> [Dialogue] -> [Lip-Sync Lock] -> [Audio] -> [Continuity].
 * Automatically sanitizes Flow token leaks (em dashes, raw Kelvin, hex codes, conflicting buzzwords),
 * omits audio/dialogue/lipSync from still keyframes (`isStillKeyframe: true`), and compacts verbose style/entity/environment descriptors
 * if needed while preserving core action, dialogue, lip-sync mouth-lock, and every entity ID lock.
 */
export function compileShotPrompt(input: CompileShotPromptInput): PromptBudgetResult {
  const maxChars = input.maxChars ?? DEFAULT_MAX_PROMPT_CHARS;
  const normStyle = norm(input.style);
  const styleExplicitlyReal = /\b(?:photoreal(?:istic)?|documentary|live[- ]action|food\s+commercial)\b/i.test(normStyle) && !STYLIZED_CANON_RE.test(normStyle);
  const entityProbe = (input.entities ?? []).map((e) => norm(e.description)).join(' ');
  const stylizedCanon = !styleExplicitlyReal && STYLIZED_CANON_RE.test([normStyle, ...input.core.map(norm), entityProbe].filter(Boolean).join(' '));

  let sanitized = false;
  const clean = (val?: string): string => {
    const res = sanitizeCinematicText(val ?? '', stylizedCanon);
    if (res.changed) sanitized = true;
    return res.text;
  };

  const camera = clean(input.camera);
  const coreParts = input.core.map(clean).filter(Boolean);
  const spatial = clean(input.spatial);
  const environment = clean(input.environment);
  const lighting = clean(input.lighting);
  const style = clean(input.style);
  const rawDialogue = input.isStillKeyframe ? '' : clean(input.dialogue);
  const dialogue = rawDialogue
    ? /^(?:dialogue|spoken|lời\s*thoại|thoại)\s*:/i.test(rawDialogue)
      ? rawDialogue
      : `Dialogue: ${rawDialogue}`
    : '';
  const lipSync = input.isStillKeyframe ? '' : clean(input.lipSync);
  const rawAudio = input.isStillKeyframe ? '' : clean(input.audio);
  const audio = rawAudio
    ? /^(?:audio|sfx|foley|asmr|ambience|dialogue|voice|âm thanh|thoại|tiếng)\s*:/i.test(rawAudio)
      ? rawAudio
      : `Audio: ${rawAudio}`
    : '';
  const continuity = clean(input.continuity);
  const entities = (input.entities ?? [])
    .map((e) => ({ id: norm(e.id), description: clean(e.description) }))
    .filter((e) => e.id && e.description);

  const assemble = (s: string, env: string, light: string, sp: string, ents: Array<{ id: string; description: string }>) =>
    [
      camera ? ensureClause(camera) : '',
      ...coreParts.map(ensureClause),
      sp ? ensureClause(sp) : '',
      env ? ensureClause(env) : '',
      light ? ensureClause(light) : '',
      s ? ensureClause(s) : '',
      ...ents.map((e) => ensureClause(`${e.id}: ${e.description}`)),
      dialogue ? ensureClause(dialogue) : '',
      lipSync ? ensureClause(lipSync) : '',
      audio ? ensureClause(audio) : '',
      continuity ? ensureClause(continuity) : '',
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

  const verbatim = assemble(style, environment, lighting, spatial, entities);
  if (verbatim.length > 0 && verbatim.length <= maxChars) {
    return { text: verbatim, compacted: false, ...(sanitized ? { sanitized: true } : {}) };
  }

  let nextStyle = style;
  let nextEnv = environment;
  let nextLighting = lighting;
  let nextSpatial = spatial;
  let nextEntities = entities;
  const baseOnlyLen = assemble('', '', '', '', []).length;
  if (baseOnlyLen > maxChars) {
    requireOk(false, 'PROMPT_BUDGET_EXCEEDED: shorten action or descriptors without removing identity constraints');
  }

  // Step 1: Compact verbose style down to <= 150 chars if needed.
  if (nextStyle && assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length - maxChars;
    const styleBudget = Math.max(40, Math.min(150, nextStyle.length - excess));
    nextStyle = clipOnBoundary(nextStyle, styleBudget);
  }

  // Step 2: Compact verbose environment, lighting, and spatial blocking if still over budget.
  if (nextEnv && assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length - maxChars;
    nextEnv = clipOnBoundary(nextEnv, Math.max(36, Math.min(120, nextEnv.length - excess)));
  }
  if (nextLighting && assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length - maxChars;
    nextLighting = clipOnBoundary(nextLighting, Math.max(36, Math.min(120, nextLighting.length - excess)));
  }
  if (nextSpatial && assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length - maxChars;
    nextSpatial = clipOnBoundary(nextSpatial, Math.max(40, Math.min(140, nextSpatial.length - excess)));
  }

  // Step 3: Proportionally compact entity descriptions while preserving every entity ID & lock prefix,
  // dialogue verbatim text, and lip-sync mouth-lock directive.
  if (nextEntities.length > 0 && assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const fixedLen = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, []).length;
    const overheadPerEntity = 4; // space + ': ' + trailing '.'
    const idsLen = nextEntities.reduce((sum, e) => sum + e.id.length + overheadPerEntity, 0);
    const descBudget = maxChars - fixedLen - idsLen;
    const minPerEntity = Math.min(40, Math.floor(descBudget / nextEntities.length));
    if (descBudget <= 0 || minPerEntity < 12) {
      requireOk(false, 'PROMPT_BUDGET_EXCEEDED: shorten action or descriptors without removing identity constraints');
    }
    const totalRawDesc = nextEntities.reduce((sum, e) => sum + e.description.length, 0);
    let remaining = descBudget;
    nextEntities = nextEntities.map((e, idx) => {
      const reserveForRest = (nextEntities.length - 1 - idx) * minPerEntity;
      const maxThis = Math.max(minPerEntity, remaining - reserveForRest);
      const share =
        idx === nextEntities.length - 1
          ? remaining
          : Math.max(minPerEntity, Math.floor((e.description.length / Math.max(1, totalRawDesc)) * descBudget));
      const allowed = Math.min(e.description.length, Math.max(12, Math.min(maxThis, share)));
      remaining -= allowed;
      return { id: e.id, description: clipOnBoundary(e.description, allowed) };
    });
  }

  const final = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities);
  requireOk(final.length > 0 && final.length <= maxChars, 'PROMPT_BUDGET_EXCEEDED: shorten action or descriptors without removing identity constraints');
  return { text: final, compacted: true, ...(sanitized ? { sanitized: true } : {}) };
}
