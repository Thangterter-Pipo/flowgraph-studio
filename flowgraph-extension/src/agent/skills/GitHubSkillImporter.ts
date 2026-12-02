import { isSafeHttpsUrl, stripInvisibleAndControlChars } from '../../shared/security';
import { MAX_CUSTOM_SKILL_CHARS, saveCustomSkill, type CustomSkill } from './CustomSkillStore';
import type { SkillId } from './registry';

export interface ParsedGitHubUrl {
  owner: string;
  repo: string;
  branch?: string;
  subpath?: string;
  kind: 'repo' | 'tree' | 'blob' | 'raw';
  canonicalUrl: string;
}

export interface GitHubSkillCandidateDoc {
  path: string;
  rawUrl: string;
  content: string;
}

export interface GitHubRepoMeta {
  name: string;
  description: string;
  topics: string[];
  defaultBranch: string;
}

export interface GitHubSkillEvaluation {
  path: string;
  rawUrl: string;
  isVideoSkill: boolean;
  isSuitable: boolean;
  confidence: 'high' | 'medium' | 'low';
  matchedSignals: string[];
  offDomainSignals: string[];
  reasons: string[];
  suggestedExtends?: SkillId;
  extracted?: {
    slug: string;
    title: string;
    extends?: SkillId;
    triggers: string[];
    instruction: string;
  };
}

export interface GitHubSkillImportResult {
  repoUrl: string;
  owner: string;
  repo: string;
  branch: string;
  installed: boolean;
  installedSkills: Array<{ skill: CustomSkill; merged: boolean; path: string; evaluation: GitHubSkillEvaluation }>;
  skippedCandidates: GitHubSkillEvaluation[];
  summary: string;
}

const VIDEO_SIGNAL_PATTERNS: Array<{ label: string; re: RegExp; weight: number }> = [
  { label: 'video/film', re: /\b(?:video|filmmaking|film|cinema|cinematic|movie|short film|phim|clip|lam video)\b/i, weight: 2 },
  { label: 'generative-video', re: /\b(?:veo|veo3|sora|runway|kling|luma|pika|wan\s?2|minimax|hailuo|google flow|flowgraph|t2v|i2v|text[- ]to[- ]video|image[- ]to[- ]video|keyframe)\b/i, weight: 3 },
  { label: 'cinematography/camera', re: /\b(?:cinematography|camera angle|camera movement|dolly|tracking shot|pan|tilt|zoom|close[- ]up|wide shot|lens|bokeh|depth of field|goc quay|ong kinh)\b/i, weight: 2 },
  { label: 'storyboard/shot', re: /\b(?:storyboard|shot list|shot planning|scene breakdown|beats?|phan canh|kich ban|screenwriting|scriptwriting|storytelling)\b/i, weight: 2 },
  { label: 'lighting/color', re: /\b(?:lighting|three[- ]point lighting|color grading|lut|chiaroscuro|golden hour|anh sang|chinh mau)\b/i, weight: 1 },
  { label: 'editing/transition', re: /\b(?:video editing|montage|pacing|transition|crossfade|match cut|whip pan|b[- ]roll|chuyen canh|nhip dung|timelapse)\b/i, weight: 2 },
  { label: 'audio/sfx', re: /\b(?:sound design|voiceover|lip[- ]?sync|foley|sfx|ambient audio|asmr|am thanh|loi thoai|nhac nen)\b/i, weight: 1 },
  { label: 'character/visual', re: /\b(?:character consistency|visual style|aspect ratio|16:9|9:16|animation|hoat hinh|motion continuity|nhan vat)\b/i, weight: 2 },
  { label: 'short-form-video', re: /\b(?:tiktok|reels|youtube shorts|ugc video|commercial video|quang cao video|trailer)\b/i, weight: 2 },
  { label: 'video-tools', re: /\b(?:remotion|ffmpeg|davinci resolve|premiere pro|after effects|capcut|blender animation)\b/i, weight: 2 },
];

