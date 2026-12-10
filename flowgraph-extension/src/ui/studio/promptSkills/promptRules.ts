// promptRules.ts — Mechanical prompt-quality rules for Google Flow / Veo prompts.
//
// Ported to TypeScript from the open-source MIT skill
// "google-flow-scripting-skill" by agbelemi
// (https://github.com/agbelemi/google-flow-scripting-skill, scripts/validate.py).
// Copyright (c) agbelemi, MIT License. Adapted for FlowGraph's in-browser runtime.
//
// These are MECHANICAL lint checks, not a semantic continuity model: they catch
// the prompt faults that most often make Flow/Veo generations drift or fail to
// cut together (backward references the generator cannot resolve, tokens that
// bleed into the frame as captions, em dashes, missing text policy, malformed
// character handles). They never block a run — they surface as advisories.

export type PromptIssueSeverity = 'ERROR' | 'WARNING' | 'INFO';

export interface PromptIssue {
  code: string;
  severity: PromptIssueSeverity;
  /** Short Vietnamese explanation shown to the user. */
  message: string;
  /** The offending substring, when applicable. */
  match?: string;
}

interface Pattern {
  code: string;
  re: RegExp;
  message: string;
}

// Backward references the generator cannot resolve — each produces a *different*
// subject than intended. "the same vendor as before" yields a new vendor.
const BACKWARD_REFS: Pattern[] = [
  { code: 'BACKWARD_SEGMENT', re: /\bfrom (?:segment|seg|shot)\s+\d+/i, message: 'Prompt tham chiếu ngược tới cảnh khác ("from segment N"); hãy mô tả đầy đủ, tự chứa.' },
  { code: 'BACKWARD_AS_IN', re: /\b(?:as|like) in (?:scene|segment|seg|shot)\s+\d+/i, message: 'Tham chiếu ngược ("as in scene N"); mô tả lại trọn vẹn thay vì trỏ cảnh cũ.' },
  { code: 'BACKWARD_IDENTICAL', re: /\bidentical to (?:scene|segment|seg|shot)\s+\d+/i, message: 'Tham chiếu ngược ("identical to scene N"); mô tả lại trọn vẹn.' },
  { code: 'BACKWARD_RETURNS', re: /\breturns? to (?:scene|segment|seg|shot)\s+\d+/i, message: 'Tham chiếu ngược ("returns to scene N"); mô tả lại trọn vẹn.' },
  { code: 'BACKWARD_THE_SAME', re: /\bthe same (?:trader|vendor|man|woman|person|character|customer|dog|cat|child|guy|lady|prop|costume|vehicle|room|location)\b/i, message: '"the same X" giả định AI nhớ cảnh trước; Flow không nhớ — hãy mô tả lại hoặc dùng ảnh tham chiếu.' },
  { code: 'BACKWARD_AS_BEFORE', re: /\bas (?:before|established|previously|earlier)\b/i, message: 'Tham chiếu bối cảnh trước ("as before/established"); mô tả lại trọn vẹn.' },
  { code: 'BACKWARD_CONTINUING', re: /\bcontinuing from (?:before|the previous|earlier)\b/i, message: 'Nối tiếp mơ hồ ("continuing from before"); hãy mô tả đầy đủ khung hình vào.' },
  { code: 'BACKWARD_STILL', re: /\bstill (?:wet|dirty|torn|bleeding|holding|wearing|soaked|muddy)\b/i, message: '"still X" giả định AI nhớ trạng thái; hãy nêu rõ trạng thái ngay trong prompt.' },
  { code: 'BACKWARD_SAME_AS', re: /\bsame as (?:above|before|previous)\b/i, message: 'Tham chiếu nội dung trước ("same as above"); mô tả lại trọn vẹn.' },
  { code: 'BACKWARD_PREVIOUSLY', re: /\bpreviously (?:seen|shown|established)\b/i, message: 'Tham chiếu nội dung trước ("previously seen/shown"); mô tả lại trọn vẹn.' },
];

