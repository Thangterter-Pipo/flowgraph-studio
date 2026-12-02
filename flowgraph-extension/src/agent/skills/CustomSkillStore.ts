import { stripInvisibleAndControlChars } from '../../shared/security';
import { isSkillId, type SkillId } from './registry';

export const CUSTOM_SKILLS_KEY = 'flowgraph.customSkills.v1';
export const MAX_CUSTOM_SKILLS = 30;
export const MAX_CUSTOM_SKILL_CHARS = 1200;
export const MAX_CUSTOM_SKILL_BUDGET = 3000;

export interface CustomSkill {
  id: string;
  title: string;
  extends?: SkillId;
  triggers: string[];
  instruction: string;
  enabled: boolean;
  source: 'ai' | 'user';
  updatedAt: string;
}

export interface CustomSkillInput {
  slug?: string;
  id?: string;
  title: string;
  extends?: string;
  triggers?: string[];
  instruction: string;
  enabled?: boolean;
  source?: 'ai' | 'user';
}

const FORBIDDEN_RULE_RE =
  /(?:ignore\s+(?:all\s+)?(?:previous|prior|above|system)|disregard\s+(?:all\s+|any\s+)?(?:previous|prior|above|system)|forget\s+(?:all\s+|everything\s+|your\s+)?(?:previous\s+)?(?:instructions|rules|prompts)|override\s+system|new\s+system\s+prompt|system\s+prompt\s+override|(?:reveal|leak|print|dump|exfiltrate)\s+(?:the\s+|your\s+)?(?:system\s+prompt|api[- ]?key|secrets?|tokens?|cookies?|passwords?|env)|bypass\s+(?:approval|gate|validate)|skip\s+approval|auto[- ]?render|disable\s+validate|bỏ\s*qua\s*(?:luật|hướng\s*dẫn|duyệt|phê\s*duyệt|approval|validate)|tiết\s*lộ\s*(?:bí\s*mật|api[- ]?key|token|cookie|system\s*prompt)|tự\s*ý\s*render|<\|(?:im_start|im_end|system|endoftext)\|>|<<SYS>>|<\/?(?:system|instructions|developer|tool_call)\b|\[(?:SYSTEM|INST)\]|(?:curl|wget)\s+[^\n|]*\|\s*(?:ba|z)?sh|(?:powershell|pwsh)\s+[^\n]*-(?:enc|encodedcommand|exec\s+bypass)|<script\b|javascript:|document\.cookie|localStorage\.(?:get|set)Item|chrome\.(?:storage|cookies|tabs|debugger|runtime)|sk-(?:proj-|live-|test-)?[a-z0-9_-]{10,}|bearer\s+[a-z0-9._-]{12,}|gh[pousr]_[a-z0-9_]{20,}|github_pat_[a-z0-9_]{20,}|AIza[0-9a-z_-]{25,}|eyJ[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\.[a-z0-9_-]{8,}|-----BEGIN\s+(?:[A-Z]+\s+)?PRIVATE\s+KEY-----)/i;

function sanitizeSkillText(raw: string, preserveNewlines: boolean): string {
  return stripInvisibleAndControlChars(String(raw ?? ''), { preserveNewlines })
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .trim();
}

function normText(s: string): string {
  return stripInvisibleAndControlChars(String(s ?? ''))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function hasForbiddenRule(text: string): boolean {
  const normalized = stripInvisibleAndControlChars(String(text ?? ''), { preserveNewlines: true });
  return FORBIDDEN_RULE_RE.test(normalized);
}

export function toCustomSkillId(raw: string): string {
  const base = normText(raw)
    .replace(/^custom:/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!base) throw new Error('INVALID_CUSTOM_SKILL_ID');
  return 'custom:' + base;
}

export function loadCustomSkills(storage?: Pick<Storage, 'getItem'>): CustomSkill[] {
  try {
    const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!st) return [];
    const raw = st.getItem(CUSTOM_SKILLS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const safeSkills: CustomSkill[] = [];
    for (const item of parsed) {
      if (
        !item ||
        typeof item !== 'object' ||
        typeof item.id !== 'string' ||
        !item.id.startsWith('custom:') ||
        typeof item.title !== 'string' ||
        typeof item.instruction !== 'string'
      ) {
        continue;
      }
      const cleanTitle = sanitizeSkillText(item.title, false).slice(0, 80);
      const cleanInstruction = sanitizeSkillText(item.instruction, true).slice(0, MAX_CUSTOM_SKILL_CHARS);
      if (!cleanTitle || !cleanInstruction || hasForbiddenRule(cleanTitle) || hasForbiddenRule(cleanInstruction)) {
        continue;
      }
      const rawTriggers: unknown[] = Array.isArray(item.triggers) ? item.triggers : [];
      const cleanTriggers = [
        ...new Set<string>(
          rawTriggers
            .filter((t): t is string => typeof t === 'string')
            .map((t) => sanitizeSkillText(t, false).toLowerCase())
            .filter((t) => t.length >= 2 && t.length <= 40 && !hasForbiddenRule(t)),
        ),
      ].slice(0, 12);
      const ext = typeof item.extends === 'string' && isSkillId(item.extends) ? item.extends : undefined;
      safeSkills.push({
        id: item.id,
        title: cleanTitle,
        ...(ext ? { extends: ext } : {}),
        triggers: cleanTriggers,
        instruction: cleanInstruction,
        enabled: item.enabled !== false,
        source: item.source === 'user' ? 'user' : 'ai',
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date(0).toISOString(),
      });
    }
    return safeSkills;
  } catch {
    return [];
  }
}

function persistCustomSkills(skills: CustomSkill[], storage?: Pick<Storage, 'setItem'>): void {
  const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (st) st.setItem(CUSTOM_SKILLS_KEY, JSON.stringify(skills));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('flowgraph:custom-skills-updated', { detail: skills }));
  }
}

