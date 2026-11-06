// modelKeyPolicy.ts — keep the provider model key consistent with the model the
// node shows. Live e2e 2026-10-31 01:48 (UTC+7): Draft forced abra_i2v_8s (Omni)
// on a "Veo 3.1 - Fast" I2V node; the batch route submitted Omni and Flow replied
// PUBLIC_ERROR_UNUSUAL_ACTIVITY. Never submit a model other than the node's.

export type ModelFamily = 'omni' | 'veo' | 'banana' | 'unknown';

export function modelFamilyOfKey(key: string | undefined): ModelFamily {
  const k = String(key ?? '').trim().toLowerCase();
  if (!k) return 'unknown';
  if (k.startsWith('abra_') || k.startsWith('omni_')) return 'omni';
  if (k.startsWith('veo_')) return 'veo';
  if (k.includes('banana') || k === 'narwhal') return 'banana';
  return 'unknown';
}

export function modelFamilyOfLabel(label: string | undefined): ModelFamily {
  const l = String(label ?? '').toLowerCase();
  if (!l.trim()) return 'unknown';
  if (/\bomni\b|\babra\b/.test(l)) return 'omni';
  if (/\bveo\b/.test(l)) return 'veo';
  if (/banana/.test(l)) return 'banana';
  return 'unknown';
}

/** True when the key clearly belongs to a different model family than the label. */
export function modelKeyContradictsLabel(key: string | undefined, label: string | undefined): boolean {
  const kf = modelFamilyOfKey(key);
  const lf = modelFamilyOfLabel(label);
  return kf !== 'unknown' && lf !== 'unknown' && kf !== lf;
}

/**
 * Draft may swap in a cheaper key only when it is the same model family as the
 * node (or the node has no explicit model). Otherwise the node's own key wins.
 */
export function resolveExecutorModelKey(input: {
  isDraft: boolean;
  draftKey: string;
  config: Record<string, unknown>;
}): string {
  const label = input.config.model !== undefined ? String(input.config.model) : undefined;
  const nodeKey = input.config.usageKey !== undefined ? String(input.config.usageKey) : undefined;
  if (input.isDraft && !modelKeyContradictsLabel(input.draftKey, label)) return input.draftKey;
  return String(nodeKey ?? label ?? input.draftKey);
}

/**
 * Real clip length to request. Flow's Veo 3.1 family is fixed at 8s (no duration
 * control; the registry lists only 8s), so Draft must not pretend it rendered 4s.
 * Variable-duration models (Omni) are clamped to 4s in Draft.
 */
export function resolveVideoDurationSeconds(input: {
  isDraft: boolean;
  config: Record<string, unknown>;
}): number | undefined {
  const raw = input.config.duration;
  const parsed = raw !== undefined ? Number.parseInt(String(raw), 10) : undefined;
  const configured = parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined;
  const label = String(input.config.model ?? '');
  if (/veo\s*3\.1/i.test(label)) return input.isDraft ? 8 : configured;
  if (!input.isDraft) return configured;
  return Math.min(configured ?? 4, 4);
}
