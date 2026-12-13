export type PromptRole =
  | 'image'
  | 'video'
  | 'reference'
  | 'start_frame'
  | 'end_frame'
  | 'repair';

export type PromptContradictionCode =
  | 'MULTI_CAMERA_MOVE_CONFLICT'
  | 'INTRA_SHOT_FUTURE_CUT_LEAK'
  | 'STILL_KEYFRAME_MOTION_LEAK'
  | 'SPATIAL_CONTAINMENT_CONFLICT'
  | 'SILENT_SPEAKER_DIALOGUE_CONFLICT'
  | 'MEDIUM_STYLE_CONFLICT'
  | 'HARD_CONSTRAINT_VIOLATION';

export interface PromptContradiction {
  code: PromptContradictionCode;
  severity: 'error' | 'warning';
  message: string;
  conflictingClauses: [string, string];
  suggestedFix: string;
}

export interface DetectPromptContradictionsOptions {
  promptRole?: PromptRole;
  isStillKeyframe?: boolean;
  hardConstraints?: readonly string[];
  camera?: string;
  style?: string;
  mediumLock?: string;
  dialogue?: string;
  audio?: string;
  speakerIds?: readonly string[];
  spatial?: string;
  initialContainment?: string;
}

const CLAUSE_NEGATION_RE =
  /\b(?:no|not|never|without|avoid|forbid(?:den)?|prohibit(?:ed)?|exclude|excluding|zero|neither|nor|không(?:\s+có)?|tránh|cấm)\b/gi;
const AFFIRMATIVE_PIVOT_RE =
  /\b(?:with|wearing|holding|featuring|showing|using|while|then|but|instead)\b/i;

export function isNegatedAt(fullText: string, matchIndex: number, matchedText = ''): boolean {
  if (/^(?:non[- ]|not\b|never\b|no\b|without\b|avoid\b|zero\b|không\b|tránh\b|cấm\b)/i.test(matchedText.trim())) {
    return true;
  }
  const immediatePrefix = fullText.slice(Math.max(0, matchIndex - 6), matchIndex);
  if (/\b(?:non|anti)[- ]$/i.test(immediatePrefix)) {
    return true;
  }
  const immediateSuffix = fullText.slice(
    matchIndex + matchedText.length,
    matchIndex + matchedText.length + 8,
  );
  if (/^(?:[- ]free|less)\b/i.test(immediateSuffix)) {
    return true;
  }

  let boundary = Math.max(
    fullText.lastIndexOf('.', matchIndex - 1),
    fullText.lastIndexOf('!', matchIndex - 1),
    fullText.lastIndexOf('?', matchIndex - 1),
    fullText.lastIndexOf(';', matchIndex - 1),
    fullText.lastIndexOf('\n', matchIndex - 1),
  );
  const antiDriftIdx = fullText.lastIndexOf('Anti-drift:', matchIndex - 1);
  if (antiDriftIdx > boundary) {
    boundary = antiDriftIdx + 'Anti-drift:'.length - 1;
  }

  const clausePrefix = fullText.slice(boundary + 1, matchIndex);
  CLAUSE_NEGATION_RE.lastIndex = 0;
  let lastNegEnd = -1;
  let m: RegExpExecArray | null;
  while ((m = CLAUSE_NEGATION_RE.exec(clausePrefix)) !== null) {
    lastNegEnd = m.index + m[0].length;
  }
  if (lastNegEnd < 0) return false;
  const afterNeg = clausePrefix.slice(lastNegEnd);
  return !AFFIRMATIVE_PIVOT_RE.test(afterNeg);
}

function findUnnegatedMatches(text: string, re: RegExp): string[] {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  const clone = new RegExp(re.source, flags);
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = clone.exec(text)) !== null) {
    const raw = m[0].trim();
    if (!raw) continue;
    if (!isNegatedAt(text, m.index, raw)) {
      out.push(raw);
    }
  }
  return out;
}

const STATIC_CAMERA_IN_PROMPT_RE =
  /\b(?:static\s+(?:locked[- ]off\s+)?(?:camera|shot|framing|frame|view|angle|overhead|top[- ]down|close[- ]up|wide|medium|macro)|locked[- ]off(?:\s+(?:camera|shot|framing|frame|view|angle))?|fixed\s+(?:camera|framing|angle|shot)|stationary\s+camera)\b/gi;
const STATIC_CAMERA_FIELD_RE =
  /\b(?:static|locked[- ]off|fixed(?:\s+(?:camera|shot|framing|frame|angle|view))?|stationary(?:\s+camera)?)\b/gi;

