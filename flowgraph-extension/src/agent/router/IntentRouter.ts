import type { SkillId } from '../skills/registry';
import {
  isPhysicalProcessGenre,
  resolveGenreProfile,
  type GenreId,
  type GenreProfile,
} from '../genre/GenreIntelligence';

export type DirectorRoute = 'chat' | 'production' | 'repair' | 'execute' | 'inspect';

const VN_DUNG_DONT_RE = /(^|[\s,;:.!?([-])đừng(?=$|[\s,;:.!?)\]-])/gi;
const VN_LOI_ERR_RE = /(^|[\s,;:.!?([-])lỗi(?=$|[\s,;:.!?)\]-])/i;

function foldVietnamese(text: string): string {
  return (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

export function isExplicitNoRenderPrompt(text: string): boolean {
  const raw = (text || '').toLowerCase().normalize('NFC');
  // Preserve "đừng" (don't) distinctly from "dùng" (use) before stripping diacritics.
  const marked = raw.replace(VN_DUNG_DONT_RE, '$1khong');
  const normalized = foldVietnamese(marked);
  // Do not treat status statements like "chưa render xong" or "dùng render engine" as no-render bans.
  const cleaned = normalized.replace(/\bchua\s+render\s+(?:xong|duoc|hoan\s+tat)\b/g, '');
  if (/\b(?:roi|sau\s+do|va)\s+(?:bam|nhan|chay|kich\s+hoat)\s+render\b/.test(cleaned)) return false;
  const negRender = /\b(?:khong|khong\s+can|ko|k|chua|chua\s+can|no|without|don'?t|do\s+not|skip)\s+(?:(?:chay|tu|tu\s+dong|auto|bam|kich\s+hoat|trigger|start|run|execute)[- ]+){0,2}render(?:ing)?\b/.test(cleaned);
  const negWorkflowRun = /\b(?:khong|ko|chua\s+can|don'?t|do\s+not)\s+(?:tu\s+dong\s+)?(?:chay|run|execute)\s+workflow\b/.test(cleaned);
  const planOnly = /\bchi\s+(?:lap\s+ke\s+hoach|tao\s+workflow|lam\s+workflow|thiet\s+ke|len\s+y\s+tuong|dung\s+workflow|dung\s+do\s+thi|dung\s+node|len\s+kich\s+ban)\b/.test(cleaned)
    || /\b(?:plan[- ]only|build[- ]only|workflow[- ]only|only\s+plan|just\s+build(?:\s+the)?\s+workflow|only\s+build)\b/.test(cleaned);
  return negRender || negWorkflowRun || planOnly;
}

export function routeDirectorIntent(
  input: string,
  hasMedia = false,
): { route: DirectorRoute; skills: SkillId[]; genreId: GenreId; genreProfile: GenreProfile } {
  const raw = (input || '').toLowerCase().normalize('NFC');
  const hasVietnameseErrorWord = VN_LOI_ERR_RE.test(raw);
  const t = foldVietnamese(raw.replace(VN_DUNG_DONT_RE, '$1khong'));
  const hit = (r: RegExp) => r.test(t);

  const genreProfile = resolveGenreProfile({ prompt: raw });

  const repair = hit(/no_capture_blob|prompt mismatch|sua loi|khac phuc|stitch fail/)
    || hit(/\b(?:node|canh|shot|stitch|render)\b[^.!?\n]{0,30}\b(?:bi\s+loi|gap\s+loi|fail(?:ed)?|error)\b/)
    || ((hasVietnameseErrorWord || /\b(?:bi|gap|bao|sua)\s+loi\b/.test(t)) && hit(/\b(?:node|canh|shot|stitch|render)\b/))
    || hit(/\b(?:debug|retry|regenerat(?:e|ing))\b[^.!?\n]{0,30}\b(?:node|canh|shot|stitch|render|workflow|error|loi)\b/);
  const multiSceneScript = /\b(?:canh|scene|shot|phan canh)\s*0?1\b[\s\S]{0,600}\b(?:canh|scene|shot|phan canh)\s*0?2\b/.test(t);
  const planning = multiSceneScript || hit(/\b(?:tao|dung|lam|quay|bien|chuyen|chuyen the|thiet ke|lap ke hoach|dan dung|build|create|make|produce|generate|plan|setup|shoot|animate|adapt|direct|craft|san xuat|kich ban|storyboard)\b/);
  const video = multiSceneScript
    || hit(/\b(?:video|phim|film|movie|documentary|clip|tvc|trailer|teaser|mv|workflow|scenes?|shots?|canh|phan canh|phan doan|tap phim|episodes?|tiktok|reels?|shorts?|ad|promo|quang cao|commercial|hoat hinh|animation|anime|montage|timelapse|asmr|origami|tutorial|i2v|t2v|r2v|keyframe)\b|youtube\.com|youtu\.be/);
  const graphEditCleaned = t.replace(/\b(?:khong|ko|chua)\s+(?:tu\s+y\s+)?(?:them|xoa|chinh|sua|thay\s+doi)(?:[^.!?\n]{0,35})\b(?:workflow|canvas|node)\b/g, '');
  const graphEdit = /\b(?:add_node|update_node_config|connect_nodes|disconnect_edge|remove_node|clear_canvas|auto_layout|plan_video_workflow|build_planned_video|build_workflow|validate_graph)\b/.test(graphEditCleaned)
    || /\b(?:them|xoa|chinh\s+sua|dieu\s+chinh|tuy\s+chinh|sua|cap\s+nhat|doi|chinh|noi|ngat|dan\s+trang|sap\s+xep|lam\s+trong|add|remove|delete|update|edit|change|modify|adjust|tweak|connect|disconnect|clear)\s+(?:(?:cac|lai|cau\s+hinh|thong\s+so|noi\s+dung|config|duy\s+nhat|rieng|mot|\d+)\s+){0,3}(?:node|canh|shot|prompt|model|thoi\s+luong|duration|ty\s+le|aspect|goc\s+quay|camera|canvas|bo\s+cuc|layout|workflow|cau\s+hinh|thong\s+so|config)\b/.test(graphEditCleaned)
    || /\b(?:sua node|cap nhat node|doi goc)\b/.test(graphEditCleaned);
  const memoryOrSkillWrite = hit(/\b(?:nho|ghi nho|luu|cap nhat|save|remember|record|update)\b[^.!?\n]{0,24}\b(?:nhan vat|boi canh|phong cach|film bible|story dna|ky nang|skill|custom skill|character|location|style)\b/)
    || hit(/\b(?:sinh|tao|clone|nhan ban)\s+(?:them\s+)?(?:\d+\s+)?(?:bien the|tap|episodes?|variations?|story dna)\b/);
  const mediaToVideo = hasMedia && hit(/\b(?:i2v|animate|chuyen dong|lam song dong|bien[^.!?\n]{0,60}thanh[^.!?\n]{0,30}(?:video|canh|phim|clip)|turn[^.!?\n]{0,60}into[^.!?\n]{0,30}(?:video|clip|shot)|bring[^.!?\n]{0,40}to life)\b/);
  const youtubeUrl = hit(/youtube\.com|youtu\.be/);
  const characterOrTemplate = hit(/character\s*sheet|bang\s*(?:thiet\s*ke\s*)?nhan\s*vat|ho\s*so\s*nhan\s*vat|turnaround|thiet\s*ke\s*nhan\s*vat|mau\s*nhan\s*vat|video\s*template|mau\s*video/);
  const templateMention = /(?:^|[\s("'[])@(?:tpl|custom-tpl)-[a-z0-9._:-]+/i.test(raw);
  const templateAction =
    hit(/\b(?:apply_workflow_template|save_workflow_template|update_workflow_template|delete_workflow_template)\b/) ||
    hit(/\b(?:luu|tao|cap\s+nhat|sua|xoa|nhan\s+ban|ap\s+dung|dung|nap|chen)\b[^.!?\n]{0,36}\b(?:mau|template|custom-tpl-|tpl-pro-)/) ||
    (templateMention &&
      hit(/\b(?:doi|thay|sua|chinh|lam|tao|dung|ap\s+dung|nap|chen|bien|chuyen|remix|luu|nhan\s+ban|xoa|cap\s+nhat)\b/));
  const feasibilityQuestion = hit(/(?:co (?:the )?(?:dung|lam|tao)|dung duoc khong|lam duoc khong|can (?:it|you) (?:be )?rebuilt|is it buildable)/);
  const explain = hit(/^(?:tai sao|vi sao|giai thich|phan biet|khac nhau|what is|why|explain|how does|the nao|la gi)\b/) || (!planning && !templateAction && hit(/khac nhau[^.!?\n]{0,40}(?:the nao|gi)/));
  const executeInput = t.replace(/\b(?:khong|khong\s+can|ko|chua|chua\s+can|no|without|don'?t|do\s+not|skip)\s+(?:(?:chay|tu|tu\s+dong|auto|bam|kich\s+hoat|trigger|start|run)[- ]+){0,2}render(?:ing)?\b/g, '');
  const execute = /\b(?:render|chay workflow|run(?: the)? workflow|tiep tuc chay|chay tiep|xuat video|xuat ban master|export|download)\b/.test(executeInput);
  const approvalProceed = !explain && hit(/^(?:ok(?:ay|e)?|ukm?|uh|da|vang|duoc|tot|chuan|chot|duyet|dong y|trien khai|ap dung|lam di|lam luon|bat dau|tien hanh|go|proceed|approved?|lgtm|yes|yep)\b/)
    && hit(/\b(?:chot|duyet|trien khai|ap dung|lam di|lam luon|bat dau|tien hanh|proceed|approved?|go ahead|ok chot|ok lam)\b/);

  const route: DirectorRoute =
    explain && !repair
      ? 'chat'
      : repair
        ? 'repair'
        : youtubeUrl && feasibilityQuestion && !hit(/dung lai|tao workflow|build workflow|dung workflow/)
          ? 'inspect'
          : approvalProceed || mediaToVideo || memoryOrSkillWrite || templateAction || (planning && (video || graphEdit || characterOrTemplate || templateMention)) || graphEdit
            ? 'production'
            : execute
              ? 'execute'
              : hasMedia || youtubeUrl || hit(/\b(?:kiem tra|danh gia|review|inspect|qc|phan tich)\b/)
                ? 'inspect'
                : 'chat';

  const ids = new Set<SkillId>();
  const add = (...v: SkillId[]) => v.forEach((x) => ids.add(x));
  if (route === 'production') {
    add(
      'intent-analysis',
      'storytelling',
      'screenwriting',
      'shot-planning',
      'cinematography',
      'audio-design',
      'workflow-planning',
      'model-selection',
      'prompt-engineering',
      'graph-compilation',
      'graph-validation',
      'transition-planning',
    );
    const explicitCharacter = characterOrTemplate
      || hit(/\b(?:drama|sitcom|skits?|hai|nhan vat|co gai|chang trai|nguoi dan ong|nguoi phu nu|be trai|be gai|ong lao|ba lao|cha con|me con|ong chau|gia dinh|tinh yeu|tinh ban|tham tu|chien binh|phi hanh gia|dau bep|robots?|nguoi may|samurai|stor(?:y|ies)|ke chuyen|mascots?|nguoi dan|presenters?|hosts?|cats?|meo|chu cho|con cho|dogs?|panda|gau|chu tho|con tho|bunn(?:y|ies)|chu cao|con cao|fox(?:es)?|characters?|protagonists?|heros?|heroines?|detectives?|warriors?|astronauts?|chefs?|girls?|boys?|men|women|bimo|naya|linh|minh|ho|tigers?|series)\b/);
    const pureScenery = hit(/\b(?:phong canh|landscape|scenery|montage|abstract|timelapse|time-lapse|thien nhien|nature|b-roll|broll|kien truc|architecture)\b/);
    // Genre-driven check across all 23 genres (removes cooking-only bias for non-character physical process/craft/ASMR/doc/abstract genres)
    const nonCharacterProcessOrVisualGenre =
      isPhysicalProcessGenre(genreProfile.id)
      || genreProfile.id === 'abstract_experimental'
      || genreProfile.id === 'product_commercial'
      || genreProfile.id === 'documentary'
      || genreProfile.id === 'educational';
    const isNewVideoCreation = planning && video && !graphEdit;
    if (explicitCharacter || (isNewVideoCreation && !pureScenery && !nonCharacterProcessOrVisualGenre)) {
      add('character-consistency');
    }
    if (
      hit(/\b(?:san pham|product|mascot|logo|bien hinh|morph|transformation|cai tao|lien mach|seamless|continuous|one.shot|long take|zoom|dolly|tracking|whip pan|timelapse|time.lapse|tiep noi|ruot duoi|chase|hanh dong|action)\b/)
      || genreProfile.id === 'before_after'
      || genreProfile.id === 'loop_animation'
      || genreProfile.id === 'construction_renovation'
      || genreProfile.id === 'action'
    ) {
      add('motion-continuity');
    }
  } else if (route === 'repair') {
    add('error-diagnosis', 'self-healing', 'quality-control', 'graph-validation');
  } else if (route === 'execute') {
    add('graph-validation', 'master-delivery', 'quality-control', 'self-healing');
  } else if (route === 'inspect') {
    add('quality-control');
  }
  return { route, skills: [...ids], genreId: genreProfile.id, genreProfile };
}
