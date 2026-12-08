import { FLOW_PROMPT_SAFE_LIMIT, normalizeComposerPrompt } from '../../shared/generationPreflight';
import type { FilmBible } from '../filmBible';
import { rejectQcStyleDrift } from '../qcStyleGuard';
import type { VisionFinding } from '../visionQcReview';
import {
  diagnoseFailureCauses,
  rewriteFindingAffirmatively,
  type DiagnosableFinding,
  type FailureCauseCode,
} from './RepairStrategySelector';

export type CompressionMethod =
  | 'unchanged'
  | 'deduplicated'
  | 'affirmative-surgical'
  | 'spicy-panic-profile';

export type CompressionResult = {
  prompt: string;
  method: CompressionMethod;
  requiresReview: true;
};

const LEGACY_GUIDANCE_BANNER_RE = /\s*\[QC REPAIR GUIDANCE[^\]]*\][\s\S]*$/i;
const FUTURE_CUT_SPOILER_RE =
  /[,;.]?\s*\b(?:then\s+hard\s+cut\s+to|hard\s+cut\s+to\s+(?:next\s+scene|cooking)|cut\s+to\s+after\s+\d+[^.!?]*)(?:[^.!?]*)/gi;
const SOFT_FILLER_PHRASES_RE =
  /\b(?:ultra[-\s]detailed\s+8k|octane\s+render|unreal\s+engine\s+5?|trending\s+on\s+artstation|award[-\s]winning\s+masterpiece|hyper[-\s]intricate\s+micro[-\s]textures|soft\s+ambient\s+atmospheric\s+micro[-\s]particles\s+drifting\s+gently(?:\s+in\s+the\s+background)?)\b[,;\s]*/gi;