const CAMERA_MOVE_FAMILIES: ReadonlyArray<{ family: string; re: RegExp }> = [
  {
    family: 'push_in',
    re: /\b(?:(?:slow|fast|gentle|gradual|smooth|subtle)\s+)?(?:push(?:es|ing)?[- ]in|dolly[- ]?(?:in|forward))\b/gi,
  },
  {
    family: 'pull_back',
    re: /\b(?:(?:wide|slow|fast|gentle|gradual|smooth|drone)\s+)?(?:pull(?:s|ing)?[- ]?(?:back|out)|dolly[- ]?(?:out|back))\b/gi,
  },
  {
    family: 'pan',
    re: /\b(?<!whip[- ])(?:camera\s+pans?(?:\s+(?:left|right|across))?|(?:slow|fast|smooth|gentle|horizontal)\s+pan(?:s|ning)?(?:\s+(?:left|right|across))?|pan(?:s|ning)?\s+(?:left|right|across|horizontally|to\s+reveal|to\s+follow))\b/gi,
  },
  {
    family: 'tilt',
    re: /\b(?:camera\s+tilts?(?:\s+(?:up|down))?|(?:slow|fast|gentle|smooth)\s+tilt(?:s|ing)?\s+(?:up|down)|tilt(?:s|ing)?\s+(?:up|down|upward|downward))\b/gi,
  },
  {
    family: 'orbit',
    re: /\b(?:(?:360[- ]?degree\s+)?orbit(?:s|ing)?(?:\s+(?:around|shot|camera|\d+[- ]?degree))?|360[- ]?degree\s+(?:camera|rotation|spin)|arc\s+shot)\b/gi,
  },
  {
    family: 'crane',
    re: /\b(?:(?:slow|smooth|high)\s+)?(?:crane[- ]?(?:up|down|shot)|jib[- ]?(?:up|down|shot)|boom[- ]?(?:up|down))\b/gi,
  },
  {
    family: 'zoom',
    re: /\b(?:(?:crash|snap|dolly)\s+zoom|zoom(?:s|ing)?[- ](?:in|out))\b/gi,
  },
  {
    family: 'tracking',
    re: /\b(?:(?:lateral|side|handheld|smooth|stabilized|dolly|forward|backward)\s+tracking(?:\s+shot)?|tracking\s+shot|camera\s+tracks?(?:\s+(?:along|beside|with|left|right|forward|backward))?|truck(?:s|ing)?\s+(?:left|right))\b/gi,
  },
  {
    family: 'drone_fly',
    re: /\b(?:drone\s+(?:fly[- ]?through|sweep|dive)|fpv\s+fly[- ]?through)\b/gi,
  },
];

const FUTURE_CUT_PATTERNS: readonly RegExp[] = [
  /\bthen\s+(?:(?:hard|jump|match|smash|cross)\s*[- ]?)?cuts?\s+to\b[^.;!?\n]*/gi,
  /\b(?:hard|jump|smash)\s*[- ]?cuts?\s+to\b[^.;!?\n]*/gi,
  /\bcuts?\s+to\s+(?:a\s+|the\s+)?(?:next\s+(?:scene|shot)|new\s+(?:scene|shot)|different\s+(?:scene|room|angle)|wok|pan|stove|oven|plate|plating|serving|dining\s+table|later|exterior|interior|close[- ]up|wide\s+shot)\b[^.;!?\n]*/gi,
  /\bafter\s+\d+\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)\b[^.;!?\n]*/gi,
  /\b\d+\s*(?:minutes?|mins?|hours?|hrs?|days?)\s+later\b[^.;!?\n]*/gi,
  /\b(?:in\s+the\s+next\s+(?:scene|shot)|next\s+scene\s*:|meanwhile\s+in\s+another|fast[- ]forward(?:s|ing)?\s+to)\b[^.;!?\n]*/gi,
  /\b(?:rồi\s+cắt\s+(?:cảnh\s+)?sang|cắt\s+cảnh\s+sang|chuyển\s+sang\s+cảnh\s+tiếp|sau\s+\d+\s*(?:phút|giờ|tiếng|ngày))\b[^.;!?\n]*/gi,
];

const STILL_MOTION_LEAK_PATTERNS: readonly RegExp[] = [
  /\b\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?\s*s\b[^.;!?\n]*/gi,
  /\bending\s+(?:visible\s+)?state\s*:\s*[^.;!?\n]+/gi,
  /\b(?:then\s+(?:pours?|stirs?|tosses|flips?|chops?|slices?|cuts?|folds?|places?|transfers?|scoops?|adds?|mixes?|cooks?|fries|sautes?|plates?|serves?|runs?|sprints?|walks?\s+away|turns?\s+into)|until\s+(?:golden[- ]?brown|fully\s+cooked|cooked\s+through|caramelized|melted|dissolved|coated|glossy|empty|finished|completed|crispy|tender)|finally\s+(?:plated|served|cooked|folded|assembled|finished|placed)|gradually\s+(?:turns?\s+into|transforms?\s+into|cooks?|browns?|melts?|fills?)|finishes?\s+(?:chopping|cutting|slicing|pouring|stirring|folding|cooking|plating|assembling)|completes?\s+the\s+(?:cut|fold|pour|dish|transfer|cook(?:ing)?))\b[^.;!?\n]*/gi,
  /\b(?:pours?\s+(?:all|the\s+entire|liquid|seasoning|sauce|marinade|water|oil|broth)\b[^.;!?\n]*\binto\b[^.;!?\n]*|stirs?\s+(?:vigorously|continuously|rapidly|together|until)\b[^.;!?\n]*|tosses\s+(?:vigorously|ingredients)\b[^.;!?\n]*)/gi,
];

