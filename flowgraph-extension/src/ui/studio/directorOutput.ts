/** Compact, safe and user-facing AI output utilities. */
import { t, type AppLanguage } from '../i18n/i18n';
function stripAnsiAndControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0x1b && input[i + 1] === '[') {
      let j = i + 2;
      while (j < input.length && ((input.charCodeAt(j) >= 0x30 && input.charCodeAt(j) <= 0x39) || input[j] === ';')) {
        j += 1;
      }
      if (j < input.length && input[j] === 'm') {
        i = j;
        continue;
      }
    }
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      continue;
    }
    out += input[i];
  }
  return out;
}

export function normalizeDirectorOutput(value: unknown, error = false, lang?: AppLanguage): string {
  let text = stripAnsiAndControlChars(String(value ?? '')).replace(/\r\n?/g, '\n').trim();
  if (!text) {
    return error
      ? t('Không thể hoàn thành yêu cầu. Bạn có thể thử lại.', 'Unable to complete the request. Please try again.', undefined, lang)
      : t('Không có nội dung phản hồi.', 'No response content.', undefined, lang);
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const keys = Object.keys(parsed);
      const candidate = ['answer', 'response', 'content', 'summary'].find(k => typeof parsed[k] === 'string');
      if (candidate && keys.every(k => [candidate, 'status', 'success', 'finish_reason'].includes(k))) {
        text = String(parsed[candidate]).trim();
      }
    } catch { /* Meaningful JSON examples remain unchanged. */ }
  }
  if (error) {
    if (/Agent chưa xác minh đồ thị bằng validate_graph|Agent đã thao tác trên đồ thị nhưng chưa xác minh bằng validate_graph/i.test(text)) {
      return t(
        'Thao tác trên workflow chưa được xác minh. Hãy thử lại hoặc yêu cầu AI kiểm tra workflow.',
        'Workflow changes have not been verified yet. Please retry or ask AI to validate the workflow.',
        undefined,
        lang,
      );
    }
    text = text.replace(/\bfg-[a-z-]+-[a-z0-9]+\b/gi, '').replace(/^\s*(?:error|lỗi)\s*:\s*/i, '').trim();
  }
  let inCode=false,blank=0;
  return text.split('\n').filter(line=>{
    if(/^\s*\x60{3}/.test(line)){inCode=!inCode;blank=0;return true;}
    if(inCode)return true;
    blank=line.trim()?0:blank+1;
    return blank<=1;
  }).join('\n');
}

// Streaming text is intentionally literal until the final Markdown arrives.
// No speculative JSON parsing, fence closing, trim, or fallback messages.
export function normalizeDirectorStreamText(text:string):string{return stripAnsiAndControlChars(text).replace(/\r\n?/g,'\n');}

export type DirectorTextBlock = { kind: 'paragraph' | 'heading' | 'list' | 'ordered' | 'code' | 'table' | 'quote' | 'divider'; lines: string[]; language?:string };
export function directorTableCells(line:string):string[]{
 const text=line.trim().replace(/^\|/,'').replace(/(?<!\\)\|$/,'');
 return text.split(/(?<!\\)\|/).map(cell=>cell.trim().replace(/\\\|/g,'|'));
}
function tableSeparator(line:string):boolean{
 const cells=directorTableCells(line);return cells.length>1&&cells.every(c=>/^:?-{3,}:?$/.test(c));
}
export function parseDirectorText(value: string): DirectorTextBlock[] {
  const lines = value.replace(/\r\n?/g, '\n').split('\n');
  const blocks: DirectorTextBlock[] = [];
  let code: string[] | null = null;
  let language:string|undefined;
  let current: DirectorTextBlock | null = null;
  const flush = () => { if (current) blocks.push(current); current = null; };
  const ensure=(kind:DirectorTextBlock['kind']):DirectorTextBlock=>{if(current?.kind!==kind){flush();current={kind,lines:[]};}return current!;};
  for (let i=0;i<lines.length;i++) {
    const line=lines[i];
    if (/^\s*\x60{3}/.test(line)) {
      if (code) { blocks.push({kind:'code',lines:code,language}); code=null; language=undefined; }
      else { flush(); code=[]; language=/^\s*\x60{3}\s*([\w+.#-]{1,24})\s*$/.exec(line)?.[1]; }
      continue;
    }
    if (code) { code.push(line); continue; }
    const trimmed = line.trim();
    if (!trimmed) { flush(); continue; }
    if(trimmed.includes('|')&&i+1<lines.length&&tableSeparator(lines[i+1])&&directorTableCells(line).length===directorTableCells(lines[i+1]).length){
      flush();const table=[line];i++;
      while(i+1<lines.length&&lines[i+1].includes('|')&&directorTableCells(lines[i+1]).length===directorTableCells(line).length)table.push(lines[++i]);
      blocks.push({kind:'table',lines:table});continue;
    }
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)){flush();blocks.push({kind:'divider',lines:[]});continue;}
    if (/^>\s?/.test(trimmed)){ensure('quote').lines.push(trimmed.replace(/^>\s?/,''));continue;}
    const heading = /^#{1,6}\s+(.+)$/.exec(trimmed);
    if (heading) { flush(); blocks.push({kind:'heading',lines:[heading[1]]}); continue; }
    const bullet = /^(?:[-*•]\s+|\d+[.)]\s+)(.+)$/.exec(trimmed);
    if (bullet) {
      const kind=/^\d+[.)]\s+/.test(trimmed)?'ordered':'list';
      ensure(kind).lines.push(bullet[1]);
      continue;
    }
    ensure('paragraph').lines.push(line);
  }
  flush();
  if (code) blocks.push({kind:'code',lines:code,language});
  return blocks;
}