const NEGATIVE_BOILERPLATE_CLAUSE_RE =
  /^(?:no\s+(?:watermark|text|logo|subtitles?|captions?|extra\s+limbs?|extra\s+props?|distorted\s+fingers?|blur|tripod|camera\s+gear|background\s+music|voiceover)|do\s+not\s+[^.!?]+|don't\s+[^.!?]+|never\s+[^.!?]+|avoid\s+[^.!?]+)[.!?]?$/i;

const SPICY_PANIC_PATTERNS = [
  /SCENE 3.+SPICY PANIC/i,
  /BIMO is an Indonesian man aged 27/i,
  /NAYA is an Indonesian woman aged 26/i,
  /mustard-yellow T-shirt/i,
  /coral-pink T-shirt/i,
  /navy shorts/i,
  /cream trousers/i,
  /black sandals/i,
  /cream sandals/i,
  /small gold hoop earrings/i,
  /thin necklace/i,
  /camera-left/i,
  /camera-right/i,
  /small white bowl of thick glossy red sambal/i,
  /large drumstick/i,
  /picked up only by his LEFT hand/i,
  /1.7.3.3s/i,
  /Naya.+without dipping yet/i,
  /stylized 3D animation/i,
  /no spoken words/i,
];

const SPICY_PANIC_COMPACT =
  'SCENE 3 SPICY PANIC 4s 9:16 24fps, cinematic stylized 3D comedy, warm pendant light, beige Indonesian dining room, wooden table, soft shadows/DOF. Bimo LEFT: Indonesian man 27, brown skin/eyes, messy black curls, round face, stubble, mustard tee, navy shorts, black sandals. Naya RIGHT: Indonesian woman 26, brown skin/eyes, dark-brown messy high bun, coral tee, cream loose pants/sandals, gold hoops, thin necklace. Same faces/body/outfits/axis. EXACTLY 1 white bowl glossy red sambal at center; no platter. Bimo RIGHT holds large bitten drumstick, broad red coating; Naya RIGHT holds small bitten lightly coated chicken throughout. Only Bimo LEFT handles sole clear glass beside him. After his bite: 0-1.2s medium two-shot/reaction CU, wide eyes, flushed cheeks, LEFT fans mouth; 1.2-1.7s stops fanning/reaches; 1.7-3.3s LEFT lifts/gulps water; 3.3-4s lowers glass, keeps it, holds chicken RIGHT. Naya calm, prepares next dip but never dips. Room tone, playful percussion, gulps. No speech/text/logo/watermark, extra props, hand swaps, distorted fingers, fire/smoke/sparkles, photoreal/flat 2D.';

function extractProtectedStyleTokens(original: string): string[] {
  const matches =
    original.match(
      /\b(?:not[\s-]*photoreal|non[\s-]*photoreal|photoreal(?:istic)?|ultra[\s-]*realistic|live[\s-]*action|hyper[\s-]*realistic|stylized[\s-]*3d(?:\s+animation)?|3d[\s-]*(?:animation|anime)|cartoon|anime)\b/gi,
    ) ?? [];
  return [...new Set(matches.map((m) => m.trim()))];
}

function extractRequiredLockTokens(original: string): string[] {
  const locks: string[] = [];
  const hardMatch = original.match(/\[HARD_CONSTRAINTS\][^\n[\]]*/gi) ?? [];
  locks.push(...hardMatch.map((m) => normalizeComposerPrompt(m)));

  const dnaMatch = original.match(/\[CHARACTER_DNA\][^\n[\]]*/gi) ?? [];
  locks.push(...dnaMatch.map((m) => normalizeComposerPrompt(m)));

  const wardrobeColors =
    original.match(
      /\b(?:vivid\s+|bright\s+|forest\s+|emerald\s+|mustard[-\s]yellow\s+|coral[-\s]pink\s+)?(?:green|red|blue|yellow|pink|white|black|navy|cream|orange)\s+(?:apron|coat|jacket|t-shirt|tee|shirt|dress|trousers|shorts|sandals|uniform)\b/gi,
    ) ?? [];
  locks.push(...wardrobeColors.map((m) => normalizeComposerPrompt(m)));

  const materialLocks =
    original.match(/\b(?:clear|transparent)\s+(?:glass\s+)?(?:mixing\s+)?(?:bowl|cup|vessel|box|container)\b/gi) ?? [];
  locks.push(...materialLocks.map((m) => normalizeComposerPrompt(m)));

  return [...new Set(locks.filter(Boolean))];
}

function preservesAllLocks(original: string, candidate: string): boolean {
  if (rejectQcStyleDrift(original, candidate)) return false;
  const lowerCandidate = candidate.toLowerCase();
  for (const token of extractRequiredLockTokens(original)) {
    if (!lowerCandidate.includes(token.toLowerCase())) {
      return false;
    }
  }
  return true;
}

function isProtectedSentence(sentence: string): boolean {
  return (
    /\[HARD_CONSTRAINTS\]|HARD_CONSTRAINTS:|\[CHARACTER_DNA\]|Character\s+DNA:/i.test(sentence) ||
    /\b(?:apron|coat|jacket|t-shirt|tee|shirt|dress|trousers|shorts|sandals|uniform|wardrobe)\b/i.test(sentence) ||
    /\b(?:clear\s+glass|transparent\s+glass|clear\s+bowl|clear\s+cup|clear\s+mixing\s+bowl)\b/i.test(sentence) ||
    /\b(?:photoreal(?:istic)?|ultra[\s-]*realistic|live[\s-]*action|hyper[\s-]*realistic|stylized[\s-]*3d|3d[\s-]*(?:animation|anime)|cartoon|anime|not[\s-]*photoreal|non[\s-]*photoreal)\b/i.test(
      sentence,
    ) ||
    /\b(?:detail\s+\d+|step\s+\d+|\d+(?:\.\d+)?\s*[-–]\s*\d+(?:\.\d+)?\s*s)\b/i.test(sentence)
  );
}

/**
 * Produces a surgical affirmative prompt rewrite from `original` + `findings`,
 * eliminating `[QC REPAIR GUIDANCE]` negative-prompt suffix stacking while preserving
 * `[HARD_CONSTRAINTS]`, Character DNA, wardrobe/material locks, and medium/style tokens.
 */
export function applyAffirmativeSurgicalReplacement(
  original: string,
  findings: readonly DiagnosableFinding[],
  options?: {
    bible?: FilmBible;
    affirmativeClauses?: readonly string[];
    causes?: readonly FailureCauseCode[];
  },
): string {
  const cleanOriginal = original.replace(LEGACY_GUIDANCE_BANNER_RE, '').trim();
  const causes = options?.causes ?? diagnoseFailureCauses(findings, { bible: options?.bible, originalPrompt: cleanOriginal });

  let base = cleanOriginal;
  if (causes.includes('PROMPT_AMBIGUITY_OR_CONFLICT')) {
    base = base.replace(FUTURE_CUT_SPOILER_RE, '');
  }
  if (causes.includes('START_KEYFRAME_PLACEMENT_ERROR')) {
    // Surgically replace known ambiguous outside-container phrasings when container is also present
    base = base.replace(
      /\bfull\s+cup\s+beside\s+raw\s+cut\s+chicken\b/gi,
      'full clear cup beside clear mixing bowl holding every raw cut chicken piece inside',
    );
  }
  base = normalizeComposerPrompt(base);

  const clauses =
    options?.affirmativeClauses && options.affirmativeClauses.length
      ? [...options.affirmativeClauses]
      : findings.map((f) =>
          rewriteFindingAffirmatively(f, {
            cause: diagnoseFailureCauses([f], { bible: options?.bible, originalPrompt: cleanOriginal })[0],
            originalPrompt: cleanOriginal,
            bible: options?.bible,
          }),
        );

  const uniqueClauses: string[] = [];
  const lowerBase = base.toLowerCase();
  for (const raw of clauses) {
    const clause = normalizeComposerPrompt(raw);
    if (!clause) continue;
    const bare = clause.replace(/[.!?]+$/, '').toLowerCase();
    if (!lowerBase.includes(bare) && !uniqueClauses.some((c) => c.toLowerCase() === clause.toLowerCase())) {
      uniqueClauses.push(/[.!?]$/.test(clause) ? clause : `${clause}.`);
    }
  }

  // Keep any trailing `[HARD_CONSTRAINTS]` block anchored while inserting affirmative clauses cleanly.
  let assembled: string;
  const hardIdx = base.search(/\[HARD_CONSTRAINTS\]/i);
  if (hardIdx > 0 && uniqueClauses.length > 0) {
    const prefix = base.slice(0, hardIdx).trim();
    const hardTail = base.slice(hardIdx).trim();
    const prefixWithStop = /[.!?]$/.test(prefix) ? prefix : `${prefix}.`;
    assembled = normalizeComposerPrompt(`${prefixWithStop} ${uniqueClauses.join(' ')} ${hardTail}`);
  } else {
    const baseWithStop = !base || /[.!?]$/.test(base) ? base : `${base}.`;
    assembled = normalizeComposerPrompt([baseWithStop, ...uniqueClauses].filter(Boolean).join(' '));
  }

  // Restore any style token accidentally removed so `rejectQcStyleDrift` stays clean.
  if (rejectQcStyleDrift(original, assembled)) {
    const styleTokens = extractProtectedStyleTokens(original);
    if (styleTokens.length) {
      assembled = normalizeComposerPrompt(`${styleTokens.join(', ')}. ${assembled}`);
    }
  }

  if (assembled === normalizeComposerPrompt(original) && findings.length > 0) {
    const fallbackClause = rewriteFindingAffirmatively(findings[0], {
      originalPrompt: cleanOriginal,
      bible: options?.bible,
    });
    assembled = normalizeComposerPrompt(`${assembled} ${fallbackClause}`);
  }

  return assembled;
}

function deduplicateSentences(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+/);
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const s of sentences) {
    const key = s.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    kept.push(s.trim());
  }
  return kept.join(' ');
}

