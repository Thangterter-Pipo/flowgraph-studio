/**
 * Deterministic repair for a pure arithmetic slip in an AI-authored intent:
 * intent.durationSeconds that disagrees with sum(shot durations) minus the
 * crossfade overlap. Shot durations are never changed (they come from the
 * action budget); only the declared total is aligned to the computed total.
 *
 * Fails closed (returns the input unchanged so parseVideoIntent reports
 * TIMELINE_DURATION_MISMATCH) when:
 *  - the user explicitly locked a total duration (CreativeBriefLock), or
 *  - the payload is malformed / mixes crossfade with other boundaries, or
 *  - the gap is large (likely missing/extra shots, not arithmetic).
 */
export interface TimelineReconcileResult {
  intent: unknown;
  reconciled?: { declaredSeconds: number; computedSeconds: number };
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isAbsent = (v: unknown): boolean => v === undefined || v === null || (typeof v === 'string' && !v.trim());

export function reconcileTimelineDuration(input: unknown, lockedTotalSeconds?: number): TimelineReconcileResult {
  if (!isRecord(input) || !Array.isArray(input.shots) || input.shots.length === 0) return { intent: input };
  const declared = input.durationSeconds;
  if (!isFiniteNumber(declared)) return { intent: input };
  const shots = input.shots;
  if (!shots.every((s) => isRecord(s) && isFiniteNumber(s.durationSeconds))) return { intent: input };
  const durations = shots.map((s) => (s as { durationSeconds: number }).durationSeconds);
  const crossCount = shots.slice(1).filter((s) => (s as { boundary?: unknown }).boundary === 'crossfade').length;
  if (crossCount > 0 && crossCount !== shots.length - 1) return { intent: input };
  let overlap = 0;
  if (crossCount > 0) {
    if (isAbsent(input.crossfadeSeconds)) overlap = 0.5;
    else if (isFiniteNumber(input.crossfadeSeconds)) overlap = input.crossfadeSeconds;
    else return { intent: input };
  }
  const sum = durations.reduce((acc, d) => acc + d, 0);
  const computed = Math.round((sum - crossCount * overlap) * 100) / 100;
  if (Math.abs(computed - declared) < 0.01) return { intent: input };
  if (lockedTotalSeconds !== undefined) return { intent: input };
  if (computed < 1 || computed > 180) return { intent: input };
  const tolerance = Math.max(4, declared * 0.2);
  if (Math.abs(computed - declared) > tolerance) return { intent: input };
  return {
    intent: { ...input, durationSeconds: computed },
    reconciled: { declaredSeconds: declared, computedSeconds: computed },
  };
}

/** Explicit user total-duration lock from CreativeBriefLock constraints (e.g. "30s", "30 giây"). */
export function lockedTotalDurationSeconds(
  lock: { constraints?: ReadonlyArray<{ category?: string; value?: string; locked?: boolean }> } | null | undefined,
): number | undefined {
  const constraint = lock?.constraints?.find((c) => c.category === 'duration' && c.locked !== false);
  const match = constraint?.value ? /(\d{1,3}(?:\.\d+)?)/.exec(constraint.value) : null;
  const seconds = match ? Number(match[1]) : NaN;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}
