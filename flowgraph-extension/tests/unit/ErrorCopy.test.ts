import { describe, expect, it } from 'vitest';
import { friendlyError } from '../../src/ui/studio/errorCopy';

describe('friendlyError — raw provider errors → Vietnamese', () => {
  it('keeps an opaque batch-RPC rejection fail-closed', () => {
    const r = friendlyError('ogiZ0b failed: [5]');
    expect(r.message).toContain('kiểm tra tab Flow');
    expect(r.action).toBeUndefined();
    expect(r.raw).toBe('ogiZ0b failed: [5]'); // raw preserved
  });

  it('does not suggest a duplicate submit for UNUSUAL_ACTIVITY', () => {
    const r = friendlyError('PUBLIC_ERROR_UNUSUAL_ACTIVITY detected', 'PROVIDER_ERROR');
    expect(r.action).toBeUndefined();
  });

  it('does not offer an automatic Flow UI resubmit after an RPC request may have been accepted', () => {
    const r = friendlyError('SPrCad failed: [13]', 'PROVIDER_ERROR');
    expect(r.action).toBeUndefined();
    expect(r.message).not.toContain('Chạy qua Flow UI');
  });

  it('recognizes a sanitized RPC error without a reason field and never offers resubmit', () => {
    const r = friendlyError('BATCH_RPC_ERROR: Google Flow returned an RPC error; inspect Flow before retrying.', 'PROVIDER_ERROR');
    expect(r.action).toBeUndefined();
    expect(r.message).toContain('kiểm tra tab Flow');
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

  it.each([undefined, 'MEDIA_FAILED'])('explains Stitch coverage rejection without blaming Google Flow (%s)', code => {
    const raw = 'Stitch encoded coverage failed: Non-increasing timestamp or excessive packet gap. No artifact was published; retry recording with Studio visible.';
    const copy = friendlyError(raw, code);
    expect(copy.message).toContain('Stitch');
    expect(copy.message).toContain('Chưa lưu hoặc xuất file');
    expect(copy.message).not.toMatch(/Google Flow|Quá thời gian/);
    expect(copy.action?.kind).toBe('RETRY');
    expect(copy.raw).toBe(raw);
  });

  it.each(['Stitch source could not be decoded.', 'Image bytes are invalid.'])('does not turn a media failure into a provider timeout: %s', raw => {
    const copy = friendlyError(raw, 'MEDIA_FAILED');
    expect(copy.message).not.toMatch(/Google Flow|Quá thời gian/);
    expect(copy.raw).toBe(raw);
    expect(copy.action?.kind).toBe('RETRY');
  });

  it('preserves explicit cancellation over Stitch copy', () => {
    expect(friendlyError('Stitch encoded coverage failed: cancelled', 'CANCELLED').message).toBe('Đã hủy.');
  });

  it('never returns an empty message', () => {
    for (const code of ['TIMEOUT', 'AUTH_EXPIRED', 'CANCELLED', 'INVALID_MODEL', 'PROJECT_REQUIRED']) {
      expect(friendlyError('', code).message.length).toBeGreaterThan(0);
    }
  });
});
