// flowGeneratePacer.ts — Local self-pacing & adaptive cooldown for Google Flow
// generate submissions (informed by coldbricks/flow-fixer velocity findings).
// Never bypasses reCAPTCHA or anti-abuse checks; it spaces out outgoing user
// workflow submissions so normal workflows do not trigger burst velocity flags.

export const PACE_CALM_MS = 4_500;
export const PACE_MOLASSES_MS = 9_000;
export const POST_COMPLETE_CALM_MS = 3_500;
export const POST_COMPLETE_MOLASSES_MS = 8_000;
export const PACE_JITTER_CALM_MS = 2_000;
export const PACE_JITTER_MOLASSES_MS = 3_000;
export const SOFT_DOWNSHIFT_TTL_MS = 10 * 60_000;
// No time-based lock on new user-initiated runs after a provider refusal (matches
// the original FlowGraph behavior). The in-flight run still stops immediately,
// queued work captured before the refusal is rejected via refusalEpoch, and the
// next 10 minutes use the slower Molasses spacing. Callers may opt into a hold.
export const HARD_HOLD_MS = 0;

const PACER_STORAGE_KEY = 'flowgraph_generate_pacer_v1';

interface FlowPacerState {
  lastSubmitAt: number;
  lastCompleteAt?: number;
  downshiftedUntil: number;
  blockedUntil: number;
  refusalEpoch: number;
}

export interface FlowPacerStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

function sessionStorageAdapter(): FlowPacerStorage | undefined {
  try {
    return typeof chrome !== 'undefined' ? chrome.storage?.session : undefined;
  } catch {
    return undefined;
  }
}

export interface FlowPacerOptions {
  storage?: FlowPacerStorage;
  calmGapMs?: number;
  molassesGapMs?: number;
  postCompleteCalmMs?: number;
  postCompleteMolassesMs?: number;
  calmJitterMs?: number;
  molassesJitterMs?: number;
  downshiftTtlMs?: number;
  hardHoldMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

const LOCAL_HOLD_RE = /LOCAL_GENERATION_HOLD|local generation hold/i;
const HARD_UNUSUAL_RE = /PUBLIC_ERROR_UNUSUAL_ACTIVITY|TOO_MUCH_TRAFFIC|hoạt động bất thường|tiện ích trình duyệt sửa đổi trang|unusual activity/i;
const SOFT_THROTTLE_RE = /USER_REQUESTS_THROTTLED|RESOURCE_EXHAUSTED|\bhttp429\b|\b429\b|QUOTA|hạn mức|rate.?limit/i;

export class FlowGeneratePacer {
  private readonly calmGapMs: number;
  private readonly molassesGapMs: number;
  private readonly postCompleteCalmMs: number;
  private readonly postCompleteMolassesMs: number;
  private readonly calmJitterMs: number;
  private readonly molassesJitterMs: number;
  private readonly downshiftTtlMs: number;
  private readonly hardHoldMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;

  private lastSubmitAt = 0;
  private lastCompleteAt = 0;
  private downshiftedUntil = 0;
  private blockedUntil = 0;
  private refusalEpoch = 0;
  private readonly storage?: FlowPacerStorage;
  private ready?: Promise<void>;
  private writeQueue: Promise<void> = Promise.resolve();
  private hydrated = false;