const STYLIZED_MEDIUM_RE =
  /\b(?:3d\s*anime|2d\s*anime|anime(?:\s+style|\s+cel)?|cel[- ]shad(?:ed|ing)|claymation|stop[- ]motion|stylized\s*3d|3d\s*animat(?:ion|ed)|pixar(?:-like|-style|-grade)?|cartoon|hand[- ]drawn\s+2d|watercolor\s+animation)\b/gi;
const PHOTOREAL_MEDIUM_RE =
  /\b(?:photo[- ]?real(?:istic)?|hyper[- ]?realistic|ultra[- ]?realistic|live[- ]action|raw\s+dslr\s+footage)\b/gi;

const COLOR_CANON: ReadonlyArray<{ group: string; re: RegExp }> = [
  { group: 'green', re: /\b(?:emerald\s+green|sage\s+green|olive\s+green|bright[- ]green|forest\s+green|green|xanh\s+lá(?:\s+cây)?)\b/i },
  { group: 'blue', re: /\b(?:navy\s+blue|sky\s+blue|cobalt\s+blue|dark\s+navy|indigo|blue|xanh\s+dương|xanh\s+lam)\b/i },
  { group: 'red', re: /\b(?:crimson|scarlet|burgundy|maroon|red|đỏ)\b/i },
  { group: 'yellow', re: /\b(?:mustard\s+yellow|golden\s+yellow|yellow|vàng)\b/i },
  { group: 'orange', re: /\b(?:ginger\s+orange|amber\s+orange|orange|màu\s+cam|cam)\b/i },
  { group: 'purple', re: /\b(?:violet|lavender|purple|tím)\b/i },
  { group: 'pink', re: /\b(?:rose\s+pink|magenta|pink|hồng)\b/i },
  { group: 'black', re: /\b(?:jet[- ]black|matte\s+black|black|đen)\b/i },
  { group: 'white', re: /\b(?:crisp\s+white|ivory\s+white|white|trắng)\b/i },
  { group: 'brown', re: /\b(?:chestnut\s+brown|dark\s+brown|brown|nâu)\b/i },
  { group: 'gray', re: /\b(?:charcoal\s+gr[ae]y|slate\s+gr[ae]y|gr[ae]y|xám)\b/i },
];

const MATERIAL_CANON: ReadonlyArray<{ group: string; re: RegExp }> = [
  { group: 'clear_glass', re: /\b(?:clear\s+glass|transparent\s+glass|glass|thủy\s+tinh(?:\s+trong\s+suốt)?)\b/i },
  { group: 'ceramic', re: /\b(?:opaque\s+ceramic|porcelain|stoneware|ceramic|gốm|sứ)\b/i },
  { group: 'wood', re: /\b(?:wooden|bamboo|oak|walnut|teak|wood|gỗ|tre)\b/i },
  { group: 'metal', re: /\b(?:stainless[- ]steel|cast[- ]iron|aluminum|copper|brass|metal|kim\s+loại|inox|gang)\b/i },
  { group: 'plastic', re: /\b(?:opaque\s+plastic|acrylic|plastic|nhựa)\b/i },
];

const LOCKABLE_NOUNS = [
  'apron',
  'jacket',
  'coat',
  'shirt',
  'dress',
  'hat',
  'scarf',
  'hoodie',
  'robe',
  'uniform',
  'gloves',
  'cat',
  'dog',
  'bowl',
  'cup',
  'plate',
  'tray',
  'wok',
  'pan',
  'pot',
  'board',
  'cutting board',
  'mat',
  'paper',
  'tạp dề',
  'áo',
  'mũ',
  'bát',
  'tô',
  'chén',
  'thớt',
] as const;

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectCameraMoveConflict(
  combinedText: string,
  cameraField?: string,
): PromptContradiction | undefined {
  const staticMatches = [
    ...(cameraField ? findUnnegatedMatches(cameraField, STATIC_CAMERA_FIELD_RE) : []),
    ...findUnnegatedMatches(combinedText, STATIC_CAMERA_IN_PROMPT_RE),
  ];
  const staticClause = staticMatches[0];

  const foundMoves: Array<{ family: string; clause: string }> = [];
  for (const { family, re } of CAMERA_MOVE_FAMILIES) {
    const matches = findUnnegatedMatches(combinedText, re);
    if (matches.length > 0) {
      foundMoves.push({ family, clause: matches[0] });
    }
  }

  if (staticClause && foundMoves.length > 0) {
    return {
      code: 'MULTI_CAMERA_MOVE_CONFLICT',
      severity: 'error',
      message: `Static/locked-off camera ("${staticClause}") conflicts with active camera movement ("${foundMoves[0].clause}").`,
      conflictingClauses: [staticClause, foundMoves[0].clause],
      suggestedFix:
        'Keep either a static locked-off camera OR one single smooth camera movement (e.g. push-in), never both in the same shot.',
    };
  }

  if (staticClause) {
    const whipMatches = findUnnegatedMatches(combinedText, /\bwhip[- ]?pans?(?:\s+(?:left|right))?\b/gi);
    if (whipMatches.length > 0) {
      return {
        code: 'MULTI_CAMERA_MOVE_CONFLICT',
        severity: 'error',
        message: `Static/locked-off camera ("${staticClause}") conflicts with whip-pan motion ("${whipMatches[0]}").`,
        conflictingClauses: [staticClause, whipMatches[0]],
        suggestedFix: 'Use a dynamic framing or split the whip-pan transition from the static locked-off shot.',
      };
    }
  }

  if (foundMoves.length >= 2) {
    const families = new Set(foundMoves.map((m) => m.family));
    const directOpposite = families.has('push_in') && families.has('pull_back');
    return {
      code: 'MULTI_CAMERA_MOVE_CONFLICT',
      severity: directOpposite ? 'error' : 'warning',
      message: `Shot stacks ${foundMoves.length} competing camera moves ("${foundMoves[0].clause}" vs "${foundMoves[1].clause}").`,
      conflictingClauses: [foundMoves[0].clause, foundMoves[1].clause],
      suggestedFix:
        'Use at most one primary camera move per shot or split sequential camera movements into separate shots.',
    };
  }

  return undefined;
}

