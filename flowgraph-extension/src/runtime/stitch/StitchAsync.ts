import { RuntimeError } from '../RuntimeError';

/** Task yield permits queued user cancellation (a microtask yield does not). */
export async function stitchYield(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let channel: MessageChannel | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      if (channel) {
        channel.port1.onmessage = null;
        channel.port1.close();
        channel.port2.close();
      }
      if (timer !== undefined) clearTimeout(timer);
      if (error !== undefined) reject(error); else resolve();
    };
    const abort = () => finish(new RuntimeError('CANCELLED', 'Stitch was cancelled.'));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    try {
      const scheduler = (globalThis as typeof globalThis & { scheduler?: { yield?: () => Promise<void> } }).scheduler;
      if (typeof scheduler?.yield === 'function') {
        // Keep the native receiver; observe late rejection even after external abort.
        scheduler.yield().then(() => finish(), error => finish(error));
      } else if (typeof MessageChannel === 'function') {
        channel = new MessageChannel();
        channel.port1.onmessage = () => finish();
        channel.port2.postMessage(undefined);
      } else {
        // Compatibility only: nested timers may be throttled in hidden documents.
        timer = setTimeout(() => finish(), 0);
      }
    } catch (error) { finish(error); }
  });
  if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
}

/** Observes even a pre-aborted promise. Late resource results can be reclaimed. */
export function stitchWait<T>(promise: Promise<T>, signal?: AbortSignal, timeoutMs = 15_000, onLate?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error: unknown, value?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (error !== undefined) reject(error); else resolve(value as T);
    };
    const abort = () => finish(new RuntimeError('CANCELLED', 'Stitch was cancelled.'));
    promise.then((value) => {
      if (settled) { try { onLate?.(value); } catch { /* cleanup must not reject */ } }
      else if (signal?.aborted) { abort(); try { onLate?.(value); } catch { /* cleanup */ } }
      else finish(undefined, value);
    }, (error) => finish(error));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    else timer = setTimeout(() => finish(new RuntimeError('TIMEOUT', 'Stitch media operation timed out.')), timeoutMs);
  });
}