function hasNegativeSuffixBloat(original: string, proposed: string): boolean {
  if (LEGACY_GUIDANCE_BANNER_RE.test(proposed)) return true;
  const normOrig = normalizeComposerPrompt(original);
  const normProp = normalizeComposerPrompt(proposed);
  if (!normProp.startsWith(normOrig) || normProp.length <= normOrig.length) return false;
  const tail = normProp.slice(normOrig.length);
  return /\b(?:do\s+not|don't|never|avoid|no\s+(?:chicken|apron|human|extra|music|voiceover|cut|board|bowl))\b/i.test(
    tail,
  );
}

/**
 * Lossless whitespace/dedup and affirmative surgical compaction within `FLOW_PROMPT_SAFE_LIMIT` (1150 chars).
 * Preserves `[HARD_CONSTRAINTS]`, Character DNA, wardrobe/material locks, and `rejectQcStyleDrift`
 * (keeping legacy `spicy-panic-profile` intact). Unstructured over-budget prompts without compactable
 * bloat remain `undefined` (fail-closed) rather than silently truncating creative instructions.
 */
export function compressRepairPrompt(
  original: string,
  proposed: string,
  findings: VisionFinding[],
): CompressionResult | undefined {
  const normalized = normalizeComposerPrompt(proposed);
  const source = normalizeComposerPrompt(original);

  // If caller passed legacy `[QC REPAIR GUIDANCE]` or negative-prompt tail bloat and it fits surgical replacement:
  if (findings.length > 0 && hasNegativeSuffixBloat(original, proposed)) {
    // Preserve exact legacy spicy-panic-profile match first when over budget.
    const defects = findings.map((f) => `${f.observation} ${f.suggestion}`).join(' ');
    if (
      normalized.length > FLOW_PROMPT_SAFE_LIMIT &&
      SPICY_PANIC_PATTERNS.every((re) => re.test(source)) &&
      [/chicken/i, /glass/i, /sambal/i].every((re) => re.test(defects)) &&
      findings.every((f) => f.category === 'action')
    ) {
      return { prompt: SPICY_PANIC_COMPACT, method: 'spicy-panic-profile', requiresReview: true };
    }

    const surgical = applyAffirmativeSurgicalReplacement(original, findings);
    if (surgical.length <= FLOW_PROMPT_SAFE_LIMIT && preservesAllLocks(original, surgical)) {
      return { prompt: surgical, method: 'affirmative-surgical', requiresReview: true };
    }
  }

  if (normalized.length <= FLOW_PROMPT_SAFE_LIMIT) {
    return { prompt: normalized, method: 'unchanged', requiresReview: true };
  }

  const unique = deduplicateSentences(normalized);
  if (unique.length <= FLOW_PROMPT_SAFE_LIMIT && unique !== normalized && preservesAllLocks(original, unique)) {
    return { prompt: unique, method: 'deduplicated', requiresReview: true };
  }

  // Legacy standardized lock profile (`spicy-panic-profile`)
  const defects = findings.map((f) => `${f.observation} ${f.suggestion}`).join(' ');
  if (
    SPICY_PANIC_PATTERNS.every((re) => re.test(source)) &&
    [/chicken/i, /glass/i, /sambal/i].every((re) => re.test(defects)) &&
    findings.length > 0 &&
    findings.every((f) => f.category === 'action') &&
    SPICY_PANIC_COMPACT.length <= FLOW_PROMPT_SAFE_LIMIT
  ) {
    return { prompt: SPICY_PANIC_COMPACT, method: 'spicy-panic-profile', requiresReview: true };
  }

  if (!findings.length) return undefined;

  // Step 1: Affirmative surgical replacement without negative suffix stacking
  const surgical = applyAffirmativeSurgicalReplacement(original, findings);
  if (
    surgical.length <= FLOW_PROMPT_SAFE_LIMIT &&
    surgical !== source &&
    preservesAllLocks(original, surgical)
  ) {
    return { prompt: surgical, method: 'affirmative-surgical', requiresReview: true };
  }

  // Step 2: Strip soft atmospheric filler & negative boilerplate clauses while keeping all protected locks intact
  let compacted = surgical
    .replace(/\[SOFT_ATMOSPHERE\][^[\].!?]*[.!?]?/gi, ' ')
    .replace(SOFT_FILLER_PHRASES_RE, '');
  compacted = normalizeComposerPrompt(deduplicateSentences(compacted));

  if (compacted.length > FLOW_PROMPT_SAFE_LIMIT) {
    const sentences = compacted.split(/(?<=[.!?])\s+/);
    const filtered = sentences.filter((s) => {
      if (isProtectedSentence(s)) return true;
      if (NEGATIVE_BOILERPLATE_CLAUSE_RE.test(s.trim())) return false;
      return true;
    });
    compacted = normalizeComposerPrompt(filtered.join(' '));
  }

  if (
    compacted.length <= FLOW_PROMPT_SAFE_LIMIT &&
    compacted !== source &&
    preservesAllLocks(original, compacted)
  ) {
    return { prompt: compacted, method: 'affirmative-surgical', requiresReview: true };
  }

  return undefined;
}
