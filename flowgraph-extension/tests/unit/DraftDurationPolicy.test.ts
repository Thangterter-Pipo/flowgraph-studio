import { describe, expect, it } from 'vitest';
import { resolveVideoDurationSeconds } from '../../src/runtime/executors/modelKeyPolicy';

// Live 2026-10-31: Draft clamped Veo 3.1 Fast to 4s, Flow has no duration
// control for Veo 3.1 (NO_UI_COUNTERPART, "tolerated fallback") and rendered
// 8s while FlowGraph believed 4s. Veo 3.1 is 8s-only in Flow's registry.
describe('Draft duration policy', () => {
  it('keeps Veo 3.1 at its real fixed 8s in Draft', () => {
    expect(resolveVideoDurationSeconds({ isDraft: true, config: { model: 'Veo 3.1 - Fast', duration: '8' } })).toBe(8);
    expect(resolveVideoDurationSeconds({ isDraft: true, config: { model: 'Veo 3.1 - Lite' } })).toBe(8);
  });
  it('clamps variable-duration models (Omni) to 4s in Draft', () => {
    expect(resolveVideoDurationSeconds({ isDraft: true, config: { model: 'Omni 1.1 Flash', duration: '10' } })).toBe(4);
    expect(resolveVideoDurationSeconds({ isDraft: true, config: { model: 'Omni 1.1 Flash' } })).toBe(4);
  });
  it('uses the configured duration outside Draft', () => {
    expect(resolveVideoDurationSeconds({ isDraft: false, config: { model: 'Omni 1.1 Flash', duration: '6 seconds' } })).toBe(6);
    expect(resolveVideoDurationSeconds({ isDraft: false, config: { model: 'Omni 1.1 Flash' } })).toBeUndefined();
  });
});
