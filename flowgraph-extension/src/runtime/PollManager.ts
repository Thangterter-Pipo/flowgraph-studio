// PollManager (FG-0801) — polls provider job status with interval + backoff, supports
// abort and timeout. Provider statuses are mapped to normalized terminal states.

export type PollStatus = 'ACTIVE' | 'SUCCESSFUL' | 'FAILED' | 'CANCELED' | 'UNKNOWN';

export interface PollProbe {
  status: PollStatus;
  progress?: number;
  errorMessage?: string;
  data?: unknown;
}

export interface PollOptions {
  intervalMs?: number;
  maxWaitMs?: number;
  backoffFactor?: number;
  abortSignal?: AbortSignal;
}

const DEFAULT_INTERVAL_MS = 2_500;
const DEFAULT_MAX_WAIT_MS = 15 * 60_000;
const DEFAULT_BACKOFF = 1.0;

const TERMINAL: ReadonlySet<PollStatus> = new Set(['SUCCESSFUL', 'FAILED', 'CANCELED']);

export class PollManager {
  private readonly intervalMs: number;
  private readonly maxWaitMs: number;
  private readonly backoffFactor: number;

  constructor(options: PollOptions = {}) {
    const rawInterval = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    const rawMaxWait = options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
    const rawBackoff = options.backoffFactor ?? DEFAULT_BACKOFF;
    this.intervalMs = Math.max(1, Number.isFinite(rawInterval) ? rawInterval : DEFAULT_INTERVAL_MS);
    this.maxWaitMs = Math.max(0, Number.isFinite(rawMaxWait) ? rawMaxWait : DEFAULT_MAX_WAIT_MS);
    this.backoffFactor = Number.isFinite(rawBackoff) && rawBackoff > 1 ? rawBackoff : 1;
  }

  async untilTerminal(probe: () => Promise<PollProbe>, context: { abortSignal?: AbortSignal } = {}): Promise<PollProbe> {
    const signal = context.abortSignal;
    const started = Date.now();
    let interval = this.intervalMs;

    for (;;) {
      if (signal?.aborted) throw abortError();
      const result = await probeWithAbort(probe, signal);
      if (signal?.aborted) throw abortError();
      if (TERMINAL.has(result.status) || Date.now() - started >= this.maxWaitMs) {
        return Date.now() - started >= this.maxWaitMs && !TERMINAL.has(result.status)
          ? { status: 'UNKNOWN', errorMessage: `Polling timed out after ${this.maxWaitMs}ms` }
          : result;
      }
      await sleep(interval, signal);
      interval = Math.min(interval * (this.backoffFactor > 1 ? this.backoffFactor : 1), this.maxWaitMs);
    }
  }
}

function invokeProbe(probe: () => Promise<PollProbe>): Promise<PollProbe> {
  try {
    return probe();
  } catch (error) {
    return Promise.reject(error);
  }
}

function probeWithAbort(probe: () => Promise<PollProbe>, signal?: AbortSignal): Promise<PollProbe> {
  const probePromise = invokeProbe(probe);
  if (!signal) return probePromise;
  if (signal.aborted) {
    probePromise.catch(() => undefined);
    return Promise.reject(abortError());
  }
  return new Promise<PollProbe>((resolve, reject) => {
    const onAbort = () => {
      probePromise.catch(() => undefined);
      reject(abortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    probePromise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function abortError(): Error & { code: string; retryable: boolean } {
  const error = new Error('Polling aborted') as Error & { code: string; retryable: boolean };
  error.code = 'CANCELLED';
  error.retryable = false;
  return error;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(abortError());
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
