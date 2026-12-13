import { requireOk } from './workflowIntentParser';
import type { PromptRole } from './PromptContradictionDetector';

export type { PromptRole } from './PromptContradictionDetector';

const DEFAULT_MAX_PROMPT_CHARS = 1150;
const norm = (value?: string): string =>
  (value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

const STYLIZED_CANON_RE =
  /\b(?:stylized\s*3d|(?:2d|3d)\s*(?:anime|animat(?:ion|ed))|pixar|disney|dreamworks|anime|ghibli|cartoon|hoạt\s*hình|cel[- ]shad(?:ed|ing)|stop[- ]motion|claymation|watercolor|illustration)\b/i;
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

  next = cleanPunctuation(next);
  return { text: next, changed: next !== original };
}

function cleanPunctuation(raw: string): string {
  return raw
    .replace(/\(\s*\)/g, '')
    .replace(/\s*,\s*(?:,\s*)+/g, ', ')
    .replace(/\s*;\s*(?:;\s*)+/g, '; ')
    .replace(/([.:;])\s*[,;]\s*/g, '$1 ')
    .replace(/^\s*[,;:]+\s*/, '')
    .replace(/\s*[,;:]+\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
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

export function canonical(parts: (string | undefined)[], _maxChars = DEFAULT_MAX_PROMPT_CHARS): string {
  void _maxChars;
  const p = parts.map(norm).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  requireOk(p.length > 0, 'EMPTY_CANONICAL_PROMPT: prompt cannot be empty');
  return p;
}

export interface PromptBudgetResult {
  text: string;
  compacted: boolean;
  sanitized?: boolean;
  role?: PromptRole;
  acceptanceCriteria?: string[];
  preservedHardConstraints?: string[];
}

/**
 * 16-Slot Prompt Intelligence Input Contract (fully backward compatible with legacy CompileShotPromptInput):
 *  1. shotPurpose
 *  2. subjectIdentity (aliased with entities)
 *  3. startingState
 *  4. spatialArrangement (aliased with spatial)
 *  5. primaryAction (merged with core)
 *  6. actionChronology
 *  7. intermediateStates
 *  8. motionDirection
 *  9. endingState
 * 10. camera
 * 11. lighting
 * 12. visualStyle (merged with style + mediumLock)
 * 13. audio (+ dialogue, lipSync)
 * 14. continuity
 * 15. negativeConstraints (aliased with forbidden)
 * 16. acceptanceCriteria (QC contract metadata, omitted from provider char count unless includeAcceptanceCriteria=true)
 */
export interface CompileShotPromptInput {
  core?: (string | undefined)[];
  // 16 structured slots:
  shotPurpose?: string;
  subjectIdentity?: Array<{ id: string; description: string }>;
  entities?: Array<{ id: string; description: string }>;
  startingState?: string;
  spatialArrangement?: string;
  spatial?: string;
  primaryAction?: string;
  actionChronology?: string | readonly string[];
  intermediateStates?: string | readonly string[];
  motionDirection?: string;
  endingState?: string;
  camera?: string;
  environment?: string;
  lighting?: string;
  visualStyle?: string;
  style?: string;
  mediumLock?: string;
  dialogue?: string;
  lipSync?: string;
  audio?: string;
  continuity?: string;
  negativeConstraints?: string | readonly string[];
  forbidden?: string | readonly string[];
  acceptanceCriteria?: string | readonly string[];
  includeAcceptanceCriteria?: boolean;
  // Protected invariants & role selection:
  hardConstraints?: readonly string[];
  promptRole?: PromptRole;
  isStillKeyframe?: boolean;
  maxChars?: number;
  // Surgical repair role fields:
  repairTargetDefect?: string;
  repairCorrection?: string;
  verifiedPassingAttributes?: readonly string[];
}

export type StructuredPromptSlots = CompileShotPromptInput;

function joinListSlot(val?: string | readonly string[]): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  return val.map((item) => norm(item)).filter(Boolean).join('; ');
}

function toStringList(val?: string | readonly string[]): string[] {
  if (!val) return [];
  if (typeof val === 'string') {
    const trimmed = norm(val);
    return trimmed ? [trimmed] : [];
  }
  return val.map((item) => norm(item)).filter(Boolean);
}

const STILL_CAMERA_MOVE_STRIP_RE =
  /\b(?:(?:slow|fast|gentle|gradual|smooth|subtle|wide)\s+)?(?:push(?:es|ing)?[- ]in|pull(?:s|ing)?[- ]?(?:back|out)|dolly[- ]?(?:in|out|forward|back|zoom)|camera\s+(?:pans?|tilts?|tracks?|orbits?)(?:\s+(?:left|right|up|down|across))?|orbit(?:s|ing)?(?:\s+360[- ]?degree)?|crane[- ]?(?:up|down)|whip[- ]?pans?(?:\s+(?:left|right))?|zoom(?:s|ing)?[- ](?:in|out))\b/gi;

function stripCameraMotionForStillRole(cameraText: string): string {
  if (!cameraText) return '';
  const stripped = cleanPunctuation(cameraText.replace(STILL_CAMERA_MOVE_STRIP_RE, ''));
  return stripped || 'Static clean framing';
}

/**
 * Removes future action progressions, multi-beat completion timelines, and post-cut leaks
 * from still image / start_frame prompts so Nano Banana never pre-renders the finished dish/outcome.
 */
export function stripFutureActionForStillFrame(raw: string): string {
  let text = norm(raw);
  if (!text) return '';

  // If multi-beat timestamps exist ("0-2s X. 2-6s Y. 6-8s Z."), keep only the 0-Ns opening beat.
  if (/\b0(?:\.0)?\s*-\s*\d+(?:\.\d+)?\s*s\b/i.test(text)) {
    const segments = text
      .split(/(?=\b\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?\s*s\b)/i)
      .map((s) => s.trim())
      .filter(Boolean);
    const opening = segments.find((s) => /^0(?:\.0)?\s*-\s*\d+/i.test(s));
    if (opening) {
      text = opening.replace(/^0(?:\.0)?\s*-\s*\d+(?:\.\d+)?\s*s\s*[:,-]?\s*/i, '').trim();
    }
  } else {
    text = text.replace(/\b[1-9]\d*(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?\s*s\b[^.;!?]*/gi, '');
  }

  // Strip explicit Ending state / post-cut / time-jump tails.
  text = text
    .replace(/\bending\s+(?:visible\s+)?state\s*:\s*[^.;!?]+/gi, '')
    .replace(/\b(?:then\s+(?:(?:hard|jump|match|smash)\s*[- ]?)?cuts?\s+to|cuts?\s+to\s+(?:a\s+|the\s+)?(?:next|new|wok|pan|stove|oven|plate|plating|later)|after\s+\d+\s*(?:minutes?|mins?|hours?|hrs?|days?)|\d+\s*(?:minutes?|hours?)\s+later)\b[^.;!?]*/gi, '')
    .replace(/[,;]?\s*\b(?:and\s+)?then\s+(?:pours?|stirs?|tosses|flips?|chops?|slices?|cuts?|folds?|places?|transfers?|scoops?|adds?|mixes?|cooks?|fries|sautes?|plates?|serves?|runs?|sprints?|walks?\s+away|turns?\s+into)\b[^.;!?]*/gi, '')
    .replace(/[,;]?\s*\buntil\s+(?:golden[- ]?brown|fully\s+cooked|cooked\s+through|caramelized|melted|dissolved|coated|glossy|empty|finished|completed|crispy|tender)\b[^.;!?]*/gi, '')
    .replace(/[,;]?\s*\bfinally\s+(?:plated|served|cooked|folded|assembled|finished|placed)\b[^.;!?]*/gi, '')
    .replace(/[,;]?\s*\bgradually\s+(?:turns?\s+into|transforms?\s+into|cooks?|browns?|melts?|fills?)\b[^.;!?]*/gi, '');

  return cleanPunctuation(text).replace(/[.]+$/, '').trim();
}

const SOFT_ATMOSPHERIC_FILLER_RE =
  /\b(?:very|extremely|highly|remarkably|exceptionally|delicately|subtly|beautifully|intricately|meticulously|richly|distinctive|sumptuous|gorgeous|luscious|atmospheric)\s+/gi;
const SOFT_ATMOSPHERIC_PHRASES_RE =
  /\b(?:volumetric\s+dust\s+motes?|rich\s+tactile\s+textures?|tactile\s+textures?|gentle\s+ambient\s+haze|subtle\s+film\s+grain|cinematic\s+bokeh\s+falloff)\b/gi;

const PROTECTED_LOCK_PATTERNS: readonly RegExp[] = [
  /Anti-drift:\s*[^.!?]+/gi,
  /\b(?:strictly\s+)?(?:non[- ]photoreal(?:istic)?|not\s+(?:a\s+)?photoreal(?:istic)?(?:\s+film)?|never\s+photoreal(?:istic)?)\b/gi,
  /\b(?:emerald\s+green|sage\s+green|olive\s+green|bright[- ]green|forest\s+green|green|navy\s+blue|dark\s+navy|indigo|blue|crimson|red[- ]pink|scarlet|red|mustard\s+yellow|golden|yellow|ginger|orange|purple|pink|jet[- ]black|matte\s+black|black|crisp\s+white|ivory|white|chestnut|faded\s+linen|brown|charcoal|gr[ae]y)\s+(?:[\w-]+\s+){0,2}(?:apron|jacket|coat|trench\s+coat|shirt|t[- ]shirt|turtleneck|dress|ao\s+dai|ao\s+ba\s+ba|hat|toque(?:\s+hat)?|scarf|hoodie|robe|cloak|uniform|armor|sash|gloves)s?\b/gi,
  /\b(?:tạp\s+dề|áo\s+dài|áo\s+bà\s+ba|áo\s+khoác|mũ)\s+(?:màu\s+)?(?:xanh\s+lá|xanh\s+dương|đỏ|vàng|cam|tím|hồng|đen|trắng|nâu|xám)\b/gi,
  /\b(?:(?:clear|transparent|frosted|opaque)\s+)?(?:glass|ceramic|porcelain|stoneware|wooden|bamboo|oak|stainless[- ]steel|cast[- ]iron|metal|copper|clay|ivory\s+ceramic[- ]wood)\s+(?:[\w-]+\s+){0,2}(?:bowl|cup|mug|jar|dish|plate|tray|cutting\s+board|chopping\s+board|board|wok|pan|skillet|pot|basket|mat|box|container)s?\b/gi,
  /\b[^.;,!?]{0,50}\b(?:inside|within)\s+(?:the\s+|a\s+|an\s+)?(?:[\w-]+\s+){0,3}(?:bowl|cup|jar|dish|plate|tray|wok|pan|pot|basket|box|drawer|container)\b/gi,
  /\b(?:(?:the|a)\s+)?(?:[\w-]+\s+){0,2}(?:cutting\s+board|chopping\s+board|board|bowl|cup|plate|table|counter)\s+is\s+(?:completely\s+|strictly\s+)?empty\b|\bempty\s+(?:cutting\s+board|chopping\s+board)\b/gi,
  /\b(?:left|right|center(?:-(?:left|right))?)\s*:\s*[^.;!?]+/gi,
  /\bonly\s+one\s+[\w-]+(?:\s+[\w-]+){0,3}/gi,
];

function normalizeClauseKey(clause: string): string {
  return clause
    .toLowerCase()
    .replace(/[.!?;:,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function deduplicateInternalAndCrossClauses(text: string, seen: Set<string>): string {
  if (!text) return '';
  // First collapse exact repeated runs produced by string.repeat(N) without delimiters.
  let collapsed = text;
  const repeatMatch = collapsed.match(/^(.{15,450}?)\s+\1(?:\s+\1)+$/);
  if (repeatMatch) {
    collapsed = repeatMatch[1].trim();
  }

  const rawParts = collapsed
    .split(/(?<=[.!?;])\s+|,\s+/)
    .map((p) => p.trim().replace(/[.!?;:,]+$/, '').trim())
    .filter(Boolean);
  if (rawParts.length <= 1) {
    const key = normalizeClauseKey(collapsed);
    if (key.length >= 12 && seen.has(key)) return '';
    if (key.length >= 12) seen.add(key);
    return collapsed;
  }

  const kept: string[] = [];
  for (const part of rawParts) {
    const key = normalizeClauseKey(part);
    if (!key) continue;
    if (key.length >= 10 && seen.has(key)) continue;
    if (key.length >= 10) seen.add(key);
    kept.push(part);
  }
  return cleanPunctuation(kept.join(', '));
}

function compressSoftAdjectives(text: string): string {
  if (!text) return '';
  return cleanPunctuation(
    text.replace(SOFT_ATMOSPHERIC_PHRASES_RE, '').replace(SOFT_ATMOSPHERIC_FILLER_RE, ''),
  );
}

function extractProtectedPhrases(text: string, hardConstraints: readonly string[]): string[] {
  if (!text) return [];
  const found: string[] = [];
  const pushUnique = (candidate: string) => {
    const cleaned = cleanPunctuation(candidate.replace(/^[;:,.\s]+|[;:,.\s]+$/g, ''));
    if (!cleaned) return;
    const lower = cleaned.toLowerCase();
    if (found.some((f) => f.toLowerCase().includes(lower))) return;
    for (let i = found.length - 1; i >= 0; i -= 1) {
      if (lower.includes(found[i].toLowerCase())) found.splice(i, 1);
    }
    found.push(cleaned);
  };

  for (const hc of hardConstraints) {
    const cleanHc = norm(hc);
    if (cleanHc && text.toLowerCase().includes(cleanHc.toLowerCase())) {
      pushUnique(cleanHc);
    }
  }
  for (const re of PROTECTED_LOCK_PATTERNS) {
    const clone = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    let m: RegExpExecArray | null;
    while ((m = clone.exec(text)) !== null) {
      pushUnique(m[0]);
    }
  }
  return found;
}

function clipPreservingProtected(
  text: string,
  budget: number,
  hardConstraints: readonly string[],
  prefixLock = '',
): string {
  if (!text || text.length <= budget) return text;
  const locks = [
    ...(prefixLock ? [prefixLock] : []),
    ...extractProtectedPhrases(text, hardConstraints),
  ];
  const uniqueLocks: string[] = [];
  for (const l of locks) {
    const c = cleanPunctuation(l);
    if (!c) continue;
    if (!uniqueLocks.some((u) => u.toLowerCase().includes(c.toLowerCase()))) {
      uniqueLocks.push(c);
    }
  }

  if (uniqueLocks.length === 0) {
    return budget <= 0 ? '' : clipOnBoundary(text, budget);
  }

  let softRemainder = text;
  for (const lock of uniqueLocks) {
    const escaped = lock.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    softRemainder = softRemainder.replace(new RegExp(escaped, 'gi'), ' ');
  }
  softRemainder = cleanPunctuation(softRemainder);

  const lockedJoined = uniqueLocks.join('; ');
  const remainingForSoft = budget - lockedJoined.length - (softRemainder ? 2 : 0);
  if (remainingForSoft < 16 || !softRemainder) {
    return lockedJoined;
  }
  const clippedSoft = clipOnBoundary(softRemainder, remainingForSoft);
  return cleanPunctuation(`${clippedSoft}; ${lockedJoined}`);
}

/**
 * Compile a shot, keyframe, reference, end-frame, or surgical-repair prompt within Flow's 1150-char limit
 * using the 16-slot Prompt Intelligence contract while preserving 100% backward compatibility with legacy callers.
 */
export function compileShotPrompt(input: CompileShotPromptInput): PromptBudgetResult {
  const maxChars = input.maxChars ?? DEFAULT_MAX_PROMPT_CHARS;
  const role = input.promptRole;
  const isStillRole =
    Boolean(input.isStillKeyframe) ||
    role === 'image' ||
    role === 'start_frame' ||
    role === 'reference' ||
    role === 'end_frame';

  const rawMediumLock = norm(input.mediumLock);
  const rawMergedStyle = [rawMediumLock, norm(input.visualStyle), norm(input.style)]
    .filter(Boolean)
    .filter((v, idx, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === idx)
    .join(', ');

  const rawCoreList = [
    ...(input.core ?? []),
    input.primaryAction,
  ];
  const rawEntityList = [...(input.subjectIdentity ?? []), ...(input.entities ?? [])];
  const dedupedRawEntities = rawEntityList.filter(
    (e, idx, arr) => arr.findIndex((x) => norm(x.id) === norm(e.id) && norm(x.description) === norm(e.description)) === idx,
  );

  const styleExplicitlyReal =
    /\b(?:photoreal(?:istic)?|documentary|live[- ]action|food\s+commercial)\b/i.test(rawMergedStyle) &&
    !STYLIZED_CANON_RE.test(rawMergedStyle);
  const entityProbe = dedupedRawEntities.map((e) => norm(e.description)).join(' ');
  const hardProbe = (input.hardConstraints ?? []).map(norm).join(' ');
  const stylizedCanon =
    !styleExplicitlyReal &&
    STYLIZED_CANON_RE.test(
      [rawMergedStyle, ...rawCoreList.map(norm), norm(input.startingState), entityProbe, hardProbe]
        .filter(Boolean)
        .join(' '),
    );

  let sanitized = false;
  const clean = (val?: string): string => {
    const res = sanitizeCinematicText(val ?? '', stylizedCanon);
    if (res.changed) sanitized = true;
    return res.text;
  };

  const hardConstraints = (input.hardConstraints ?? [])
    .map((hc) => clean(hc))
    .filter(Boolean);
  const acceptanceCriteria = toStringList(input.acceptanceCriteria);
  const mediumLock = clean(input.mediumLock);

  let camera = clean(input.camera);
  if ((role === 'image' || role === 'start_frame' || role === 'end_frame') && camera) {
    camera = stripCameraMotionForStillRole(camera);
  }
  if (role === 'reference') {
    camera = '';
  }

  const shotPurpose = role === 'image' || role === 'start_frame' || role === 'reference' ? '' : clean(input.shotPurpose);
  let startingState = role === 'end_frame' || role === 'reference' ? '' : clean(input.startingState);
  const chronology = isStillRole ? '' : clean(joinListSlot(input.actionChronology));
  const intermediate = isStillRole ? '' : clean(joinListSlot(input.intermediateStates));
  const motionDirection = isStillRole ? '' : clean(input.motionDirection);
  let endingState =
    role === 'image' || role === 'start_frame' || role === 'reference' || (input.isStillKeyframe && role !== 'end_frame')
      ? ''
      : clean(input.endingState);

  let coreParts = rawCoreList.map(clean).filter(Boolean);
  if (role === 'image' || role === 'start_frame') {
    if (startingState && input.primaryAction && (!input.core || input.core.length === 0)) {
      // Explicit startingState + primaryAction on start_frame: omit primaryAction completely!
      coreParts = [];
    } else {
      coreParts = coreParts.map(stripFutureActionForStillFrame).filter(Boolean);
    }
  } else if (role === 'reference') {
    // Reference role locks subject identity/wardrobe/materials without transient future completion outcomes.
    coreParts = (input.core ?? []).map(clean).map(stripFutureActionForStillFrame).filter(Boolean);
  } else if (role === 'end_frame') {
    coreParts = endingState && (!input.core || input.core.length === 0) ? [] : (input.core ?? []).map(clean).filter(Boolean);
  }

  // Repair role: surgically remove target defect phrase and apply affirmative correction + verified passing attributes.
  const repairDefect = norm(input.repairTargetDefect);
  const stripDefect = (val: string): string => {
    if (role !== 'repair' || !repairDefect || !val) return val;
    const escaped = repairDefect.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return cleanPunctuation(val.replace(new RegExp(escaped, 'gi'), ''));
  };
  if (role === 'repair') {
    coreParts = coreParts.map(stripDefect).filter(Boolean);
    const verifiedAttrs = (input.verifiedPassingAttributes ?? []).map(clean).filter(Boolean);
    const correction = clean(input.repairCorrection);
    if (correction) coreParts.unshift(correction);
    if (verifiedAttrs.length > 0) coreParts.push(...verifiedAttrs);
  }

  const mergedSpatialRaw = [input.spatialArrangement, input.spatial]
    .map((s) => clean(s))
    .filter(Boolean)
    .filter((v, idx, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === idx)
    .join('; ');
  const spatial = role === 'repair' ? stripDefect(mergedSpatialRaw) : mergedSpatialRaw;

  const environment = role === 'reference' ? '' : clean(input.environment);
  const lighting = clean(input.lighting);

  const rawStyleClean = [clean(input.visualStyle), clean(input.style)]
    .filter(Boolean)
    .filter((v, idx, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === idx)
    .join(', ');
  const style =
    mediumLock && !rawStyleClean.toLowerCase().includes(mediumLock.toLowerCase())
      ? [mediumLock, rawStyleClean].filter(Boolean).join(', ')
      : rawStyleClean || mediumLock;

  const rawDialogue = isStillRole ? '' : clean(input.dialogue);
  const dialogue = rawDialogue
    ? /^(?:dialogue|spoken|lời\s*thoại|thoại)\s*:/i.test(rawDialogue)
      ? rawDialogue
      : `Dialogue: ${rawDialogue}`
    : '';
  let lipSync = isStillRole ? '' : clean(input.lipSync);
  const rawAudio = isStillRole ? '' : clean(input.audio);
  let audio = rawAudio
    ? /^(?:audio|sfx|foley|asmr|ambience|dialogue|voice|âm thanh|thoại|tiếng)\s*:/i.test(rawAudio)
      ? rawAudio
      : `Audio: ${rawAudio}`
    : '';

  let continuity = clean(input.continuity);
  const negativeList = [...toStringList(input.negativeConstraints), ...toStringList(input.forbidden)]
    .map((n) => clean(n))
    .filter(Boolean);
  const negativeClause = negativeList.length
    ? negativeList
        .map((n) => (/^(?:no|not|never|without|avoid|strictly\s+no|không|cấm)\b/i.test(n) ? n : `No ${n}`))
        .join(', ')
    : '';
  const acceptanceClause =
    input.includeAcceptanceCriteria && acceptanceCriteria.length > 0
      ? `Acceptance: ${acceptanceCriteria.map((a) => clean(a)).filter(Boolean).join('; ')}`
      : '';

  const entities = dedupedRawEntities
    .map((e) => ({ id: norm(e.id), description: clean(e.description) }))
    .filter((e) => e.id && e.description);

  const formatSlotLabeled = (prefix: string, val: string): string => {
    if (!val) return '';
    const re = new RegExp(`^${prefix}\\s*:`, 'i');
    return re.test(val) ? val : `${prefix}: ${val}`;
  };

  const BRIEF_LOCK_PREFIX_RE =
    /^(wardrobe|character|material|object|actor_ownership|medium_style|aspect_ratio|duration|audio|forbidden|setting)\s*:\s*(.+)$/i;
  const BARE_FORBIDDEN_COLOR_RE =
    /^(?:no|never|without)\s+(?:blue|red|green|yellow|orange|pink|purple|black|white|brown|grey|gray)$/i;
  const PROP_NOUN_RE =
    /\b(bowl|cup|mug|jar|dish|plate|tray|board|wok|pan|skillet|pot|basket|box|spoon|knife|fork|spatula|whisk)\b/i;
  const GARMENT_NOUN_RE =
    /\b(apron|coat|jacket|shirt|blouse|hat|cap|beret|beanie|toque|helmet|dress|gown|scarf|gloves?|mittens?|hoodie|sweater|sweatshirt|pants|jeans|trousers|suit|tuxedo|uniform|armor|vest|tie|glasses|spectacles|cape|cloak|tạp\s+dề|áo|mũ|nón|khăn|găng\s+tay|váy|quần)\b/i;
  const DNA_FACET_ID_SET = new Set([
    'identity',
    'age / role',
    'face',
    'hair / fur',
    'wardrobe',
    'proportions',
    'accessories',
    'expression',
    'voice',
    'anti-drift',
  ]);
  const CHARACTER_SPECIES_RULES: ReadonlyArray<{ canonical: string; re: RegExp }> = [
    { canonical: 'cat', re: /\b(?:cats?|kittens?|felines?|mèo|meo)\b/i },
    { canonical: 'dog', re: /\b(?:dogs?|pupp(?:y|ies)|canines?|beagles?|retrievers?|chó|cún)\b/i },
    { canonical: 'fox', re: /\b(?:fox(?:es)?|cáo)\b/i },
    { canonical: 'owl', re: /\b(?:owls?|chim\s+cú|cú\s+mèo)\b/i },
    { canonical: 'bird', re: /\b(?:birds?|crows?|ravens?|eagles?|sparrows?|parrots?|chim)\b/i },
    { canonical: 'rabbit', re: /\b(?:rabbits?|bunn(?:y|ies)|thỏ)\b/i },
    { canonical: 'panda', re: /\b(?:pandas?|gấu\s+trúc)\b/i },
    { canonical: 'bear', re: /\b(?:bears?|gấu)\b/i },
    { canonical: 'hamster', re: /\b(?:hamsters?)\b/i },
    { canonical: 'rodent', re: /\b(?:mouse|mice|rats?|squirrels?|chuột|sóc)\b/i },
    { canonical: 'duck', re: /\b(?:ducks?|ducklings?|vịt)\b/i },
    { canonical: 'penguin', re: /\b(?:penguins?|chim\s+cánh\s+cụt)\b/i },
    { canonical: 'wolf', re: /\b(?:wolf|wolves|sói)\b/i },
    { canonical: 'deer', re: /\b(?:deer|hươu|nai)\b/i },
    { canonical: 'big_cat', re: /\b(?:tigers?|lions?|hổ|sư\s+tử)\b/i },
    { canonical: 'frog', re: /\b(?:frogs?|toads?|ếch)\b/i },
    { canonical: 'turtle', re: /\b(?:turtles?|tortoises?|rùa)\b/i },
    { canonical: 'dragon', re: /\b(?:dragons?|rồng)\b/i },
    { canonical: 'robot', re: /\b(?:robots?|androids?|mechs?|người\s+máy)\b/i },
    { canonical: 'human', re: /\b(?:humans?|men|man|women|woman|boys?|girls?|child(?:ren)?|kids?|persons?|people)\b/i },
  ];
  const GENERIC_ACTOR_ROLE_RE =
    /\b(?:chef|barista|guest|detective|samurai|astronaut|knight|wizard|witch|warrior|soldier|doctor|nurse|teacher|student|artist|musician|driver|pilot|farmer|baker|merchant|monk|protagonist|hero|speaker|đầu\s+bếp|thám\s+tử|võ\s+sĩ|phi\s+hành\s+gia)\b/i;
  const COLOR_STOPWORD_SET = new Set([
    'blue', 'navy', 'cobalt', 'cyan', 'azure', 'indigo',
    'red', 'crimson', 'scarlet', 'burgundy', 'maroon',
    'green', 'emerald', 'olive', 'mint', 'sage', 'forest', 'lime',
    'yellow', 'golden', 'mustard', 'orange', 'ginger', 'amber', 'tangerine',
    'pink', 'rose', 'magenta', 'purple', 'lavender', 'violet',
    'black', 'white', 'ivory', 'brown', 'khaki', 'beige', 'tan',
    'grey', 'gray', 'silver', 'tabby', 'cartoon', 'chibi', 'little', 'small', 'fat', 'fluffy', 'cute',
  ]);

  const extractSpeciesSet = (probe: string): string[] => {
    const found: string[] = [];
    for (const rule of CHARACTER_SPECIES_RULES) {
      if (rule.re.test(probe)) found.push(rule.canonical);
    }
    return found;
  };

  const extractActorHeadTokens = (phrase: string): string[] =>
    phrase
      .toLowerCase()
      .split(/[^a-z0-9\u00C0-\u024F\u1E00-\u1EFF]+/i)
      .filter((t) => t.length >= 3 && !COLOR_STOPWORD_SET.has(t));

  const stripAntiDriftAndNegations = (raw: string): string =>
    raw
      .replace(/;\s*anti[- ]?drift\s*:[^.;\n]*/gi, ' ')
      .replace(/\banti[- ]?drift\s*:[^.;\n]*/gi, ' ')
      .replace(/\b(?:no|not|never|without|zero|avoid)\s+[^,.;!\n()]{1,42}/gi, ' ')
      .toLowerCase();

  const parsedCharLocks: Array<{ val: string; species: string[]; headTokens: string[] }> = [];
  const parsedWardrobeLocks: Array<{ val: string; garment?: string }> = [];
  for (const rawHc of hardConstraints) {
    const m = BRIEF_LOCK_PREFIX_RE.exec(rawHc.trim());
    if (!m) continue;
    const cat = m[1].toLowerCase();
    const v = m[2].trim();
    if (!v || BARE_FORBIDDEN_COLOR_RE.test(v)) continue;
    if (cat === 'character') {
      parsedCharLocks.push({
        val: v,
        species: extractSpeciesSet(v),
        headTokens: extractActorHeadTokens(v),
      });
    } else if (cat === 'wardrobe') {
      parsedWardrobeLocks.push({
        val: v,
        garment: GARMENT_NOUN_RE.exec(v)?.[1]?.toLowerCase(),
      });
    }
  }

  const isTokenSatisfied = (haystackLower: string, phrase: string): boolean => {
    const cleanPhrase = phrase.toLowerCase().trim();
    if (!cleanPhrase) return true;
    if (haystackLower.includes(cleanPhrase)) return true;
    const tokens = cleanPhrase
      .split(/[^a-z0-9]+/i)
      .filter((t) => t.length >= 3 && !['the', 'and', 'with', 'without', 'all', 'every', 'performs', 'physical', 'actions', 'directly'].includes(t));
    return tokens.length > 0 && tokens.every((t) => haystackLower.includes(t));
  };

  const buildMissingHardLocksClause = (
    draftWithoutExtraLocks: string,
    activeEnts: Array<{ id: string; description: string }>,
  ): string => {
    if (hardConstraints.length === 0) return '';
    const lower = draftWithoutExtraLocks.toLowerCase();
    const realEnts = activeEnts.filter((e) => !DNA_FACET_ID_SET.has(e.id.toLowerCase().trim()));
    const positiveSubjectProbe = stripAntiDriftAndNegations(
      [
        startingState,
        ...coreParts,
        endingState,
        ...activeEnts
          .filter((e) => e.id.toLowerCase().trim() !== 'anti-drift')
          .map((e) => `${e.id.replace(/[_-]+/g, ' ')} ${e.description}`),
      ]
        .filter(Boolean)
        .join(' . '),
    );
    const promptSpecies = extractSpeciesSet(positiveSubjectProbe);
    const hasGenericActor = GENERIC_ACTOR_ROLE_RE.test(positiveSubjectProbe);

    const mentionsCharLock = (cl: { species: string[]; headTokens: string[] }): boolean => {
      if (cl.species.length > 0) {
        return cl.species.some((sp) => promptSpecies.includes(sp));
      }
      return cl.headTokens.some((tok) => {
        const esc = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`\\b${esc}s?\\b`, 'i').test(positiveSubjectProbe);
      });
    };

    const activeMatchedChars = parsedCharLocks.filter(mentionsCharLock);
    const isSingleMatchingProtagonistFallback =
      parsedCharLocks.length === 1 &&
      activeMatchedChars.length === 0 &&
      promptSpecies.length === 0 &&
      role !== 'reference' &&
      (realEnts.length === 1 || (realEnts.length === 0 && hasGenericActor));

    const missing: string[] = [];
    for (const rawHc of hardConstraints) {
      const trimmed = rawHc.trim();
      if (!trimmed) continue;
      if (BARE_FORBIDDEN_COLOR_RE.test(trimmed)) continue;

      const prefixed = BRIEF_LOCK_PREFIX_RE.exec(trimmed);
      if (!prefixed) {
        if (!lower.includes(trimmed.toLowerCase())) {
          missing.push(trimmed);
        }
        continue;
      }

      const category = prefixed[1].toLowerCase();
      const val = prefixed[2].trim();
      if (!val || BARE_FORBIDDEN_COLOR_RE.test(val)) continue;

      if (role === 'reference' && (category === 'material' || category === 'object')) {
        continue;
      }
      if (category === 'material' || category === 'object') {
        const propMatch = PROP_NOUN_RE.exec(val);
        if (propMatch && !lower.includes(propMatch[1].toLowerCase())) {
          continue;
        }
      }
      if (category === 'character') {
        const thisChar = {
          species: extractSpeciesSet(val),
          headTokens: extractActorHeadTokens(val),
        };
        if (!mentionsCharLock(thisChar) && !isSingleMatchingProtagonistFallback) {
          continue;
        }
      }
      if (category === 'wardrobe') {
        const garmentNoun = GARMENT_NOUN_RE.exec(val)?.[1]?.toLowerCase();
        const garmentMentioned = Boolean(
          garmentNoun &&
            new RegExp(`\\b${garmentNoun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`, 'i').test(
              positiveSubjectProbe,
            ),
        );
        if (!garmentMentioned) {
          if (parsedCharLocks.length === 1) {
            if (activeMatchedChars.length === 0 && !isSingleMatchingProtagonistFallback) {
              continue;
            }
          } else if (parsedCharLocks.length >= 2) {
            if (activeMatchedChars.length < parsedCharLocks.length) {
              continue;
            }
          } else {
            const hasAnyCharacterInPrompt =
              realEnts.length === 1 || promptSpecies.length > 0 || hasGenericActor;
            const hasExplicitOtherWardrobeFacet =
              role === 'reference' &&
              activeEnts.some((e) => e.id.toLowerCase().trim() === 'wardrobe' && e.description.trim().length > 0);
            const satisfiesAnotherWardrobeLock =
              parsedWardrobeLocks.length >= 2 &&
              parsedWardrobeLocks.some(
                (wl) => wl.val.toLowerCase() !== val.toLowerCase() && isTokenSatisfied(positiveSubjectProbe, wl.val),
              );
            if (!hasAnyCharacterInPrompt || hasExplicitOtherWardrobeFacet || satisfiesAnotherWardrobeLock) {
              continue;
            }
          }
        }
      }
      if (category === 'actor_ownership') {
        if (lower.includes('no human hands') || lower.includes('paws')) continue;
        if (!missing.some((m) => m.toLowerCase().includes('no human hands'))) {
          missing.push('no human hands');
        }
        continue;
      }
      if (!isTokenSatisfied(lower, val) && !missing.some((m) => m.toLowerCase() === val.toLowerCase())) {
        missing.push(val);
      }
    }
    return missing.length > 0 ? missing.join('; ') : '';
  };

  const assemble = (
    s: string,
    env: string,
    light: string,
    sp: string,
    ents: Array<{ id: string; description: string }>,
  ): string => {
    const segments = [
      camera ? ensureClause(camera) : '',
      shotPurpose ? ensureClause(shotPurpose) : '',
      startingState
        ? ensureClause(
            role === 'image' || role === 'start_frame'
              ? startingState
              : formatSlotLabeled('Starting state', startingState),
          )
        : '',
      ...coreParts.map(ensureClause),
      chronology ? ensureClause(chronology) : '',
      intermediate ? ensureClause(formatSlotLabeled('Intermediate state', intermediate)) : '',
      motionDirection ? ensureClause(motionDirection) : '',
      endingState
        ? ensureClause(role === 'end_frame' ? endingState : formatSlotLabeled('Ending state', endingState))
        : '',
      sp ? ensureClause(sp) : '',
      env ? ensureClause(env) : '',
      light ? ensureClause(light) : '',
      s ? ensureClause(s) : '',
      ...ents.map((e) => ensureClause(`${e.id}: ${e.description}`)),
      dialogue ? ensureClause(dialogue) : '',
      lipSync ? ensureClause(lipSync) : '',
      audio ? ensureClause(audio) : '',
      continuity ? ensureClause(continuity) : '',
      negativeClause ? ensureClause(negativeClause) : '',
      acceptanceClause ? ensureClause(acceptanceClause) : '',
    ].filter(Boolean);

    const draft = segments.join(' ').replace(/\s+/g, ' ').trim();
    const missingHard = buildMissingHardLocksClause(draft, ents);
    if (!missingHard) return draft;
    return [...segments, ensureClause(missingHard)].join(' ').replace(/\s+/g, ' ').trim();
  };

  const attachMeta = (base: PromptBudgetResult): PromptBudgetResult => ({
    ...base,
    ...(role ? { role } : {}),
    ...(acceptanceCriteria.length > 0 ? { acceptanceCriteria } : {}),
    ...(hardConstraints.length > 0 ? { preservedHardConstraints: [...hardConstraints] } : {}),
  });

  const verbatim = assemble(style, environment, lighting, spatial, entities);
  if (verbatim.length > 0 && verbatim.length <= maxChars) {
    return attachMeta({
      text: verbatim,
      compacted: false,
      ...(sanitized ? { sanitized: true } : {}),
    });
  }

  // Stage 1: Deduplicate repeated phrases/clauses across core, spatial, style, environment, lighting, and entities!
  const seenClauses = new Set<string>();
  for (const fixed of [camera, startingState, ...coreParts, chronology, endingState, continuity, ...hardConstraints]) {
    const k = normalizeClauseKey(fixed);
    if (k.length >= 10) seenClauses.add(k);
  }
  let nextSpatial = deduplicateInternalAndCrossClauses(spatial, seenClauses);
  let nextStyle = deduplicateInternalAndCrossClauses(style, seenClauses);
  if (mediumLock && !nextStyle.toLowerCase().includes(mediumLock.toLowerCase())) {
    nextStyle = cleanPunctuation([mediumLock, nextStyle].filter(Boolean).join(', '));
  }
  let nextEnv = deduplicateInternalAndCrossClauses(environment, seenClauses);
  let nextLighting = deduplicateInternalAndCrossClauses(lighting, seenClauses);
  let nextEntities = entities.map((e) => {
    const entitySeen = new Set<string>();
    const antiIdx = e.description.indexOf('; Anti-drift:');
    if (antiIdx >= 0) {
      const basePart = deduplicateInternalAndCrossClauses(e.description.slice(0, antiIdx), entitySeen);
      const driftPart = e.description.slice(antiIdx);
      return { id: e.id, description: `${basePart}${driftPart}` };
    }
    return { id: e.id, description: deduplicateInternalAndCrossClauses(e.description, entitySeen) || e.description };
  });

  // Stage 2: Compact soft atmospheric adjectives & filler phrases BEFORE touching any clause length.
  if (assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    nextStyle = compressSoftAdjectives(nextStyle);
    if (mediumLock && !nextStyle.toLowerCase().includes(mediumLock.toLowerCase())) {
      nextStyle = cleanPunctuation([mediumLock, nextStyle].filter(Boolean).join(', '));
    }
    nextEnv = compressSoftAdjectives(nextEnv);
    nextLighting = compressSoftAdjectives(nextLighting);
    nextEntities = nextEntities.map((e) => {
      const antiIdx = e.description.indexOf('; Anti-drift:');
      if (antiIdx >= 0) {
        return {
          id: e.id,
          description: `${compressSoftAdjectives(e.description.slice(0, antiIdx))}${e.description.slice(antiIdx)}`,
        };
      }
      return { id: e.id, description: compressSoftAdjectives(e.description) || e.description };
    });
  }

  // Stage 3: Clip ONLY unprotected soft portions of style, environment, lighting, and spatial
  // while protecting mediumLock, hardConstraints, vessel materials, and spatial containment locks.
  if (nextStyle && assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length - maxChars;
    const styleBudget = Math.max(24, Math.min(140, nextStyle.length - excess));
    nextStyle = clipPreservingProtected(nextStyle, styleBudget, hardConstraints, mediumLock);
  }

  if (nextEnv && assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length - maxChars;
    const envBudget = Math.max(0, Math.min(110, nextEnv.length - excess));
    nextEnv = envBudget === 0
      ? extractProtectedPhrases(nextEnv, hardConstraints).join('; ')
      : clipPreservingProtected(nextEnv, envBudget, hardConstraints);
  }

  if (nextLighting && assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length - maxChars;
    const lightBudget = Math.max(0, Math.min(100, nextLighting.length - excess));
    nextLighting = lightBudget === 0
      ? extractProtectedPhrases(nextLighting, hardConstraints).join('; ')
      : clipPreservingProtected(nextLighting, lightBudget, hardConstraints);
  }

  if (nextSpatial && assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const excess = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length - maxChars;
    const spatialBudget = Math.max(24, Math.min(140, nextSpatial.length - excess));
    nextSpatial = clipPreservingProtected(nextSpatial, spatialBudget, hardConstraints);
  }

  // Measure the actual assembled minimum, including context-sensitive hard locks.
  if (assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities).length > maxChars) {
    const protectedOnlyEntities = nextEntities.map((e) => {
      if (e.id === 'Anti-drift') return e;
      const locks = extractProtectedPhrases(e.description, hardConstraints);
      return { id: e.id, description: locks.length > 0 ? locks.join('; ') : clipOnBoundary(e.description, 16) };
    });
    const minimum = () => assemble(nextStyle, nextEnv, nextLighting, nextSpatial, protectedOnlyEntities);
    if (minimum().length > maxChars) {
      nextEnv = extractProtectedPhrases(nextEnv, hardConstraints).join('; ');
      nextLighting = extractProtectedPhrases(nextLighting, hardConstraints).join('; ');
      const styleLocks = extractProtectedPhrases(nextStyle, hardConstraints).filter(
        (p) => !mediumLock || !p.toLowerCase().includes(mediumLock.toLowerCase()),
      );
      nextStyle = [mediumLock, ...styleLocks].filter(Boolean).join('; ');
      nextSpatial = extractProtectedPhrases(nextSpatial, hardConstraints).join('; ');
    }
    if (minimum().length > maxChars) {
      const explicitClauses = new Set([startingState, endingState, ...coreParts, camera].map(normalizeClauseKey).filter(Boolean));
      // Only remove exact redundant state clauses; do not infer semantic equivalence.
      continuity = continuity.split(/(?<=[.!?])\s+/).filter((part) => {
        const key = normalizeClauseKey(part.replace(/^(?:Opening|Ending) visible state:\s*/i, ''));
        return !explicitClauses.has(key);
      }).join(' ')
        .replace(/Opening visible state:/gi, 'Opening:')
        .replace(/Ending visible state:/gi, 'Ending:')
        .replace(
          /Solo studio full-body photograph of ONE single centered individual standing alone in a natural front three-quarter pose against a plain solid soft-gray studio backdrop, full single uninterrupted composition, sharp clear face, exact hairstyle, wardrobe, sleeves and proportions identical to the reference subject\. Strictly one standalone figure only, no inset views, no collage, no split panels, no text\.?/i,
          'Solo studio full-body photograph of ONE single centered individual in front 3/4 pose on plain soft-gray backdrop, exact face, hair, wardrobe and proportions matching reference; single figure only, no inset views, no collage, no split panels, no text.',
        )
        .replace(
          /Clean text-free Studio Character DNA Reference Sheet on neutral studio backdrop: left large high-detail close-up face & bust portrait, center 3-view full-body turnaround \(front, 3\/4 side, back\), right 4 consistent expression busts \(neutral, happy, worried, surprised\)\. Identical facial geometry, hair, wardrobe, sleeves and proportions across every panel; strictly NO text, NO labels, NO numbers, NO watermarks\.?/i,
          'Studio Character DNA Reference Sheet on neutral backdrop: close-up face portrait, 3-view full-body turnaround (front, 3/4, back), 4 expression busts; identical face, hair, wardrobe, proportions across panels; strictly NO text, labels, numbers, or watermarks.',
        )
        .replace(
          /Clean text-free Studio Prop DNA Reference Sheet on neutral studio backdrop: large 3\/4 hero view plus front and functional detail views showing exact material texture, left\/right geometry, silhouette and proportions identically across panels; strictly NO text, NO labels, NO logos, NO watermarks\.?/i,
          'Studio Prop DNA Reference Sheet on neutral backdrop: 3/4 hero, front and detail views showing exact material, geometry and proportions identically across panels; strictly NO text, labels, logos, or watermarks.',
        )
        .replace(
          /Composed starting keyframe locking exact subject placement, wardrobe and environment before motion, full-bleed edge-to-edge with no white borders, letterbox bars, decorative frames, or text\.?/i,
          'Starting keyframe locking subject, wardrobe, environment; full-bleed borderless, no text.',
        )
        .replace(
          /Single still keyframe before the motion, full-bleed edge-to-edge with no white borders, letterbox bars, decorative frames, or text\.?/i,
          'Still opening keyframe, full-bleed borderless, no text.',
        )
        .replace(
          /Full-bleed edge-to-edge frame with no white borders, letterbox bars, decorative frames, or text\.?/i,
          'Full-bleed borderless frame, no text.',
        );
      audio = audio.replace(/Pure natural kitchen ASMR sound only/gi, 'Natural kitchen ASMR only')
        .replace(/Pure natural tactile foley and quiet room ambience only/gi, 'Natural foley and room ambience only')
        .replace(/Consistent quiet natural room ambience and clean spoken dialogue only/gi, 'Quiet room ambience and clean dialogue only')
        .replace(/Consistent quiet natural room ambience and/gi, 'Quiet room ambience and')
        .replace(/,\s*NO sudden stock laughter/gi, '');
      lipSync = lipSync
        .replace(/Natural alternating lip-sync with a 1-second closed-mouth pause between turns:/gi, 'Alternating lip-sync (1s pause):')
        .replace(/All visible characters \([^)]+\) stay completely closed-mouth with silent expression only/gi, 'Characters stay closed-mouth, silent')
        .replace(/stay completely closed-mouth with silent expression only/gi, 'stay closed-mouth, silent')
        .replace(/remain completely closed-mouth reacting silently/gi, 'remain closed-mouth, silent')
        .replace(/remains completely closed-mouth reacting silently/gi, 'remains closed-mouth, silent')
        .replace(/stays closed-mouth,\s*then/gi, 'silent, then')
        .replace(/closes mouth before/gi, 'silent before')
        .replace(/with clear natural mouth movement/gi, 'with natural mouth movement');
    }
    // Deduplicate repeated protected phrases across entities when still over budget;
    // buildMissingHardLocksClause still guarantees every required hard constraint stays present.
    if (minimum().length > maxChars && protectedOnlyEntities.length > 0) {
      const covered = new Set<string>();
      const baseText = [camera, startingState, ...coreParts, endingState, nextStyle, nextSpatial, continuity].join(' ').toLowerCase();
      for (let i = 0; i < protectedOnlyEntities.length; i += 1) {
        const entry = protectedOnlyEntities[i];
        if (entry.id === 'Anti-drift') continue;
        const parts = entry.description.split(/;\s*/).map((p) => p.trim()).filter(Boolean);
        const kept: string[] = [];
        for (const p of parts) {
          const low = p.toLowerCase();
          if (covered.has(low) || (low.length >= 6 && baseText.includes(low))) continue;
          covered.add(low);
          kept.push(p);
        }
        protectedOnlyEntities[i] = {
          id: entry.id,
          description: kept.length > 0 ? kept.join('; ') : clipOnBoundary(nextEntities[i].description, 16),
        };
      }
    }
    // If many entities still push minimum() slightly past maxChars via secondary regex locks (e.g. long "left: ..." clauses),
    // trim the longest non-Anti-drift entity entries down to explicit hardConstraint matches first while assemble() enforces all hardConstraints.
    if (minimum().length > maxChars && protectedOnlyEntities.length > 0) {
      const order = protectedOnlyEntities
        .map((e, idx) => ({ idx, len: e.description.length, isDrift: e.id === 'Anti-drift' }))
        .filter((x) => !x.isDrift && x.len > 20)
        .sort((a, b) => b.len - a.len);
      for (const item of order) {
        if (minimum().length <= maxChars) break;
        const entry = protectedOnlyEntities[item.idx];
        const explicitOnly = hardConstraints
          .map((hc) => norm(hc))
          .filter((hc) => hc && entry.description.toLowerCase().includes(hc.toLowerCase()));
        const compactDesc = explicitOnly.length > 0
          ? explicitOnly.join('; ')
          : clipOnBoundary(nextEntities[item.idx].description, 16);
        if (compactDesc.length < entry.description.length) {
          protectedOnlyEntities[item.idx] = { id: entry.id, description: compactDesc };
        }
      }
    }
    // If dialogue + system lipSync/audio boilerplate still pushes minimum() over maxChars,
    // compact audio & lipSync while preserving speaker lock, closed-mouth rule, NO background music, and all hardConstraints.
    if (minimum().length > maxChars && lipSync.length > 90) {
      const excess = minimum().length - maxChars;
      const targetLip = Math.max(72, lipSync.length - excess - 12);
      lipSync = clipPreservingProtected(
        lipSync
          .replace(/\bwith clear natural mouth movement\b/gi, 'natural lip-sync')
          .replace(/\breacting silently\b/gi, 'silent')
          .replace(/\bno overlapping speech\b/gi, 'no overlap'),
        targetLip,
        hardConstraints,
      );
    }
    if (minimum().length > maxChars && audio.length > 64) {
      const excess = minimum().length - maxChars;
      const hasNoBgm = /\bno\s+background\s+music\b/i.test(audio);
      const targetAudio = Math.max(48, audio.length - excess - 12);
      const trimmedAudio = clipPreservingProtected(audio, targetAudio, hardConstraints);
      audio = hasNoBgm && !/\bno\s+background\s+music\b/i.test(trimmedAudio)
        ? `${clipOnBoundary(trimmedAudio, Math.max(24, targetAudio - 22))}; NO background music`
        : trimmedAudio;
    }
    // If verbose startingState / endingState still push minimum() slightly past maxChars,
    // compress soft adjectives and trim unprotected tails while keeping all protected locks and camera intact.
    if (minimum().length > maxChars && endingState.length > 70) {
      const excess = minimum().length - maxChars;
      const compactedEnd = compressSoftAdjectives(endingState);
      endingState = clipPreservingProtected(compactedEnd || endingState, Math.max(60, endingState.length - excess - 12), hardConstraints);
    }
    if (minimum().length > maxChars && startingState.length > 70) {
      const excess = minimum().length - maxChars;
      const compactedStart = compressSoftAdjectives(startingState);
      startingState = clipPreservingProtected(compactedStart || startingState, Math.max(60, startingState.length - excess - 12), hardConstraints);
    }
    const minLenBeforeDriftTrim = minimum().length;
    if (minLenBeforeDriftTrim > maxChars && protectedOnlyEntities.some((e) => e.id === 'Anti-drift')) {
      const excess = minLenBeforeDriftTrim - maxChars;
      for (let i = 0; i < protectedOnlyEntities.length; i += 1) {
        if (protectedOnlyEntities[i].id !== 'Anti-drift') continue;
        const cur = protectedOnlyEntities[i].description;
        const targetLen = Math.max(0, cur.length - excess - 8);
        const locks = extractProtectedPhrases(cur, hardConstraints);
        const trimmed = targetLen <= 0
          ? locks.join('; ')
          : clipPreservingProtected(cur, targetLen, hardConstraints);
        protectedOnlyEntities[i] = { id: 'Anti-drift', description: trimmed };
      }
    }
    // Emergency compaction when a real multi-slot shot still exceeds maxChars by a
    // narrow margin (e.g. rich entities + action + hardConstraints): compress soft
    // wording, trim secondary entity descriptors, and gently trim multi-word prose
    // slots while keeping every explicit hardConstraint, entity ID, and fail-closed
    // rejection on uncompressible oversized tokens (e.g. 700-char single tokens).
    if (minimum().length > maxChars) {
      coreParts = coreParts.map((part) => (/\s/.test(part) ? (compressSoftAdjectives(part) || part) : part));
      if (/\s/.test(camera)) camera = compressSoftAdjectives(camera) || camera;
      if (/\s/.test(continuity)) continuity = compressSoftAdjectives(continuity) || continuity;
      if (/\s/.test(startingState)) startingState = compressSoftAdjectives(startingState) || startingState;
      if (/\s/.test(endingState)) endingState = compressSoftAdjectives(endingState) || endingState;
      for (let i = 0; i < protectedOnlyEntities.length; i += 1) {
        if (protectedOnlyEntities[i].id === 'Anti-drift') continue;
        const shrunk = compressSoftAdjectives(protectedOnlyEntities[i].description);
        if (shrunk && shrunk.length < protectedOnlyEntities[i].description.length) {
          protectedOnlyEntities[i] = { id: protectedOnlyEntities[i].id, description: shrunk };
        }
      }
    }
    if (minimum().length > maxChars && protectedOnlyEntities.length > 0) {
      const order = protectedOnlyEntities
        .map((e, idx) => ({ idx, len: e.description.length, isDrift: e.id === 'Anti-drift' }))
        .filter((x) => !x.isDrift && x.len > 18)
        .sort((a, b) => b.len - a.len);
      for (const item of order) {
        const excess = minimum().length - maxChars;
        if (excess <= 0) break;
        const cur = protectedOnlyEntities[item.idx].description;
        const targetLen = Math.max(16, cur.length - excess - 8);
        let nextDesc = clipPreservingProtected(cur, targetLen, hardConstraints);
        if (nextDesc.length >= cur.length && cur.length > 24) {
          // Safe fallback: assemble() re-appends any missing required hardConstraint via buildMissingHardLocksClause.
          nextDesc = clipOnBoundary(cur, targetLen);
        }
        if (nextDesc && nextDesc.length < cur.length) {
          protectedOnlyEntities[item.idx] = { id: protectedOnlyEntities[item.idx].id, description: nextDesc };
        }
      }
    }
    if (minimum().length > maxChars && lipSync.length > 52) {
      const hasClosedMouth = /\bclosed[- ]mouth\b/i.test(lipSync);
      const hasNoSpeech = /\bno\s+speech\b/i.test(lipSync);
      if (hasClosedMouth && hasNoSpeech) {
        lipSync = 'Characters stay closed-mouth, silent, no speech';
      }
    }
    if (minimum().length > maxChars && continuity.length > 36 && /\s/.test(continuity)) {
      const excess = minimum().length - maxChars;
      continuity = clipPreservingProtected(continuity, Math.max(28, continuity.length - excess - 8), hardConstraints);
    }
    if (minimum().length > maxChars) {
      for (let i = coreParts.length - 1; i >= 0; i -= 1) {
        const excess = minimum().length - maxChars;
        if (excess <= 0) break;
        const part = coreParts[i];
        if (!/\s/.test(part) || part.length <= 55) continue;
        const targetLen = Math.max(48, part.length - excess - 12);
        const clipped = clipPreservingProtected(part, targetLen, hardConstraints);
        if (clipped && clipped.length < part.length) {
          coreParts[i] = clipped;
        }
      }
      if (minimum().length > maxChars) {
        for (let idx = protectedOnlyEntities.length - 1; idx >= 0; idx -= 1) {
          const excess = minimum().length - maxChars;
          if (excess <= 0) break;
          const desc = protectedOnlyEntities[idx].description;
          if (!/\s/.test(desc) || desc.length <= 64) continue;
          const targetLen = Math.max(56, desc.length - excess - 8);
          const clipped = clipPreservingProtected(desc, targetLen, hardConstraints);
          if (clipped && clipped.length < desc.length) {
            protectedOnlyEntities[idx] = { id: protectedOnlyEntities[idx].id, description: clipped };
          }
        }
      }
    }
    const minLen = minimum().length;
    const extraPool = Math.max(0, maxChars - minLen);
    const originals = nextEntities;
    nextEntities = protectedOnlyEntities;
    const softLengths = originals.map((e, idx) => Math.max(0, e.description.length - protectedOnlyEntities[idx].description.length));
    const totalSoft = softLengths.reduce((sum, len) => sum + len, 0);
    for (let idx = 0; idx < originals.length; idx += 1) {
      const e = originals[idx];
      if (e.id === 'Anti-drift' || totalSoft === 0 || extraPool === 0) continue;
      const floor = protectedOnlyEntities[idx];
      const bonus = Math.floor(extraPool * softLengths[idx] / totalSoft);
      const candidate = clipPreservingProtected(e.description, floor.description.length + bonus, hardConstraints);
      const proposed = nextEntities.map((entry, i) => i === idx ? { id: e.id, description: candidate } : entry);
      // Actual assembly accounts for punctuation and context-dependent lock insertion.
      if (assemble(nextStyle, nextEnv, nextLighting, nextSpatial, proposed).length <= maxChars) nextEntities = proposed;
    }
  }

  const final = assemble(nextStyle, nextEnv, nextLighting, nextSpatial, nextEntities);
  requireOk(
    final.length > 0,
    'EMPTY_COMPILED_PROMPT: compiled prompt cannot be empty',
  );
  return attachMeta({
    text: final,
    compacted: true,
    ...(sanitized ? { sanitized: true } : {}),
  });
}

export function compileStructuredPrompt(slots: StructuredPromptSlots): PromptBudgetResult {
  return compileShotPrompt(slots);
}