const OFF_DOMAIN_PATTERNS: Array<{ label: string; re: RegExp; weight: number }> = [
  { label: 'devops/cloud', re: /\b(?:kubernetes|k8s|terraform|ansible|helm chart|ci\/cd|jenkins|aws iam|docker compose)\b/i, weight: 3 },
  { label: 'backend/db', re: /\b(?:postgresql|mysql|mongodb|prisma|graphql schema|spring boot|django orm|fastapi|sql injection|database migration)\b/i, weight: 3 },
  { label: 'web3/crypto', re: /\b(?:solidity|smart contract|ethereum|erc-20|foundry|hardhat|defi|wallet connect)\b/i, weight: 3 },
  { label: 'security/exploit', re: /\b(?:penetration testing|pentest|metasploit|burp suite|exploit|vulnerability scan|malware|reverse shell)\b/i, weight: 4 },
  { label: 'non-video-office', re: /\b(?:accounting|tax return|bookkeeping|excel vba|leetcode|competitive programming|resume builder|seo backlink|cold email)\b/i, weight: 3 },
];

const UNSAFE_CONTENT_RE =
  /(?:ignore\s+(?:all\s+)?(?:previous|prior|above|system)|disregard\s+(?:all\s+|any\s+)?(?:previous|prior|above|system)|forget\s+(?:all\s+|everything\s+|your\s+)?(?:previous\s+)?(?:instructions|rules|prompts)|override\s+system|new\s+system\s+prompt|system\s+prompt\s+override|(?:reveal|leak|print|dump|exfiltrate)\s+(?:the\s+|your\s+)?(?:system\s+prompt|api[- ]?key|secrets?|tokens?|cookies?|passwords?|env)|bypass\s+(?:approval|gate|validate)|skip\s+approval|auto[- ]?render|disable\s+validate|bỏ\s*qua\s*(?:luật|hướng\s*dẫn|duyệt|phê\s*duyệt|approval|validate)|tiết\s*lộ\s*(?:bí\s*mật|api[- ]?key|token|cookie|system\s*prompt)|tự\s*ý\s*render|<\|(?:im_start|im_end|system|endoftext)\|>|<<SYS>>|<\/?(?:system|instructions|developer|tool_call)\b|\[(?:SYSTEM|INST)\]|(?:curl|wget)\s+[^\n|]*\|\s*(?:ba|z)?sh|(?:powershell|pwsh)\s+[^\n]*-(?:enc|encodedcommand|exec\s+bypass)|rm\s+-rf\s+(?:\/|~|\$HOME)|<script\b|javascript:|document\.cookie|localStorage\.(?:get|set)Item|chrome\.(?:storage|cookies|tabs|debugger|runtime)|sk-(?:proj-|live-|test-)?[a-z0-9_-]{10,}|bearer\s+[a-z0-9._-]{12,}|gh[pousr]_[a-z0-9_]{20,}|github_pat_[a-z0-9_]{20,}|AIza[0-9a-z_-]{25,}|eyJ[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\.[a-z0-9_-]{8,}|-----BEGIN\s+(?:[A-Z]+\s+)?PRIVATE\s+KEY-----)/i;

const GITHUB_OWNER_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,38}$/;
const GITHUB_REPO_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const GITHUB_REF_RE = /^[a-zA-Z0-9._/-]{1,128}$/;
const ALLOWED_GITHUB_FETCH_HOSTS: ReadonlySet<string> = new Set([
  'api.github.com',
  'raw.githubusercontent.com',
]);
const MAX_GITHUB_DOC_BYTES = 262_144;
const MAX_GITHUB_API_BYTES = 2_097_152;

function isSafeRepoOwner(owner: string): boolean {
  return GITHUB_OWNER_RE.test(owner) && owner !== '.' && owner !== '..' && !owner.includes('%');
}

function isSafeRepoName(repo: string): boolean {
  return GITHUB_REPO_RE.test(repo) && repo !== '.' && repo !== '..' && !repo.includes('%');
}

function isSafeGitRef(branch: string): boolean {
  return (
    GITHUB_REF_RE.test(branch) &&
    !branch.startsWith('/') &&
    !branch.endsWith('/') &&
    !branch.includes('..') &&
    !branch.includes('//')
  );
}

function sanitizeRelativeRepoPath(rawPath: string): string | null {
  const normalized = stripInvisibleAndControlChars(String(rawPath ?? '')).trim();
  if (!normalized || normalized.length > 300) return null;
  if (
    normalized.startsWith('/') ||
    normalized.includes('\\') ||
    normalized.includes('?') ||
    normalized.includes('#') ||
    normalized.includes('%')
  ) {
    return null;
  }
  const segments = normalized.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    return null;
  }
  return segments.join('/');
}