// Label-shaped tokens that get painted into the frame as captions/watermarks.
const TOKEN_LEAKS: Pattern[] = [
  { code: 'TOKEN_COLOR_TEMP', re: /\b\d{3,5}\s?K\b/, message: 'Giá trị nhiệt độ màu (vd 3500K) có thể bị vẽ thành chữ trong khung; dùng từ ngữ mô tả.' },
  { code: 'TOKEN_HEX', re: /#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})\b/, message: 'Mã màu hex (#RRGGBB) có thể bị vẽ thành chữ; dùng tên màu.' },
  { code: 'TOKEN_SET_NAME', re: /\((?:[A-Z][A-Za-z']*\s+){1,4}(?:Lane|Market|Street|Room|Interior|Exterior|House|Shop|Studio|Stall|Path|Clearing)\)/, message: 'Tên bối cảnh trong ngoặc có thể bị render thành caption; đưa ra ngoài phần mô tả.' },
];

// This workflow targets native 16:9 or 9:16; other ratios should be cropped in post.
const SPEC_VIOLATIONS: Pattern[] = [
  { code: 'SPEC_RATIO', re: /\b(?:aspect ratio|ratio)\s*[:-]?\s*(?:1:1|4:3|2\.39:1|21:9)\b/i, message: 'Quy trình này xuất gốc 16:9 hoặc 9:16; tỉ lệ khác nên crop ở hậu kỳ.' },
  { code: 'SPEC_RATIO_NAMED', re: /\b(?:square 1:1|classic 4:3|cinemascope 2\.39:1)\b/i, message: 'Quy trình này xuất gốc 16:9 hoặc 9:16; tỉ lệ khác nên crop ở hậu kỳ.' },
];

// Em dash is prohibited: it is frequently mis-rendered and reads as a caption glyph.
const EM_DASH_RE = /[\u2014]/;

// Border-triggering wording that makes Imagen / Nano Banana render white paper margins,
// decorative outer frames, or 35mm film-strip sprocket borders around images/grids.
const BORDER_TRIGGER_RE = /\b(?:contact\s+sheets?|film[- ]?strips?|storyboard\s+pages?|framed\s+panels?)\b/gi;

function findUnnegatedBorderTrigger(text: string): string | null {
  BORDER_TRIGGER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = BORDER_TRIGGER_RE.exec(text)) !== null) {
    const start = match.index;
    const boundary = Math.max(
      text.lastIndexOf('.', start),
      text.lastIndexOf(';', start),
      text.lastIndexOf('!', start),
      text.lastIndexOf('?', start),
      text.lastIndexOf('\n', start),
    );
    const clause = text.slice(boundary + 1, start);
    const negated = /\b(?:no|without|avoid|never|zero)\s+[^.;!?\n]*$/i.test(clause)
      && !/\b(?:with|using|featuring|showing|in\s+a)\s+[^.;,!?\n]*$/i.test(clause);
    if (!negated) return match[0];
  }
  return null;
}

// Unmasked real commercial trademarks that risk policy blocks, visible brand logos,
// or copyright/Zero-Trademark violations in generated frames.
const UNCONDITIONAL_TRADEMARK_RE =
  /(?<![\p{L}\p{M}\p{N}_])(?:Chanel|Herm[eè]s|Gucci|Louis[ \t]+Vuitton|Dior|Prada|Rolex|iPhone|MacBook|iPad|AirPods|Apple[ \t]+(?:Watch|Store|Pay|CarPlay|logo|branding)|Mercedes(?:-Benz)?|Porsche|Lamborghini|Ferrari|Petrolimex|Starbucks|Nike|Adidas|Coca[- ]?Cola|Pepsi|Grab(?:Bike|Car|Food|Express|Mart)|Shopee|TikTok|Facebook|YouTube|Zalo|Honda|Yamaha|Toyota|VinFast|Samsung)(?![\p{L}\p{M}\p{N}_])/giu;

// "Grab" as a ride-hailing brand:
// 1. Contextual cues before or after "grab" (case-insensitive, EN & VN).
// 2. Mid-clause capitalized "Grab" (proper noun), excluding sentence-initial English imperative verbs
//    ("Grab scissors", "Grab food quickly", "Grab firmly", "Grab the bowl").
const CONTEXTUAL_GRAB_BEFORE_RE =
  /(?<![\p{L}\p{M}\p{N}_])(?:tài[ \t]+xế|xe[ \t]+ôm|áo(?:[ \t]+khoác)?|mũ(?:[ \t]+bảo[ \t]+hiểm)?|nón|đồng[ \t]+phục|app|ứng[ \t]+dụng|đặt|gọi|logo|hãng|xe|driver|jacket|helmet|uniform|delivery|shipper)[ \t]+(grab)(?![\p{L}\p{M}\p{N}_])/giu;
const CONTEXTUAL_GRAB_AFTER_RE =
  /(?<![\p{L}\p{M}\p{N}_])(grab)[ \t]+(?:driver|rider|delivery|food[ \t]+delivery|jacket|helmet|uniform|logo|app|taxi|shipper|màu[ \t]+xanh|xanh[ \t]+lá|giao[ \t]+hàng|dừng[ \t]+xe)(?![\p{L}\p{M}\p{N}_])/giu;
const STANDALONE_GRAB_BRAND_RE = /(?<![\p{L}\p{M}\p{N}_])Grab(?![\p{L}\p{M}\p{N}_])/gu;
const GRAB_ENGLISH_VERB_OBJECT_RE =
  /^[ \t]+(?:the|a|an|his|her|their|my|your|its|this|that|these|those|some|both|onto|hold|it|him|them|one|two|fresh|hot|cold)\b/i;

// Doubled 2-4 word compound phrases on the same line outside quoted dialogue (typical regex
// brand-scrub artifacts such as "xe máy xe máy", "đồng hồ đồng hồ", "xe tay ga xe tay ga").
const QUOTED_DIALOGUE_MASK_RE = /"(?:\\.|[^"\\\n])*"|“[^”\n]*”|‘[^’\n]*’/g;
const SCRUB_DUPLICATE_PHRASE_RE =
  /(?<![\p{L}\p{M}\p{N}_])([\p{L}\p{M}]+(?:[ \t]+[\p{L}\p{M}]+){1,3})[ \t]+\1(?![\p{L}\p{M}\p{N}_])/giu;

const TRADEMARK_NEGATION_RE =
  /(?<![\p{L}\p{M}\p{N}_])(?:no|not|never|without|avoid|forbid(?:den)?|prohibit(?:ed)?|exclude|excluding|zero|neither|nor|không(?:[ \t]+có)?|tránh|cấm)(?![\p{L}\p{M}\p{N}_])/giu;
const TRADEMARK_CONTRAST_PIVOT_RE =
  /(?<![\p{L}\p{M}\p{N}_])(?:but|however|except|instead|while|whereas|yet|nhưng|tuy[ \t]+nhiên|ngoại[ \t]+trừ|trong[ \t]+khi)(?![\p{L}\p{M}\p{N}_])/iu;
// A second clause or positive attribute attached after an already-negated item
// (e.g., "No subtitles and she wears Gucci", "Without music she carries Chanel",
// "No logos with a Gucci handbag", "Không có phụ đề và cô ấy mặc Nike").
const TRADEMARK_NEW_POSITIVE_CLAUSE_RE =
  /[\p{L}\p{M}\p{N}][ \t]+(?:(?:and|và)[ \t]+(?:a|an|the|his|her|their|my|our|one|he|she|they|someone|anh|chị|cô|ông|bà|họ|người|chiếc|cái|một)|with|wearing|wears|holding|holds|carrying|carries|driving|drives|using|uses|featuring|showing|shows|he|she|they|cô[ \t]+ấy|anh[ \t]+ấy|ông[ \t]+ấy|bà[ \t]+ấy|họ|cầm|đeo|mặc|xách|đi|lái|giơ|rút)(?![\p{L}\p{M}\p{N}_])/iu;
const TRADEMARK_COORDINATED_TAIL_RE =
  /^[ \t]*(?:(?:or|nor|and|as[ \t]+well[ \t]+as|hay|hoặc|và|kể[ \t]+cả|cũng[ \t]+như)[ \t]+)?(?:(?:any|all|real|visible|branded|brand|logo|logos|thương[ \t]+hiệu|nhãn[ \t]+hiệu|đồ[ \t]+hiệu|biển[ \t]+hiệu|hãng|các)[ \t]+){0,2}$/iu;

interface ClauseNegation {
  tokenLower: string;
  end: number;
}

function collectClauseNegations(clause: string): ClauseNegation[] {
  const negations: ClauseNegation[] = [];
  const re = new RegExp(TRADEMARK_NEGATION_RE.source, TRADEMARK_NEGATION_RE.flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(clause)) !== null) {
    const tokenLower = m[0].toLowerCase();
    const end = m.index + m[0].length;
    // "Not only X ..." affirms X rather than negating it.
    if (tokenLower === 'not' && /^[ \t]+only(?![\p{L}\p{M}\p{N}_])/iu.test(clause.slice(end))) {
      continue;
    }
    negations.push({ tokenLower, end });
  }
  return negations;
}

