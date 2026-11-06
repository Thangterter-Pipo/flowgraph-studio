// swSessionExpiry.ts — only report SESSION_EXPIRED after a confirmed failed
// session check on a settled Flow tab.
//
// Live 2026-10-31 02:25 (UTC+7): reloading the Flow tab made Studio show the
// "CẦN KẾT NỐI TÀI KHOẢN / Phiên đã hết hạn" overlay although the account was
// fine; the session probe simply ran against a page that was still loading.

export type SessionExpiryVerdict = 'SESSION_EXPIRED' | 'CHECKING' | 'RECHECK';

/** Delay before the confirming second session check. */
export const SESSION_RECHECK_DELAY_MS = 1_500;

export function sessionExpiryVerdict(input: {
  tabStatus?: string;
  discarded?: boolean;
  /** Number of consecutive AUTH_EXPIRED results observed for this status call. */
  confirmations: number;
}): SessionExpiryVerdict {
  if (input.discarded || input.tabStatus !== 'complete') return 'CHECKING';
  return input.confirmations >= 2 ? 'SESSION_EXPIRED' : 'RECHECK';
}