function detectFutureCutLeak(text: string): PromptContradiction | undefined {
  for (const re of FUTURE_CUT_PATTERNS) {
    const matches = findUnnegatedMatches(text, re);
    if (matches.length > 0) {
      const leak = matches[0];
      const firstSentence = text.split(/[.!?;]/)[0]?.trim() || 'Current shot action';
      const anchor = firstSentence !== leak ? firstSentence.slice(0, 120) : 'Single continuous shot scope';
      return {
        code: 'INTRA_SHOT_FUTURE_CUT_LEAK',
        severity: 'error',
        message: `Intra-shot prompt leaks a future cut or post-jump scene ("${leak}").`,
        conflictingClauses: [anchor, leak],
        suggestedFix:
          'Remove post-cut or time-jump instructions from this shot and place the future scene in a downstream shot node.',
      };
    }
  }
  return undefined;
}

function detectStillKeyframeMotionLeak(
  text: string,
  options?: DetectPromptContradictionsOptions,
): PromptContradiction | undefined {
  const isStill =
    options?.promptRole === 'image' ||
    options?.promptRole === 'start_frame' ||
    options?.isStillKeyframe === true;
  if (!isStill) return undefined;

  for (const re of STILL_MOTION_LEAK_PATTERNS) {
    const matches = findUnnegatedMatches(text, re);
    if (matches.length > 0) {
      const leak = matches[0];
      const roleLabel = options?.promptRole ?? 'still keyframe';
      return {
        code: 'STILL_KEYFRAME_MOTION_LEAK',
        severity: 'error',
        message: `Still/${roleLabel} prompt contains future progression or completion verb ("${leak}") that causes image models to pre-render finished outcomes.`,
        conflictingClauses: [`promptRole=${roleLabel} (static pre-action state only)`, leak],
        suggestedFix:
          'Strip future actions, multi-beat timestamps, and finished outcomes from start_frame/image prompts; describe only the static starting arrangement.',
      };
    }
  }
  return undefined;
}

const TRACKED_CONTAINMENT_SUBJECTS = [
  'chicken',
  'beef',
  'pork',
  'meat',
  'fish',
  'shrimp',
  'tofu',
  'egg',
  'eggs',
  'garlic',
  'chili',
  'lemongrass',
  'ginger',
  'onion',
  'scallion',
  'vegetable',
  'vegetables',
  'noodles',
  'rice',
  'sauce',
  'seasoning',
  'liquid',
  'paper',
  'origami',
] as const;

// Active transfer describes a change of state, not an already occupied surface.
const ACTIVE_TRANSFER_RE = /\b(?:sets?|setting|places?|placing|puts?|putting|drops?|dropping|pours?|pouring|adds?|adding|transfers?|transferring|slides?|sliding|scoops?|scooping|lays?|laying|serves?|serving|plates?|plating|spoons?|spooning|dips?|dipping|spreads?|spreading)\s+(?!is\b|are\b|was\b|were\b|rests?\b|sits?\b|remain\w*\b|on\b|in\b|inside\b|onto\b|into\b|of\b)[^.;,!?\n]{1,100}?\s+(?:on|onto|in|into|inside)\s+/gi;

function withoutActiveTransfers(text: string): string {
  // Remove only the action/object phrase, retaining adjacent static assertions.
  return text.replace(ACTIVE_TRANSFER_RE, (match, offset: number) => {
    // Do not mistake container/utensil nouns or reduced passive clauses for verbs.
    const before = text.slice(0, offset);
    if (/\b(?:empty|the|a|an|white|wooden|ceramic|glass|clean)\s+$/i.test(before)
      || /^(?:plates?|spoons?)\s+(?:with|and|containing|holding)\b/i.test(match)
      || /^(?:set|put|spread|lay)\s+(?:\w+ly\s+)+(?:on|onto|in|into|inside)\s+$/i.test(match)) return match;
    return '; ';
  });
}