function isTrademarkNegatedInClause(
  clause: string,
  indexInClause: number,
  length: number,
  clauseNegations: readonly ClauseNegation[],
): boolean {
  const immediatePrefix = clause.slice(Math.max(0, indexInClause - 6), indexInClause);
  if (/(?:^|[\s(,.;:])non-$/i.test(immediatePrefix)) return true;

  const immediateSuffix = clause.slice(indexInClause + length, indexInClause + length + 10);
  if (/^(?:-free|less)(?![\p{L}\p{M}\p{N}_])/iu.test(immediateSuffix)) return true;

  let lastNegEnd = -1;
  for (const neg of clauseNegations) {
    if (neg.end <= indexInClause) {
      lastNegEnd = neg.end;
    } else {
      break;
    }
  }
  if (lastNegEnd < 0) return false;

  const afterNeg = clause.slice(lastNegEnd, indexInClause);
  if (TRADEMARK_CONTRAST_PIVOT_RE.test(afterNeg)) return false;
  if (TRADEMARK_NEW_POSITIVE_CLAUSE_RE.test(afterNeg)) return false;

  const lastComma = afterNeg.lastIndexOf(',');
  if (lastComma >= 0) {
    const afterComma = afterNeg.slice(lastComma + 1);
    return TRADEMARK_COORDINATED_TAIL_RE.test(afterComma);
  }

  // Without a comma, a direct negation modifier stays concise (<= 8 words before the brand).
  const wordCount = afterNeg.trim().split(/[ \t]+/).filter(Boolean).length;
  return wordCount <= 8;
}

function findUnnegatedTrademarkLeaks(text: string): string[] {
  const leaks: string[] = [];
  const seen = new Set<string>();
  const clauses = text.split(/[.;!?\n]+/);

  for (const clause of clauses) {
    if (!clause.trim()) continue;
    let cachedNegations: ClauseNegation[] | null = null;
    const getNegations = () => {
      if (cachedNegations === null) {
        cachedNegations = collectClauseNegations(clause);
      }
      return cachedNegations;
    };

    const record = (matchText: string, indexInClause: number) => {
      const key = matchText.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (seen.has(key)) return;
      if (isTrademarkNegatedInClause(clause, indexInClause, matchText.length, getNegations())) return;
      seen.add(key);
      leaks.push(matchText);
    };

    const re = new RegExp(UNCONDITIONAL_TRADEMARK_RE.source, UNCONDITIONAL_TRADEMARK_RE.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(clause)) !== null) {
      record(m[0], m.index);
    }

    const ctxBeforeRe = new RegExp(CONTEXTUAL_GRAB_BEFORE_RE.source, CONTEXTUAL_GRAB_BEFORE_RE.flags);
    while ((m = ctxBeforeRe.exec(clause)) !== null) {
      const brand = m[1];
      const brandIndex = m.index + m[0].lastIndexOf(brand);
      record(brand, brandIndex);
    }

    const ctxAfterRe = new RegExp(CONTEXTUAL_GRAB_AFTER_RE.source, CONTEXTUAL_GRAB_AFTER_RE.flags);
    while ((m = ctxAfterRe.exec(clause)) !== null) {
      record(m[1], m.index);
    }

    const grabRe = new RegExp(STANDALONE_GRAB_BRAND_RE.source, STANDALONE_GRAB_BRAND_RE.flags);
    while ((m = grabRe.exec(clause)) !== null) {
      const before = clause.slice(0, m.index).trim();
      const after = clause.slice(m.index + m[0].length);
      // Skip sentence/clause-initial imperative English verb ("Grab scissors", "Grab firmly", "Grab the bowl").
      // Brand uses at clause start ("Grab driver...", "Grab logo...") are already caught by CONTEXTUAL_GRAB_AFTER_RE.
      if (!before) continue;
      if (GRAB_ENGLISH_VERB_OBJECT_RE.test(after)) continue;
      record(m[0], m.index);
    }
  }

  return leaks;
}

