// Priority + deadline-aware serial queue for Flow tab video resolution.
// Prevents background thumbnail refreshes from starving Stitch / explicit
// downloads or running zombie Flow navigations after their callers timed out.

export interface VideoResolveQueueOptions {
  /** Lower number = higher priority. 0 = Stitch / explicit download, 1 = background preview. */
  priority?: number;
  /** Optional wall-clock deadline (Date.now() ms). Expired queued tasks abort in 0ms. */
  deadlineMs?: number;
}

interface QueueEntry {
  priority: number;
  seq: number;
  deadlineMs?: number;
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

function makeQueueExpiredError(): Error & { code: string; retryable: boolean } {
  const err = new Error('Queued video resolution expired before acquiring the Flow tab.') as Error & {
    code: string;
    retryable: boolean;
  };
  err.code = 'TIMEOUT';
  err.retryable = true;
  return err;
}

export class VideoResolveQueue {
  private readonly waiting: QueueEntry[] = [];
  private active = false;
  private seq = 0;

  enqueue<T>(run: () => Promise<T>, options: VideoResolveQueueOptions = {}): Promise<T> {
    const priority = options.priority ?? 0;
    const deadlineMs = options.deadlineMs;
    return new Promise<T>((resolve, reject) => {
      const entry: QueueEntry = {
        priority,
        seq: ++this.seq,
        deadlineMs,
        run,
        resolve: resolve as (value: unknown) => void,
        reject,
      };
      // Insert in priority order (FIFO within the same priority).
      let insertAt = this.waiting.length;
      for (let i = 0; i < this.waiting.length; i += 1) {
        if (entry.priority < this.waiting[i].priority) {
          insertAt = i;
          break;
        }
      }
      this.waiting.splice(insertAt, 0, entry);
      this.drain();
    });
  }

  pendingCount(priority?: number): number {
    if (priority === undefined) return this.waiting.length;
    return this.waiting.filter((item) => item.priority === priority).length;
  }

  private drain(): void {
    if (this.active) return;
    while (this.waiting.length > 0) {
      const next = this.waiting.shift()!;
      if (next.deadlineMs !== undefined && Date.now() >= next.deadlineMs) {
        next.reject(makeQueueExpiredError());
        continue;
      }
      this.active = true;
      Promise.resolve()
        .then(() => next.run())
        .then(
          (value) => next.resolve(value),
          (error) => next.reject(error),
        )
        .finally(() => {
          this.active = false;
          this.drain();
        });
      return;
    }
  }
}