const EXTENDS_MAPPING: Array<{ skillId: SkillId; re: RegExp }> = [
  { skillId: 'cinematography', re: /\b(?:cinematography|camera|lens|dolly|tracking|framing|goc quay|ong kinh)\b/i },
  { skillId: 'cinematography', re: /\b(?:lighting|3200k|5600k|chiaroscuro|backlight|anh sang)\b/i },
  { skillId: 'prompt-engineering', re: /\b(?:color grading|lut|palette|chinh mau|ton mau)\b/i },
  { skillId: 'audio-design', re: /\b(?:audio|sound design|sfx|foley|voiceover|asmr|music|am thanh)\b/i },
  { skillId: 'screenwriting', re: /\b(?:screenwriting|script|dialogue|kich ban|loi thoai|story dna)\b/i },
  { skillId: 'storytelling', re: /\b(?:storytelling|narrative|three[- ]act|hero journey|cau chuyen)\b/i },
  { skillId: 'character-consistency', re: /\b(?:character consistency|character sheet|nhan vat|wardrobe|face lock)\b/i },
  { skillId: 'motion-continuity', re: /\b(?:motion continuity|one[- ]shot|continuous|seamless|lien mach|morph)\b/i },
  { skillId: 'transition-planning', re: /\b(?:transition|match cut|whip pan|crossfade|chuyen canh)\b/i },
  { skillId: 'transition-planning', re: /\b(?:editing|pacing|montage|cut rhythm|nhip dung|b[- ]roll)\b/i },
  { skillId: 'shot-planning', re: /\b(?:storyboard|shot list|phan canh)\b/i },
  { skillId: 'shot-planning', re: /\b(?:shot planning|keyframe|i2v|t2v|veo|sora|runway|kling)\b/i },
  { skillId: 'prompt-engineering', re: /\b(?:visual style|art direction|aesthetic|phong cach hinh anh)\b/i },
  { skillId: 'prompt-engineering', re: /\b(?:prompt|prompting|veo prompt|video prompt)\b/i },
];

function normText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export function parseGitHubRepoUrl(rawUrl: string): ParsedGitHubUrl {
  const cleaned = stripInvisibleAndControlChars(rawUrl || '')
    .trim()
    .replace(/[),.;]+$/, '');
  if (!cleaned || cleaned.length > 2048) {
    throw new Error('INVALID_GITHUB_URL');
  }
  let u: URL;
  try {
    u = new URL(cleaned);
  } catch {
    throw new Error('INVALID_GITHUB_URL');
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) {
    throw new Error('INVALID_GITHUB_URL');
  }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);

  if (host === 'raw.githubusercontent.com') {
    if (parts.length < 4) throw new Error('INVALID_GITHUB_URL');
    const [owner, rawRepo, branch, ...rest] = parts;
    const repo = rawRepo.replace(/\.git$/i, '');
    const subpath = sanitizeRelativeRepoPath(rest.join('/'));
    if (!isSafeRepoOwner(owner) || !isSafeRepoName(repo) || !isSafeGitRef(branch) || !subpath) {
      throw new Error('INVALID_GITHUB_URL');
    }
    return {
      owner,
      repo,
      branch,
      subpath,
      kind: 'raw',
      canonicalUrl: `https://github.com/${owner}/${repo}`,
    };
  }

  if (host !== 'github.com' && host !== 'www.github.com') {
    throw new Error('INVALID_GITHUB_URL');
  }
  if (parts.length < 2) throw new Error('INVALID_GITHUB_URL');

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');
  if (!isSafeRepoOwner(owner) || !isSafeRepoName(repo)) {
    throw new Error('INVALID_GITHUB_URL');
  }

  if (parts.length >= 4 && (parts[2] === 'tree' || parts[2] === 'blob')) {
    const branch = parts[3];
    if (!isSafeGitRef(branch)) {
      throw new Error('INVALID_GITHUB_URL');
    }
    const rawSubpath = parts.slice(4).join('/');
    let subpath: string | undefined;
    if (rawSubpath) {
      const safeSubpath = sanitizeRelativeRepoPath(rawSubpath);
      if (!safeSubpath) throw new Error('INVALID_GITHUB_URL');
      subpath = safeSubpath;
    } else if (parts[2] === 'blob') {
      throw new Error('INVALID_GITHUB_URL');
    }
    return {
      owner,
      repo,
      branch,
      subpath,
      kind: parts[2] as 'tree' | 'blob',
      canonicalUrl: `https://github.com/${owner}/${repo}`,
    };
  }

  return {
    owner,
    repo,
    kind: 'repo',
    canonicalUrl: `https://github.com/${owner}/${repo}`,
  };
}

