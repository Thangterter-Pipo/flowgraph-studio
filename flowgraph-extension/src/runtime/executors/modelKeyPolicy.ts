// modelKeyPolicy.ts — keep the provider model key consistent with the model the
// node shows. Live e2e 2026-10-31 01:48 (UTC+7): Draft forced abra_i2v_8s (Omni)
// on a "Veo 3.1 - Fast" I2V node; the batch route submitted Omni and Flow replied
// PUBLIC_ERROR_UNUSUAL_ACTIVITY. Never submit a model other than the node's.

export type ModelFamily = 'omni' | 'veo' | 'banana' | 'unknown';

export function modelFamilyOfKey(key: string | undefined): ModelFamily {
  const k = String(key ?? '').trim().toLowerCase();
  if (!k) return 'unknown';
  if (k.startsWith('abra_') || k.startsWith('omni_') || k.startsWith('veo_omni_flash_')) return 'omni';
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
  // Omni Length is user-selected (3..15 sec), including Draft mode.
  if (nodeKey && modelFamilyOfLabel(label) === 'omni') {
    const duration = resolveVideoDurationSeconds({ isDraft: input.isDraft, config: input.config });
    if (duration && /^(?:abra_(?:t2v|i2v|r2v)|veo_omni_flash)_\d+s$/.test(nodeKey)) {
      return nodeKey.replace(/_\d+s$/, '_' + duration + 's');
    }
  }
  // A cross-family draft key must never override a selected Omni model even
  // when the node has not yet been normalized to a registry usageKey.
  if (modelFamilyOfLabel(label) === 'omni' && !nodeKey) {
    const dur = resolveVideoDurationSeconds({ isDraft: input.isDraft, config: input.config });
    if (/^abra_(?:t2v|i2v|r2v)_\d+s$/i.test(input.draftKey) && dur) {
      return input.draftKey.replace(/_\d+s$/, '_' + dur + 's');
    }
    return label || 'Omni 1.2 Flash';
  }
  if (input.isDraft && !modelKeyContradictsLabel(input.draftKey, label)) return input.draftKey;
  return String(nodeKey ?? label ?? input.draftKey);
}

/** Parse an optional integer scalar (duration, batchCount), returning undefined on empty/non-finite values. */
export function parseOptionalInt(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const text = String(raw).trim().replace(/^x/i, '');
  if (!text) return undefined;
  const parsed = Number.parseInt(text, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Parse an optional integer seed without coercing empty string `""` to `0`. */
export function parseOptionalSeed(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') return Number.isInteger(raw) ? raw : undefined;
  const text = String(raw).trim();
  if (!text || !/^-?\d+$/.test(text)) return undefined;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

/** Selected Omni 1.2 Length is preserved in every quality mode. */
export function resolveVideoDurationSeconds(input: {
  isDraft: boolean;
  config: Record<string, unknown>;
}): number | undefined {
  const configured = parseOptionalInt(input.config.duration);
  const label = String(input.config.model ?? '');
  if (/veo\s*3\.1/i.test(label)) return input.isDraft ? 8 : configured;
  if (/omni/i.test(label)) return configured ?? 3;
  if (!input.isDraft) return configured;
  return Math.min(configured ?? 4, 4);
}