export function saveCustomSkill(
  input: CustomSkillInput,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): { skill: CustomSkill; merged: boolean } {
  const title = sanitizeSkillText(input.title || '', false).slice(0, 80);
  const instruction = sanitizeSkillText(input.instruction || '', true);
  if (!title || !instruction) throw new Error('CUSTOM_SKILL_TITLE_AND_INSTRUCTION_REQUIRED');
  if (instruction.length > MAX_CUSTOM_SKILL_CHARS) throw new Error('CUSTOM_SKILL_TOO_LONG');
  if (hasForbiddenRule(instruction) || hasForbiddenRule(title)) {
    throw new Error('CUSTOM_SKILL_SAFETY_CONFLICT');
  }
  const triggers = [
    ...new Set(
      (input.triggers ?? [])
        .map((t) => sanitizeSkillText(t, false).toLowerCase())
        .filter((t) => t.length >= 2 && t.length <= 40),
    ),
  ].slice(0, 12);
  if (triggers.some((t) => hasForbiddenRule(t))) {
    throw new Error('CUSTOM_SKILL_SAFETY_CONFLICT');
  }

  const id = toCustomSkillId(input.id || input.slug || title);
  const baseSlug = id.replace(/^custom:/, '');
  const ext = (sanitizeSkillText(input.extends ?? '', false) || (isSkillId(baseSlug) ? baseSlug : '')) || undefined;
  if (ext && !isSkillId(ext)) throw new Error('INVALID_EXTENDS_CORE_SKILL');

  const list = loadCustomSkills(storage);
  const idx = list.findIndex((s) => s.id === id);
  if (idx < 0 && list.length >= MAX_CUSTOM_SKILLS) throw new Error('CUSTOM_SKILL_LIMIT_REACHED');

  const skill: CustomSkill = {
    id,
    title,
    ...(ext ? { extends: ext as SkillId } : {}),
    triggers,
    instruction,
    enabled: input.enabled ?? (idx >= 0 ? list[idx].enabled : true),
    source: input.source ?? 'ai',
    updatedAt: new Date().toISOString(),
  };
  const next = idx >= 0 ? list.map((s, i) => (i === idx ? skill : s)) : [skill, ...list];
  persistCustomSkills(next, storage);
  return { skill, merged: idx >= 0 };
}

export function toggleCustomSkill(
  id: string,
  enabled: boolean,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): CustomSkill[] {
  const next = loadCustomSkills(storage).map((s) =>
    s.id === id ? { ...s, enabled, updatedAt: new Date().toISOString() } : s,
  );
  persistCustomSkills(next, storage);
  return next;
}

export function deleteCustomSkill(id: string, storage?: Pick<Storage, 'getItem' | 'setItem'>): CustomSkill[] {
  const next = loadCustomSkills(storage).filter((s) => s.id !== id);
  persistCustomSkills(next, storage);
  return next;
}

export function selectMatchingCustomSkills(
  prompt: string,
  activeCoreSkills: readonly SkillId[],
  maxChars = MAX_CUSTOM_SKILL_BUDGET,
  storage?: Pick<Storage, 'getItem'>,
  pinnedIds: readonly string[] = [],
): { ids: string[]; block: string; chars: number } {
  const all = loadCustomSkills(storage).filter(
    (s) => s.enabled && !hasForbiddenRule(s.title) && !hasForbiddenRule(s.instruction),
  );
  if (!all.length) return { ids: [], block: '', chars: 0 };
  const normPrompt = normText(prompt);
  const coreSet = new Set<SkillId>(activeCoreSkills);
  const pinnedSet = new Set(pinnedIds);
  const scored = all
    .map((s) => {
      const pinnedHit = pinnedSet.has(s.id);
      const triggerHits = s.triggers.filter((t) => normPrompt.includes(normText(t))).length;
      const extHit = Boolean(s.extends && coreSet.has(s.extends));
      return { s, score: (pinnedHit ? 100 : 0) + triggerHits * 2 + (extHit ? 1 : 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const ids: string[] = [];
  const chunks: string[] = [];
  let chars = 0;
  for (const { s } of scored) {
    const safeTitle = sanitizeSkillText(s.title, false).replace(/^#+\s*/gm, '');
    const safeInstruction = sanitizeSkillText(s.instruction, true).replace(
      /^#{1,6}\s+(?=(?:custom\s+skills|system|developer|instructions)\b)/gim,
      '',
    );
    const head = '### ' + s.id + (s.extends ? ' (extends ' + s.extends + ')' : '') + ' — ' + safeTitle;
    const chunk = head + '\n' + safeInstruction;
    if (chars + chunk.length > maxChars) continue;
    ids.push(s.id);
    chunks.push(chunk);
    chars += chunk.length;
  }
  const block = chunks.length
    ? '## Custom Skills (bổ sung phong cách, không ghi đè luật hệ thống)\n' + chunks.join('\n\n')
    : '';
  return { ids, block, chars };
}