function detectSpatialContainmentConflict(
  text: string,
  options?: DetectPromptContradictionsOptions,
): PromptContradiction | undefined {
  const initial = [options?.initialContainment, options?.spatial].filter(Boolean).join('. ');
  if (options?.promptRole !== 'video' || options.isStillKeyframe) {
    return detectSpatialSnapshotConflict([initial, text].filter(Boolean).join('. '));
  }
  // Explicit ending states are separate snapshots; never compare them to the opening.
  const ending: string[] = [];
  const opening = text.replace(/\b(?:Ending visible state|Ending state)\s*:\s*[^.!?\n]+/gi, (clause) => {
    ending.push(clause);
    return '';
  });
  return detectSpatialSnapshotConflict([initial, opening].filter(Boolean).join('. '))
    ?? detectSpatialSnapshotConflict(ending.join('. '));
}

function detectSpatialSnapshotConflict(snapshot: string): PromptContradiction | undefined {
  const combined = withoutActiveTransfers(snapshot);
  if (!combined.trim()) return undefined;

  // 1. Empty surface/container vs occupied surface/container
  const NON_PHYSICAL_SURFACE_SUBJECT_RE =
    /^(?:(?:warm|cool|soft|harsh|gentle|subtle|bright|dim|golden|amber|natural|direct|diffused|ambient|directional|crisp|clean|sharp|clear|shallow|focused|macro|overhead|close[- ]?up|top[- ]?down|45[- ]?degree|slight|faint|thin|wispy|fine|glossy|matte|wet|dry|smooth)\s+)*(?:highlights?|shadows?|light(?:ing)?|sunlight|daylight|backlight|rim\s+light|glow|glint|gleam|reflections?|sheen|gloss|shine|shimmer|focus|framing|angle|view|shot|camera|lens|steam|vapor|mist|haze|smoke|condensation|warmth|color|tone|texture|grain|pattern|finish|surface|rim|edge|exterior|interior|details?)\s+(?:is\s+|are\s+)?(?:on|inside|in)\b/i;
  const CONTAINER_QUALIFIER_RE =
    /\b(raw|prep|seasoning|marinade|coating|flour|batter|egg|sauce|dipping|serving|rice|soup|mixing|glass|ceramic|porcelain|wooden|wood|bamboo|metal|steel|iron|plastic|small|large|second|other|separate)\b/i;
  const surfaces = ['cutting board', 'chopping board', 'wooden board', 'bowl', 'glass bowl', 'mixing bowl', 'cup', 'plate', 'wok', 'pan', 'tray'];
  for (const surf of surfaces) {
    const esc = escapeRegex(surf);
    const emptyRe = new RegExp(`\\b(?:(?:the|a)\\s+)?(?:[\\w-]+\\s+){0,2}${esc}\\s+is\\s+(?:completely\\s+|strictly\\s+)?empty\\b|\\bempty\\s+(?:[\\w-]+\\s+){0,2}${esc}\\b`, 'gi');
    const emptyMatches = findUnnegatedMatches(combined, emptyRe);
    if (emptyMatches.length === 0) continue;
    const emptyQualifiers = new Set(
      emptyMatches
        .map((m) => CONTAINER_QUALIFIER_RE.exec(m.replace(new RegExp(`\\b${esc}\\b`, 'i'), ''))?.[1]?.toLowerCase())
        .filter((q): q is string => Boolean(q)),
    );
    const hasUnqualifiedEmpty = emptyMatches.some(
      (m) => !CONTAINER_QUALIFIER_RE.test(m.replace(new RegExp(`\\b${esc}\\b`, 'i'), '')),
    );

    const occupiedRe = new RegExp(
      `\\b(?!no\\b|not\\b|never\\b|zero\\b|nothing\\b|without\\b)([A-Za-z][A-Za-z0-9\\s-]{1,35}?)\\s+(?:is\\s+|are\\s+)?(?:(?:rest(?:s|ing)?|sit(?:s|ting)?|lie(?:s)?|lying|placed|scattered|spread|arranged|remain(?:s|ing)?)\\s+)?(?:on|inside|in)\\s+(?:the\\s+|a\\s+)?(?:[\\w-]+\\s+){0,2}${esc}\\b`,
      'gi',
    );
    const occMatches = findUnnegatedMatches(combined, occupiedRe).filter((m) => {
      if (/\b(?:nothing|none|zero|empty)\b/i.test(m)) return false;
      if (NON_PHYSICAL_SURFACE_SUBJECT_RE.test(m.trim())) return false;
      if (!hasUnqualifiedEmpty && emptyQualifiers.size > 0) {
        const tailMatch = m.match(new RegExp(`(?:on|inside|in)\\s+(?:the\\s+|a\\s+)?((?:[\\w-]+\\s+){0,2})${esc}\\b`, 'i'));
        const occQual = CONTAINER_QUALIFIER_RE.exec(tailMatch?.[1] ?? '')?.[1]?.toLowerCase();
        if (occQual && !emptyQualifiers.has(occQual)) return false;
      }
      return true;
    });
    if (occMatches.length > 0) {
      return {
        code: 'SPATIAL_CONTAINMENT_CONFLICT',
        severity: 'error',
        message: `Spatial contradiction on "${surf}": declared empty ("${emptyMatches[0]}") while also holding an item ("${occMatches[0]}").`,
        conflictingClauses: [emptyMatches[0], occMatches[0]],
        suggestedFix: `Keep "${surf}" consistently empty or consistently occupied in a single state snapshot.`,
      };
    }
  }

  // 2. Same object inside container AND outside / on board
  for (const subj of TRACKED_CONTAINMENT_SUBJECTS) {
    const esc = escapeRegex(subj);
    const insideRe = new RegExp(
      `\\b(?:raw\\s+|cut\\s+|diced\\s+|sliced\\s+|chopped\\s+|marinated\\s+|every\\s+|all\\s+)*${esc}(?:\\s+(?:pieces?|chunks?|slices?|strips?|cubes?))?\\s+(?:is\\s+|are\\s+)?(?:already\\s+)?(?:(?:rest(?:s|ing)?|sit(?:s|ting)?|lie(?:s)?|lying|placed|arranged|marinating|remain(?:s|ing)?)\\s+)?(?:inside|within|in)\\s+(?:the\\s+|a\\s+|an\\s+)?(?:[\\w-]+\\s+){0,4}(?:bowl|cup|jar|pot|wok|pan|box|container|basket)\\b`,
      'gi',
    );
    const outsideRe = new RegExp(
      `\\b(?:raw\\s+|cut\\s+|diced\\s+|sliced\\s+|chopped\\s+)*${esc}(?:\\s+(?:pieces?|chunks?|slices?|strips?|cubes?))?\\s+(?:is\\s+|are\\s+)?(?:(?:rest(?:s|ing)?|sit(?:s|ting)?|lie(?:s)?|lying|placed|scattered|spread|arranged|remain(?:s|ing)?)\\s+)?(?:outside\\s+(?:the\\s+|a\\s+)?(?:[\\w-]+\\s+){0,2}(?:bowl|cup|container|pot|wok|pan)|on\\s+(?:the\\s+|a\\s+)?(?:[\\w-]+\\s+){0,2}(?:cutting\\s+board|chopping\\s+board|board|counter(?:top)?|table(?:top)?))\\b`,
      'gi',
    );

    const insideMatches = findUnnegatedMatches(combined, insideRe);
    if (insideMatches.length === 0) continue;
    const outsideMatches = findUnnegatedMatches(combined, outsideRe).filter(
      (m) => !/\b(?:reserved|separate\s+portion|remaining)\b/i.test(m),
    );
    if (outsideMatches.length > 0) {
      return {
        code: 'SPATIAL_CONTAINMENT_CONFLICT',
        severity: 'error',
        message: `Object "${subj}" is simultaneously placed inside a container ("${insideMatches[0]}") and outside/on a surface ("${outsideMatches[0]}").`,
        conflictingClauses: [insideMatches[0], outsideMatches[0]],
        suggestedFix: `State one unambiguous affirmative location for "${subj}" (e.g., all pieces inside the bowl and cutting board empty).`,
      };
    }
  }

  return undefined;
}