  /** Hydrate once before admitting any generation in a new worker. */
  ensureReady(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        try {
          if (!this.storage) return;
          const result = await this.storage.get(PACER_STORAGE_KEY);
          const stored = result[PACER_STORAGE_KEY];
          if (!stored || typeof stored !== 'object') return;
          const state = stored as Partial<FlowPacerState>;
          for (const key of ['lastSubmitAt', 'lastCompleteAt', 'downshiftedUntil', 'blockedUntil', 'refusalEpoch'] as const) {
            const value = state[key];
            if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
              this[key] = value;
            }
          }
        } catch { /* session storage is best-effort */ }
        finally { this.hydrated = true; }
      })();
    }
    return this.ready;
  }

  private persist(): Promise<void> {
    if (!this.storage) return Promise.resolve();
    const snapshot: FlowPacerState = {
      lastSubmitAt: this.lastSubmitAt,
      ...(this.lastCompleteAt > 0 ? { lastCompleteAt: this.lastCompleteAt } : {}),
      downshiftedUntil: this.downshiftedUntil,
      blockedUntil: this.blockedUntil,
      refusalEpoch: this.refusalEpoch,
    };
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        await this.storage?.set({ [PACER_STORAGE_KEY]: snapshot });
      } catch { /* keep the in-memory state when storage is unavailable */ }
    });
    return this.writeQueue;
  }

  private updateState(update: () => void): Promise<void> {
    // A caller may record an event before the first admission; never overwrite
    // a stored refusal with an unhydrated zero snapshot.
    if (this.storage && !this.hydrated) {
      return this.ensureReady().then(() => this.updateState(update));
    }
    update();
    return this.persist();
  }

  /** Record the timestamp at the real submission, not only the turn reservation. */
  recordSubmit(): Promise<void> {
    const submittedAt = this.now();
    return this.updateState(() => { this.lastSubmitAt = submittedAt; });
  }

  /** Record when a provider generation finished so consecutive sequential nodes still breathe. */
  recordComplete(): Promise<void> {
    const completedAt = this.now();
    return this.updateState(() => { this.lastCompleteAt = completedAt; });
  }

  /** Reject queued work after a hard refusal; never replay it when the cooldown ends. */
  admissionCheck(): () => void {
    const epoch = this.refusalEpoch;
    return () => {
      const now = this.now();
      if (epoch !== this.refusalEpoch || now < this.blockedUntil) {
        const remainingSec = Math.max(0, Math.ceil((this.blockedUntil - now) / 1000));
        const suffix = remainingSec > 0 ? ` (${remainingSec}s remaining)` : '';
        throw Object.assign(new Error(`LOCAL_GENERATION_HOLD: local generation hold${suffix}; inspect Google Flow before a new run.`), {
          code: 'USER_ACTION_REQUIRED', reason: 'LOCAL_GENERATION_HOLD', retryable: false,
        });
      }
    };
  }
  private turnQueue: Promise<void> = Promise.resolve();

  constructor(options: FlowPacerOptions = {}) {
    const deterministicClock = options.now !== undefined || options.sleep !== undefined;
    this.storage = options.storage ?? sessionStorageAdapter();
    this.calmGapMs = options.calmGapMs ?? PACE_CALM_MS;
    this.molassesGapMs = options.molassesGapMs ?? PACE_MOLASSES_MS;
    this.postCompleteCalmMs = options.postCompleteCalmMs ?? POST_COMPLETE_CALM_MS;
    this.postCompleteMolassesMs = options.postCompleteMolassesMs ?? POST_COMPLETE_MOLASSES_MS;
    this.calmJitterMs = options.calmJitterMs ?? (deterministicClock ? 0 : PACE_JITTER_CALM_MS);
    this.molassesJitterMs = options.molassesJitterMs ?? (deterministicClock ? 0 : PACE_JITTER_MOLASSES_MS);
    this.downshiftTtlMs = options.downshiftTtlMs ?? SOFT_DOWNSHIFT_TTL_MS;
    this.hardHoldMs = options.hardHoldMs ?? HARD_HOLD_MS;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? (() => Math.random());
  }

  /** Current minimum spacing between consecutive generate submissions. */
  currentGapMs(): number {
    return this.now() < this.downshiftedUntil ? this.molassesGapMs : this.calmGapMs;
  }

  /** Current minimum breathing room after a node finishes before the next node starts. */
  currentPostCompleteGapMs(): number {
    return this.now() < this.downshiftedUntil ? this.postCompleteMolassesMs : this.postCompleteCalmMs;
  }

  private sampleJitterMs(): number {
    const maxJitter = this.now() < this.downshiftedUntil ? this.molassesJitterMs : this.calmJitterMs;
    if (maxJitter <= 0) return 0;
    const raw = this.random();
    const clamped = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
    return Math.floor(clamped * maxJitter);
  }

  /** Wait until it is safe to submit the next generate request, preserving abort checks. */
  async waitTurn(checkAborted?: () => void): Promise<number> {
    await this.ensureReady();
    const checkAdmission = this.admissionCheck();
    const check = () => { checkAborted?.(); checkAdmission(); };
    let waitedMs = 0;
    const prev = this.turnQueue;
    let release!: () => void;
    this.turnQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await prev.catch(() => undefined);
      check();
      const now = this.now();
      const submitRemaining = this.lastSubmitAt > 0
        ? Math.max(0, this.currentGapMs() - (now - this.lastSubmitAt))
        : 0;
      const completeRemaining = this.lastCompleteAt > 0
        ? Math.max(0, this.currentPostCompleteGapMs() - (now - this.lastCompleteAt))
        : 0;
      const baseWait = Math.max(submitRemaining, completeRemaining);
      if (baseWait > 0) {
        waitedMs = baseWait + this.sampleJitterMs();
        const CHUNK_MS = 250;
        let remaining = waitedMs;
        while (remaining > 0) {
          check();
          const step = Math.min(remaining, CHUNK_MS);
          await this.sleep(step);
          remaining -= step;
        }
        check();
      }
      check();
      await this.recordSubmit();
      check();
      return waitedMs;
    } finally {
      release();
    }
  }

  /** Auto-downshift to Molasses (~9s) spacing when Flow signals soft throttle or hard gate. */
  observeError(error: unknown): Promise<void> {
    const message = error instanceof Error
      ? `${String((error as { code?: unknown }).code ?? '')} ${String((error as { reason?: unknown }).reason ?? '')} ${error.message}`
      : String(error ?? '');
    // Never treat our own local hold rejection as a fresh provider refusal
    // (otherwise queued/retried calls would endlessly extend blockedUntil).
    if (LOCAL_HOLD_RE.test(message)) return Promise.resolve();
    const hardRefusal = HARD_UNUSUAL_RE.test(message);
    if (!hardRefusal && !SOFT_THROTTLE_RE.test(message)) return Promise.resolve();
    const now = this.now();
    const downshiftUntil = now + this.downshiftTtlMs;
    const holdUntil = now + this.hardHoldMs;
    return this.updateState(() => {
      if (hardRefusal) {
        this.refusalEpoch += 1;
        this.blockedUntil = Math.max(this.blockedUntil, holdUntil);
      }
      this.downshiftedUntil = Math.max(this.downshiftedUntil, downshiftUntil);
    });
  }

  /** Reset pacing state (intended for tests). */
  reset(): Promise<void> {
    return this.updateState(() => {
      this.lastSubmitAt = 0;
      this.lastCompleteAt = 0;
      this.downshiftedUntil = 0;
      this.blockedUntil = 0;
      this.refusalEpoch += 1;
    });
  }
}

export const flowGeneratePacer = new FlowGeneratePacer();
