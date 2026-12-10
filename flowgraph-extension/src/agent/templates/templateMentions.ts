import { loadAllTemplates, type WorkflowTemplate } from '../../ui/studio/workflowTemplates';
import { extractEditableTemplateSlots } from '../../ui/studio/videoTemplateVariables';

export interface TemplateMentionOption {
  id: string;
  title: string;
  badge: string;
  isCustom: boolean;
  description: string;
  formula: string;
  nodeCount: number;
  tags: string[];
}

function normText(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

function compactText(text: string, maxLen = 110): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= maxLen ? clean : clean.slice(0, maxLen - 1).trimEnd() + '…';
}

function templateBadgeLabel(tpl: WorkflowTemplate): string {
  if (tpl.category === 'custom') return 'Của tôi';
  if (tpl.templateKind === 'character') return 'Nhân vật';
  if (tpl.templateKind === 'video') return 'Video mẫu';
  return 'Quy trình';
}

export function listTemplateMentionOptions(storage?: Pick<Storage, 'getItem'>): TemplateMentionOption[] {
  const all = loadAllTemplates(storage);
  return all.map((tpl) => {
    const analysis = extractEditableTemplateSlots(tpl);
    return {
      id: tpl.id,
      title: tpl.title,
      badge: templateBadgeLabel(tpl),
      isCustom: tpl.category === 'custom',
      description: compactText(tpl.description || tpl.title),
      formula: analysis.flowProfile.formula,
      nodeCount: tpl.nodes.length,
      tags: [...tpl.tags],
    };
  });
}

export function findActiveTemplateQuery(text: string, caretPos: number): { start: number; end: number; query: string } | null {
  const safePos = Math.max(0, Math.min(caretPos, text.length));
  const before = text.slice(0, safePos);
  const match = before.match(/(^|\s)@([^\s@]{0,64})$/);
  if (!match || match.index === undefined) return null;
  const start = match.index + match[1].length;
  return { start, end: before.length, query: match[2] };
}

export function filterTemplateMentionOptions(
  options: readonly TemplateMentionOption[],
  query: string,
): TemplateMentionOption[] {
  const q = normText(query.trim());
  if (!q) return [...options];

  const scored: Array<{ option: TemplateMentionOption; rank: number; index: number }> = [];
  for (let i = 0; i < options.length; i++) {
    const option = options[i];
    const id = normText(option.id);
    const title = normText(option.title);
    const badge = normText(option.badge);
    const tags = normText(option.tags.join(' '));
    const desc = normText(option.description);

    let rank = -1;
    if (id.startsWith(q) || title.startsWith(q)) rank = 0;
    else if (id.includes(q) || title.includes(q)) rank = 1;
    else if (tags.includes(q) || badge.includes(q)) rank = 2;
    else if (desc.includes(q)) rank = 3;

    if (rank >= 0) scored.push({ option, rank, index: i });
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.option.isCustom !== b.option.isCustom) return a.option.isCustom ? -1 : 1;
    return a.index - b.index;
  });

  return scored.map((item) => item.option);
}

export function applyTemplateMentionSelection(
  text: string,
  range: { start: number; end: number },
  option: TemplateMentionOption,
): { nextText: string; nextCaret: number } {
  const before = text.slice(0, range.start);
  const after = text.slice(range.end);
  const inserted = `@${option.id}`;
  const needsSpace = after.length === 0 || !/^\s/.test(after);
  const suffix = needsSpace ? ' ' : '';
  const nextText = `${before}${inserted}${suffix}${after}`;
  const nextCaret = before.length + inserted.length + suffix.length;
  return { nextText, nextCaret };
}

export function extractMentionedTemplates(
  text: string,
  storage?: Pick<Storage, 'getItem'>,
): TemplateMentionOption[] {
  if (!text || !text.includes('@')) return [];
  const options = listTemplateMentionOptions(storage);
  const byId = new Map(options.map((o) => [o.id.toLowerCase(), o]));
  const found: TemplateMentionOption[] = [];
  const seen = new Set<string>();
  const tokenRe = /(^|[\s("'[])@([a-zA-Z0-9][a-zA-Z0-9._:-]{1,64})(?=$|[\s,.;:!?)"'\]])/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text)) !== null) {
    const opt = byId.get(m[2].toLowerCase());
    if (opt && !seen.has(opt.id)) {
      seen.add(opt.id);
      found.push(opt);
    }
  }
  return found;
}

export function expandTemplateMentionsForDirector(
  fullPrompt: string,
  rawUserText: string,
  storage?: Pick<Storage, 'getItem'>,
): string {
  const mentioned = extractMentionedTemplates(rawUserText, storage);
  if (mentioned.length === 0) return fullPrompt;
  const lines = mentioned.map(
    (t) => `- templateId="${t.id}" ("${t.title}", ${t.badge}, ${t.formula}, ${t.nodeCount} node)`,
  );
  const block = [
    '[TEMPLATE_MENTION — GOOGLE FLOW]',
    'Người dùng đã gắn thẻ Mẫu quy trình có sẵn bằng @:',
    ...lines,
    'Hãy gọi inspect_workflow_template(templateId) để đọc đầy đủ prompt, cấu hình và bảng thành phần có thể thay đổi. Nếu người dùng chưa nêu rõ muốn đổi gì, hãy liệt kê ngắn gọn các thành phần có thể đổi để người dùng chọn; nếu đã nêu thay đổi, hãy gọi apply_workflow_template(templateId, { mode, variables, promptOverrides }) để giữ nguyên đúng khung Google Flow của mẫu và chỉ thay các thành phần được yêu cầu.',
  ].join('\n');
  return `${fullPrompt}\n\n${block}`;
}
