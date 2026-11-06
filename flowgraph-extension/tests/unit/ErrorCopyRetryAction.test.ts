import { describe, expect, it } from 'vitest';
import { friendlyError } from '../../src/ui/studio/errorCopy';

// Live 2026-10-31 00:40 / 01:10: Extend failed with EXTEND_MODE_NOT_ENGAGED and
// then UI_NOT_READY ("composer did not become ready"); both rendered raw English
// with no "Thử lại" button on the node.
describe('every failed node offers a Vietnamese reason and "Thử lại"', () => {
  it('explains EXTEND_MODE_NOT_ENGAGED', () => {
    const copy = friendlyError('EXTEND_MODE_NOT_ENGAGED: Flow editor did not switch to Extend', 'PROVIDER_ERROR');
    expect(copy.message).toMatch(/Mở rộng/);
    expect(copy.message).toMatch(/chưa gửi/);
    expect(copy.actionLabel).toBe('Thử lại');
  });
  it('explains a Flow page that was not ready', () => {
    const copy = friendlyError('Google Flow project composer did not become ready after leaving the media editor.', 'UI_NOT_READY');
    expect(copy.message).toMatch(/chưa sẵn sàng/);
    expect(copy.actionLabel).toBe('Thử lại');
  });
  it('unknown failures still get a retry action and keep the raw text', () => {
    const copy = friendlyError('something odd', 'PROVIDER_ERROR');
    expect(copy.actionLabel).toBe('Thử lại');
    expect(copy.raw).toBe('something odd');
  });
});