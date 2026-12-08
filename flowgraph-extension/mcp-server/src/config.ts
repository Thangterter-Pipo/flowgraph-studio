import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { LogLevel } from './logger.js';

export interface McpServerConfig {
  transport: 'stdio' | 'http';
  httpHost: string;
  httpPort: number;
  httpPath: string;
  bridgePath: string;
  bridgeUrl: string;
  authEnabled: boolean;
  authToken: string;
  requestTimeoutMs: number;
  allowedOrigins: string[];
  allowedMediaDir: string;
  auditLogPath: string;
  logLevel: LogLevel;
}

const ConfigSchema = z.object({
  transport: z.enum(['stdio', 'http']).default('stdio'),
  httpHost: z.string().trim().min(1).default('127.0.0.1'),
  httpPort: z.coerce.number().int().min(1).max(65535).default(3846),
  httpPath: z
    .string()
    .trim()
    .min(1)
    .transform((p) => (p.startsWith('/') ? p : `/${p}`))
    .default('/mcp'),
  bridgePath: z
    .string()
    .trim()
    .min(1)
    .transform((p) => (p.startsWith('/') ? p : `/${p}`))
    .default('/fge-mcp'),
  bridgeUrl: z.string().trim().default(''),
  authEnabled: z.boolean().default(false),
  authToken: z.string().trim().default(''),
  requestTimeoutMs: z.coerce.number().int().min(1000).max(600000).default(120000),
  allowedOrigins: z.array(z.string().trim().min(1)).default([]),
  allowedMediaDir: z.string().trim().default(''),
  auditLogPath: z.string().trim().default(''),
  logLevel: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export function parseEnvFileContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const withoutExport = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = withoutExport.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = withoutExport.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2)
      || (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t');
      }
    } else {
      const hashIdx = value.indexOf(' #');
      if (hashIdx >= 0) value = value.slice(0, hashIdx).trim();
    }
    result[key] = value;
  }
  return result;
}

function loadEnvFromDisk(envTarget: Record<string, string | undefined>): void {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(__dirname, '../.env'),
  ];
  const visited = new Set<string>();
  for (const candidate of candidates) {
    if (visited.has(candidate) || !existsSync(candidate)) continue;
    visited.add(candidate);
    try {
      const parsed = parseEnvFileContent(readFileSync(candidate, 'utf8'));
      for (const [k, v] of Object.entries(parsed)) {
        if (envTarget[k] === undefined) {
          envTarget[k] = v;
        }
      }
    } catch {
      // Never fail startup or pollute stdout if .env is unreadable.
    }
  }
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return fallback;
  const normalized = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

interface CliOverrides {
  transport?: string;
  httpHost?: string;
  httpPort?: string;
  httpPath?: string;
  bridgePath?: string;
  bridgeUrl?: string;
  authEnabled?: boolean;
  authToken?: string;
  allowedMediaDir?: string;
  logLevel?: string;
}

export function parseCliArgs(argv: string[]): CliOverrides {
  const out: CliOverrides = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    const [flag, inlineVal] = arg.includes('=')
      ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]
      : [arg, undefined];
    const nextVal = (): string | undefined => {
      if (inlineVal !== undefined) return inlineVal;
      const peek = argv[i + 1];
      if (peek !== undefined && !peek.startsWith('-')) {
        i += 1;
        return peek;
      }
      return undefined;
    };

    switch (flag) {
      case '--transport':
      case '-t':
        out.transport = nextVal();
        break;
      case '--host':
        out.httpHost = nextVal();
        break;
      case '--port':
      case '-p':
        out.httpPort = nextVal();
        break;
      case '--http-path':
        out.httpPath = nextVal();
        break;
      case '--bridge-path':
        out.bridgePath = nextVal();
        break;
      case '--bridge-url':
        out.bridgeUrl = nextVal();
        break;
      case '--auth-enabled':
        out.authEnabled = inlineVal !== undefined ? parseBool(inlineVal, true) : true;
        break;
      case '--no-auth':
        out.authEnabled = false;
        break;
      case '--auth-token':
        out.authToken = nextVal();
        break;
      case '--allowed-media-dir':
        out.allowedMediaDir = nextVal();
        break;
      case '--log-level':
        out.logLevel = nextVal();
        break;
      default:
        break;
    }
  }
  return out;
}

export function loadConfig(options?: {
  argv?: string[];
  env?: Record<string, string | undefined>;
  skipDotEnv?: boolean;
}): McpServerConfig {
  const env: Record<string, string | undefined> = { ...(options?.env ?? process.env) };
  if (!options?.skipDotEnv) {
    loadEnvFromDisk(env);
  }
  const cli = parseCliArgs(options?.argv ?? process.argv.slice(2));
  const rawAllowedOrigins = (env.MCP_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const parsed = ConfigSchema.safeParse({
    transport: cli.transport ?? (env.MCP_TRANSPORT || undefined),
    httpHost: cli.httpHost ?? (env.MCP_HTTP_HOST || undefined),
    httpPort: cli.httpPort ?? (env.MCP_HTTP_PORT || undefined),
    httpPath: cli.httpPath ?? (env.MCP_HTTP_PATH || undefined),
    bridgePath: cli.bridgePath ?? (env.MCP_BRIDGE_PATH || undefined),
    bridgeUrl: cli.bridgeUrl ?? (env.MCP_BRIDGE_URL || undefined),
    authEnabled: cli.authEnabled ?? parseBool(env.MCP_AUTH_ENABLED, false),
    authToken: cli.authToken ?? (env.MCP_AUTH_TOKEN || undefined),
    requestTimeoutMs: env.MCP_REQUEST_TIMEOUT_MS || undefined,
    allowedOrigins: rawAllowedOrigins,
    allowedMediaDir: cli.allowedMediaDir ?? (env.MCP_ALLOWED_MEDIA_DIR || undefined),
    auditLogPath: env.MCP_AUDIT_LOG_PATH || undefined,
    logLevel: cli.logLevel ?? (env.LOG_LEVEL || undefined),
  });

  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`).join('; ');
    throw new Error(`Invalid FlowGraph MCP configuration: ${details}`);
  }

  if (parsed.data.authEnabled && !parsed.data.authToken) {
    throw new Error(
      'Invalid FlowGraph MCP configuration: MCP_AUTH_ENABLED is true but MCP_AUTH_TOKEN is empty. Set MCP_AUTH_TOKEN or disable MCP_AUTH_ENABLED.',
    );
  }

  return parsed.data;
}
