import { requireOk } from './workflowIntentParser';

const DEFAULT_MAX_PROMPT_CHARS = 1150;
const norm = (value?: string): string =>
  (value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

const STYLIZED_CANON_RE =
  /\b(?:stylized\s*3d|3d\s*animation|pixar|disney|2d\s*anime|anime|ghibli|cartoon|hoạt\s*hình|cel[- ]shaded|stop[- ]motion|claymation|watercolor|illustration)\b/i;
const SPAM_BUZZWORDS_RE =
  /\b(?:trending on artstation|artstation|award[- ]winning|masterpiece|best quality|octane render|v-?ray|unreal engine(?:\s*\d+)?|8k\s*uhd|ultra\s*hd|\b8k\b)\b/gi;
const PHOTOREAL_CONFLICT_RE =
  /\b(?:non[- ]photoreal(?:istic)?|not\s+photoreal(?:istic)?|photoreal(?:istic)?|hyper[- ]?realistic|ultra[- ]?realistic|live[- ]action)\b/gi;

const KELVIN_ADJACENT_WORD = '(?:warm|cool|tungsten|daylight|lighting|light)';
const KELVIN_TOKEN_RE = new RegExp(
  `\\b((?:${KELVIN_ADJACENT_WORD}\\s+)*)(\\d{3,5})\\s?[kK]((?:\\s+${KELVIN_ADJACENT_WORD})*)\\b`,
  'gi',
);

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

  // When the canon is explicitly stylized (3D Pixar, anime, cartoon, stop-motion),
  // remove un-negated photorealistic/live-action contradictions while keeping negations.
  if (stylizedCanon) {
    next = next.replace(PHOTOREAL_CONFLICT_RE, (match) =>
      /^(?:non|not)\b/i.test(match) ? match : '',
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
  environment?: string;
  lighting?: string;
  audio?: string;
  style?: string;
  entities?: Array<{ id: string; description: string }>;
  continuity?: string;
  isStillKeyframe?: boolean;
  maxChars?: number;
}

/**
 * Compile a shot or keyframe prompt within Flow's 1150-char limit in cinema-grade order:
 * [Camera/Framing] -> [Core Action] -> [Environment & Lighting] -> [Style] -> [Entity Locks] -> [Audio] -> [Continuity].
 * Automatically sanitizes Flow token leaks (em dashes, raw Kelvin, hex codes, conflicting buzzwords),
 * omits audio from still keyframes (`isStillKeyframe: true`), and compacts verbose style/entity descriptors
 * if needed while preserving core action and every entity ID lock.
 */
export function compileShotPrompt(input: CompileShotPromptInput): PromptBudgetResult {
  const maxChars = input.maxChars ?? DEFAULT_MAX_PROMPT_CHARS;
  const rawContextProbe = [input.style, ...input.core].map(norm).filter(Boolean).join(' ');
  const stylizedCanon =
    STYLIZED_CANON_RE.test(rawContextProbe) &&
    !/\bphotoreal(?:istic)?\s+live[- ]action\b/i.test(norm(input.style));

  let sanitized = false;
  const clean = (val?: string): string => {
    const res = sanitizeCinematicText(val ?? '', stylizedCanon);
    if (res.changed) sanitized = true;
    return res.text;
  };

  const camera = clean(input.camera);
  const coreParts = input.core.map(clean).filter(Boolean);
  const environment = clean(input.environment);
  const lighting = clean(input.lighting);
  const style = clean(input.style);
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

  const assemble = (s: string, env: string, light: string, ents: Array<{ id: string; description: string }>) =>
    [
      camera ? ensureClause(camera) : '',
      ...coreParts.map(ensureClause),
      env ? ensureClause(env) : '',
      light ? ensureClause(light) : '',
      s ? ensureClause(s) : '',
      ...ents.map((e) => ensureClause(`${e.id}: ${e.description}`)),
      audio ? ensureClause(audio) : '',
      continuity ? ensureClause(continuity) : '',
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

  const verbatim = assemble(style, environment, lighting, entities);
  if (verbatim.length > 0 && verbatim.length <= maxChars) {
    return { text: verbatim, compacted: false, ...(sanitized ? { sanitized: true } : {}) };
  }

  let nextStyle = style;
  let nextEnv = environment;
  let nextLighting = lighting;
  let nextEntities = entities;
  const baseOnlyLen = assemble('', '', '', []).length;
  if (baseOnlyLen > maxChars) {
    requireOk(false, 'PROMPT_BUDGET_EXCEEDED: shorten action or descriptors without removing identity constraints');
  }

  // Step 1: Compact verbose style down to <= 150 chars if needed.
  if (nextStyle && assemble(nextStyle, nextEnv, nextLighting, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextEntities).length - maxChars;
    const styleBudget = Math.max(40, Math.min(150, nextStyle.length - excess));
    nextStyle = clipOnBoundary(nextStyle, styleBudget);
  }

  // Step 2: Compact verbose environment & lighting down to <= 120 chars each if still over budget.
  if (nextEnv && assemble(nextStyle, nextEnv, nextLighting, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextEntities).length - maxChars;
    nextEnv = clipOnBoundary(nextEnv, Math.max(36, Math.min(120, nextEnv.length - excess)));
  }
  if (nextLighting && assemble(nextStyle, nextEnv, nextLighting, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextEntities).length - maxChars;
    nextLighting = clipOnBoundary(nextLighting, Math.max(36, Math.min(120, nextLighting.length - excess)));
  }

  // Step 3: Proportionally compact entity descriptions while preserving every entity ID & lock prefix.
  if (nextEntities.length > 0 && assemble(nextStyle, nextEnv, nextLighting, nextEntities).length > maxChars) {
    const fixedLen = assemble(nextStyle, nextEnv, nextLighting, []).length;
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
      const share =
        idx === nextEntities.length - 1
          ? remaining
          : Math.max(minPerEntity, Math.floor((e.description.length / Math.max(1, totalRawDesc)) * descBudget));
      const allowed = Math.min(e.description.length, Math.max(12, Math.min(remaining, share)));
      remaining -= allowed;
      return { id: e.id, description: clipOnBoundary(e.description, allowed) };
    });
  }

  const final = assemble(nextStyle, nextEnv, nextLighting, nextEntities);
  requireOk(final.length > 0 && final.length <= maxChars, 'PROMPT_BUDGET_EXCEEDED: shorten action or descriptors without removing identity constraints');
  return { text: final, compacted: true, ...(sanitized ? { sanitized: true } : {}) };
}
