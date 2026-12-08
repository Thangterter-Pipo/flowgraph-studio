import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BridgeInvocationError } from './studioBridgeTypes.js';

export const AUDIT_TOOL_NAMES = [
  'audit_post_message',
  'audit_wait_message',
  'audit_read_board',
  'audit_log_finding',
] as const;

export type AuditToolName = (typeof AUDIT_TOOL_NAMES)[number];
export type AuditMessageKind =
  | 'mission'
  | 'report'
  | 'question'
  | 'answer'
  | 'hotfix'
  | 'finding'
  | 'complete';
export type AuditFindingVerdict = 'PASS' | 'FAIL' | 'WARN' | 'BLOCKED';
export type AuditFindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface AuditBoardMessage {
  seq: number;
  id: string;
  timestamp: number;
  sender: string;
  recipient: string;
  kind: AuditMessageKind;
  phase?: string;
  message: string;
  data?: unknown;
  clientName?: string;
}

export interface AuditFindingRecord {
  findingId: string;
  timestamp: number;
  reporter: string;
  area: string;
  testCase: string;
  verdict: AuditFindingVerdict;
  severity: AuditFindingSeverity;
  details: string;
  evidence?: unknown;
}

export interface AuditFindingsSummary {
  total: number;
  pass: number;
  fail: number;
  warn: number;
  blocked: number;
}

export interface AuditWaitResult {
  success: true;
  timedOut: boolean;
  shuttingDown?: boolean;
  latestSeq: number;
  messages: AuditBoardMessage[];
  findingsSummary: AuditFindingsSummary;
  hint?: string;
}

interface PendingWaiter {
  findMatches: () => AuditBoardMessage[];
  resolve: (result: AuditWaitResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

type PersistedRecord =
  | { recordType: 'message'; entry: AuditBoardMessage }
  | { recordType: 'finding'; entry: AuditFindingRecord };

const MAX_IN_MEMORY_RECORDS = 500;
const MAX_STRING_CHARS = 12000;
const MAX_SANITIZE_DEPTH = 6;
const MESSAGE_KINDS: ReadonlySet<string> = new Set([
  'mission',
  'report',
  'question',
  'answer',
  'hotfix',
  'finding',
  'complete',
]);
const VERDICTS: ReadonlySet<string> = new Set(['PASS', 'FAIL', 'WARN', 'BLOCKED']);
const SEVERITIES: ReadonlySet<string> = new Set(['critical', 'high', 'medium', 'low', 'info']);

/**
 * Redacts tokens, bearer headers, and inline base64 media payloads before saving or returning audit data.
 */
export function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') {
    let cleaned = value
      .replace(/data:([^;\s]+);base64,[A-Za-z0-9+/=\s]{64,}/gi, '[data:$1 base64 redacted]')
      .replace(
        /\bBearer\s+(?:(?=[A-Za-z0-9._~+/=-]*[0-9._~+/=-])[A-Za-z0-9._~+/=-]{6,}|[A-Za-z0-9._~+/=-]{20,})/gi,
        'Bearer [REDACTED]',
      )
      .replace(/fgmcp_[A-Za-z0-9_-]+/g, 'fgmcp_[REDACTED]')
      .replace(/sk-[A-Za-z0-9_-]{12,}/g, 'sk-[REDACTED]')
      .replace(/AIza[A-Za-z0-9_-]{20,}/g, 'AIza[REDACTED]')
      .replace(/ya29\.[A-Za-z0-9._-]+/g, 'ya29.[REDACTED]');
    if (cleaned.length > MAX_STRING_CHARS) {
      cleaned = `${cleaned.slice(0, MAX_STRING_CHARS)}...[truncated]`;
    }
    return cleaned;
  }

  if (
    value === null
    || value === undefined
    || typeof value === 'number'
    || typeof value === 'boolean'
  ) {
    return value;
  }

  if (depth >= MAX_SANITIZE_DEPTH) {
    return '[nested truncated]';
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditValue(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeAuditValue(v, depth + 1);
    }
    return out;
  }

  return String(value);
}

