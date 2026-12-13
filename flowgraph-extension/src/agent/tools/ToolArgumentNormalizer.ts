import type { AgentTool } from '../types';

type Schema = { type?: string; properties?: Record<string, Schema>; items?: Schema; anyOf?: readonly Schema[] };
const MAX_JSON_CHARS = 250_000;
const MAX_DEPTH = 24;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const kind = (v: unknown) => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
export type NormalizedArguments =
  | { success: true; args: Record<string, unknown>; normalizedCount: number }
  | { success: false; error: 'INVALID_TOOL_ARGUMENT_TYPE'; argumentPath: string; expectedType: string; actualType: string; message: string };

class ArgumentTypeError extends Error {
  constructor(readonly path: string, readonly expected: string, readonly actual: string) {
    super(path + ' must be a JSON ' + expected + ', received ' + actual + '. Send a complete ' + expected + ', not prose or a JSON fragment.');
  }
}

/** Repair only JSON-encoded containers declared by the tool schema.
 * No defaults, inferred facts, numeric/boolean coercion, dropped fields or gate bypass.
 */
export function normalizeToolArguments(tool: AgentTool | undefined, args: Record<string, unknown>): NormalizedArguments {
  let normalizedCount = 0;
  const visit = (value: unknown, schema: Schema, path: string, depth: number): unknown => {
    if (depth > MAX_DEPTH) throw new ArgumentTypeError(path, 'bounded structure', 'excessive depth');
    const branches = schema.anyOf;
    if (branches?.length) {
      const direct = branches.find(s => s.type === kind(value));
      if (direct) return visit(value, direct, path, depth + 1);
      if (typeof value !== 'string' || branches.some(s => s.type === 'string')) return value;
      const trimmed = value.trim();
      const match = branches.find(s => s.type === (trimmed.startsWith('{') ? 'object' : trimmed.startsWith('[') ? 'array' : ''));
      return match ? visit(value, match, path, depth + 1) : value;
    }
    const type = schema.type;
    if (type !== 'object' && type !== 'array') return value;
    // Preserve optional null semantics for the existing domain validator.
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
      if (value.length > MAX_JSON_CHARS) throw new ArgumentTypeError(path, type, 'oversized string');
      try { value = JSON.parse(value); } catch { throw new ArgumentTypeError(path, type, 'invalid JSON string'); }
      normalizedCount++;
    }
    if (type === 'object') {
      if (!isObject(value)) throw new ArgumentTypeError(path, type, kind(value));
      if (!schema.properties) return value;
      return Object.fromEntries(Object.entries(value).map(([key, item]) =>
        [key, Object.prototype.hasOwnProperty.call(schema.properties, key)
          ? visit(item, schema.properties![key], path + '.' + key, depth + 1) : item]));
    }
    if (!Array.isArray(value)) throw new ArgumentTypeError(path, type, kind(value));
    return schema.items ? value.map((item, index) => visit(item, schema.items!, path + '[' + index + ']', depth + 1)) : value;
  };
  try {
    const normalized = tool ? visit(args, tool.function.parameters as Schema, 'arguments', 0) as Record<string, unknown> : args;
    return { success: true, args: normalized, normalizedCount };
  } catch (error) {
    if (!(error instanceof ArgumentTypeError)) throw error;
    return { success: false, error: 'INVALID_TOOL_ARGUMENT_TYPE', argumentPath: error.path,
      expectedType: error.expected, actualType: error.actual, message: error.message };
  }
}
