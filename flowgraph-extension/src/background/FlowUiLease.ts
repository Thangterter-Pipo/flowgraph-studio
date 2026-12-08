export class FlowUiMutex {
  private tail: Promise<void> = Promise.resolve();

  async acquire(check: () => void = () => {}): Promise<() => void> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => { release = resolve; });
    const previous = this.tail;
    this.tail = previous.then(() => next, () => next);

    try {
      check();
      while (true) {
        let done = false;
        await Promise.race([
          previous.then(() => { done = true; }),
          new Promise((resolve) => setTimeout(resolve, 150)),
        ]);
        check();
        if (done) break;
      }
    } catch (error) {
      release();
      throw error;
    }

    let released = false;
    return () => {
      if (!released) {
        released = true;
        release();
      }
    };
  }
}

/** Owns the composer only while interacting with it, never while rendering. */
export class FlowUiLease {
  private release?: () => void;
  constructor(private readonly mutex: FlowUiMutex, private readonly check: () => void) {}
  async acquire(): Promise<void> {
    if (!this.release) this.release = await this.mutex.acquire(this.check);
    this.check();
  }
  yield(): void {
    this.release?.();
    this.release = undefined;
  }
}

/**
 * Coordinates generation admission across FlowGraph Studio runs:
 * - Exclusive calls (t2i, t2i batch, extend, interpolation, non-pipelined)
 *   require zero other active generations.
 * - Pipelined video calls (t2v, reference, i2v) may overlap their render-wait
 *   phase up to `maxPipelined` while still serializing the composer via FlowUiMutex.
 */
interface AdmissionWaiter {
  mode: 'exclusive' | 'pipelined';
  maxPipelined: number;
  granted: boolean;
  wake: () => void;
}

export class GenerationAdmissionGate {
  private exclusiveActive = false;
  private pipelinedCount = 0;
  private readonly waiters: AdmissionWaiter[] = [];

  isBusy(): boolean {
    return this.exclusiveActive || this.pipelinedCount > 0 || this.waiters.length > 0;
  }

  private normalizeLimit(maxPipelined: number): number {
    return Number.isFinite(maxPipelined) && maxPipelined >= 1 ? Math.floor(maxPipelined) : 1;
  }

  private canGrantHead(): boolean {
    const head = this.waiters[0];
    if (!head || this.exclusiveActive) return false;
    if (head.mode === 'exclusive') return this.pipelinedCount === 0;
    return this.pipelinedCount < head.maxPipelined;
  }

  private drainQueue(): void {
    while (this.waiters.length > 0 && this.canGrantHead()) {
      const next = this.waiters.shift()!;
      if (next.mode === 'exclusive') {
        this.exclusiveActive = true;
      } else {
        this.pipelinedCount += 1;
      }
      next.granted = true;
      next.wake();
    }
  }

  async acquireExclusive(check: () => void = () => {}): Promise<() => void> {
    check();
    if (this.waiters.length === 0 && !this.exclusiveActive && this.pipelinedCount === 0) {
      this.exclusiveActive = true;
    } else {
      let wake!: () => void;
      const woken = new Promise<void>((resolve) => { wake = resolve; });
      const waiter: AdmissionWaiter = { mode: 'exclusive', maxPipelined: 1, granted: false, wake };
      this.waiters.push(waiter);
      try {
        while (!waiter.granted) {
          await Promise.race([
            woken,
            new Promise<void>((resolve) => setTimeout(resolve, 100)),
          ]);
          check();
        }
      } catch (error) {
        if (waiter.granted) {
          this.exclusiveActive = false;
        } else {
          const idx = this.waiters.indexOf(waiter);
          if (idx >= 0) this.waiters.splice(idx, 1);
        }
        this.drainQueue();
        throw error;
      }
    }

    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.exclusiveActive = false;
        this.drainQueue();
      }
    };
  }

  async acquirePipelined(maxPipelined = 2, check: () => void = () => {}): Promise<() => void> {
    check();
    const limit = this.normalizeLimit(maxPipelined);
    if (this.waiters.length === 0 && !this.exclusiveActive && this.pipelinedCount < limit) {
      this.pipelinedCount += 1;
    } else {
      let wake!: () => void;
      const woken = new Promise<void>((resolve) => { wake = resolve; });
      const waiter: AdmissionWaiter = { mode: 'pipelined', maxPipelined: limit, granted: false, wake };
      this.waiters.push(waiter);
      try {
        while (!waiter.granted) {
          await Promise.race([
            woken,
            new Promise<void>((resolve) => setTimeout(resolve, 100)),
          ]);
          check();
        }
      } catch (error) {
        if (waiter.granted) {
          this.pipelinedCount = Math.max(0, this.pipelinedCount - 1);
        } else {
          const idx = this.waiters.indexOf(waiter);
          if (idx >= 0) this.waiters.splice(idx, 1);
        }
        this.drainQueue();
        throw error;
      }
    }

    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.pipelinedCount = Math.max(0, this.pipelinedCount - 1);
        this.drainQueue();
      }
    };
  }
}