function findScrubDuplicatePhrases(text: string): string[] {
  // Replace quoted dialogue with a non-whitespace separator so phrases on opposite sides
  // of a quote ("xe máy \"Tôi không đồng ý\" xe máy") never merge into a fake duplicate.
  const masked = text.replace(QUOTED_DIALOGUE_MASK_RE, ' | ');
  const re = new RegExp(SCRUB_DUPLICATE_PHRASE_RE.source, SCRUB_DUPLICATE_PHRASE_RE.flags);
  const found: string[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    const unitWords = m[1].toLowerCase().split(/[ \t]+/).filter(Boolean);
    // Ignore 4x repetition of a single word ("đỏ đỏ đỏ đỏ", "từ từ từ từ") — not a compound noun scrub artifact.
    if (new Set(unitWords).size <= 1) continue;
    const raw = m[0].trim();
    const key = raw.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      found.push(raw);
    }
  }
  return found;
}

// The first semantic line of an image/video prompt should declare a text policy.
const TEXT_POLICY_RE = /^(?:NO TEXT IN THE IMAGE\b|INTENTIONAL TEXT(?: IN THE IMAGE)?\s*:)/i;

// Canonical reference handle: @ + PascalCase alphanumeric, no spaces/punctuation.
const CANONICAL_HANDLE_RE = /^@[A-Za-z][A-Za-z0-9]*$/;
// Any @token with punctuation that is NOT a clean PascalCase handle, e.g.
// "@Sidewalk-Cafe", "@cafe_ladies", "@Cafe-Ladies". Matches the source
// validator's @token shape (no spaces). The classic "@Cafe Ladies" (split by a
// space) is detected separately below.
const ANY_AT_TOKEN_RE = /@[A-Za-z0-9_-]+/g;
// "@Word SpacedWord" — a handle accidentally split by a space, where the second
// word is capitalized (so it reads as part of the intended handle, not prose).
const SPACED_HANDLE_RE = /@[A-Za-z][A-Za-z0-9]*\s+[A-Z][A-Za-z0-9]*\b/;

