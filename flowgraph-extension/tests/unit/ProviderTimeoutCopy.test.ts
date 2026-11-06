import { describe, expect, it } from 'vitest';
import { friendlyError } from '../../src/ui/studio/errorCopy';
import { classifyFlowFailure } from '../../src/background/flowFailureClassifier';

// Live e2e 2026-10-31 02:25 (UTC+7): Extend node showed raw English
// "Provider request timed out" (code PROVIDER_ERROR) after the Flow tab died.
describe('Provider request timed out → TIMEOUT copy', () => {
  it('classifier tags it TIMEOUT', () => {
    expect(classifyFlowFailure('Provider request timed out', 'PROVIDER_ERROR')).toBe('TIMEOUT');
  });
  for (const code of ['PROVIDER_ERROR', 'TIMEOUT', undefined]) {
    it(`renders Vietnamese + Thử lại (code ${code})`, () => {
      const copy = friendlyError('Provider request timed out', code);
      expect(copy.message).not.toMatch(/Provider request timed out/);
      expect(copy.message).toMatch(/Quá thời gian/);
      expect(copy.message).toMatch(/tab Flow/);
      expect(copy.actionLabel).toBe('Thử lại');
      expect(copy.raw).toBe('Provider request timed out');
    });
  }
  it('Extend model mismatch is shown in Vietnamese with Thử lại', () => {
    const copy = friendlyError('EXTEND_MODEL_MISMATCH: Flow chỉ hỗ trợ "Veo 3.1 - Lite" khi Mở rộng video', 'INVALID_MODEL');
    expect(copy.message).toMatch(/Mở rộng/);
    expect(copy.message).not.toMatch(/EXTEND_MODEL_MISMATCH/);
    expect(copy.actionLabel).toBe('Thử lại');
  });
});
