// errorCopy.ts — Maps raw runtime/provider errors into short, human Vietnamese
// messages plus an optional suggested action. The raw text stays available so a
// "Chi tiết" toggle can still show the original for debugging.
//
// This is UI copy only: it never changes runtime behavior or hides the fact that
// something failed. Unknown codes fall back to the raw message verbatim.

export type ErrorAction =
  | { kind: 'FLOW_UI' } // re-run through the real Flow UI (survives anti-abuse)
  | { kind: 'RETRY' } // retry the same node/run
  | { kind: 'REFRESH_FLOW' } // reopen / refresh the Google Flow tab
  | { kind: 'OPEN_FLOW' }; // open the media in the Flow tab

export interface FriendlyError {
  /** Short Vietnamese sentence shown on the node / banner. */
  message: string;
  /** Optional one-click action the UI can offer. */
  action?: ErrorAction;
  /** Short Vietnamese label for the action button. */
  actionLabel?: string;
  /** The original raw text, always preserved for the "Chi tiết" toggle. */
  raw: string;
}

// A batch-RPC rejection surfaces to the user as an opaque string like
// "ogiZ0b failed: [5]" (the Flow batchexecute RPC id + a gRPC status code).
const BATCH_RPC_RE = /\b[a-zA-Z0-9]{6}\s+failed:\s*\[\d+\]/;

// A CDP media-wait timeout trace typically ends with "| undefined".
const CDP_TIMEOUT_RE = /Timed out waiting for generated media|Trace\s+[a-z0-9:]+|\|\s*undefined\s*$/i;

/**
 * Translate a raw provider/runtime error into friendly Vietnamese copy.
 *
 * @param rawMessage the original error message (may be empty)
 * @param code       the normalized error code when available (AUTH_EXPIRED, …)
 */
export function friendlyError(rawMessage: string | undefined, code?: string): FriendlyError {
  const raw = (rawMessage ?? '').trim();
  const combined = `${code ?? ''} ${raw}`;

  // Anti-abuse rejection — the direct batch RPC path is blocked; the Flow UI path
  // is the working alternative.
  if (
    combined.includes('UNUSUAL_ACTIVITY') ||
    combined.includes('PUBLIC_ERROR_UNUSUAL_ACTIVITY') ||
    BATCH_RPC_RE.test(raw)
  ) {
    return {
      message:
        'Google Flow tạm từ chối yêu cầu gửi trực tiếp. Hãy chạy lại qua giao diện Flow để tiếp tục.',
      action: { kind: 'FLOW_UI' },
      actionLabel: 'Chạy qua Flow UI',
      raw: raw || code || 'BATCH_RPC_FAILED',
    };
  }

  if (code === 'CAPTCHA_REQUIRED' || combined.includes('reCAPTCHA') || combined.includes('CAPTCHA')) {
    return {
      message:
        'Google Flow cần xác minh reCAPTCHA. Hãy mở tab Google Flow, hoàn tất xác minh rồi chạy lại.',
      action: { kind: 'REFRESH_FLOW' },
      actionLabel: 'Mở tab Flow',
      raw: raw || code || 'CAPTCHA_REQUIRED',
    };
  }

  if (code === 'AUTH_EXPIRED' || combined.includes('session expired') || combined.includes('AUTH_EXPIRED')) {
    return {
      message: 'Phiên đăng nhập Google Flow đã hết hạn. Hãy tải lại tab Flow rồi chạy lại.',
      action: { kind: 'REFRESH_FLOW' },
      actionLabel: 'Mở tab Flow',
      raw: raw || code || 'AUTH_EXPIRED',
    };
  }

  if (code === 'NO_FLOW_TAB' || combined.includes('No Google Flow tab')) {
    return {
      message: 'Chưa có tab Google Flow. Hãy mở flow.google.com rồi chạy lại.',
      action: { kind: 'OPEN_FLOW' },
      actionLabel: 'Mở Google Flow',
      raw: raw || code || 'NO_FLOW_TAB',
    };
  }

  if (code === 'TIMEOUT' || code === 'MEDIA_FAILED' || CDP_TIMEOUT_RE.test(raw)) {
    return {
      message: 'Quá thời gian chờ Google Flow tạo media. Hãy thử lại, hoặc chạy qua giao diện Flow.',
      action: { kind: 'RETRY' },
      actionLabel: 'Thử lại',
      raw: raw || code || 'TIMEOUT',
    };
  }

  if (code === 'CREDIT_EXHAUSTED' || combined.includes('CREDIT') || combined.includes('QUOTA')) {
    return {
      message: 'Tài khoản Google Flow đã hết credit cho thao tác này.',
      raw: raw || code || 'CREDIT_EXHAUSTED',
    };
  }

  if (code === 'PROJECT_REQUIRED' || code === 'PROJECT_MISMATCH') {
    return {
      message: 'Cần chọn đúng dự án Google Flow trước khi chạy.',
      raw: raw || code || 'PROJECT_REQUIRED',
    };
  }

  if (code === 'INVALID_INPUT' || code === 'INVALID_MODEL') {
    return {
      message: raw || 'Cấu hình node chưa hợp lệ. Hãy kiểm tra lại đầu vào và model.',
      raw: raw || code || 'INVALID_INPUT',
    };
  }

  if (code === 'CANCELLED') {
    return { message: 'Đã hủy.', raw: raw || code || 'CANCELLED' };
  }

  // Unknown: show the raw message (or a generic line if there is none), and keep
  // the raw text so nothing is hidden from the user.
  return {
    message: raw || 'Đã xảy ra lỗi khi chạy node này.',
    raw: raw || code || 'UNKNOWN',
  };
}
