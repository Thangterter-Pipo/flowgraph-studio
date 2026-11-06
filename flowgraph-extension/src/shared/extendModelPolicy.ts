// extendModelPolicy.ts — what FlowGraph accepts as the committed model for an
// Extend / Edit Video request.
//
// Live e2e 2026-10-31 (UTC+7): Flow's Extend editor only offered/committed
// "Veo 3.1 - Lite" (usage key veo_3_1_extension_lite) while the node asked for
// "Veo 3.1 - Fast", so FlowGraph failed closed before submitting. A manual Extend
// in Flow and FlowGraph's own run-2 Extend both sent veo_3_1_extension_lite and
// were accepted. Lite is therefore the Extend default, and a Lite chip is accepted
// when Flow does not offer the requested model for Extend. Anything else (Omni,
// Quality, unreadable chip, or the requested model *is* offered but did not
// commit) still fails closed with a Vietnamese explanation.
import { composerChipMatchesRequestedModel, flowModelOptionMatchesRequested } from './generationPreflight';

export const EXTEND_DEFAULT_MODEL_LABEL = 'Veo 3.1 - Lite';
export const EXTEND_DEFAULT_USAGE_KEY = 'veo_3_1_extension_lite';

export type ExtendModelResolution =
  | { ok: true; model: string; substituted: boolean }
  | { ok: false; message: string };

function isLiteChip(chip: string): boolean {
  return composerChipMatchesRequestedModel(chip, EXTEND_DEFAULT_MODEL_LABEL)
    || composerChipMatchesRequestedModel(chip, `${EXTEND_DEFAULT_MODEL_LABEL} [Lower Priority]`);
}

export function resolveExtendModelCommit(input: {
  requested: string;
  chip: string;
  options: string[];
}): ExtendModelResolution {
  const requested = input.requested.trim();
  const chip = (input.chip ?? '').trim();
  if (chip && composerChipMatchesRequestedModel(chip, requested)) {
    return { ok: true, model: requested, substituted: false };
  }
  const offered = input.options.some((option) => flowModelOptionMatchesRequested(option, requested));
  if (!offered && chip && isLiteChip(chip)) {
    return { ok: true, model: chip.replace(/\s+/g, ' '), substituted: true };
  }
  if (offered) {
    return {
      ok: false,
      message: `EXTEND_MODEL_MISMATCH: Flow không chuyển được sang mô hình "${requested}" khi Mở rộng video `
        + `(đang chọn: "${chip || 'không rõ'}"). FlowGraph chưa gửi yêu cầu (không tốn credit). Hãy bấm Thử lại.`,
    };
  }
  return {
    ok: false,
    message: `EXTEND_MODEL_MISMATCH: Flow chỉ hỗ trợ "${EXTEND_DEFAULT_MODEL_LABEL}" khi Mở rộng video, không có "${requested}" `
      + `(đang chọn: "${chip || 'không rõ'}"). Hãy chọn "${EXTEND_DEFAULT_MODEL_LABEL}" trên node Extend rồi bấm Thử lại.`,
  };
}

/**
 * Model FlowGraph *requests* for an Extend/Edit node. Extend Forward only exists
 * on Flow's Lite extension model (fZytfe + veo_3_1_extension_lite), so any Veo
 * label (e.g. an older node still on "Veo 3.1 - Fast") or no label maps to Lite.
 * Non-Veo labels and Edit Video keep the node's own model.
 */
export function resolveExtendRequestModel(
  config: Record<string, unknown>,
  mode: string = 'Extend Forward',
): { modelKey: string; modelLabel?: string } {
  const label = config.model !== undefined && config.model !== null ? String(config.model).trim() : '';
  const usageKey = config.usageKey !== undefined && config.usageKey !== null ? String(config.usageKey).trim() : '';
  if (mode === 'Extend Forward' && (!label || /\bveo\b/i.test(label)) && (!usageKey || /^veo_/i.test(usageKey))) {
    return { modelKey: EXTEND_DEFAULT_USAGE_KEY, modelLabel: EXTEND_DEFAULT_MODEL_LABEL };
  }
  return { modelKey: usageKey || label || EXTEND_DEFAULT_USAGE_KEY, modelLabel: label || undefined };
}
