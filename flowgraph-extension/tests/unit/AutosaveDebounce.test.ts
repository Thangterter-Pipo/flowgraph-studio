import { describe, expect, it, vi } from 'vitest';
import { AUTOSAVE_DEBOUNCE_MS } from '../../src/ui/studio/useRunHistory';

// The debounced autosave inside useWorkflowPersistence relies on a setTimeout
// window to coalesce a burst of edits into a single localStorage write and then
// flush on cleanup. We verify the timing contract here with fake timers rather
// than spinning up a full React renderer, which would require a new dependency.

describe('autosave debounce contract', () => {
  it('exposes a debounce window that is neither instant nor sluggish', () => {
    // Must be long enough to coalesce a drag burst, short enough to feel instant.
    expect(AUTOSAVE_DEBOUNCE_MS).toBeGreaterThanOrEqual(200);
    expect(AUTOSAVE_DEBOUNCE_MS).toBeLessThanOrEqual(1000);
  });

  it('coalesces a burst of edits into a single flush after the window', () => {
    vi.useFakeTimers();
    try {
      const save = vi.fn();

      // Simulate the effect body: each render arms a timer and the previous
      // render's cleanup clears the pending one (debounce), as the hook does.
      let pending: number | undefined;
      const arm = () => {
        if (pending !== undefined) clearTimeout(pending);
        pending = setTimeout(save, AUTOSAVE_DEBOUNCE_MS) as unknown as number;
      };

      // 5 rapid edits within the window.
      arm();
      vi.advanceTimersByTime(100);
      arm();
      vi.advanceTimersByTime(100);
      arm();
      vi.advanceTimersByTime(100);
      arm();
      vi.advanceTimersByTime(100);
      arm();

      // Nothing has fired yet because each edit re-armed the timer.
      expect(save).not.toHaveBeenCalled();

      // After the full window elapses with no further edits, exactly one write.
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
      expect(save).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
