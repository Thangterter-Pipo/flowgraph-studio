import { describe, expect, it } from 'vitest';
import {
  EXTEND_DEFAULT_MODEL_LABEL,
  EXTEND_DEFAULT_USAGE_KEY,
  resolveExtendModelCommit,
} from '../../src/shared/extendModelPolicy';
import { paletteSpecForKind, hydrateNodeData } from '../../src/ui/studio/model';

// Live e2e 2026-10-31 01:52 (UTC+7): the Extend node asked for "Veo 3.1 - Fast",
// Flow's Extend editor only committed "Veo 3.1 - Lite" and FlowGraph failed with
// English "Flow model did not commit". A manual Extend in Flow (02:01) and our
// run-2 Extend (02:07) both sent veo_3_1_extension_lite and were accepted.
describe('Extend accepts Lite when Flow only offers Lite for Extend', () => {
  it('defaults new Extend / Edit Video nodes to runnable Omni Edit Video while Extend Forward resolves Lite', () => {
    expect(EXTEND_DEFAULT_MODEL_LABEL).toBe('Veo 3.1 - Lite');
    expect(EXTEND_DEFAULT_USAGE_KEY).toBe('veo_3_1_extension_lite');
    const spec = paletteSpecForKind('extend');
    expect(spec?.config.mode).toBe('Edit Video');
    expect(spec?.config.model).toBe('Omni 1.2 Flash');
    const editData = hydrateNodeData(spec!);
    expect((editData.config as Record<string, string>).model).toBe('Omni 1.2 Flash');
    expect((editData.config as Record<string, string>).usageKey).toBe('abra_edit');
    const extendData = hydrateNodeData(spec!, { config: { mode: 'Extend Forward' } });
    expect((extendData.config as Record<string, string>).model).toBe('Veo 3.1 - Lite');
    expect((extendData.config as Record<string, string>).usageKey).toBe('veo_3_1_extension_lite');
  });

  it('exact commit is accepted without substitution', () => {
    expect(resolveExtendModelCommit({ requested: 'Veo 3.1 - Lite', chip: 'Veo 3.1 - Lite', options: [] }))
      .toEqual({ ok: true, model: 'Veo 3.1 - Lite', substituted: false });
  });

  it('accepts the Lite chip when the requested model is not offered for Extend', () => {
    const r = resolveExtendModelCommit({
      requested: 'Veo 3.1 - Fast',
      chip: 'Veo 3.1 - Lite',
      options: ['Veo 3.1 - Lite', 'Veo 3.1 - Lite [Lower Priority]'],
    });
    expect(r).toEqual({ ok: true, model: 'Veo 3.1 - Lite', substituted: true });
  });

  it('accepts Lite when the model submenu could not be read at all', () => {
    const r = resolveExtendModelCommit({ requested: 'Veo 3.1 - Fast', chip: 'Veo 3.1 - Lite', options: [] });
    expect(r.ok).toBe(true);
  });

  it('does not substitute when Flow does offer the requested model; explains in Vietnamese', () => {
    const r = resolveExtendModelCommit({
      requested: 'Veo 3.1 - Fast',
      chip: 'Veo 3.1 - Lite',
      options: ['Veo 3.1 - Lite', 'Veo 3.1 - Fast'],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.message).toMatch(/EXTEND_MODEL_MISMATCH/);
      expect(r.message).toMatch(/Mở rộng/);
      expect(r.message).toMatch(/Veo 3\.1 - Fast/);
    }
  });

  it('rejects a non-Lite chip (never substitutes Omni or Quality silently)', () => {
    for (const chip of ['Omni 1.1 Flash', 'Veo 3.1 - Quality', '']) {
      const r = resolveExtendModelCommit({ requested: 'Veo 3.1 - Fast', chip, options: [] });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/chỉ hỗ trợ|không chuyển được/);
    }
  });
});
