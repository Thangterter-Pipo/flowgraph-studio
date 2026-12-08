import {
  isGenreId,
  resolveGenreProfile,
  type GenreId,
} from '../genre/GenreIntelligence';

export type ConstraintTier =
  | 'HARD_CONSTRAINT'
  | 'SOFT_PREFERENCE'
  | 'INFERRED_DEFAULT'
  | 'CREATIVE_FREEDOM';

export type BriefConstraintCategory =
  | 'wardrobe'
  | 'character'
  | 'material'
  | 'object'
  | 'actor_ownership'
  | 'medium_style'
  | 'aspect_ratio'
  | 'duration'
  | 'audio'
  | 'forbidden'
  | 'setting';

export interface BriefConstraint {
  id: string;
  category: BriefConstraintCategory;
  tier: ConstraintTier;
  subject: string;
  value: string;
  sourceQuote: string;
  locked: boolean;
}

export interface CreativeBriefLock {
  projectId?: string;
  genreId: GenreId;
  rawUserPrompt: string;
  constraints: BriefConstraint[];
  hardConstraints: string[];
  forbiddenElements: string[];
  lockedWardrobeColors: Record<string, string>;
  lockedMaterials: Record<string, string>;
  lockedActors: string[];
  lockedMedium?: string;
  extractedAt: string;
}

export type IntentLockViolationCode =
  | 'USER_INTENT_CANON_DRIFT'
  | 'HARD_CONSTRAINT_MISSING'
  | 'FORBIDDEN_ELEMENT_INTRODUCED';

export interface IntentLockViolation {
  code: IntentLockViolationCode;
  constraintId: string;
  expected: string;
  observed: string;
  location: string;
  message: string;
}

export interface ExtractCreativeBriefLockOptions {
  existingLock?: CreativeBriefLock;
  allowExplicitOverride?: boolean;
  genreHint?: string;
  projectId?: string;
}

export const CREATIVE_BRIEF_LOCK_PREFIX = 'flowgraph.creativeBriefLock.v1.';

function safeProjectId(projectId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId)) {
    throw new Error('INVALID_PROJECT_ID');
  }
  return projectId;
}

