export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_META_KEY_RE =
  /^(?:.*?(?:token|secret|password|apikey|api_key|authorization|cookie|recaptcha|bearer|credential|signed_?url)).*$/i;

let currentLevel: LogLevel = 'info';

export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
}

function redactMeta(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value
      .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
      .replace(/data:[^;]+;base64,[A-Za-z0-9+/=]+/gi, '[base64 redacted]');
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 3) return '[…]';
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => redactMeta(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_META_KEY_RE.test(k) ? '[REDACTED]' : redactMeta(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

function writeStderr(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[currentLevel]) return;
  const ts = new Date().toISOString();
  const safeMsg = typeof message === 'string'
    ? message.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    : String(message);
  const suffix = meta && Object.keys(meta).length > 0 ? ` ${JSON.stringify(redactMeta(meta))}` : '';
  process.stderr.write(`[${ts}] [flowgraph-mcp] [${level.toUpperCase()}] ${safeMsg}${suffix}\n`);
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => writeStderr('debug', message, meta),
  info: (message: string, meta?: Record<string, unknown>) => writeStderr('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => writeStderr('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => writeStderr('error', message, meta),
};

/**
 * In stdio transport mode, stdout is strictly reserved for JSON-RPC frames.
 * Redirect console.log/info/debug/warn to stderr so accidental third-party logs cannot corrupt protocol framing.
 */
export function installStdioConsoleGuard(): void {
  const redirect =
    (level: LogLevel) =>
    (...args: unknown[]): void => {
      const rendered = args
        .map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(redactMeta(arg))))
        .join(' ');
      writeStderr(level, rendered);
    };
  console.log = redirect('info');
  console.info = redirect('info');
  console.debug = redirect('debug');
  console.warn = redirect('warn');
  console.error = redirect('error');
}