const STATIC_CAMERA_AUDIT_RE =
  /\b(?:static\s+(?:locked[- ]off\s+)?(?:camera|shot|framing|frame|view|angle|overhead|top[- ]down|close[- ]up|wide|medium|macro)|locked[- ]off(?:\s+(?:camera|shot|framing|frame|view|angle))?|fixed\s+(?:camera|framing|angle|shot)|stationary\s+camera)\b/gi;

const AUDIT_CAMERA_MOVES: readonly RegExp[] = [
  /\b(?:(?:slow|fast|gentle|gradual|smooth|subtle)\s+)?(?:push(?:es|ing)?[- ]in|dolly[- ]?(?:in|forward))\b/gi,
  /\b(?:(?:wide|slow|fast|gentle|gradual|smooth|drone)\s+)?(?:pull(?:s|ing)?[- ]?(?:back|out)|dolly[- ]?(?:out|back))\b/gi,
  /\b(?<!whip[- ])(?:camera\s+pans?(?:\s+(?:left|right|across))?|(?:slow|fast|smooth|gentle|horizontal)\s+pan(?:s|ning)?(?:\s+(?:left|right|across))?|pan(?:s|ning)?\s+(?:left|right|across|horizontally|to\s+reveal|to\s+follow))\b/gi,
  /\b(?:camera\s+tilts?(?:\s+(?:up|down))?|(?:slow|fast|gentle|smooth)\s+tilt(?:s|ing)?\s+(?:up|down)|tilt(?:s|ing)?\s+(?:up|down|upward|downward))\b/gi,
  /\b(?:(?:360[- ]?degree\s+)?orbit(?:s|ing)?(?:\s+(?:around|shot|camera|\d+[- ]?degree))?|360[- ]?degree\s+(?:camera|rotation|spin)|arc\s+shot)\b/gi,
  /\b(?:(?:slow|smooth|high)\s+)?(?:crane[- ]?(?:up|down|shot)|jib[- ]?(?:up|down|shot)|boom[- ]?(?:up|down))\b/gi,
  /\b(?:(?:crash|snap|dolly)\s+zoom|zoom(?:s|ing)?[- ](?:in|out))\b/gi,
  /\b(?:(?:lateral|side|handheld|smooth|stabilized|dolly|forward|backward)\s+tracking(?:\s+shot)?|tracking\s+shot|camera\s+tracks?(?:\s+(?:along|beside|with|left|right|forward|backward))?|truck(?:s|ing)?\s+(?:left|right))\b/gi,
  /\b(?:drone\s+(?:fly[- ]?through|sweep|dive)|fpv\s+fly[- ]?through)\b/gi,
];

