import { describe, expect, it } from 'vitest';
import { friendlyError } from '../../src/ui/studio/errorCopy';

describe('friendlyError — raw provider errors → Vietnamese', () => {
  it('maps a batch-RPC rejection (ogiZ0b failed: [5]) to the Flow UI action', () => {
    const r = friendlyError('ogiZ0b failed: [5]');
    expect(r.message).toContain('giao diện Flow');
    expect(r.action).toEqual({ kind: 'FLOW_UI' });
    expect(r.actionLabel).toBe('Chạy qua Flow UI');
    expect(r.raw).toBe('ogiZ0b failed: [5]'); // raw preserved
  });

  it('maps UNUSUAL_ACTIVITY to the Flow UI action', () => {
    const r = friendlyError('PUBLIC_ERROR_UNUSUAL_ACTIVITY detected', 'PROVIDER_ERROR');
    expect(r.action?.kind).toBe('FLOW_UI');
  });

  it('maps a CDP media-wait timeout trace to a retry action and hides the trace in raw', () => {
    const raw = 'Timed out waiting for generated media. Trace a0:x1208y1035 | undefined';
    const r = friendlyError(raw, 'TIMEOUT');
    expect(r.message).toContain('Quá thời gian');
    expect(r.action?.kind).toBe('RETRY');
    expect(r.raw).toBe(raw);
  });

  it('maps CAPTCHA_REQUIRED and AUTH_EXPIRED to refresh-flow actions', () => {
    expect(friendlyError('', 'CAPTCHA_REQUIRED').action?.kind).toBe('REFRESH_FLOW');
    expect(friendlyError('', 'AUTH_EXPIRED').action?.kind).toBe('REFRESH_FLOW');
    expect(friendlyError('', 'CAPTCHA_REQUIRED').message).toContain('reCAPTCHA');
  });

  it('maps NO_FLOW_TAB to an open-flow action', () => {
    expect(friendlyError('', 'NO_FLOW_TAB').action?.kind).toBe('OPEN_FLOW');
  });

  it('maps credit exhaustion without an action button', () => {
    const r = friendlyError('', 'CREDIT_EXHAUSTED');
    expect(r.message).toContain('credit');
    expect(r.action).toBeUndefined();
  });

  it('falls back to the raw message verbatim for unknown codes', () => {
    const r = friendlyError('Something very specific broke', 'WEIRD_CODE');
    expect(r.message).toBe('Something very specific broke');
    expect(r.raw).toBe('Something very specific broke');
  });

  it('gives a generic Vietnamese line when there is no message at all', () => {
    const r = friendlyError('', undefined);
    expect(r.message).toBe('Đã xảy ra lỗi khi chạy node này.');
  });

  it('never returns an empty message', () => {
    for (const code of ['TIMEOUT', 'AUTH_EXPIRED', 'CANCELLED', 'INVALID_MODEL', 'PROJECT_REQUIRED']) {
      expect(friendlyError('', code).message.length).toBeGreaterThan(0);
    }
  });
});