function foldText(text: string): string {
  return (text || '')
    .slice(0, 6000)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

interface LexiconItem {
  canonical: string;
  enPatterns: readonly string[];
  vnPatterns: readonly string[];
}

const COLOR_LEXICON: readonly LexiconItem[] = [
  { canonical: 'green', enPatterns: ['emerald green', 'olive green', 'mint green', 'sage green', 'forest green', 'lime green', 'emerald', 'green'], vnPatterns: ['xanh la cay', 'xanh la', 'xanh luc', 'xanh reu', 'xanh ngoc luc bao'] },
  { canonical: 'blue', enPatterns: ['navy blue', 'cobalt blue', 'sky blue', 'royal blue', 'navy', 'cobalt', 'cyan', 'azure', 'indigo', 'blue'], vnPatterns: ['xanh duong', 'xanh lam', 'xanh nuoc bien', 'xanh da troi', 'xanh navy'] },
  { canonical: 'red', enPatterns: ['crimson red', 'scarlet red', 'bright red', 'burgundy', 'crimson', 'scarlet', 'maroon', 'red'], vnPatterns: ['do tuoi', 'do tham', 'do do', 'do'] },
  { canonical: 'orange', enPatterns: ['ginger orange', 'bright orange', 'tangerine', 'ginger', 'amber', 'orange'], vnPatterns: ['mau cam', 'vang cam', 'long cam', 'cam'] },
  { canonical: 'yellow', enPatterns: ['golden yellow', 'bright yellow', 'mustard yellow', 'mustard', 'golden', 'yellow'], vnPatterns: ['vang tuoi', 'vang chanh', 'vang'] },
  { canonical: 'white', enPatterns: ['crisp white', 'pure white', 'ivory white', 'ivory', 'white'], vnPatterns: ['trang tinh', 'trang nga', 'trang'] },
  { canonical: 'black', enPatterns: ['jet-black', 'jet black', 'matte black', 'black'], vnPatterns: ['den tuyen', 'den nham', 'den'] },
  { canonical: 'pink', enPatterns: ['pastel pink', 'rose pink', 'magenta', 'pink'], vnPatterns: ['hong phan', 'hong'] },
  { canonical: 'purple', enPatterns: ['royal purple', 'lavender', 'violet', 'purple'], vnPatterns: ['tim than', 'tim'] },
  { canonical: 'brown', enPatterns: ['dark brown', 'warm brown', 'khaki', 'beige', 'tan', 'brown'], vnPatterns: ['nau dat', 'nau', 'mau be'] },
  { canonical: 'grey', enPatterns: ['charcoal grey', 'charcoal gray', 'silver', 'grey', 'gray'], vnPatterns: ['xam tro', 'xam', 'bac'] },
];

const GARMENT_LEXICON: readonly LexiconItem[] = [
  { canonical: 'apron', enPatterns: ['linen apron', 'kitchen apron', 'chef apron', 'apron'], vnPatterns: ['tap de'] },
  { canonical: 'coat', enPatterns: ['trench coat', 'raincoat', 'overcoat', 'coat'], vnPatterns: ['ao choang', 'ao mang to'] },
  { canonical: 'jacket', enPatterns: ['leather jacket', 'denim jacket', 'bomber jacket', 'jacket'], vnPatterns: ['ao khoac'] },
  { canonical: 'shirt', enPatterns: ['t-shirt', 'tee shirt', 'dress shirt', 'polo shirt', 'blouse', 'shirt'], vnPatterns: ['ao thun', 'ao so mi', 'ao phong', 'ao'] },
  { canonical: 'hat', enPatterns: ['chef hat', 'toque hat', 'baseball cap', 'beanie', 'toque', 'helmet', 'hat', 'cap'], vnPatterns: ['mu dau bep', 'non', 'mu'] },
  { canonical: 'dress', enPatterns: ['evening gown', 'sundress', 'dress', 'gown'], vnPatterns: ['vay', 'dam'] },
  { canonical: 'scarf', enPatterns: ['wool scarf', 'silk scarf', 'scarf'], vnPatterns: ['khan quang', 'khan'] },
  { canonical: 'gloves', enPatterns: ['gloves', 'mittens'], vnPatterns: ['gang tay', 'bao tay'] },
  { canonical: 'hoodie', enPatterns: ['hoodie', 'sweatshirt', 'sweater'], vnPatterns: ['ao hoodie', 'ao len'] },
  { canonical: 'pants', enPatterns: ['trousers', 'jeans', 'pants'], vnPatterns: ['quan jean', 'quan'] },
  { canonical: 'suit', enPatterns: ['tuxedo', 'uniform', 'armor', 'suit'], vnPatterns: ['dong phuc', 'bo vest', 'ao giap'] },
];

const MATERIAL_LEXICON: readonly LexiconItem[] = [
  { canonical: 'clear glass', enPatterns: ['clear glass', 'transparent glass', 'crystal clear glass'], vnPatterns: ['thuy tinh trong suot', 'thuy tinh trong'] },
  { canonical: 'glass', enPatterns: ['frosted glass', 'borosilicate glass', 'glass'], vnPatterns: ['thuy tinh'] },
  { canonical: 'ceramic', enPatterns: ['glazed ceramic', 'white porcelain', 'porcelain', 'stoneware', 'ceramic'], vnPatterns: ['gom su', 'bang su', 'bang gom', 'gom', 'su'] },
  { canonical: 'wood', enPatterns: ['butcher-block oak', 'light oak', 'walnut wood', 'wooden', 'oak', 'bamboo', 'wood'], vnPatterns: ['go soi', 'bang go', 'go tu nhien', 'bang tre', 'go'] },
  { canonical: 'metal', enPatterns: ['carbon-steel', 'carbon steel', 'stainless steel', 'cast-iron', 'cast iron', 'copper', 'brass', 'metallic', 'metal'], vnPatterns: ['thep carbon', 'gang', 'inox', 'kim loai', 'bang dong', 'thep'] },
  { canonical: 'clay', enPatterns: ['terracotta', 'earthenware', 'clay'], vnPatterns: ['dat nung', 'dat set'] },
  { canonical: 'plastic', enPatterns: ['opaque plastic', 'acrylic', 'plastic'], vnPatterns: ['bang nhua', 'nhua'] },
  { canonical: 'paper', enPatterns: ['origami paper', 'kraft paper', 'textured paper', 'matte paper'], vnPatterns: ['giay origami', 'giay thu cong', 'giay kraft', 'giay my thuat'] },
];

const OBJECT_VESSEL_LEXICON: readonly LexiconItem[] = [
  { canonical: 'bowl', enPatterns: ['mixing bowl', 'salad bowl', 'soup bowl', 'bowl'], vnPatterns: ['to tron', 'au tron', 'cai to', 'chiec to', 'cai bat', 'to', 'bat'] },
  { canonical: 'plate', enPatterns: ['serving plate', 'dinner plate', 'platter', 'plate'], vnPatterns: ['chiec dia', 'cai dia', 'dia'] },
  { canonical: 'cup', enPatterns: ['measuring cup', 'teacup', 'coffee mug', 'cup', 'mug'], vnPatterns: ['chiec coc', 'cai ly', 'chen tra', 'coc', 'ly', 'chen'] },
  { canonical: 'wok', enPatterns: ['wok'], vnPatterns: ['chao sau long'] },
  { canonical: 'pan', enPatterns: ['frying pan', 'skillet', 'pan'], vnPatterns: ['chiec chao', 'cai chao', 'chao'] },
  { canonical: 'pot', enPatterns: ['clay pot', 'stockpot', 'saucepan', 'pot'], vnPatterns: ['noi dat', 'chiec noi', 'cai noi', 'noi', 'to dat'] },
  { canonical: 'cutting board', enPatterns: ['cutting board', 'chopping board'], vnPatterns: ['thot go', 'chiec thot', 'cai thot', 'thot'] },
  { canonical: 'teapot', enPatterns: ['teapot', 'kettle'], vnPatterns: ['am tra', 'am tu sa', 'am nuoc'] },
  { canonical: 'paper', enPatterns: ['paper sheet', 'origami sheet', 'square paper', 'paper'], vnPatterns: ['to giay', 'giay'] },
  { canonical: 'table', enPatterns: ['countertop', 'workbench', 'desk', 'table'], vnPatterns: ['mat bep', 'ban bep', 'ban lam viec', 'chiec ban', 'ban'] },
];

const ACTOR_SPECIES_LEXICON: readonly LexiconItem[] = [
  { canonical: 'cat', enPatterns: ['tabby cat', 'cartoon cat', 'kitten', 'cat'], vnPatterns: ['chu meo', 'con meo', 'meo dau bep', 'meo'] },
  { canonical: 'dog', enPatterns: ['golden retriever', 'beagle', 'puppy', 'dog'], vnPatterns: ['chu cho', 'con cho', 'cun con', 'cho'] },
  { canonical: 'rabbit', enPatterns: ['bunny', 'rabbit'], vnPatterns: ['chu tho', 'con tho', 'tho'] },
  { canonical: 'panda', enPatterns: ['panda'], vnPatterns: ['gau truc'] },
  { canonical: 'bear', enPatterns: ['teddy bear', 'bear'], vnPatterns: ['chu gau', 'con gau'] },
  { canonical: 'fox', enPatterns: ['fox'], vnPatterns: ['chu cao', 'con cao'] },
  { canonical: 'hamster', enPatterns: ['hamster'], vnPatterns: ['chuot hamster'] },
  { canonical: 'duck', enPatterns: ['duckling', 'duck'], vnPatterns: ['chu vit', 'con vit'] },
  { canonical: 'penguin', enPatterns: ['penguin'], vnPatterns: ['chim canh cut'] },
  { canonical: 'robot', enPatterns: ['humanoid robot', 'little robot', 'robot'], vnPatterns: ['nguoi may', 'chu robot', 'robot'] },
  { canonical: 'detective', enPatterns: ['cyber-detective', 'detective'], vnPatterns: ['nu tham tu', 'tham tu'] },
  { canonical: 'samurai', enPatterns: ['samurai'], vnPatterns: ['vo si samurai', 'samurai'] },
  { canonical: 'astronaut', enPatterns: ['astronaut'], vnPatterns: ['phi hanh gia'] },
];

const NON_HUMAN_SPECIES = new Set([
  'cat',
  'dog',
  'rabbit',
  'panda',
  'bear',
  'fox',
  'hamster',
  'duck',
  'penguin',
  'robot',
]);

interface MediumSpec {
  canonical: string;
  patterns: readonly RegExp[];
  incompatibleGroup: string;
}

const MEDIUM_SPECS: readonly MediumSpec[] = [
  {
    canonical: '3D anime',
    patterns: [/\b3d\s+anime\b/, /\banime\s+3d\b/],
    incompatibleGroup: 'stylized_3d_anime',
  },
  {
    canonical: '3D animation',
    patterns: [/\b3d\s+pixar\b/, /\bpixar[- ]style\b/, /\bstylized\s+3d\b/, /\b3d\s+cartoon\b/, /\b3d\s+animation\b/, /\bhoat\s+hinh\s+3d\b/, /\bstyle\s+3d\b/],
    incompatibleGroup: 'stylized_3d',
  },
  {
    canonical: 'stop-motion',
    patterns: [/\bstop[- ]motion\b/, /\bclaymation\b/, /\bhoat\s+hinh\s+dat\s+set\b/],
    incompatibleGroup: 'stop_motion',
  },
  {
    canonical: '2D anime',
    patterns: [/\b2d\s+anime\b/, /\bcel[- ]shaded\s+anime\b/, /\bhoat\s+hinh\s+2d\b/, /\b2d\s+cartoon\b/, /\bwatercolor\s+animation\b/],
    incompatibleGroup: 'stylized_2d',
  },
  {
    canonical: 'pixel art',
    patterns: [/\bpixel[- ]art\b/, /\b16[- ]bit\s+pixel\b/, /\b8[- ]bit\s+pixel\b/],
    incompatibleGroup: 'pixel_art',
  },
  {
    canonical: 'photorealistic live-action',
    patterns: [/\bphotoreal(?:istic)?\b/, /\blive[- ]action\b/, /\bcinematic\s+realism\b/, /\bnguoi\s+that\s+dong\b/, /\bdien\s+anh\s+chan\s+thuc\b/],
    incompatibleGroup: 'photoreal',
  },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildUnionPattern(items: readonly string[]): string {
  return [...items]
    .sort((a, b) => b.length - a.length)
    .map((p) => escapeRegex(p).replace(/\s+/g, '\\s+'))
    .join('|');
}

const EN_COLORS_PAT = buildUnionPattern(COLOR_LEXICON.flatMap((c) => c.enPatterns));
const VN_COLORS_PAT = buildUnionPattern(COLOR_LEXICON.flatMap((c) => c.vnPatterns));
const EN_GARMENTS_PAT = buildUnionPattern(GARMENT_LEXICON.flatMap((g) => g.enPatterns));
const VN_GARMENTS_PAT = buildUnionPattern(GARMENT_LEXICON.flatMap((g) => g.vnPatterns));
const EN_MATERIALS_PAT = buildUnionPattern(MATERIAL_LEXICON.flatMap((m) => m.enPatterns));
const VN_MATERIALS_PAT = buildUnionPattern(MATERIAL_LEXICON.flatMap((m) => m.vnPatterns));
const EN_VESSELS_PAT = buildUnionPattern(OBJECT_VESSEL_LEXICON.flatMap((o) => o.enPatterns));
const VN_VESSELS_PAT = buildUnionPattern(OBJECT_VESSEL_LEXICON.flatMap((o) => o.vnPatterns));
const EN_SPECIES_PAT = buildUnionPattern(ACTOR_SPECIES_LEXICON.flatMap((a) => a.enPatterns));
const VN_SPECIES_PAT = buildUnionPattern(ACTOR_SPECIES_LEXICON.flatMap((a) => a.vnPatterns));

function lookupCanonical(lexicon: readonly LexiconItem[], matchedFolded: string): string | undefined {
  const clean = matchedFolded.trim().replace(/\s+/g, ' ');
  for (const item of lexicon) {
    for (const p of [...item.enPatterns, ...item.vnPatterns]) {
      if (clean === p) return item.canonical;
    }
  }
  for (const item of lexicon) {
    for (const p of [...item.enPatterns, ...item.vnPatterns]) {
      if (clean.includes(p)) return item.canonical;
    }
  }
  return undefined;
}

function detectMedium(folded: string): MediumSpec | undefined {
  for (const spec of MEDIUM_SPECS) {
    if (spec.patterns.some((re) => re.test(folded))) {
      return spec;
    }
  }
  return undefined;
}

function makeConstraintId(category: BriefConstraintCategory, subject: string): string {
  const slug = foldText(subject)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `${category}:${slug || 'default'}`;
}

const META_WORKFLOW_FORBIDDEN_RE =
  /\b(?:render(?:ing)?|trigger_render|canvas|nodes?|workflows?|json|builds?|graphs?|chay\s+workflow|sua\s+canvas|them\s+node|xoa\s+node)\b/;

function normalizeForbiddenElement(rawClause: string): { subject: string; value: string } | null {
  const folded = foldText(rawClause)
    .replace(/^(?:co|xuat\s+hien|dung|su\s+dung|them|any|a|an|the)\s+/g, '')
    .replace(/\b(?:visible|in\s+frame|in\s+the\s+scene|trong\s+khung\s+hinh|trong\s+canh|nao(?:\s+khac)?)\b/g, '')
    .trim();
  if (!folded || folded.length < 2 || META_WORKFLOW_FORBIDDEN_RE.test(folded)) {
    return null;
  }
  if (/\b(?:human\s+hands?|person'?s?\s+hands?|ban\s+tay\s+nguoi|tay\s+nguoi)\b/.test(folded)) {
    return { subject: 'human hands', value: 'no human hands' };
  }
  if (/\b(?:humans?|people|persons?|con\s+nguoi|nguoi\s+that|nguoi)\b/.test(folded)) {
    return { subject: 'humans', value: 'no humans' };
  }
  if (/\b(?:background\s+music|bgm|soundtrack|music|nhac\s+nen|am\s+nhac)\b/.test(folded)) {
    return { subject: 'background music', value: 'no background music' };
  }
  if (/\b(?:voice[- ]?over|narration|narrator|long\s+tieng|giong\s+doc|loi\s+binh)\b/.test(folded)) {
    return { subject: 'voiceover', value: 'no voiceover' };
  }
  if (/\b(?:dialogue|speech|speaking|talking|loi\s+thoai|thoai)\b/.test(folded)) {
    return { subject: 'dialogue', value: 'no spoken dialogue' };
  }
  if (/\b(?:subtitles?|captions?|text(?:\s+overlay)?|watermarks?|phu\s+de|chu(?:\s+tren\s+man\s+hinh)?)\b/.test(folded)) {
    return { subject: 'text overlay', value: 'no text or subtitles' };
  }
  if (/\b(?:tripods?|camera\s+(?:rig|stand|gear)|chan\s+may)\b/.test(folded)) {
    return { subject: 'camera rig', value: 'no tripod or camera rig' };
  }
  const compact = folded.split(/\s+/).slice(0, 5).join(' ');
  return { subject: compact, value: `no ${compact}` };
}

interface OverrideDirective {
  category: BriefConstraintCategory;
  subject: string;
  newCanonicalKey?: string;
  newValue: string;
  quote: string;
  removeForbiddenSubject?: string;
}

function detectExplicitOverrides(rawPrompt: string): OverrideDirective[] {
  const folded = foldText(rawPrompt);
  const directives: OverrideDirective[] = [];

  const clauses = folded.split(/[,;.\n!?]+/);
  const rawClauses = (rawPrompt || '').slice(0, 6000).split(/[,;.\n!?]+/);

  const enOverrideWardrobeRe = new RegExp(
    `\\b(?:change|switch|update|modify|replace|turn|set|make)\\s+(?:the\\s+)?(?:color\\s+of\\s+(?:the\\s+)?)?(${EN_GARMENTS_PAT})(?:\\s+color)?(?:\\s+from\\s+(?:${EN_COLORS_PAT}))?\\s+(?:to|into|with|as)\\s+(?:a\\s+|an\\s+)?(${EN_COLORS_PAT})\\b`,
  );
  const enMakeWardrobeRe = new RegExp(
    `\\b(?:make|paint|dye)\\s+(?:the\\s+)?(${EN_GARMENTS_PAT})\\s+(${EN_COLORS_PAT})\\b`,
  );
  const vnOverrideWardrobeRe = new RegExp(
    `\\b(?:doi|thay|chuyen|sua|cap\\s+nhat)\\s+(?:mau\\s+)?(${VN_GARMENTS_PAT}|${EN_GARMENTS_PAT})(?:\\s+(?:mau\\s+)?(?:${VN_COLORS_PAT}))?(?:\\s+tu\\s+(?:mau\\s+)?(?:${VN_COLORS_PAT}))?\\s+(?:sang|thanh|qua|bang|ve)\\s+(?:mau\\s+)?(${VN_COLORS_PAT}|${EN_COLORS_PAT})\\b`,
  );

  const enOverrideMaterialRe = new RegExp(
    `\\b(?:change|switch|update|replace|turn|make)\\s+(?:the\\s+)?(?:(?:${EN_MATERIALS_PAT})\\s+)?(${EN_VESSELS_PAT})\\s+(?:to|into|with)\\s+(?:a\\s+|an\\s+)?(${EN_MATERIALS_PAT})(?:\\s+(?:${EN_VESSELS_PAT}))?\\b`,
  );
  const vnOverrideMaterialRe = new RegExp(
    `\\b(?:doi|thay|chuyen|sua)\\s+(?:(${VN_VESSELS_PAT})(?:\\s+(?:${VN_MATERIALS_PAT}))?)\\s+(?:sang|thanh|qua|bang)\\s+(?:(?:${VN_VESSELS_PAT})\\s+)?(?:chat\\s+lieu\\s+|bang\\s+)?(${VN_MATERIALS_PAT})\\b`,
  );

  const styleOverrideRe =
    /\b(?:change|switch|update|doi|thay|chuyen|sua)\s+(?:the\s+)?(?:visual\s+)?(?:style|medium|phong\s+cach)\s+(?:to|into|sang|thanh|qua)\s+([^,.;!\n]+)/;

  const aspectOverrideRe =
    /\b(?:change|switch|update|doi|thay|chuyen|sua)\s+(?:the\s+)?(?:aspect\s*ratio|ty\s+le(?:\s+khung\s+hinh)?)\s+(?:to|into|sang|thanh|qua)\s+(16:9|9:16|1:1)\b/;

  const allowForbiddenRe =
    /\b(?:allow|include|permit|cho\s+phep(?:\s+co)?|bo\s+rang\s+buoc\s+khong\s+co)\s+(human\s+hands?|humans?|people|background\s+music|bgm|voiceover|nguoi|ban\s+tay\s+nguoi|nhac\s+nen|long\s+tieng)\b/;

  for (let i = 0; i < clauses.length; i++) {
    const c = clauses[i].trim();
    const quote = (rawClauses[i] || c).trim();
    if (!c) continue;

    const mEnW = c.match(enOverrideWardrobeRe) ?? c.match(enMakeWardrobeRe);
    if (mEnW) {
      const garment = lookupCanonical(GARMENT_LEXICON, mEnW[1]);
      const color = lookupCanonical(COLOR_LEXICON, mEnW[2]);
      if (garment && color) {
        directives.push({
          category: 'wardrobe',
          subject: garment,
          newCanonicalKey: color,
          newValue: `${color} ${garment}`,
          quote,
        });
        continue;
      }
    }

    const mVnW = c.match(vnOverrideWardrobeRe);
    if (mVnW) {
      const garment = lookupCanonical(GARMENT_LEXICON, mVnW[1]);
      const color = lookupCanonical(COLOR_LEXICON, mVnW[2]);
      if (garment && color) {
        directives.push({
          category: 'wardrobe',
          subject: garment,
          newCanonicalKey: color,
          newValue: `${color} ${garment}`,
          quote,
        });
        continue;
      }
    }

    const mEnM = c.match(enOverrideMaterialRe);
    if (mEnM) {
      const vessel = lookupCanonical(OBJECT_VESSEL_LEXICON, mEnM[1]);
      const mat = lookupCanonical(MATERIAL_LEXICON, mEnM[2]);
      if (vessel && mat) {
        directives.push({
          category: 'material',
          subject: vessel,
          newCanonicalKey: mat,
          newValue: `${mat} ${vessel}`,
          quote,
        });
        continue;
      }
    }

    const mVnM = c.match(vnOverrideMaterialRe);
    if (mVnM) {
      const vessel = lookupCanonical(OBJECT_VESSEL_LEXICON, mVnM[1]);
      const mat = lookupCanonical(MATERIAL_LEXICON, mVnM[2]);
      if (vessel && mat) {
        directives.push({
          category: 'material',
          subject: vessel,
          newCanonicalKey: mat,
          newValue: `${mat} ${vessel}`,
          quote,
        });
        continue;
      }
    }

    const mStyle = c.match(styleOverrideRe);
    if (mStyle) {
      const med = detectMedium(mStyle[1]);
      const styleVal = med ? med.canonical : mStyle[1].trim();
      if (styleVal) {
        directives.push({
          category: 'medium_style',
          subject: 'medium',
          newCanonicalKey: styleVal,
          newValue: styleVal,
          quote,
        });
        continue;
      }
    }

    const mAspect = c.match(aspectOverrideRe);
    if (mAspect) {
      directives.push({
        category: 'aspect_ratio',
        subject: 'aspect_ratio',
        newCanonicalKey: mAspect[1],
        newValue: mAspect[1],
        quote,
      });
      continue;
    }

    const mAllow = c.match(allowForbiddenRe);
    if (mAllow) {
      const norm = normalizeForbiddenElement(mAllow[1]);
      if (norm) {
        directives.push({
          category: 'forbidden',
          subject: norm.subject,
          newValue: '',
          quote,
          removeForbiddenSubject: norm.subject,
        });
      }
    }
  }

  return directives;
}

export function extractCreativeBriefLock(
  userPrompt: string,
  options: ExtractCreativeBriefLockOptions = {},
): CreativeBriefLock {
  const rawPrompt = (userPrompt || '').trim();
  const foldedAll = foldText(rawPrompt);
  const existing = options.existingLock;
  const allowOverride = options.allowExplicitOverride !== false;

  const resolvedProfile = resolveGenreProfile({
    genre: options.genreHint ?? existing?.genreId,
    prompt: rawPrompt,
  });

  // Start from cloned existing state if provided
  const constraintMap = new Map<string, BriefConstraint>();
  const lockedWardrobeColors: Record<string, string> = existing
    ? { ...existing.lockedWardrobeColors }
    : {};
  const lockedMaterials: Record<string, string> = existing
    ? { ...existing.lockedMaterials }
    : {};
  const lockedActorsSet = new Set<string>(existing?.lockedActors ?? []);
  const forbiddenSet = new Set<string>(existing?.forbiddenElements ?? []);
  let lockedMedium: string | undefined = existing?.lockedMedium;

  if (existing) {
    for (const c of existing.constraints) {
      if (c.tier === 'HARD_CONSTRAINT' || c.tier === 'SOFT_PREFERENCE') {
        constraintMap.set(c.id, { ...c });
      }
    }
  }

  const upsertConstraint = (c: BriefConstraint, isOverride = false) => {
    const prev = constraintMap.get(c.id);
    if (prev && prev.locked && !isOverride) {
      return;
    }
    constraintMap.set(c.id, c);
  };

  // 1. Apply explicit overrides FIRST if existing lock is present & overrides are permitted
  const explicitOverrides = detectExplicitOverrides(rawPrompt);
  const overriddenSubjects = new Set<string>();

  if (allowOverride && explicitOverrides.length > 0) {
    for (const ov of explicitOverrides) {
      overriddenSubjects.add(`${ov.category}:${ov.subject}`);
      if (ov.removeForbiddenSubject) {
        forbiddenSet.delete(ov.removeForbiddenSubject);
        constraintMap.delete(makeConstraintId('forbidden', ov.removeForbiddenSubject));
        continue;
      }
      if (ov.category === 'wardrobe' && ov.newCanonicalKey) {
        lockedWardrobeColors[ov.subject] = ov.newCanonicalKey;
      } else if (ov.category === 'material' && ov.newCanonicalKey) {
        lockedMaterials[ov.subject] = ov.newCanonicalKey;
      } else if (ov.category === 'medium_style') {
        lockedMedium = ov.newValue;
      }
      const id = makeConstraintId(ov.category, ov.subject);
      upsertConstraint(
        {
          id,
          category: ov.category,
          tier: 'HARD_CONSTRAINT',
          subject: ov.subject,
          value: ov.newValue,
          sourceQuote: ov.quote,
          locked: true,
        },
        true,
      );
    }
  } else if (!allowOverride && explicitOverrides.length > 0) {
    // Block unauthorized override clauses from falling through as new constraints
    for (const ov of explicitOverrides) {
      overriddenSubjects.add(`${ov.category}:${ov.subject}`);
    }
  }

  // Split into clauses (including parentheticals & non-numeric colons so "(never black gloves)" or "Wardrobe: no black gloves"
  // are isolated cleanly without breaking "16:9" / "9:16" / "1:1" aspect ratios)
  const CLAUSE_SPLIT_RE = /[,;.\n!?()[\]]+|(?<!\d):(?!\d)/;
  const rawClauses = rawPrompt.slice(0, 6000).split(CLAUSE_SPLIT_RE);
  const foldedClauses = foldedAll.split(CLAUSE_SPLIT_RE);

  const enWardrobeRe = new RegExp(
    `\\b(${EN_COLORS_PAT})(?:\\s+[a-z-]{2,16}){0,2}\\s+(${EN_GARMENTS_PAT})\\b`,
    'g',
  );
  const enWardrobeKeyValRe = new RegExp(
    `\\b(${EN_GARMENTS_PAT})\\s*=\\s*(${EN_COLORS_PAT})(?:\\s+(?:${EN_GARMENTS_PAT}))?\\b`,
    'g',
  );
  const vnWardrobeRe = new RegExp(
    `\\b(${VN_GARMENTS_PAT})(?:\\s+(?:mau|vai|len|da))?\\s+(${VN_COLORS_PAT})\\b`,
    'g',
  );

  const enMaterialRe = new RegExp(
    `\\b(${EN_MATERIALS_PAT})(?:\\s+[a-z-]{2,16})?\\s+(${EN_VESSELS_PAT})\\b`,
    'g',
  );
  const vnMaterialRe = new RegExp(
    `\\b(${VN_VESSELS_PAT})(?:\\s+(?:bang|chat\\s+lieu))?\\s+(${VN_MATERIALS_PAT})\\b`,
    'g',
  );

  const enColoredActorRe = new RegExp(
    `\\b(${EN_COLORS_PAT})(?:\\s+(?:tabby|cartoon|chibi|little|small|fat|fluffy|cute)){0,2}\\s+(${EN_SPECIES_PAT})\\b`,
    'g',
  );
  const vnColoredActorRe = new RegExp(
    `\\b(${VN_SPECIES_PAT})(?:\\s+(?:mau|long|beo|nho))?\\s+(${VN_COLORS_PAT})\\b`,
    'g',
  );
  const plainActorRe = new RegExp(
    `\\b(?:character\\s*=\\s*)?(${EN_SPECIES_PAT}|${VN_SPECIES_PAT})\\b`,
    'g',
  );

  const EN_AND_VERB_BOUNDARY_PAT =
    `\\band\\s+(?:` +
    `no\\b|not\\b|never\\b|without\\b|zero\\b|` +
    `(?:places?|placed|placing|folds?|folded|folding|press(?:es|ed|ing)?|tucks?|tucked|tucking|creases?|creased|creasing|aligns?|aligned|aligning|rests?|rested|resting|sits?|sitting|lies?|lying|stands?|standing|stays?|stayed|staying|remains?|remained|remaining|keeps?|kept|keeping|maintains?|maintained|maintaining|holds?|holding|lifts?|lifted|lifting|lowers?|lowered|lowering|drops?|dropped|dropping|sets?|setting|puts?|putting|slides?|sliding|glides?|glided|gliding|push(?:es|ed|ing)?|pulls?|pulled|pulling|turns?|turned|turning|rotates?|rotated|rotating|flips?|flipped|flipping|opens?|opened|opening|closes?|closed|closing|seals?|sealed|sealing|locks?|locked|locking|snaps?|snapped|snapping|pours?|poured|pouring|stirs?|stirred|stirring|mix(?:es|ed|ing)?|cuts?|cutting|slices?|sliced|slicing|chops?|chopped|chopping|wears?|wearing|uses?|used|using|moves?|moved|moving|walks?|walked|walking|steps?|stepped|stepping|looks?|looked|looking|smiles?|smiled|smiling|nods?|nodded|nodding|speaks?|speaking|talks?|talked|talking|sips?|sipped|sipping|drinks?|drinking|eats?|eating|serves?|served|serving|hands?|handed|handing|picks?|picked|picking|grabs?|grabbed|grabbing|grasps?|grasped|grasping|releases?|released|releasing|smooths?|smoothed|smoothing|flattens?|flattened|flattening|centers?|centered|centering|nestles?|nestled|nestling|fits?|fitted|fitting|fills?|filled|filling|coats?|coated|coating|reveals?|revealed|revealing|shows?|shown|showing|begins?|beginning|ends?|ended|ending|finish(?:es|ed|ing)?|starts?|started|starting|continues?|continued|continuing|is|are|was|were|has|have)\\b|` +
    `[a-z0-9'-]+\\s+(?:the|a|an|it|its|this|that|into|inside|onto|on|in|at|to|from|with|by|for|across|along|over|under|down|up|out|off|flat|upright|still|shut|cleanly|smoothly|gently|firmly|neatly|evenly|slowly|carefully|quietly|directly|completely|fully|[a-z]{3,}ly)\\b` +
    `)`;
  const EN_NEG_CLAUSE_STOP_PAT =
    `(?=$|\\b(?:no|without|never|zero|free\\s+of|while|whilst|when|where|as|before|after|until|then|but|so|because|with|wearing|using|holding|keeping|leaving|making|ensuring)\\b|${EN_AND_VERB_BOUNDARY_PAT})`;
  const enNegationRe = new RegExp(
    `\\b(?:no|without|never|zero|free\\s+of|do\\s+not\\s+(?:include|show|use)|don'?t\\s+(?:include|show|use))\\s+([a-z0-9][a-z0-9\\s'-]{0,41}?)(?:\\s*${EN_NEG_CLAUSE_STOP_PAT})`,
    'g',
  );
  const vnNegationRe =
    /\b(?:tuyet\s+doi\s+khong\s+co|khong\s+co|khong\s+xuat\s+hien|khong\s+dung)\s+([a-z0-9][a-z0-9\s]{0,41}?)(?=\s*(?:$|\b(?:tuyet\s+doi\s+khong|khong\s+co|khong\s+xuat\s+hien|khong\s+dung|nhung|khi|trong\s+khi)\b|\bva\s+(?:khong|dat|gap|ep|giu|de|cho|rot|khuay|cat|mo|dong)\b))/g;
  const rawVnForbidRe = /\bcấm(?:\s+có)?\s+([^,.;!\n()]{2,42})/gi;

  for (let i = 0; i < foldedClauses.length; i++) {
    const clause = foldedClauses[i].trim();
    const rawClause = (rawClauses[i] || clause).trim();
    if (!clause) continue;

    // A) Forbidden elements
    for (const m of clause.matchAll(enNegationRe)) {
      const norm = normalizeForbiddenElement(m[1]);
      if (norm && !overriddenSubjects.has(`forbidden:${norm.subject}`)) {
        forbiddenSet.add(norm.subject);
        upsertConstraint({
          id: makeConstraintId('forbidden', norm.subject),
          category: 'forbidden',
          tier: 'HARD_CONSTRAINT',
          subject: norm.subject,
          value: norm.value,
          sourceQuote: rawClause,
          locked: true,
        });
      }
    }
    for (const m of [
      ...clause.matchAll(vnNegationRe),
      ...rawClause.normalize('NFC').matchAll(rawVnForbidRe),
    ]) {
      const norm = normalizeForbiddenElement(m[1]);
      if (norm && !overriddenSubjects.has(`forbidden:${norm.subject}`)) {
        forbiddenSet.add(norm.subject);
        upsertConstraint({
          id: makeConstraintId('forbidden', norm.subject),
          category: 'forbidden',
          tier: 'HARD_CONSTRAINT',
          subject: norm.subject,
          value: norm.value,
          sourceQuote: rawClause,
          locked: true,
        });
      }
    }

    // Strip any negated spans BEFORE scanning positive wardrobe/material/character locks
    // so e.g. "(never black gloves)" or "white gloves with no black gloves" never locks "black gloves".
    const positiveClause = stripNegatedGuards(rawClause).trim();
    if (!positiveClause) {
      continue;
    }

    // B) Wardrobe + color locks (EN & VN)
    for (const m of [
      ...positiveClause.matchAll(enWardrobeRe),
      ...positiveClause.matchAll(enWardrobeKeyValRe),
    ]) {
      const firstIsGarment = lookupCanonical(GARMENT_LEXICON, m[1]);
      const garment = firstIsGarment ?? lookupCanonical(GARMENT_LEXICON, m[2]);
      const color = firstIsGarment
        ? lookupCanonical(COLOR_LEXICON, m[2])
        : lookupCanonical(COLOR_LEXICON, m[1]);
      if (garment && color && !overriddenSubjects.has(`wardrobe:${garment}`)) {
        if (!lockedWardrobeColors[garment]) {
          lockedWardrobeColors[garment] = color;
        }
        upsertConstraint({
          id: makeConstraintId('wardrobe', garment),
          category: 'wardrobe',
          tier: 'HARD_CONSTRAINT',
          subject: garment,
          value: `${lockedWardrobeColors[garment]} ${garment}`,
          sourceQuote: rawClause,
          locked: true,
        });
      }
    }
    for (const m of positiveClause.matchAll(vnWardrobeRe)) {
      const garment = lookupCanonical(GARMENT_LEXICON, m[1]);
      const color = lookupCanonical(COLOR_LEXICON, m[2]);
      if (garment && color && !overriddenSubjects.has(`wardrobe:${garment}`)) {
        if (!lockedWardrobeColors[garment]) {
          lockedWardrobeColors[garment] = color;
        }
        upsertConstraint({
          id: makeConstraintId('wardrobe', garment),
          category: 'wardrobe',
          tier: 'HARD_CONSTRAINT',
          subject: garment,
          value: `${lockedWardrobeColors[garment]} ${garment}`,
          sourceQuote: rawClause,
          locked: true,
        });
      }
    }

    // C) Vessel/Object + Material locks (EN & VN)
    for (const m of positiveClause.matchAll(enMaterialRe)) {
      const mat = lookupCanonical(MATERIAL_LEXICON, m[1]);
      const vessel = lookupCanonical(OBJECT_VESSEL_LEXICON, m[2]);
      if (mat && vessel && !overriddenSubjects.has(`material:${vessel}`)) {
        if (!lockedMaterials[vessel]) {
          lockedMaterials[vessel] = mat;
        }
        upsertConstraint({
          id: makeConstraintId('material', vessel),
          category: 'material',
          tier: 'HARD_CONSTRAINT',
          subject: vessel,
          value: `${lockedMaterials[vessel]} ${vessel}`,
          sourceQuote: rawClause,
          locked: true,
        });
      }
    }
    for (const m of positiveClause.matchAll(vnMaterialRe)) {
      const vessel = lookupCanonical(OBJECT_VESSEL_LEXICON, m[1]);
      const mat = lookupCanonical(MATERIAL_LEXICON, m[2]);
      if (vessel && mat && !overriddenSubjects.has(`material:${vessel}`)) {
        if (!lockedMaterials[vessel]) {
          lockedMaterials[vessel] = mat;
        }
        upsertConstraint({
          id: makeConstraintId('material', vessel),
          category: 'material',
          tier: 'HARD_CONSTRAINT',
          subject: vessel,
          value: `${lockedMaterials[vessel]} ${vessel}`,
          sourceQuote: rawClause,
          locked: true,
        });
      }
    }

    // D) Character + color/species locks (EN & VN)
    const matchedSpeciesInClause = new Set<string>();
    for (const m of positiveClause.matchAll(enColoredActorRe)) {
      const color = lookupCanonical(COLOR_LEXICON, m[1]);
      const species = lookupCanonical(ACTOR_SPECIES_LEXICON, m[2]);
      if (color && species && !overriddenSubjects.has(`character:${species}`)) {
        matchedSpeciesInClause.add(species);
        const actorDesc = `${color} ${species}`;
        lockedActorsSet.add(actorDesc);
        upsertConstraint({
          id: makeConstraintId('character', species),
          category: 'character',
          tier: 'HARD_CONSTRAINT',
          subject: species,
          value: actorDesc,
          sourceQuote: rawClause,
          locked: true,
        });
      }
    }
    for (const m of positiveClause.matchAll(vnColoredActorRe)) {
      const species = lookupCanonical(ACTOR_SPECIES_LEXICON, m[1]);
      const color = lookupCanonical(COLOR_LEXICON, m[2]);
      if (color && species && !overriddenSubjects.has(`character:${species}`)) {
        matchedSpeciesInClause.add(species);
        const actorDesc = `${color} ${species}`;
        lockedActorsSet.add(actorDesc);
        upsertConstraint({
          id: makeConstraintId('character', species),
          category: 'character',
          tier: 'HARD_CONSTRAINT',
          subject: species,
          value: actorDesc,
          sourceQuote: rawClause,
          locked: true,
        });
      }
    }
    for (const m of positiveClause.matchAll(plainActorRe)) {
      const species = lookupCanonical(ACTOR_SPECIES_LEXICON, m[1]);
      if (
        species &&
        !matchedSpeciesInClause.has(species) &&
        !constraintMap.has(makeConstraintId('character', species))
      ) {
        lockedActorsSet.add(species);
        upsertConstraint({
          id: makeConstraintId('character', species),
          category: 'character',
          tier: 'HARD_CONSTRAINT',
          subject: species,
          value: species,
          sourceQuote: rawClause,
          locked: true,
        });
      }
    }
  }

  // E) Medium / Visual Style lock (scan ONLY positive text after stripping negated spans!)
  const positiveFoldedAll = stripNegatedGuards(rawPrompt);
  if (!overriddenSubjects.has('medium_style:medium')) {
    const detectedMedium = detectMedium(positiveFoldedAll);
    if (detectedMedium && !lockedMedium) {
      lockedMedium = detectedMedium.canonical;
      upsertConstraint({
        id: makeConstraintId('medium_style', 'medium'),
        category: 'medium_style',
        tier: 'HARD_CONSTRAINT',
        subject: 'medium',
        value: detectedMedium.canonical,
        sourceQuote: detectedMedium.canonical,
        locked: true,
      });
    }
  }

  // F) Aspect Ratio lock
  if (!overriddenSubjects.has('aspect_ratio:aspect_ratio')) {
    const aspectMatch = rawPrompt.match(/\b(16:9|9:16|1:1)\b/);
    if (aspectMatch && !constraintMap.has(makeConstraintId('aspect_ratio', 'aspect_ratio'))) {
      upsertConstraint({
        id: makeConstraintId('aspect_ratio', 'aspect_ratio'),
        category: 'aspect_ratio',
        tier: 'HARD_CONSTRAINT',
        subject: 'aspect_ratio',
        value: aspectMatch[1],
        sourceQuote: aspectMatch[0],
        locked: true,
      });
    }
  }

  // G) Total Duration lock (when explicitly stated, skipping per-shot "3 cảnh 4 giây" multipliers)
  const durationClean = foldedAll.replace(
    /\b\d{1,2}\s*(?:canh|shots?|scenes?|clips?)\s*(?:x|×|moi\s+canh)?\s*\d{1,3}\s*(?:s|sec|seconds?|giay)\b/g,
    ' ',
  );
  const totalDurMatch =
    durationClean.match(/\b(?:total|tong(?:\s+thoi\s+luong)?|duration)\s*[:=]?\s*(\d{1,3})\s*(?:s|sec|seconds?|giay)\b/) ??
    durationClean.match(/\b(\d{1,3})\s*(?:s|sec|seconds?|giay)\b(?!\s*\/?\s*(?:shot|canh|clip))/);
  if (totalDurMatch && !constraintMap.has(makeConstraintId('duration', 'duration'))) {
    const sec = Number(totalDurMatch[1]);
    if (Number.isInteger(sec) && sec >= 3 && sec <= 180) {
      upsertConstraint({
        id: makeConstraintId('duration', 'duration'),
        category: 'duration',
        tier: 'HARD_CONSTRAINT',
        subject: 'duration',
        value: `${sec}s`,
        sourceQuote: totalDurMatch[0],
        locked: true,
      });
    }
  }

  // H) Setting lock if explicitly described
  const settingMatch =
    foldedAll.match(/\b(?:in\s+(?:a|an|the)\s+|trong\s+|tai\s+)((?:cozy\s+|warm\s+|modern\s+|rustic\s+|rainy\s+|neon\s+)?(?:kitchen|alley|forest|workshop|studio|tea\s+room|cafe|can\s+bep(?:\s+am\s+cung)?|nha\s+bep|con\s+hem|rung|xuong\s+gom|quan\s+ca\s+phe))\b/);
  if (settingMatch && !constraintMap.has(makeConstraintId('setting', 'setting'))) {
    upsertConstraint({
      id: makeConstraintId('setting', 'setting'),
      category: 'setting',
      tier: 'HARD_CONSTRAINT',
      subject: 'setting',
      value: settingMatch[1].trim(),
      sourceQuote: settingMatch[0].trim(),
      locked: true,
    });
  }

  // I) Actor ownership lock when non-human animal/robot actor is paired with forbidden human/human hands
  const nonHumanConstraint = [...constraintMap.values()].find(
    (c) => c.category === 'character' && NON_HUMAN_SPECIES.has(c.subject),
  );
  if (
    nonHumanConstraint &&
    (forbiddenSet.has('humans') || forbiddenSet.has('human hands')) &&
    !constraintMap.has(makeConstraintId('actor_ownership', nonHumanConstraint.subject))
  ) {
    upsertConstraint({
      id: makeConstraintId('actor_ownership', nonHumanConstraint.subject),
      category: 'actor_ownership',
      tier: 'HARD_CONSTRAINT',
      subject: nonHumanConstraint.subject,
      value: `${nonHumanConstraint.value} performs all physical actions directly without human hands`,
      sourceQuote: nonHumanConstraint.sourceQuote,
      locked: true,
    });
  }

  // J) Soft preferences ("prefer ...", "if possible", "nhẹ nhàng", "ưu tiên ...")
  const softMatch = rawPrompt.match(
    /\b(?:prefer(?:ably)?|if\s+possible|maybe|gentle|uu\s+tien|co\s+the\s+them|nhe\s+nhang)\s+([^,.;!\n]{3,60})/i,
  );
  if (softMatch) {
    const softId = makeConstraintId('setting', 'soft_mood');
    if (!constraintMap.has(softId)) {
      constraintMap.set(softId, {
        id: softId,
        category: 'setting',
        tier: 'SOFT_PREFERENCE',
        subject: 'mood_preference',
        value: softMatch[0].trim(),
        sourceQuote: softMatch[0].trim(),
        locked: false,
      });
    }
  }

  // Build sorted deterministic constraints list; add INFERRED_DEFAULT & CREATIVE_FREEDOM tiers when user constraints exist
  const userConstraints = [...constraintMap.values()];
  const allConstraints: BriefConstraint[] = [...userConstraints];

  if (userConstraints.length > 0) {
    const hasHardAudioConstraint = userConstraints.some(
      (c) =>
        c.tier === 'HARD_CONSTRAINT' &&
        (c.category === 'audio' || (c.category === 'forbidden' && c.subject === 'background music')),
    );
    if (!hasHardAudioConstraint) {
      allConstraints.push({
        id: 'audio:genre_default_foley',
        category: 'audio',
        tier: 'INFERRED_DEFAULT',
        subject: 'foley_policy',
        value: resolvedProfile.audioPolicy.primaryFoley,
        sourceQuote: `inferred:${resolvedProfile.id}`,
        locked: false,
      });
    }
    allConstraints.push({
      id: 'setting:camera_framing_freedom',
      category: 'setting',
      tier: 'CREATIVE_FREEDOM',
      subject: 'camera_composition',
      value: `Director freedom within ${resolvedProfile.id} conventions (${resolvedProfile.typicalShotTypes[0] ?? 'motivated cinema framing'})`,
      sourceQuote: `freedom:${resolvedProfile.id}`,
      locked: false,
    });
  }

  const hardConstraints = allConstraints
    .filter((c) => c.tier === 'HARD_CONSTRAINT' && c.locked)
    .map((c) => `${c.category}: ${c.value}`);

  // Rebuild lockedActors cleanly from current character constraints
  const finalActors = allConstraints
    .filter((c) => c.category === 'character' && c.locked)
    .map((c) => c.value);

  return {
    ...(options.projectId ?? existing?.projectId
      ? { projectId: options.projectId ?? existing?.projectId }
      : {}),
    genreId: resolvedProfile.id,
    rawUserPrompt: rawPrompt,
    constraints: allConstraints,
    hardConstraints,
    forbiddenElements: [...forbiddenSet],
    lockedWardrobeColors,
    lockedMaterials,
    lockedActors: finalActors.length > 0 ? finalActors : [...lockedActorsSet],
    ...(lockedMedium ? { lockedMedium } : {}),
    extractedAt: new Date().toISOString(),
  };
}

function stripNegatedGuards(text: string): string {
  // Strip diacritic-sensitive Vietnamese negations ("cấm ...", "tránh ...") BEFORE folding so "cam" (orange) is never stripped!
  const preCleaned = (text || '')
    .slice(0, 6000)
    .normalize('NFC')
    .replace(/\b(?:cấm|tránh)\s+[^,.;!\n()[\]]{1,48}/gi, ' ');
  return foldText(preCleaned)
    .replace(/\banti[- ]?drift\s*:[^.;\n)]*/g, ' ')
    .replace(/\bforbidden(?:drift)?\s*:[^.;\n)]*/g, ' ')
    .replace(/\bnegative\s+constraints?\s*:[^.;\n)]*/g, ' ')
    .replace(/\b(?:non|anti|zero|no)-[a-z0-9-]+(?:\s+(?:anime|animation|cartoon|motion|art|cgi|3d|2d))?\b/g, ' ')
    .replace(/\b[a-z0-9-]+-free\b/g, ' ')
    .replace(
      /\b(?:no|not|never|without|zero|free\s+of|avoid|do\s+not\s+(?:include|show|use)|don'?t\s+(?:include|show|use))\s+[a-z0-9\s'-]{1,48}?(?=[,.;!\n()[\]]|$|\b(?:no|not|without|never|zero|and|or|while|with|but)\b)/g,
      ' ',
    )
    .replace(
      /\b(?:tuyet\s+doi\s+khong(?:\s+co)?|khong\s+co|khong\s+dung|khong\s+xuat\s+hien|khong)\s+[a-z0-9\s]{1,48}?(?=[,.;!\n()[\]]|$|\b(?:khong|va|nhung)\b)/g,
      ' ',
    );
}