const AUDIT_FUTURE_CUT_PATTERNS: readonly RegExp[] = [
  /\bthen\s+(?:(?:hard|jump|match|smash|cross)\s*[- ]?)?cuts?\s+to\b[^.;!?\n]*/gi,
  /\b(?:hard|jump|smash)\s*[- ]?cuts?\s+to\b[^.;!?\n]*/gi,
  /\bcuts?\s+to\s+(?:a\s+|the\s+)?(?:next\s+(?:scene|shot)|new\s+(?:scene|shot)|different\s+(?:scene|room|angle)|wok|pan|stove|oven|plate|plating|serving|dining\s+table|later|exterior|interior|close[- ]up|wide\s+shot)\b[^.;!?\n]*/gi,
  /\bafter\s+\d+\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)\b[^.;!?\n]*/gi,
  /\b\d+\s*(?:minutes?|mins?|hours?|hrs?|days?)\s+later\b[^.;!?\n]*/gi,
  /\b(?:in\s+the\s+next\s+(?:scene|shot)|next\s+scene\s*:|meanwhile\s+in\s+another|fast[- ]forward(?:s|ing)?\s+to)\b[^.;!?\n]*/gi,
  /\b(?:rồi\s+cắt\s+(?:cảnh\s+)?sang|cắt\s+cảnh\s+sang|chuyển\s+sang\s+cảnh\s+tiếp|sau\s+\d+\s*(?:phút|giờ|tiếng|ngày))\b[^.;!?\n]*/gi,
];

