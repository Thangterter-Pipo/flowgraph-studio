import { isSkillId, skillRegistry, type SkillId } from './registry';
import { loadCustomSkills } from './CustomSkillStore';

export interface SlashSkillOption {
  command: string;
  id: string;
  kind: 'core' | 'custom';
  label: string;
  group: string;
  description: string;
  extends?: SkillId;
}

export interface ParsedSlashSkills {
  coreSkillIds: SkillId[];
  customSkillIds: string[];
  invokedCommands: string[];
  cleanPrompt: string;
}

function normText(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

function compactDescription(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length <= 110 ? normalized : normalized.slice(0, 109).trimEnd() + '…';
}

export function listSlashSkillOptions(storage?: Pick<Storage, 'getItem'>): SlashSkillOption[] {
  const customOptions: SlashSkillOption[] = loadCustomSkills(storage)
    .filter((s) => s.enabled)
    .map((s) => {
      const slug = s.id.replace(/^custom:/, '');
      const command = isSkillId(slug) ? s.id : slug;
      return {
        command,
        id: s.id,
        kind: 'custom',
        label: s.title,
        group: s.extends ? `custom · ${s.extends}` : 'custom',
        description: compactDescription(s.instruction),
        ...(s.extends ? { extends: s.extends } : {}),
      };
    });

  const coreOptions: SlashSkillOption[] = (Object.entries(skillRegistry) as Array<[SkillId, (typeof skillRegistry)[SkillId]]>).map(
    ([id, meta]) => ({
      command: id,
      id,
      kind: 'core',
      label: id,
      group: meta.department,
      description: compactDescription(meta.instruction),
    }),
  );

  return [...customOptions, ...coreOptions];
}

export function parseSlashSkillPrompt(input: string, storage?: Pick<Storage, 'getItem'>): ParsedSlashSkills {
  const rawInput = input || '';
  const enabledCustom = loadCustomSkills(storage).filter((s) => s.enabled);
  const coreSkillIds: SkillId[] = [];
  const customSkillIds: string[] = [];
  const invokedCommands: string[] = [];

  const pushCore = (id: SkillId) => {
    if (!coreSkillIds.includes(id)) coreSkillIds.push(id);
  };
  const pushCustom = (id: string) => {
    if (!customSkillIds.includes(id)) customSkillIds.push(id);
  };
  const pushCommand = (cmd: string) => {
    if (!invokedCommands.includes(cmd)) invokedCommands.push(cmd);
  };

  const tokenRe = /(^|\s)\/([a-zA-Z0-9][a-zA-Z0-9:_-]{0,56})(?=$|\s|[,.;:!?])/g;
  const cleaned = rawInput.replace(tokenRe, (fullMatch, lead: string, token: string) => {
    const raw = token.toLowerCase();
    if (isSkillId(raw)) {
      pushCore(raw);
      pushCommand('/' + raw);
      return lead;
    }
    const customMatch = enabledCustom.find((s) => s.id === raw || s.id === 'custom:' + raw);
    if (customMatch) {
      pushCustom(customMatch.id);
      pushCommand('/' + raw);
      if (customMatch.extends && isSkillId(customMatch.extends)) {
        pushCore(customMatch.extends);
      }
      return lead;
    }
    return fullMatch;
  });

  const cleanPrompt = cleaned
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .trim();

  return { coreSkillIds, customSkillIds, invokedCommands, cleanPrompt };
}

export function findActiveSlashQuery(text: string, caretPos: number): { start: number; end: number; query: string } | null {
  const safePos = Math.max(0, Math.min(caretPos, text.length));
  const before = text.slice(0, safePos);
  const match = before.match(/(^|\s)\/([a-zA-Z0-9:_-]*)$/);
  if (!match || match.index === undefined) return null;
  const start = match.index + match[1].length;
  return { start, end: before.length, query: match[2] };
}

export function filterSlashSkillOptions(options: readonly SlashSkillOption[], query: string): SlashSkillOption[] {
  const normQuery = normText(query.trim());
  if (!normQuery) return [...options];

  const scored: Array<{ option: SlashSkillOption; rank: number; index: number }> = [];
  for (let i = 0; i < options.length; i++) {
    const option = options[i];
    const cmd = normText(option.command);
    const id = normText(option.id);
    const label = normText(option.label);
    const group = normText(option.group);
    const desc = normText(option.description);

    let rank = -1;
    if (cmd.startsWith(normQuery)) rank = 0;
    else if (cmd.includes(normQuery) || id.includes(normQuery)) rank = 1;
    else if (label.includes(normQuery) || group.includes(normQuery)) rank = 2;
    else if (desc.includes(normQuery)) rank = 3;

    if (rank >= 0) scored.push({ option, rank, index: i });
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.option.kind !== b.option.kind) return a.option.kind === 'custom' ? -1 : 1;
    return a.index - b.index;
  });

  return scored.map((item) => item.option);
}

export function applySlashSkillSelection(
  text: string,
  range: { start: number; end: number },
  option: SlashSkillOption,
): { nextText: string; nextCaret: number } {
  const prefix = text.slice(0, range.start);
  const suffix = text.slice(range.end);
  const inserted = '/' + option.command + (suffix.startsWith(' ') ? '' : ' ');
  return {
    nextText: prefix + inserted + suffix,
    nextCaret: prefix.length + inserted.length,
  };
}