function sanitizeString(value: unknown): string {
  return String(sanitizeAuditValue(typeof value === 'string' ? value : String(value ?? '')));
}

function normalizeParty(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toLowerCase();
  return trimmed || fallback;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/**
 * Shared in-process + JSONL audit message bus connecting external web MCP agents (e.g. Muse AI)
 * with local CLI/IDE agents (e.g. Antigravity) through the existing authenticated MCP HTTP transport.
 */
export class CoopAuditBus {
  private readonly persistFilePath: string | null;
  private messages: AuditBoardMessage[] = [];
  private findings: AuditFindingRecord[] = [];
  private waiters: Set<PendingWaiter> = new Set();
  private nextSeq = 1;
  private nextFindingNum = 1;

  constructor(options?: { persistFilePath?: string | null }) {
    if (options?.persistFilePath !== undefined) {
      this.persistFilePath = options.persistFilePath;
    } else if (process.env.MCP_AUDIT_LOG_PATH === 'memory') {
      this.persistFilePath = null;
    } else {
      const __dirname = dirname(fileURLToPath(import.meta.url));
      this.persistFilePath =
        process.env.MCP_AUDIT_LOG_PATH
        || resolve(__dirname, '../../../../.ai/events/mcp_coop_audit.jsonl');
    }
    this.restoreFromDisk();
  }

  public isAuditTool(name: string): name is AuditToolName {
    return (AUDIT_TOOL_NAMES as readonly string[]).includes(name);
  }

  public async handleTool(
    toolName: string,
    args: Record<string, unknown>,
    clientName = 'mcp-client',
  ): Promise<unknown> {
    switch (toolName) {
      case 'audit_post_message':
        return this.postMessage(args, clientName);
      case 'audit_wait_message':
        return this.waitForMessage(args);
      case 'audit_read_board':
        return this.readBoard(args);
      case 'audit_log_finding':
        return this.logFinding(args, clientName);
      default:
        throw new BridgeInvocationError('UNKNOWN_AUDIT_TOOL', `Unsupported audit tool: ${toolName}`);
    }
  }

  public close(): void {
    const latestSeq = Math.max(0, this.nextSeq - 1);
    const findingsSummary = this.getFindingsSummary();
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve({
        success: true,
        timedOut: true,
        shuttingDown: true,
        latestSeq,
        messages: [],
        findingsSummary,
      });
    }
    this.waiters.clear();
  }

  private getFindingsSummary(): AuditFindingsSummary {
    const summary: AuditFindingsSummary = {
      total: this.findings.length,
      pass: 0,
      fail: 0,
      warn: 0,
      blocked: 0,
    };
    for (const f of this.findings) {
      if (f.verdict === 'PASS') summary.pass += 1;
      else if (f.verdict === 'FAIL') summary.fail += 1;
      else if (f.verdict === 'WARN') summary.warn += 1;
      else if (f.verdict === 'BLOCKED') summary.blocked += 1;
    }
    return summary;
  }

  private restoreFromDisk(): void {
    if (!this.persistFilePath || !existsSync(this.persistFilePath)) return;
    try {
      const raw = readFileSync(this.persistFilePath, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as PersistedRecord;
          if (parsed.recordType === 'message' && parsed.entry && typeof parsed.entry.seq === 'number') {
            this.messages.push(parsed.entry);
            this.nextSeq = Math.max(this.nextSeq, parsed.entry.seq + 1);
          } else if (parsed.recordType === 'finding' && parsed.entry && parsed.entry.findingId) {
            this.findings.push(parsed.entry);
            const m = /^F-(\d+)$/.exec(parsed.entry.findingId);
            const parsedNum = m ? Number(m[1]) : this.nextFindingNum;
            this.nextFindingNum = Math.max(this.nextFindingNum, parsedNum + 1);
          }
        } catch {
          // Skip corrupted JSONL line without failing startup
        }
      }
      if (this.messages.length > MAX_IN_MEMORY_RECORDS) {
        this.messages = this.messages.slice(-MAX_IN_MEMORY_RECORDS);
      }
      if (this.findings.length > MAX_IN_MEMORY_RECORDS) {
        this.findings = this.findings.slice(-MAX_IN_MEMORY_RECORDS);
      }
    } catch {
      // Non-fatal: run purely in memory if JSONL is unreadable
    }
  }

  private persistRecord(record: PersistedRecord): void {
    if (!this.persistFilePath) return;
    try {
      mkdirSync(dirname(this.persistFilePath), { recursive: true });
      appendFileSync(this.persistFilePath, `${JSON.stringify(record)}\n`, 'utf8');
    } catch {
      // Never crash MCP tool handling on persistence failure
    }
  }

  private resetBoardStorage(): void {
    this.messages = [];
    this.findings = [];
    this.nextSeq = 1;
    this.nextFindingNum = 1;
    if (this.persistFilePath) {
      try {
        mkdirSync(dirname(this.persistFilePath), { recursive: true });
        writeFileSync(this.persistFilePath, '', 'utf8');
      } catch {
        // Non-fatal
      }
    }
  }

  private appendMessage(entry: AuditBoardMessage): void {
    this.messages.push(entry);
    if (this.messages.length > MAX_IN_MEMORY_RECORDS) {
      this.messages.shift();
    }
    this.persistRecord({ recordType: 'message', entry });
    this.notifyWaiters();
  }

  private notifyWaiters(): void {
    if (this.waiters.size === 0) return;
    const latestSeq = Math.max(0, this.nextSeq - 1);
    const findingsSummary = this.getFindingsSummary();
    for (const waiter of Array.from(this.waiters)) {
      const matches = waiter.findMatches();
      if (matches.length > 0) {
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        waiter.resolve({
          success: true,
          timedOut: false,
          latestSeq,
          messages: matches,
          findingsSummary,
        });
      }
    }
  }

  private postMessage(args: Record<string, unknown>, clientName: string) {
    const sender = normalizeParty(args.sender);
    if (!sender) {
      throw new BridgeInvocationError('INVALID_PARAMS', 'audit_post_message requires a non-empty "sender" string.');
    }
    if (typeof args.message !== 'string' || !args.message.trim()) {
      throw new BridgeInvocationError('INVALID_PARAMS', 'audit_post_message requires a non-empty "message" string.');
    }

    if (args.resetBoard === true) {
      this.resetBoardStorage();
    }

    const recipient = normalizeParty(args.recipient, 'all');
    const rawKind = typeof args.kind === 'string' ? args.kind.trim().toLowerCase() : 'report';
    const kind: AuditMessageKind = MESSAGE_KINDS.has(rawKind)
      ? (rawKind as AuditMessageKind)
      : 'report';
    const phase = typeof args.phase === 'string' && args.phase.trim() ? sanitizeString(args.phase.trim()) : undefined;

    const entry: AuditBoardMessage = {
      seq: this.nextSeq++,
      id: randomUUID(),
      timestamp: Date.now(),
      sender,
      recipient,
      kind,
      ...(phase ? { phase } : {}),
      message: sanitizeString(args.message),
      ...(args.data && typeof args.data === 'object' ? { data: sanitizeAuditValue(args.data) } : {}),
      clientName: sanitizeString(clientName),
    };

    this.appendMessage(entry);
    return {
      success: true,
      posted: entry,
      latestSeq: entry.seq,
    };
  }

  private waitForMessage(args: Record<string, unknown>): Promise<AuditWaitResult> {
    const afterSeq = clampInt(args.afterSeq, 0, Number.MAX_SAFE_INTEGER, 0);
    const excludeSender = normalizeParty(args.excludeSender);
    const forRecipient = normalizeParty(args.forRecipient);
    const timeoutMs = clampInt(args.timeoutMs, 1000, 45000, 25000);

    const findMatches = (): AuditBoardMessage[] =>
      this.messages.filter(
        (m) =>
          m.seq > afterSeq
          && (!excludeSender || m.sender !== excludeSender)
          && (!forRecipient || m.recipient === 'all' || m.recipient === forRecipient),
      );

    const immediate = findMatches();
    const latestSeq = Math.max(0, this.nextSeq - 1);
    const findingsSummary = this.getFindingsSummary();

    if (immediate.length > 0) {
      return Promise.resolve({
        success: true,
        timedOut: false,
        latestSeq,
        messages: immediate,
        findingsSummary,
      });
    }

    return new Promise<AuditWaitResult>((resolve) => {
      const waiter: PendingWaiter = {
        findMatches,
        resolve,
        timer: setTimeout(() => {
          this.waiters.delete(waiter);
          resolve({
            success: true,
            timedOut: true,
            latestSeq: Math.max(0, this.nextSeq - 1),
            messages: [],
            findingsSummary: this.getFindingsSummary(),
            hint: 'No new peer message within timeoutMs. Call audit_wait_message again with the same afterSeq to continue waiting.',
          });
        }, timeoutMs),
      };
      this.waiters.add(waiter);
    });
  }

  private readBoard(args: Record<string, unknown>) {
    const sinceSeq = clampInt(args.sinceSeq, 0, Number.MAX_SAFE_INTEGER, 0);
    const limit = clampInt(args.limit, 1, 200, 50);
    const includeFindings = args.includeFindings !== false;

    const filtered = this.messages.filter((m) => m.seq > sinceSeq);
    const slice = filtered.slice(-limit);

    return {
      success: true,
      latestSeq: Math.max(0, this.nextSeq - 1),
      totalMessages: this.messages.length,
      messages: slice,
      ...(includeFindings
        ? {
            findingsSummary: this.getFindingsSummary(),
            findings: [...this.findings],
          }
        : {}),
    };
  }

  private logFinding(args: Record<string, unknown>, clientName: string) {
    const reporter = normalizeParty(args.reporter);
    if (!reporter) {
      throw new BridgeInvocationError('INVALID_PARAMS', 'audit_log_finding requires a non-empty "reporter" string.');
    }
    const area = typeof args.area === 'string' && args.area.trim() ? sanitizeString(args.area.trim()) : 'general';
    const testCase = typeof args.testCase === 'string' && args.testCase.trim()
      ? sanitizeString(args.testCase.trim())
      : 'unspecified';
    const rawVerdict = typeof args.verdict === 'string' ? args.verdict.trim().toUpperCase() : 'WARN';
    const verdict: AuditFindingVerdict = VERDICTS.has(rawVerdict)
      ? (rawVerdict as AuditFindingVerdict)
      : 'WARN';
    const rawSeverity = typeof args.severity === 'string' ? args.severity.trim().toLowerCase() : 'info';
    const severity: AuditFindingSeverity = SEVERITIES.has(rawSeverity)
      ? (rawSeverity as AuditFindingSeverity)
      : 'info';
    const details = sanitizeString(typeof args.details === 'string' ? args.details : '');

    const finding: AuditFindingRecord = {
      findingId: `F-${String(this.nextFindingNum++).padStart(3, '0')}`,
      timestamp: Date.now(),
      reporter,
      area,
      testCase,
      verdict,
      severity,
      details,
      ...(args.evidence && typeof args.evidence === 'object' ? { evidence: sanitizeAuditValue(args.evidence) } : {}),
    };

    this.findings.push(finding);
    if (this.findings.length > MAX_IN_MEMORY_RECORDS) {
      this.findings.shift();
    }
    this.persistRecord({ recordType: 'finding', entry: finding });

    if (args.announceOnBoard !== false) {
      const boardEntry: AuditBoardMessage = {
        seq: this.nextSeq++,
        id: randomUUID(),
        timestamp: Date.now(),
        sender: reporter,
        recipient: 'all',
        kind: 'finding',
        phase: area,
        message: `[${finding.findingId}] [${finding.verdict}] (${area}) ${testCase}: ${details}`,
        data: { findingId: finding.findingId, verdict: finding.verdict, severity: finding.severity },
        clientName: sanitizeString(clientName),
      };
      this.appendMessage(boardEntry);
    }

    return {
      success: true,
      finding,
      findingsSummary: this.getFindingsSummary(),
      latestSeq: Math.max(0, this.nextSeq - 1),
    };
  }
}