function isClauseNegatedAt(text: string, index: number): boolean {
  const boundary = Math.max(
    text.lastIndexOf('.', index - 1),
    text.lastIndexOf(';', index - 1),
    text.lastIndexOf('!', index - 1),
    text.lastIndexOf('?', index - 1),
    text.lastIndexOf('\n', index - 1),
  );
  const clause = text.slice(boundary + 1, index);
  return (
    /\b(?:no|not|never|without|avoid|zero|không(?:\s+có)?|tránh|cấm)\s+[^.;!?\n]*$/i.test(clause) &&
    !/\b(?:with|using|featuring|showing|while|then|but)\s+[^.;,!?\n]*$/i.test(clause)
  );
}

function findFirstUnnegated(text: string, re: RegExp): string | null {
  const clone = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  let m: RegExpExecArray | null;
  while ((m = clone.exec(text)) !== null) {
    if (!isClauseNegatedAt(text, m.index)) return m[0].trim();
  }
  return null;
}

function runPatterns(text: string, patterns: Pattern[], severity: PromptIssueSeverity): PromptIssue[] {
  const out: PromptIssue[] = [];
  for (const p of patterns) {
    const m = text.match(p.re);
    if (m) out.push({ code: p.code, severity, message: p.message, match: m[0] });
  }
  return out;
}

export interface AuditPromptOptions {
  /** Whether this prompt feeds an image/video generator (text policy expected). */
  requireTextPolicy?: boolean;
}

/**
 * Mechanically audit a single prompt string. Returns a (possibly empty) list of
 * advisory issues. Pure and side-effect free.
 */
