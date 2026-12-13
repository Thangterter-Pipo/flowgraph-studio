/**
 * Recover tool calls that some gateway/upstream models emit as plain text in
 * assistant content instead of structured `tool_calls` (Qwen-style XML
 * `<tool_call><function=NAME><parameter=KEY>VALUE</parameter></function></tool_call>`
 * or Hermes-style `<tool_call>{"name":"...","arguments":{...}}</tool_call>`).
 *
 * Only complete, well-formed blocks naming a tool that was actually offered in
 * this request are recovered; truncated blocks are ignored (never executed).
 * Recovered calls still pass through every normal tool gate and approval.
 */
export interface RecoveredToolCall {
  name: string;
  arguments: string;
}

export interface TextToolCallExtraction {
  calls: RecoveredToolCall[];
  remainingContent: string;
}

const TOOL_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

function coerceParameterValue(raw: string): unknown {
  const value = raw.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
  const trimmed = value.trim();
  if (/^true$/i.test(trimmed)) return true;
  if (/^false$/i.test(trimmed)) return false;
  if (/^(?:none|null)$/i.test(trimmed)) return null;
  if (/^[{["]/.test(trimmed) || /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }
  return value;
}

function parseXmlFunctionBlock(block: string, allowed: ReadonlySet<string>): RecoveredToolCall | undefined {
  const fn = /<function=([A-Za-z0-9_]+)>([\s\S]*?)<\/function>/.exec(block);
  if (!fn) return undefined;
  const name = fn[1];
  if (!TOOL_NAME_RE.test(name) || !allowed.has(name)) return undefined;
  const args: Record<string, unknown> = {};
  const paramRe = /<parameter=([A-Za-z0-9_]+)>([\s\S]*?)<\/parameter>/g;
  let match: RegExpExecArray | null;
  while ((match = paramRe.exec(fn[2])) !== null) {
    args[match[1]] = coerceParameterValue(match[2]);
  }
  return { name, arguments: JSON.stringify(args) };
}

function parseJsonBlock(block: string, allowed: ReadonlySet<string>): RecoveredToolCall | undefined {
  const trimmed = block.trim();
  if (!trimmed.startsWith('{')) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as { name?: unknown; arguments?: unknown; parameters?: unknown };
    const name = typeof parsed.name === 'string' ? parsed.name : '';
    if (!TOOL_NAME_RE.test(name) || !allowed.has(name)) return undefined;
    const rawArgs = parsed.arguments ?? parsed.parameters ?? {};
    const argsText = typeof rawArgs === 'string' ? rawArgs : JSON.stringify(rawArgs);
    return { name, arguments: argsText };
  } catch {
    return undefined;
  }
}

export function extractTextToolCalls(content: string | null | undefined, allowedToolNames: Iterable<string>): TextToolCallExtraction {
  const text = content ?? '';
  const allowed = new Set(allowedToolNames);
  if (!text || allowed.size === 0 || !/<tool_call>|<function=/.test(text)) {
    return { calls: [], remainingContent: text };
  }
  const calls: RecoveredToolCall[] = [];
  let remaining = text;
  const wrapped = /<tool_call>([\s\S]*?)<\/tool_call>/g;
  let match: RegExpExecArray | null;
  const consumed: string[] = [];
  while ((match = wrapped.exec(text)) !== null) {
    const inner = match[1];
    const call = parseXmlFunctionBlock(inner, allowed) ?? parseJsonBlock(inner, allowed);
    if (call) {
      calls.push(call);
      consumed.push(match[0]);
    }
  }
  if (calls.length === 0) {
    // Some models omit the outer <tool_call> wrapper or its closing tag.
    const bare = /<function=[A-Za-z0-9_]+>[\s\S]*?<\/function>/g;
    while ((match = bare.exec(text)) !== null) {
      const call = parseXmlFunctionBlock(match[0], allowed);
      if (call) {
        calls.push(call);
        consumed.push(match[0]);
      }
    }
  }
  for (const piece of consumed) remaining = remaining.replace(piece, '');
  remaining = remaining.replace(/<\/?tool_call>/g, '').trim();
  return { calls, remainingContent: remaining };
}