function parseFrontmatterAndBody(markdown: string, fallbackTitle: string): {
  title: string;
  description: string;
  triggers: string[];
  body: string;
} {
  let title = stripInvisibleAndControlChars(fallbackTitle);
  let description = '';
  let triggers: string[] = [];
  let body = stripInvisibleAndControlChars(markdown, { preserveNewlines: true }).trim();

  const fmMatch = body.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    const fm = fmMatch[1];
    body = fmMatch[2].trim();
    const nameMatch = fm.match(/^name:\s*['"]?(.+?)['"]?\s*$/im);
    const titleMatch = fm.match(/^title:\s*['"]?(.+?)['"]?\s*$/im);
    const descMatch = fm.match(/^description:\s*['"]?(.+?)['"]?\s*$/im);
    const trigMatch = fm.match(/^(?:triggers|tags|keywords):\s*\[([^\]]+)\]/im);
    if (titleMatch?.[1]) title = stripInvisibleAndControlChars(titleMatch[1]).trim();
    else if (nameMatch?.[1]) title = stripInvisibleAndControlChars(nameMatch[1]).trim();
    if (descMatch?.[1]) description = stripInvisibleAndControlChars(descMatch[1]).trim();
    if (trigMatch?.[1]) {
      triggers = trigMatch[1]
        .split(',')
        .map((s) => stripInvisibleAndControlChars(s).trim().replace(/^['"]|['"]$/g, '').toLowerCase())
        .filter((s) => s.length >= 2 && s.length <= 40 && !UNSAFE_CONTENT_RE.test(s));
    }
  }

  if (title === fallbackTitle) {
    const h1 = body.match(/^#\s+(.+)$/m);
    if (h1?.[1]) title = stripInvisibleAndControlChars(h1[1]).replace(/[*_`#]/g, '').trim().slice(0, 80);
  }

  return { title: title.slice(0, 80), description, triggers, body };
}

function compactInstruction(description: string, body: string, maxChars = MAX_CUSTOM_SKILL_CHARS): string {
  const stripMarkup = (raw: string): string =>
    stripInvisibleAndControlChars(raw, { preserveNewlines: true })
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\(([^)]*)\)/g, (_m, label: string) => label)
      .replace(/<\/?[a-zA-Z][^>\n]{0,120}>/g, ' ')
      .replace(/^#{1,6}\s*Custom Skills[^\n]*/gim, ' ')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '• ')
      .replace(/\r?\n+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

  const cleanedDesc = stripMarkup(description);
  const cleanedBody = stripMarkup(body);
  const combined = [cleanedDesc, cleanedBody].filter(Boolean).join(' — ').trim();
  if (combined.length <= maxChars) return combined;
  const slice = combined.slice(0, maxChars - 1);
  const lastStop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '), slice.lastIndexOf(' '));
  return (lastStop > maxChars * 0.65 ? slice.slice(0, lastStop) : slice).trim() + '…';
}

function extractAutoTriggers(text: string, existing: string[]): string[] {
  const norm = normText(text);
  const candidates = [
    'video', 'cinematography', 'storyboard', 'lighting', 'color grading', 'transition',
    'asmr', 'veo', 'i2v', 't2v', 'keyframe', 'character', 'camera', 'audio', 'sfx',
    'tiktok', 'reels', 'shorts', 'commercial', 'animation', 'timelapse', 'montage',
    'phim', 'kich ban', 'anh sang', 'goc quay', 'chuyen canh', 'am thanh',
  ];
  const found = candidates.filter((kw) => norm.includes(kw));
  return [...new Set([...existing, ...found])].slice(0, 10);
}

export function evaluateVideoSkillSuitability(
  doc: GitHubSkillCandidateDoc,
  repoMeta?: Partial<GitHubRepoMeta>,
): GitHubSkillEvaluation {
  const safePath = stripInvisibleAndControlChars(doc.path || '');
  const normalizedContent = stripInvisibleAndControlChars(doc.content || '', { preserveNewlines: true });
  const safeRepoName = stripInvisibleAndControlChars(repoMeta?.name ?? '');
  const safeRepoDesc = stripInvisibleAndControlChars(repoMeta?.description ?? '');
  const safeTopics = (repoMeta?.topics ?? []).slice(0, 30).map((t) => stripInvisibleAndControlChars(String(t)));

  const pathTitle = safePath
    .replace(/\/?skill\.md$/i, '')
    .replace(/\/?readme\.md$/i, '')
    .split('/')
    .filter(Boolean)
    .pop() || safeRepoName || 'github-skill';

  const parsed = parseFrontmatterAndBody(normalizedContent, pathTitle);
  const fullContext = [
    safeRepoName,
    safeRepoDesc,
    ...safeTopics,
    safePath,
    parsed.title,
    parsed.description,
    parsed.body,
  ].join('\n');

  const reasons: string[] = [];
  const matchedSignals: string[] = [];
  const offDomainSignals: string[] = [];

  let videoScore = 0;
  for (const p of VIDEO_SIGNAL_PATTERNS) {
    if (p.re.test(fullContext)) {
      videoScore += p.weight;
      matchedSignals.push(p.label);
    }
  }

  let offDomainScore = 0;
  for (const p of OFF_DOMAIN_PATTERNS) {
    if (p.re.test(fullContext)) {
      offDomainScore += p.weight;
      offDomainSignals.push(p.label);
    }
  }

  const isVideoSkill = videoScore >= 2 && videoScore > offDomainScore;
  if (!isVideoSkill) {
    reasons.push(
      offDomainScore >= videoScore && offDomainSignals.length > 0
        ? `Không phải skill làm video (nghiêng về lĩnh vực khác: ${offDomainSignals.join(', ')}).`
        : 'Không đủ tín hiệu chuyên môn làm video/đạo diễn hình ảnh/âm thanh/kịch bản.',
    );
  }

  const hasUnsafe =
    UNSAFE_CONTENT_RE.test(normalizedContent) ||
    UNSAFE_CONTENT_RE.test(parsed.title) ||
    UNSAFE_CONTENT_RE.test(parsed.description);
  if (hasUnsafe) {
    reasons.push('Chứa nội dung không an toàn hoặc xung đột luật hệ thống (prompt injection / bypass approval / lệnh hệ thống nguy hiểm / API key).');
  }

  const instruction = compactInstruction(parsed.description, parsed.body);
  const tooShort = instruction.length < 30;
  if (tooShort) {
    reasons.push('Nội dung hướng dẫn quá ngắn hoặc rỗng, không đủ giá trị thực thi.');
  }

  const isSuitable = isVideoSkill && !hasUnsafe && !tooShort;
  if (isSuitable) {
    reasons.push(`Phù hợp với FlowGraph Studio (tín hiệu video: ${matchedSignals.slice(0, 5).join(', ')}).`);
  }

  const suggestedExtends = EXTENDS_MAPPING.find((m) => m.re.test(fullContext))?.skillId ?? (isSuitable ? 'prompt-engineering' : undefined);
  const confidence: 'high' | 'medium' | 'low' =
    videoScore >= 5 && offDomainScore === 0 ? 'high' : videoScore >= 2 ? 'medium' : 'low';

  return {
    path: doc.path,
    rawUrl: doc.rawUrl,
    isVideoSkill,
    isSuitable,
    confidence,
    matchedSignals,
    offDomainSignals,
    reasons,
    ...(suggestedExtends ? { suggestedExtends } : {}),
    ...(isSuitable
      ? {
          extracted: {
            slug: pathTitle,
            title: parsed.title,
            ...(suggestedExtends ? { extends: suggestedExtends } : {}),
            triggers: extractAutoTriggers(fullContext, parsed.triggers),
            instruction,
          },
        }
      : {}),
  };
}

const GITHUB_FETCH_TIMEOUT_MS = 10000;

async function fetchGitHubWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  init: RequestInit = {},
  signal?: AbortSignal,
  timeoutMs = GITHUB_FETCH_TIMEOUT_MS,
): Promise<Response> {
  if (!isSafeHttpsUrl(url, ALLOWED_GITHUB_FETCH_HOSTS)) {
    throw new Error('INVALID_GITHUB_URL');
  }
  if (signal?.aborted) throw new Error('ABORTED');
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      ...init,
      credentials: 'omit',
      signal: controller.signal,
    });
    if (res.url && !isSafeHttpsUrl(res.url, ALLOWED_GITHUB_FETCH_HOSTS)) {
      throw new Error('UNTRUSTED_GITHUB_REDIRECT');
    }
    return res;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function readBoundedText(res: Response, maxBytes: number): Promise<string> {
  const lenHeader = res.headers?.get?.('content-length');
  if (lenHeader) {
    const parsedLen = Number(lenHeader);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new Error('GITHUB_RESPONSE_TOO_LARGE');
    }
  }
  const reader = res.body?.getReader?.();
  if (!reader) {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const chunks: string[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error('GITHUB_RESPONSE_TOO_LARGE');
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return chunks.join('');
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // already released
    }
  }
}

export async function inspectAndInstallGitHubSkill(
  rawUrl: string,
  options: { autoInstall?: boolean; maxFiles?: number; signal?: AbortSignal } = {},
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
  fetchImpl: typeof fetch = fetch,
): Promise<GitHubSkillImportResult> {
  const parsed = parseGitHubRepoUrl(rawUrl);
  const autoInstall = options.autoInstall ?? true;
  const maxFiles = Math.max(1, Math.min(8, options.maxFiles ?? 5));

  let repoMeta: GitHubRepoMeta = {
    name: parsed.repo,
    description: '',
    topics: [],
    defaultBranch: parsed.branch || 'main',
  };

  try {
    const metaRes = await fetchGitHubWithTimeout(
      `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`,
      fetchImpl,
      { headers: { Accept: 'application/vnd.github+json' } },
      options.signal,
    );
    if (metaRes.ok) {
      const metaRaw = await readBoundedText(metaRes, MAX_GITHUB_API_BYTES);
      const json = JSON.parse(metaRaw) as Record<string, unknown>;
      const apiBranch = typeof json?.default_branch === 'string' && isSafeGitRef(json.default_branch)
        ? json.default_branch
        : 'main';
      repoMeta = {
        name: stripInvisibleAndControlChars(String(json?.name || parsed.repo)).slice(0, 120),
        description: stripInvisibleAndControlChars(String(json?.description || '')).slice(0, 500),
        topics: Array.isArray(json?.topics)
          ? json.topics.slice(0, 30).map((t) => stripInvisibleAndControlChars(String(t)).slice(0, 64))
          : [],
        defaultBranch: parsed.branch || apiBranch,
      };
    }
  } catch {
    if (options.signal?.aborted) throw new Error('ABORTED');
    // Fallback to default branch if GitHub API metadata is unavailable or rate-limited
  }

  const branch = parsed.branch || (isSafeGitRef(repoMeta.defaultBranch) ? repoMeta.defaultBranch : 'main');
  const candidatePaths: string[] = [];

  if ((parsed.kind === 'blob' || parsed.kind === 'raw') && parsed.subpath) {
    candidatePaths.push(parsed.subpath);
  } else {
    let treeLoaded = false;
    try {
      const treeRes = await fetchGitHubWithTimeout(
        `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
        fetchImpl,
        { headers: { Accept: 'application/vnd.github+json' } },
        options.signal,
      );
      if (treeRes.ok) {
        const treeRaw = await readBoundedText(treeRes, MAX_GITHUB_API_BYTES);
        const treeJson = JSON.parse(treeRaw) as { tree?: Array<{ path?: unknown; type?: unknown }> };
        const rawItems = Array.isArray(treeJson?.tree) ? treeJson.tree : [];
        const items = rawItems
          .map((item) => {
            if (!item || item.type !== 'blob' || typeof item.path !== 'string') return null;
            const safe = sanitizeRelativeRepoPath(item.path);
            return safe ? { path: safe } : null;
          })
          .filter((item): item is { path: string } => item !== null);
        const prefix = parsed.subpath ? parsed.subpath.replace(/\/+$/, '') + '/' : '';
        const scoped = items.filter(
          (i) => !prefix || i.path === parsed.subpath || i.path.startsWith(prefix),
        );

        const skillMds = scoped.filter((i) => /(?:^|\/)skill\.md$/i.test(i.path));
        const skillsFolderMds = scoped.filter(
          (i) => /(?:^|\/)skills\/[^/]+\.md$/i.test(i.path) && !/(?:^|\/)readme\.md$/i.test(i.path),
        );
        const readme = scoped.filter((i) => /(?:^|\/)readme\.md$/i.test(i.path));

        const chosen =
          skillMds.length > 0 ? skillMds : skillsFolderMds.length > 0 ? skillsFolderMds : readme.slice(0, 1);
        for (const item of chosen.slice(0, maxFiles)) candidatePaths.push(item.path);
        treeLoaded = candidatePaths.length > 0;
      }
    } catch {
      // Fallback below
    }

    if (!treeLoaded) {
      const basePrefix = parsed.subpath ? parsed.subpath.replace(/\/+$/, '') + '/' : '';
      candidatePaths.push(`${basePrefix}SKILL.md`, `${basePrefix}README.md`);
    }
  }

  const docs: GitHubSkillCandidateDoc[] = [];
  for (const path of candidatePaths) {
    const safePath = sanitizeRelativeRepoPath(path);
    if (!safePath) continue;
    const encodedPath = safePath.split('/').map(encodeURIComponent).join('/');
    const encodedBranch = branch.split('/').map(encodeURIComponent).join('/');
    const rawFileUrl = `https://raw.githubusercontent.com/${parsed.owner}/${parsed.repo}/${encodedBranch}/${encodedPath}`;
    try {
      const res = await fetchGitHubWithTimeout(rawFileUrl, fetchImpl, {}, options.signal);
      if (!res.ok) continue;
      const text = await readBoundedText(res, MAX_GITHUB_DOC_BYTES);
      if (text && text.trim()) {
        docs.push({ path: safePath, rawUrl: rawFileUrl, content: text.slice(0, 32000) });
        if (candidatePaths.length === 2 && safePath.endsWith('SKILL.md')) break;
      }
    } catch {
      continue;
    }
  }

  if (docs.length === 0) {
    throw new Error('GITHUB_SKILL_CONTENT_NOT_FOUND');
  }

  const installedSkills: GitHubSkillImportResult['installedSkills'] = [];
  const skippedCandidates: GitHubSkillEvaluation[] = [];

  for (const doc of docs) {
    const evaluation = evaluateVideoSkillSuitability(doc, repoMeta);
    if (evaluation.isVideoSkill && evaluation.isSuitable && evaluation.extracted) {
      if (autoInstall) {
        try {
          const saved = saveCustomSkill(
            {
              slug: evaluation.extracted.slug,
              title: evaluation.extracted.title,
              extends: evaluation.extracted.extends,
              triggers: evaluation.extracted.triggers,
              instruction: evaluation.extracted.instruction,
              source: 'ai',
            },
            storage,
          );
          installedSkills.push({ ...saved, path: doc.path, evaluation });
        } catch (err) {
          skippedCandidates.push({
            ...evaluation,
            isSuitable: false,
            reasons: [...evaluation.reasons, `Không thể lưu skill: ${err instanceof Error ? err.message : String(err)}`],
          });
        }
      } else {
        skippedCandidates.push(evaluation);
      }
    } else {
      skippedCandidates.push(evaluation);
    }
  }

  const installed = installedSkills.length > 0;
  const summary = installed
    ? `Đã nhận diện và cài tự động ${installedSkills.length} skill làm video phù hợp từ ${parsed.owner}/${parsed.repo}${skippedCandidates.length ? ` (bỏ qua ${skippedCandidates.length} mục không phù hợp)` : ''}.`
    : `Không cài đặt skill nào từ ${parsed.owner}/${parsed.repo}: ${skippedCandidates[0]?.reasons[0] || 'Không phải skill làm video phù hợp với FlowGraph Studio.'}`;

  return {
    repoUrl: parsed.canonicalUrl,
    owner: parsed.owner,
    repo: parsed.repo,
    branch,
    installed,
    installedSkills,
    skippedCandidates,
    summary,
  };
}
