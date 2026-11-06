import { describe, expect, it } from 'vitest';
import { sessionExpiryVerdict } from '../../src/background/swSessionExpiry';
import { stabilizeAccountStatus } from '../../src/ui/studio/useStudioConnection';

// Live 2026-10-31 02:25 (UTC+7): reloading the Flow tab made Studio show the
// "CẦN KẾT NỐI TÀI KHOẢN / Phiên đã hết hạn" overlay although the session was fine.
describe('session-expired requires a confirmed failed check on a settled Flow tab', () => {
  it('reports CHECKING while the Flow tab is loading, unloaded or discarded', () => {
    expect(sessionExpiryVerdict({ tabStatus: 'loading', discarded: false, confirmations: 2 })).toBe('CHECKING');
    expect(sessionExpiryVerdict({ tabStatus: 'unloaded', discarded: false, confirmations: 2 })).toBe('CHECKING');
    expect(sessionExpiryVerdict({ tabStatus: 'complete', discarded: true, confirmations: 2 })).toBe('CHECKING');
  });
  it('asks for a re-check after the first failure on a settled tab', () => {
    expect(sessionExpiryVerdict({ tabStatus: 'complete', discarded: false, confirmations: 1 })).toBe('RECHECK');
  });
  it('only a second consecutive failure on a settled tab is SESSION_EXPIRED', () => {
    expect(sessionExpiryVerdict({ tabStatus: 'complete', discarded: false, confirmations: 2 })).toBe('SESSION_EXPIRED');
  });
  it('Studio keeps a CONNECTED account while a transient CHECKING arrives', () => {
    const prev = { state: 'CONNECTED' as const, email: 'a@b.c' };
    expect(stabilizeAccountStatus(prev, { state: 'CHECKING' })).toBe(prev);
    expect(stabilizeAccountStatus(prev, { state: 'SESSION_EXPIRED' })).toEqual({ state: 'SESSION_EXPIRED' });
    expect(stabilizeAccountStatus({ state: 'CHECKING' }, { state: 'CONNECTED' })).toEqual({ state: 'CONNECTED' });
  });
});