function detectSilentSpeakerDialogueConflict(
  text: string,
  options?: DetectPromptContradictionsOptions,
): PromptContradiction | undefined {
  const combinedAudioText = [options?.audio, text].filter(Boolean).join('. ');
  let silentClause: string | undefined;

  if (options?.speakerIds !== undefined && options.speakerIds.length === 0) {
    silentClause = 'speakerIds=[] (silent shot lock)';
  } else {
    const affirmativeSilent = findUnnegatedMatches(
      combinedAudioText,
      /\b(?:all\s+(?:visible\s+)?characters?\b[^.;!?\n]*\bclosed[- ]mouth|stay\s+completely\s+closed[- ]mouth[^.;!?\n]*|strictly\s+silent|completely\s+silent|non[- ]speaking(?:\s+(?:character|scene|shot|asmr))?|mouths?\s+(?:stay\s+|remain\s+)?closed\s+throughout)\b/gi,
    );
    if (affirmativeSilent.length > 0) {
      silentClause = affirmativeSilent[0];
    } else {
      const explicitNoSpeechMatch = combinedAudioText.match(
        /\b(?:no\s+speech\b|no\s+(?:spoken\s+)?dialogue\b|no\s+voice\s+or\s+dialogue\b|zero\s+dialogue\b|không\s+(?:có\s+)?lời\s+thoại\b|im\s+lặng\s+hoàn\s+toàn\b)/i,
      );
      if (explicitNoSpeechMatch) {
        silentClause = explicitNoSpeechMatch[0];
      }
    }
  }

  if (!silentClause) return undefined;

  let spokenClause: string | undefined;
  if (options?.dialogue?.trim()) {
    spokenClause = `dialogue: ${options.dialogue.trim().slice(0, 100)}`;
  } else {
    const dialogueMatches = findUnnegatedMatches(
      text,
      /\bDialogue\s*:\s*[^.;!?\n]+|\bNatural\s+(?:alternating\s+)?lip[- ]sync\s+(?:matched\s+)?strictly\s+(?:on|to)\b[^.;!?\n]*|\b(?:says|speaks|shouts|replies|asks)\s*:\s*["“][^"”]+["”]/gi,
    );
    if (dialogueMatches.length > 0) {
      spokenClause = dialogueMatches[0];
    }
  }

  if (!spokenClause) return undefined;

  return {
    code: 'SILENT_SPEAKER_DIALOGUE_CONFLICT',
    severity: 'error',
    message: `Silent/non-speaking constraint ("${silentClause}") conflicts with spoken dialogue or active lip-sync ("${spokenClause}").`,
    conflictingClauses: [silentClause, spokenClause],
    suggestedFix:
      'Either remove spoken dialogue/lip-sync to keep the shot purely silent/ASMR, or assign the speaking character in speakerIds.',
  };
}

function detectMediumStyleConflict(
  text: string,
  options?: DetectPromptContradictionsOptions,
): PromptContradiction | undefined {
  const combined = [options?.mediumLock, options?.style, text].filter(Boolean).join('. ');
  const stylizedMatches = findUnnegatedMatches(combined, STYLIZED_MEDIUM_RE);
  if (stylizedMatches.length === 0) return undefined;
  const photorealMatches = findUnnegatedMatches(combined, PHOTOREAL_MEDIUM_RE);
  if (photorealMatches.length === 0) return undefined;

  return {
    code: 'MEDIUM_STYLE_CONFLICT',
    severity: 'error',
    message: `Stylized medium ("${stylizedMatches[0]}") conflicts with photorealistic/live-action directive ("${photorealMatches[0]}").`,
    conflictingClauses: [stylizedMatches[0], photorealMatches[0]],
    suggestedFix:
      'Keep one consistent visual medium across the prompt (e.g., lock 3D anime and replace live-action/photorealistic with "strictly non-photorealistic").',
  };
}

function buildFlexibleForbiddenRegex(targetPhrase: string): RegExp | undefined {
  const cleaned = targetPhrase
    .trim()
    .replace(/[.!?;:,]+$/, '')
    .replace(/^(?:any|visible|extra)\s+/i, '')
    .trim();
  if (!cleaned || cleaned.length < 2) return undefined;
  const tokens = cleaned.split(/\s+/).map((tok) => {
    const base = tok.toLowerCase();
    if (base === 'hands' || base === 'hand') return 'hands?';
    if (base === 'people' || base === 'person' || base === 'humans' || base === 'human') {
      return base.startsWith('human') ? 'humans?' : '(?:people|person)';
    }
    if (base.endsWith('s') && base.length > 3) {
      return `${escapeRegex(tok.slice(0, -1))}s?`;
    }
    return escapeRegex(tok);
  });
  return new RegExp(`\\b${tokens.join('\\s+')}\\b`, 'gi');
}

function detectHardConstraintViolations(
  text: string,
  hardConstraints?: readonly string[],
): PromptContradiction[] {
  if (!hardConstraints?.length || !text.trim()) return [];
  const out: PromptContradiction[] = [];

  for (const rawConstraint of hardConstraints) {
    const hc = rawConstraint
      .trim()
      .replace(
        /^(?:wardrobe|character|material|object|actor_ownership|medium_style|aspect_ratio|duration|audio|forbidden|setting)\s*:\s*/i,
        '',
      )
      .trim();
    if (!hc) continue;

    // 1. Forbidden / negative hard constraint: "no human hands", "never subtitles", "không có người"
    const negMatch = hc.match(
      /^(?:strictly\s+|absolutely\s+)?(?:no|never|without|zero|forbid(?:den)?|không(?:\s+có)?|cấm)\s+(.+)$/i,
    );
    if (negMatch) {
      const forbiddenTarget = negMatch[1];
      const targetRe = buildFlexibleForbiddenRegex(forbiddenTarget);
      if (targetRe) {
        const violations = findUnnegatedMatches(text, targetRe);
        if (violations.length > 0) {
          out.push({
            code: 'HARD_CONSTRAINT_VIOLATION',
            severity: 'error',
            message: `Prompt violates hard negative constraint "${hc}" by introducing "${violations[0]}".`,
            conflictingClauses: [hc, violations[0]],
            suggestedFix: `Remove "${violations[0]}" and reinforce "${hc}" affirmatively.`,
          });
          continue;
        }
      }
      continue;
    }

    // 2. Stylized medium hard constraint vs un-negated photorealistic
    if (STYLIZED_MEDIUM_RE.test(hc)) {
      STYLIZED_MEDIUM_RE.lastIndex = 0;
      const photorealViolations = findUnnegatedMatches(text, PHOTOREAL_MEDIUM_RE);
      if (photorealViolations.length > 0) {
        out.push({
          code: 'HARD_CONSTRAINT_VIOLATION',
          severity: 'error',
          message: `Prompt violates locked medium constraint "${hc}" with "${photorealViolations[0]}".`,
          conflictingClauses: [hc, photorealViolations[0]],
          suggestedFix: `Remove "${photorealViolations[0]}" and preserve locked medium "${hc}".`,
        });
        continue;
      }
    }
    STYLIZED_MEDIUM_RE.lastIndex = 0;

    // 3. Color or Material lock on a specific garment/object/vessel (e.g. "green apron" vs "blue apron").
    // A single constraint may list several locked items ("black pan, white plate, red apron");
    // evaluate each clause separately so a color is only bound to the noun in its own clause.
    const lockClauses = hc.split(/\s*(?:[,;\n]|\band\b|\bvà\b)\s*/i).map((c) => c.trim()).filter(Boolean);
    for (const clause of lockClauses) {
    const matchedNoun = LOCKABLE_NOUNS.find((noun) =>
      new RegExp(`\\b${escapeRegex(noun)}s?\\b`, 'i').test(clause),
    );
    if (matchedNoun) {
      const nounEsc = escapeRegex(matchedNoun);
      const otherLockableNouns = LOCKABLE_NOUNS.filter((n) => n.toLowerCase() !== matchedNoun.toLowerCase()).map(
        escapeRegex,
      );
      const npBoundaryWord =
        `(?:in|into|inside|within|on|onto|under|over|above|below|beside|near|next|by|with|without|from|to|at|of|for|around|across|behind|between|through|and|or|nor|but|while|as|is|are|was|were|sits?|rests?|resting|holds?|holding|wears?|wearing|pours?|stirs?|cuts?|spoon|fork|knife|spatula|whisk|ladle|tongs|chopsticks|board|counter|table|stove|sink|cat|dog|chef|paw|paws|fur|hand|hands` +
        (otherLockableNouns.length ? `|${otherLockableNouns.join('|')}` : '') +
        `)s?\\b`;
      const adjSpan = `(?:(?!${npBoundaryWord})[\\w-]+\\s+){0,2}`;
      const lockedColor = COLOR_CANON.find((c) => c.re.test(clause));
      if (lockedColor) {
        for (const otherColor of COLOR_CANON) {
          if (otherColor.group === lockedColor.group) continue;
          const enConflictRe = new RegExp(
            `\\b(${otherColor.re.source})\\s+${adjSpan}${nounEsc}s?\\b`,
            'gi',
          );
          const vnConflictRe = new RegExp(
            `\\b${nounEsc}\\s+(?:màu\\s+)?(${otherColor.re.source})\\b`,
            'gi',
          );
          const conflicts = [
            ...findUnnegatedMatches(text, enConflictRe),
            ...findUnnegatedMatches(text, vnConflictRe),
          ];
          if (conflicts.length > 0) {
            out.push({
              code: 'HARD_CONSTRAINT_VIOLATION',
              severity: 'error',
              message: `Prompt drifts from locked attribute "${clause}" to conflicting color "${conflicts[0]}".`,
              conflictingClauses: [clause, conflicts[0]],
              suggestedFix: `Replace "${conflicts[0]}" with the user-locked "${clause}".`,
            });
            break;
          }
        }
      }

      const lockedMaterial = MATERIAL_CANON.find((m) => m.re.test(clause));
      if (lockedMaterial) {
        for (const otherMat of MATERIAL_CANON) {
          if (otherMat.group === lockedMaterial.group) continue;
          const matConflictRe = new RegExp(
            `\\b(${otherMat.re.source})\\s+${adjSpan}${nounEsc}s?\\b`,
            'gi',
          );
          const conflicts = findUnnegatedMatches(text, matConflictRe);
          if (conflicts.length > 0) {
            out.push({
              code: 'HARD_CONSTRAINT_VIOLATION',
              severity: 'error',
              message: `Prompt drifts from locked material "${clause}" to conflicting material "${conflicts[0]}".`,
              conflictingClauses: [clause, conflicts[0]],
              suggestedFix: `Replace "${conflicts[0]}" with the locked material "${clause}".`,
            });
            break;
          }
        }
      }
    }
    }
  }

  return out;
}

export function detectPromptContradictions(
  prompt: string,
  options?: DetectPromptContradictionsOptions,
): PromptContradiction[] {
  const text = (prompt ?? '').trim();
  const cameraField = options?.camera?.trim();
  const combinedCameraText =
    cameraField && !text.toLowerCase().includes(cameraField.toLowerCase())
      ? `${cameraField}. ${text}`
      : text;

  const contradictions: PromptContradiction[] = [];

  const camConflict = detectCameraMoveConflict(combinedCameraText, cameraField);
  if (camConflict) contradictions.push(camConflict);

  const cutLeak = detectFutureCutLeak(text);
  if (cutLeak) contradictions.push(cutLeak);

  const stillLeak = detectStillKeyframeMotionLeak(text, options);
  if (stillLeak) contradictions.push(stillLeak);

  const spatialConflict = detectSpatialContainmentConflict(text, options);
  if (spatialConflict) contradictions.push(spatialConflict);

  const silentDialogueConflict = detectSilentSpeakerDialogueConflict(text, options);
  if (silentDialogueConflict) contradictions.push(silentDialogueConflict);

  const mediumConflict = detectMediumStyleConflict(text, options);
  if (mediumConflict) contradictions.push(mediumConflict);

  contradictions.push(...detectHardConstraintViolations(text, options?.hardConstraints));

  return contradictions;
}