function areMaterialsCompatible(expectedCanonical: string, observedCanonical: string): boolean {
  if (expectedCanonical === observedCanonical) return true;
  if (expectedCanonical === 'clear glass' && observedCanonical === 'glass') return true;
  return false;
}

function isHyphenOrAffixNegatedMatch(text: string, matchIndex: number, matchedText: string): boolean {
  const prefix = text.slice(Math.max(0, matchIndex - 24), matchIndex);
  if (/(?:^|[\s,;.(])(?:non|no|not|never|without|zero|anti|free\s+of)[-\s]+$/i.test(prefix)) {
    return true;
  }
  const suffix = text.slice(matchIndex + matchedText.length, matchIndex + matchedText.length + 16);
  if (/^(?:[-\s]+free|less)\b/i.test(suffix)) {
    return true;
  }
  return false;
}

function findForbiddenMatch(positiveText: string, forbiddenSubject: string): string | null {
  const s = foldText(forbiddenSubject);
  const checks: Array<[string, RegExp]> = [];
  if (s === 'human hands') {
    checks.push(
      ['human hands', /\b(?:human\s+hands?|person'?s?\s+hands?|man'?s?\s+hands?|woman'?s?\s+hands?|ban\s+tay\s+nguoi|tay\s+nguoi)\b/g],
    );
  } else if (s === 'humans') {
    checks.push(
      ['humans', /\b(?:humans?|persons?|people|man|woman|boy|girl|human\s+hands?|con\s+nguoi|nguoi\s+dan\s+ong|nguoi\s+phu\s+nu|ban\s+tay\s+nguoi|tay\s+nguoi)\b/g],
    );
  } else if (s === 'background music') {
    checks.push(
      ['background music', /\b(?:background\s+music|bgm|soundtrack|music\s+melody|piano\s+music|lofi\s+music|nhac\s+nen)\b/g],
    );
  } else if (s === 'voiceover') {
    checks.push(
      ['voiceover', /\b(?:voice[- ]?over|narrator|narration|long\s+tieng|giong\s+doc)\b/g],
    );
  } else if (s === 'dialogue') {
    checks.push(
      ['dialogue', /\b(?:speaks?\s+aloud|lip[- ]?sync|spoken\s+dialogue|talking\s+aloud|noi\s+loi\s+thoai)\b/g],
    );
  } else if (s === 'text overlay') {
    checks.push(
      ['text overlay', /\b(?:subtitles?|text\s+overlay|caption\s+overlay|title\s+card|phu\s+de|chu\s+tren\s+man\s+hinh)\b/g],
    );
  } else if (s) {
    checks.push([s, new RegExp(`\\b${escapeRegex(s).replace(/\s+/g, '\\s+')}\\b`, 'g')]);
  }

  for (const [, re] of checks) {
    for (const m of positiveText.matchAll(re)) {
      const hit = m[0];
      const idx = m.index ?? 0;
      if (!isHyphenOrAffixNegatedMatch(positiveText, idx, hit)) {
        return hit;
      }
    }
  }
  return null;
}

function getLexiconItem(lexicon: readonly LexiconItem[], canonical: string): LexiconItem | undefined {
  return lexicon.find((x) => x.canonical === canonical);
}

function mentionsCanonicalSubjectAndModifier(
  foldedText: string,
  subjectItem: LexiconItem | undefined,
  modifierItem: LexiconItem | undefined,
): boolean {
  if (!subjectItem) return false;
  const subjPat = buildUnionPattern([...subjectItem.enPatterns, ...subjectItem.vnPatterns]);
  if (!new RegExp(`\\b(?:${subjPat})\\b`).test(foldedText)) return false;
  if (!modifierItem) return true;
  const modPat = buildUnionPattern([...modifierItem.enPatterns, ...modifierItem.vnPatterns]);
  return new RegExp(`\\b(?:${modPat})\\b`).test(foldedText);
}

interface InspectionSurface {
  location: string;
  text: string;
  kind: 'entity' | 'prompt' | 'bible_character' | 'bible_style' | 'bible_project' | 'bible_other' | 'story_dna';
  aspectRatio?: string;
}

function collectTargetSurfaces(target: {
  storyDna?: unknown;
  filmBible?: unknown;
  entities?: Array<{ id?: string; description?: string; dna?: Record<string, unknown> }>;
  prompts?: Array<{ id?: string; text: string }>;
}): InspectionSurface[] {
  const surfaces: InspectionSurface[] = [];

  if (Array.isArray(target.entities)) {
    target.entities.forEach((ent, idx) => {
      if (!ent || typeof ent !== 'object') return;
      const dnaParts: string[] = [];
      if (ent.dna && typeof ent.dna === 'object') {
        for (const [k, v] of Object.entries(ent.dna)) {
          if (k === 'forbiddenDrift') continue;
          if (typeof v === 'string') dnaParts.push(v);
        }
      }
      const combined = [ent.description || '', ...dnaParts].filter(Boolean).join(' . ');
      surfaces.push({
        location: `entities[${ent.id || idx}]`,
        text: combined,
        kind: 'entity',
      });
    });
  }

  if (Array.isArray(target.prompts)) {
    target.prompts.forEach((p, idx) => {
      if (!p || typeof p.text !== 'string') return;
      surfaces.push({
        location: `prompts[${p.id || idx}]`,
        text: p.text,
        kind: 'prompt',
      });
    });
  }

  if (target.filmBible && typeof target.filmBible === 'object') {
    const fb = target.filmBible as Record<string, unknown>;
    if (fb.project && typeof fb.project === 'object') {
      const proj = fb.project as Record<string, unknown>;
      surfaces.push({
        location: 'filmBible.project',
        text: [proj.title, proj.logline, proj.genre].filter((x) => typeof x === 'string').join(' . '),
        kind: 'bible_project',
        aspectRatio: typeof proj.aspectRatio === 'string' && proj.aspectRatio.trim() ? proj.aspectRatio.trim() : undefined,
      });
    }
    if (fb.style && typeof fb.style === 'object') {
      const st = fb.style as Record<string, unknown>;
      surfaces.push({
        location: 'filmBible.style',
        text: [st.visual, st.lighting, st.audio].filter((x) => typeof x === 'string').join(' . '),
        kind: 'bible_style',
      });
    }
    if (Array.isArray(fb.characters)) {
      fb.characters.forEach((ch, idx) => {
        if (!ch || typeof ch !== 'object') return;
        const entry = ch as Record<string, unknown>;
        const dnaParts: string[] = [];
        if (entry.dna && typeof entry.dna === 'object') {
          for (const [k, v] of Object.entries(entry.dna as Record<string, unknown>)) {
            if (k === 'forbiddenDrift') continue;
            if (typeof v === 'string') dnaParts.push(v);
          }
        }
        surfaces.push({
          location: `filmBible.characters[${typeof entry.id === 'string' ? entry.id : idx}]`,
          text: [entry.name, entry.description, ...dnaParts].filter((x) => typeof x === 'string').join(' . '),
          kind: 'bible_character',
        });
      });
    }
    for (const sec of ['locations', 'shots'] as const) {
      if (Array.isArray(fb[sec])) {
        (fb[sec] as unknown[]).forEach((item, idx) => {
          if (!item || typeof item !== 'object') return;
          const entry = item as Record<string, unknown>;
          surfaces.push({
            location: `filmBible.${sec}[${typeof entry.id === 'string' ? entry.id : idx}]`,
            text: [entry.name, entry.description].filter((x) => typeof x === 'string').join(' . '),
            kind: 'bible_other',
          });
        });
      }
    }
  }

  if (target.storyDna && typeof target.storyDna === 'object') {
    const dna = target.storyDna as Record<string, unknown>;
    const story = (dna.story && typeof dna.story === 'object' ? dna.story : {}) as Record<string, unknown>;
    const pres = (dna.presentation && typeof dna.presentation === 'object' ? dna.presentation : {}) as Record<string, unknown>;
    const struct = (dna.structure && typeof dna.structure === 'object' ? dna.structure : {}) as Record<string, unknown>;
    const parts: string[] = [];
    for (const key of ['theme', 'setting', 'world', 'initial_state', 'outcome', 'final_state']) {
      if (typeof story[key] === 'string') parts.push(story[key] as string);
    }
    if (Array.isArray(story.characters)) {
      for (const c of story.characters) {
        if (c && typeof c === 'object') {
          const rec = c as Record<string, unknown>;
          parts.push([rec.name, rec.role, rec.traits].filter((x) => typeof x === 'string').join(' '));
        }
      }
    }
    for (const arrKey of ['actions', 'objects', 'interactions']) {
      if (Array.isArray(story[arrKey])) {
        parts.push((story[arrKey] as unknown[]).filter((x) => typeof x === 'string').join(' , '));
      }
    }
    if (Array.isArray(struct.beats)) {
      for (const b of struct.beats) {
        if (b && typeof b === 'object' && typeof (b as Record<string, unknown>).summary === 'string') {
          parts.push((b as Record<string, unknown>).summary as string);
        }
      }
    }
    for (const pk of ['visual_style', 'audio_style']) {
      if (typeof pres[pk] === 'string') parts.push(pres[pk] as string);
    }
    surfaces.push({
      location: 'storyDna',
      text: parts.filter(Boolean).join(' . '),
      kind: 'story_dna',
      aspectRatio: typeof pres.aspect_ratio === 'string' ? pres.aspect_ratio : undefined,
    });
  }

  return surfaces;
}

export function validateCanonAgainstIntentLock(
  lock: CreativeBriefLock,
  target: {
    storyDna?: unknown;
    filmBible?: unknown;
    entities?: Array<{ id?: string; description?: string; dna?: Record<string, unknown> }>;
    prompts?: Array<{ id?: string; text: string }>;
  },
): {
  valid: boolean;
  violations: IntentLockViolation[];
} {
  const violations: IntentLockViolation[] = [];
  const surfaces = collectTargetSurfaces(target);
  if (surfaces.length === 0) {
    return { valid: true, violations: [] };
  }

  const driftedConstraintIds = new Set<string>();

  for (const surface of surfaces) {
    const positiveFolded = stripNegatedGuards(surface.text);
    const positiveClauses = positiveFolded.split(/[,;.\n!?]+/);

    // 1. Check Wardrobe Color Drift (e.g. locked 'green apron' vs observed 'blue apron')
    for (const [garment, expectedColor] of Object.entries(lock.lockedWardrobeColors)) {
      const garmentItem = getLexiconItem(GARMENT_LEXICON, garment);
      if (!garmentItem) continue;
      const enG = buildUnionPattern(garmentItem.enPatterns);
      const vnG = buildUnionPattern(garmentItem.vnPatterns);
      const enRe = new RegExp(`\\b(${EN_COLORS_PAT})(?:\\s+[a-z-]{2,16}){0,2}\\s+(${enG})\\b`, 'g');
      const vnRe = new RegExp(`\\b(${vnG})(?:\\s+(?:mau|vai|len|da))?\\s+(${VN_COLORS_PAT})\\b`, 'g');
      const constraintId = makeConstraintId('wardrobe', garment);

      for (const cl of positiveClauses) {
        for (const m of cl.matchAll(enRe)) {
          const observedColor = lookupCanonical(COLOR_LEXICON, m[1]);
          if (observedColor && observedColor !== expectedColor) {
            driftedConstraintIds.add(constraintId);
            violations.push({
              code: 'USER_INTENT_CANON_DRIFT',
              constraintId,
              expected: `${expectedColor} ${garment}`,
              observed: `${observedColor} ${garment}`,
              location: surface.location,
              message: `Wardrobe color drift at ${surface.location}: expected "${expectedColor} ${garment}" from user brief lock, observed "${observedColor} ${garment}".`,
            });
          }
        }
        for (const m of cl.matchAll(vnRe)) {
          const observedColor = lookupCanonical(COLOR_LEXICON, m[2]);
          if (observedColor && observedColor !== expectedColor) {
            driftedConstraintIds.add(constraintId);
            violations.push({
              code: 'USER_INTENT_CANON_DRIFT',
              constraintId,
              expected: `${expectedColor} ${garment}`,
              observed: `${observedColor} ${garment}`,
              location: surface.location,
              message: `Wardrobe color drift at ${surface.location}: expected "${expectedColor} ${garment}" from user brief lock, observed "${observedColor} ${garment}".`,
            });
          }
        }
      }
    }

    // 2. Check Material / Vessel Drift (e.g. locked 'clear glass bowl' vs 'ceramic bowl' / 'wooden bowl')
    for (const [vessel, expectedMat] of Object.entries(lock.lockedMaterials)) {
      const vesselItem = getLexiconItem(OBJECT_VESSEL_LEXICON, vessel);
      if (!vesselItem) continue;
      const enV = buildUnionPattern(vesselItem.enPatterns);
      const vnV = buildUnionPattern(vesselItem.vnPatterns);
      const enRe = new RegExp(`\\b(${EN_MATERIALS_PAT})(?:\\s+[a-z-]{2,16})?\\s+(${enV})\\b`, 'g');
      const vnRe = new RegExp(`\\b(${vnV})(?:\\s+(?:bang|chat\\s+lieu))?\\s+(${VN_MATERIALS_PAT})\\b`, 'g');
      const constraintId = makeConstraintId('material', vessel);

      for (const cl of positiveClauses) {
        for (const m of cl.matchAll(enRe)) {
          const observedMat = lookupCanonical(MATERIAL_LEXICON, m[1]);
          if (observedMat && !areMaterialsCompatible(expectedMat, observedMat)) {
            driftedConstraintIds.add(constraintId);
            violations.push({
              code: 'USER_INTENT_CANON_DRIFT',
              constraintId,
              expected: `${expectedMat} ${vessel}`,
              observed: `${observedMat} ${vessel}`,
              location: surface.location,
              message: `Material drift at ${surface.location}: expected "${expectedMat} ${vessel}", observed "${observedMat} ${vessel}".`,
            });
          }
        }
        for (const m of cl.matchAll(vnRe)) {
          const observedMat = lookupCanonical(MATERIAL_LEXICON, m[2]);
          if (observedMat && !areMaterialsCompatible(expectedMat, observedMat)) {
            driftedConstraintIds.add(constraintId);
            violations.push({
              code: 'USER_INTENT_CANON_DRIFT',
              constraintId,
              expected: `${expectedMat} ${vessel}`,
              observed: `${observedMat} ${vessel}`,
              location: surface.location,
              message: `Material drift at ${surface.location}: expected "${expectedMat} ${vessel}", observed "${observedMat} ${vessel}".`,
            });
          }
        }
      }
    }

    // 3. Check Character Color Drift (e.g. locked 'orange cat' vs 'black cat')
    for (const c of lock.constraints) {
      if (c.category !== 'character' || !c.locked) continue;
      const parts = c.value.split(/\s+/);
      if (parts.length >= 2) {
        const expectedColor = lookupCanonical(COLOR_LEXICON, parts[0]);
        const speciesItem = getLexiconItem(ACTOR_SPECIES_LEXICON, c.subject);
        if (expectedColor && speciesItem) {
          const enS = buildUnionPattern(speciesItem.enPatterns);
          const vnS = buildUnionPattern(speciesItem.vnPatterns);
          const enRe = new RegExp(`\\b(${EN_COLORS_PAT})(?:\\s+(?:tabby|cartoon|chibi|little|small|fat|fluffy|cute)){0,2}\\s+(${enS})\\b`, 'g');
          const vnRe = new RegExp(`\\b(${vnS})(?:\\s+(?:mau|long))?\\s+(${VN_COLORS_PAT})\\b`, 'g');
          for (const cl of positiveClauses) {
            for (const m of cl.matchAll(enRe)) {
              const observedColor = lookupCanonical(COLOR_LEXICON, m[1]);
              if (observedColor && observedColor !== expectedColor) {
                driftedConstraintIds.add(c.id);
                violations.push({
                  code: 'USER_INTENT_CANON_DRIFT',
                  constraintId: c.id,
                  expected: c.value,
                  observed: `${observedColor} ${c.subject}`,
                  location: surface.location,
                  message: `Character drift at ${surface.location}: expected "${c.value}", observed "${observedColor} ${c.subject}".`,
                });
              }
            }
            for (const m of cl.matchAll(vnRe)) {
              const observedColor = lookupCanonical(COLOR_LEXICON, m[2]);
              if (observedColor && observedColor !== expectedColor) {
                driftedConstraintIds.add(c.id);
                violations.push({
                  code: 'USER_INTENT_CANON_DRIFT',
                  constraintId: c.id,
                  expected: c.value,
                  observed: `${observedColor} ${c.subject}`,
                  location: surface.location,
                  message: `Character drift at ${surface.location}: expected "${c.value}", observed "${observedColor} ${c.subject}".`,
                });
              }
            }
          }
        }
      }
    }

    // 4. Check Visual Medium Drift (e.g. locked '3D anime' vs 'photorealistic live-action')
    if (lock.lockedMedium) {
      const expectedMed = MEDIUM_SPECS.find((m) => m.canonical === lock.lockedMedium);
      const observedMed = detectMedium(positiveFolded);
      if (
        expectedMed &&
        observedMed &&
        observedMed.incompatibleGroup !== expectedMed.incompatibleGroup
      ) {
        const cid = makeConstraintId('medium_style', 'medium');
        driftedConstraintIds.add(cid);
        violations.push({
          code: 'USER_INTENT_CANON_DRIFT',
          constraintId: cid,
          expected: expectedMed.canonical,
          observed: observedMed.canonical,
          location: surface.location,
          message: `Visual medium drift at ${surface.location}: expected "${expectedMed.canonical}", observed "${observedMed.canonical}".`,
        });
      }
    }

    // 5. Check Aspect Ratio Drift
    const aspectLock = lock.constraints.find((c) => c.category === 'aspect_ratio' && c.locked);
    if (aspectLock) {
      const observedAspect =
        surface.aspectRatio ?? surface.text.match(/\b(16:9|9:16|1:1)\b/)?.[1];
      if (observedAspect && observedAspect !== aspectLock.value) {
        driftedConstraintIds.add(aspectLock.id);
        violations.push({
          code: 'USER_INTENT_CANON_DRIFT',
          constraintId: aspectLock.id,
          expected: aspectLock.value,
          observed: observedAspect,
          location: surface.location,
          message: `Aspect ratio drift at ${surface.location}: expected "${aspectLock.value}", observed "${observedAspect}".`,
        });
      }
    }

    // 6. Check Forbidden Elements Introduced
    for (const forbiddenSubj of lock.forbiddenElements) {
      const hit = findForbiddenMatch(positiveFolded, forbiddenSubj);
      if (hit) {
        const cid = makeConstraintId('forbidden', forbiddenSubj);
        violations.push({
          code: 'FORBIDDEN_ELEMENT_INTRODUCED',
          constraintId: cid,
          expected: `no ${forbiddenSubj}`,
          observed: hit,
          location: surface.location,
          message: `Forbidden element "${hit}" introduced at ${surface.location} (violates hard lock "no ${forbiddenSubj}").`,
        });
      }
    }
  }

  // 7. Check HARD_CONSTRAINT_MISSING on full canon targets (storyDna or non-empty character entities)
  const storySurface = surfaces.find((s) => s.kind === 'story_dna');
  if (storySurface) {
    const foldedStory = foldText(storySurface.text);
    for (const c of lock.constraints) {
      if (c.tier !== 'HARD_CONSTRAINT' || !c.locked || driftedConstraintIds.has(c.id)) continue;
      if (c.category === 'wardrobe') {
        const gItem = getLexiconItem(GARMENT_LEXICON, c.subject);
        const colItem = getLexiconItem(COLOR_LEXICON, lock.lockedWardrobeColors[c.subject] || '');
        if (!mentionsCanonicalSubjectAndModifier(foldedStory, gItem, colItem)) {
          violations.push({
            code: 'HARD_CONSTRAINT_MISSING',
            constraintId: c.id,
            expected: c.value,
            observed: 'missing',
            location: 'storyDna',
            message: `Hard wardrobe constraint "${c.value}" is missing from Story DNA.`,
          });
        }
      } else if (c.category === 'material') {
        const vItem = getLexiconItem(OBJECT_VESSEL_LEXICON, c.subject);
        const mItem = getLexiconItem(MATERIAL_LEXICON, lock.lockedMaterials[c.subject] || '');
        if (!mentionsCanonicalSubjectAndModifier(foldedStory, vItem, mItem)) {
          violations.push({
            code: 'HARD_CONSTRAINT_MISSING',
            constraintId: c.id,
            expected: c.value,
            observed: 'missing',
            location: 'storyDna',
            message: `Hard material constraint "${c.value}" is missing from Story DNA.`,
          });
        }
      } else if (c.category === 'character') {
        const sItem = getLexiconItem(ACTOR_SPECIES_LEXICON, c.subject);
        const maybeColor = c.value.split(/\s+/)[0];
        const colItem = c.value.includes(' ') ? getLexiconItem(COLOR_LEXICON, maybeColor) : undefined;
        if (!mentionsCanonicalSubjectAndModifier(foldedStory, sItem, colItem)) {
          violations.push({
            code: 'HARD_CONSTRAINT_MISSING',
            constraintId: c.id,
            expected: c.value,
            observed: 'missing',
            location: 'storyDna',
            message: `Hard character constraint "${c.value}" is missing from Story DNA.`,
          });
        }
      }
    }
  } else {
    const entitySurfaces = surfaces.filter((s) => s.kind === 'entity');
    if (entitySurfaces.length > 0 && !surfaces.some((s) => s.kind === 'prompt')) {
      const combinedEntities = foldText(entitySurfaces.map((s) => s.text).join(' . '));
      for (const c of lock.constraints) {
        if (c.tier !== 'HARD_CONSTRAINT' || !c.locked || driftedConstraintIds.has(c.id)) continue;
        if (c.category === 'wardrobe') {
          const gItem = getLexiconItem(GARMENT_LEXICON, c.subject);
          const colItem = getLexiconItem(COLOR_LEXICON, lock.lockedWardrobeColors[c.subject] || '');
          if (!mentionsCanonicalSubjectAndModifier(combinedEntities, gItem, colItem)) {
            violations.push({
              code: 'HARD_CONSTRAINT_MISSING',
              constraintId: c.id,
              expected: c.value,
              observed: 'missing',
              location: 'entities',
              message: `Hard wardrobe constraint "${c.value}" is missing from character entities.`,
            });
          }
        } else if (c.category === 'character') {
          const sItem = getLexiconItem(ACTOR_SPECIES_LEXICON, c.subject);
          const maybeColor = c.value.split(/\s+/)[0];
          const colItem = c.value.includes(' ') ? getLexiconItem(COLOR_LEXICON, maybeColor) : undefined;
          if (!mentionsCanonicalSubjectAndModifier(combinedEntities, sItem, colItem)) {
            violations.push({
              code: 'HARD_CONSTRAINT_MISSING',
              constraintId: c.id,
              expected: c.value,
              observed: 'missing',
              location: 'entities',
              message: `Hard character constraint "${c.value}" is missing from character entities.`,
            });
          }
        }
      }
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

export function isValidCreativeBriefLock(value: unknown): value is CreativeBriefLock {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    isGenreId(v.genreId) &&
    typeof v.rawUserPrompt === 'string' &&
    Array.isArray(v.constraints) &&
    Array.isArray(v.hardConstraints) &&
    Array.isArray(v.forbiddenElements) &&
    Boolean(v.lockedWardrobeColors) &&
    typeof v.lockedWardrobeColors === 'object' &&
    Boolean(v.lockedMaterials) &&
    typeof v.lockedMaterials === 'object' &&
    Array.isArray(v.lockedActors)
  );
}

export function hasUserBriefConstraints(lock?: CreativeBriefLock | null): boolean {
  if (!lock) return false;
  return (
    lock.hardConstraints.length > 0 ||
    lock.forbiddenElements.length > 0 ||
    lock.constraints.some((c) => c.tier === 'HARD_CONSTRAINT' || c.tier === 'SOFT_PREFERENCE')
  );
}

export function persistCreativeBriefLock(
  projectId: string,
  lock: CreativeBriefLock,
  storage?: Pick<Storage, 'setItem'>,
): CreativeBriefLock {
  const pid = safeProjectId(projectId);
  const normalized: CreativeBriefLock = {
    ...lock,
    projectId: pid,
  };
  try {
    const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (st) {
      st.setItem(CREATIVE_BRIEF_LOCK_PREFIX + pid, JSON.stringify(normalized));
    }
  } catch {
    // Graceful fallback when localStorage is unavailable or quota-limited
  }
  return normalized;
}

export function readCreativeBriefLock(
  projectId: string,
  storage?: Pick<Storage, 'getItem'>,
): CreativeBriefLock | null {
  const pid = safeProjectId(projectId);
  try {
    const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!st) return null;
    const raw = st.getItem(CREATIVE_BRIEF_LOCK_PREFIX + pid);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidCreativeBriefLock(parsed)) return null;
    if (parsed.projectId && parsed.projectId !== pid) return null;
    return {
      ...parsed,
      projectId: pid,
      extractedAt: typeof parsed.extractedAt === 'string' ? parsed.extractedAt : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

export function formatCreativeBriefLockForContext(lock: CreativeBriefLock): string {
  if (!hasUserBriefConstraints(lock)) return '';
  const lines: string[] = [
    `# Creative Brief & User Intent Lock (genre=${lock.genreId} — IMMUTABLE HARD CONSTRAINTS unless user explicitly overrides)`,
  ];
  if (lock.hardConstraints.length > 0) {
    lines.push(`- Hard constraints: ${lock.hardConstraints.join(' | ')}`);
  }
  if (lock.forbiddenElements.length > 0) {
    lines.push(`- Forbidden elements (MUST NOT appear): ${lock.forbiddenElements.map((f) => `no ${f}`).join(', ')}`);
  }
  if (Object.keys(lock.lockedWardrobeColors).length > 0) {
    const pairs = Object.entries(lock.lockedWardrobeColors).map(([g, c]) => `${g}=${c}`);
    lines.push(`- Locked wardrobe colors: ${pairs.join(', ')}`);
  }
  if (Object.keys(lock.lockedMaterials).length > 0) {
    const pairs = Object.entries(lock.lockedMaterials).map(([v, m]) => `${v}=${m}`);
    lines.push(`- Locked vessel/object materials: ${pairs.join(', ')}`);
  }
  if (lock.lockedMedium) {
    lines.push(`- Locked visual medium: ${lock.lockedMedium}`);
  }
  const soft = lock.constraints.filter((c) => c.tier === 'SOFT_PREFERENCE').map((c) => c.value);
  if (soft.length > 0) {
    lines.push(`- Soft preferences: ${soft.join(' | ')}`);
  }
  return lines.join('\n');
}