export function auditPrompt(prompt: string, opts: AuditPromptOptions = {}): PromptIssue[] {
  const text = (typeof prompt === 'string' ? prompt : '').normalize('NFC').trim();
  if (!text) return [];
  const issues: PromptIssue[] = [];

  issues.push(...runPatterns(text, BACKWARD_REFS, 'WARNING'));
  issues.push(...runPatterns(text, TOKEN_LEAKS, 'WARNING'));
  issues.push(...runPatterns(text, SPEC_VIOLATIONS, 'INFO'));

  if (EM_DASH_RE.test(text)) {
    issues.push({ code: 'EM_DASH', severity: 'WARNING', message: 'Có dấu gạch ngang dài (—); Flow hay render sai. Dùng dấu phẩy, hai chấm hoặc gạch nối có cách.', match: '—' });
  }

  const borderTrigger = findUnnegatedBorderTrigger(text);
  if (borderTrigger) {
    issues.push({
      code: 'BORDER_TRIGGER',
      severity: 'WARNING',
      message: `Cụm từ "${borderTrigger}" dễ khiến AI sinh viền trắng hoặc viền đục lỗ phim; hãy đổi sang mô tả tràn viền full-bleed edge-to-edge và cấm rõ viền trắng/khung viền.`,
      match: borderTrigger,
    });
  }

  const staticCameraMatch = findFirstUnnegated(text, STATIC_CAMERA_AUDIT_RE);
  const cameraMoveMatches = AUDIT_CAMERA_MOVES.map((re) => findFirstUnnegated(text, re)).filter(
    (m): m is string => Boolean(m),
  );
  if (staticCameraMatch && cameraMoveMatches.length > 0) {
    issues.push({
      code: 'CAMERA_MOVE_CONFLICT',
      severity: 'WARNING',
      message: `Xung đột máy quay: khung máy tĩnh ("${staticCameraMatch}") đi kèm chuyển động máy ("${cameraMoveMatches[0]}"); chỉ chọn máy tĩnh hoặc 1 chuyển động máy duy nhất.`,
      match: `${staticCameraMatch} / ${cameraMoveMatches[0]}`,
    });
  } else if (cameraMoveMatches.length >= 2) {
    issues.push({
      code: 'CAMERA_MOVE_CONFLICT',
      severity: 'WARNING',
      message: `Chồng chéo nhiều chuyển động máy quay trong một cảnh ("${cameraMoveMatches[0]}" + "${cameraMoveMatches[1]}"); chỉ giữ tối đa 1 chuyển động máy mượt mà hoặc tách cảnh.`,
      match: `${cameraMoveMatches[0]} / ${cameraMoveMatches[1]}`,
    });
  }

  for (const cutRe of AUDIT_FUTURE_CUT_PATTERNS) {
    const futureCut = findFirstUnnegated(text, cutRe);
    if (futureCut) {
      issues.push({
        code: 'FUTURE_CUT_LEAK',
        severity: 'WARNING',
        message: `Rò rỉ lệnh chuyển cảnh hoặc nhảy thời gian trong cùng một cảnh ("${futureCut}"); hãy tách hành động sau điểm cắt sang node cảnh tiếp theo.`,
        match: futureCut,
      });
      break;
    }
  }

  // Malformed @handles: an @token that is not a clean PascalCase handle
  // (contains a hyphen/underscore, starts lowercase or with a digit, ...).
  const seenBadHandles = new Set<string>();
  const atTokens = text.match(ANY_AT_TOKEN_RE) ?? [];
  for (const token of atTokens) {
    if (!CANONICAL_HANDLE_RE.test(token) && !seenBadHandles.has(token)) {
      seenBadHandles.add(token);
      issues.push({
        code: 'BAD_HANDLE',
        severity: 'WARNING',
        message: `Tên tham chiếu "${token}" chưa chuẩn; dùng @PascalCase không dấu cách/gạch (vd @CafeLadies).`,
        match: token,
      });
    }
  }
  // "@Cafe Ladies" — handle split by a space.
  const spaced = text.match(SPACED_HANDLE_RE);
  if (spaced && !seenBadHandles.has(spaced[0])) {
    issues.push({
      code: 'BAD_HANDLE',
      severity: 'WARNING',
      message: `Tên tham chiếu "${spaced[0]}" bị tách bởi dấu cách; gộp lại thành @PascalCase (vd @CafeLadies).`,
      match: spaced[0],
    });
  }

  for (const brand of findUnnegatedTrademarkLeaks(text)) {
    issues.push({
      code: 'TRADEMARK_LEAK',
      severity: 'WARNING',
      message: `Phát hiện tên thương hiệu "${brand}" trong prompt; hãy thay bằng mô tả chung không thương hiệu (Zero-Trademark) để tránh lỗi chính sách hoặc dính logo ngoài ý muốn.`,
      match: brand,
    });
  }

  for (const dup of findScrubDuplicatePhrases(text)) {
    issues.push({
      code: 'SCRUB_DUPLICATE_PHRASE',
      severity: 'WARNING',
      message: `Cụm từ "${dup}" bị lặp liên tiếp (thường do thay thế thương hiệu tự động); hãy rút gọn lại cho tự nhiên.`,
      match: dup,
    });
  }

  if (opts.requireTextPolicy) {
    const firstLine = (text.split('\n').find((l) => l.trim().length > 0) ?? '').trim();
    if (!TEXT_POLICY_RE.test(firstLine)) {
      issues.push({
        code: 'MISSING_TEXT_POLICY',
        severity: 'INFO',
        message: 'Nên mở đầu bằng chính sách chữ: "NO TEXT IN THE IMAGE" hoặc "INTENTIONAL TEXT: ...".',
      });
    }
  }

  return issues;
}

/**
 * Expected beat count for a segment of a given whole-second length: exactly one
 * beat per second (the skill's beat-count contract). Returns null for lengths
 * outside the supported 1..60s range.
 */
export function expectedBeatCount(segmentSeconds: number): number | null {
  if (!Number.isInteger(segmentSeconds) || segmentSeconds < 1 || segmentSeconds > 60) return null;
  return segmentSeconds;
}
