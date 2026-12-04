// errorCopy.ts — Maps raw runtime/provider errors into short, human Vietnamese
// messages plus an optional suggested action. The raw text stays available so a
// "Chi tiết" toggle can still show the original for debugging.
//
// This is UI copy only: it never changes runtime behavior or hides the fact that
// something failed. Unknown codes fall back to the raw message verbatim.

import { parseFlowFailureKind } from '../../background/flowFailureClassifier';

export type ErrorAction =
  | { kind: 'FLOW_UI' } // re-run through the real Flow UI (survives anti-abuse)
  | { kind: 'RETRY' } // retry the same node/run
  | { kind: 'DOWNGRADE_1080P' } // switch 4K output down to 1080p before retrying
  | { kind: 'REFRESH_FLOW' } // reopen / refresh the Google Flow tab
  | { kind: 'OPEN_FLOW' }; // open the media in the Flow tab

export interface FriendlyError {
  /** Short Vietnamese sentence shown on the node / banner. */
  message: string;
  /** Optional one-click action the UI can offer. */
  action?: ErrorAction;
  /** Short Vietnamese label for the action button. */
  actionLabel?: string;
  /** Optional secondary one-click action (e.g. selective retry beside Open Flow tab). */
  secondaryAction?: ErrorAction;
  /** Short Vietnamese label for the secondary action button. */
  secondaryActionLabel?: string;
  /** The original raw text, always preserved for the "Chi tiết" toggle. */
  raw: string;
}

// A batch-RPC rejection surfaces to the user as an opaque string like
// "ogiZ0b failed: [5]" (the Flow batchexecute RPC id + a gRPC status code).
const BATCH_RPC_RE = /\b[a-zA-Z0-9]{6}\s+failed:\s*\[\d+\]/;

// A CDP media-wait timeout trace typically ends with "| undefined".
const CDP_TIMEOUT_RE = /Timed out waiting for generated media|Trace\s+[a-z0-9:]+|\|\s*undefined\s*$/i;
const STITCH_COVERAGE_RE = /^Stitch (?:encoded coverage failed:|recording is empty, failed, or exceeds the coverage validation size limit)/i;
const QUOTA_4K_TARGET_RE = /(?:\b4k\b|upsampler[\s_-]?4k|ultra[\s_-]?hd)/i;
const QUOTA_4K_SIGNAL_RE = /quota|hạn mức|limit|credit|exhausted|hết lượt|entitlement|tier|\b429\b|resource_exhausted|not[\s_-]?supported|không đủ quyền/i;

/**
 * Translate a raw provider/runtime error into friendly Vietnamese copy.
 *
 * @param rawMessage the original error message (may be empty)
 * @param code       the normalized error code when available (AUTH_EXPIRED, …)
 */
export function friendlyError(rawMessage: string | undefined, code?: string): FriendlyError {
  const raw = (rawMessage ?? '').trim();
  const combined = `${code ?? ''} ${raw}`;

  if ((code === 'PROVIDER_ERROR' || code === 'BATCH_PARTIAL_RESULT')
      && (BATCH_RPC_RE.test(raw) || /BATCH_RPC_ERROR|BATCH_PARTIAL_RESULT|PUBLIC_ERROR_UNUSUAL_ACTIVITY/.test(combined))) {
    return {
      message: 'Google Flow đã nhận hoặc có thể đã nhận một phần yêu cầu nhưng trả về lỗi. Không tự gửi lại để tránh tạo trùng; hãy kiểm tra tab Flow trước khi tiếp tục.',
      raw: raw || code || 'BATCH_RPC_ERROR',
    };
  }

  // Legacy raw RPC strings are also fail-closed; do not offer a duplicate submit.
  if (
    combined.includes('UNUSUAL_ACTIVITY') ||
    combined.includes('PUBLIC_ERROR_UNUSUAL_ACTIVITY') ||
    BATCH_RPC_RE.test(raw)
  ) {
    return {
      message: 'Google Flow đã trả về lỗi RPC. Không tự gửi lại để tránh tạo trùng; hãy kiểm tra tab Flow trước khi tiếp tục.',
      raw: raw || code || 'BATCH_RPC_FAILED',
    };
  }

  if (code === 'CAPTCHA_REQUIRED' || combined.includes('reCAPTCHA') || combined.includes('CAPTCHA')) {
    return {
      message:
        'Google Flow cần xác minh reCAPTCHA. Hãy mở tab Google Flow, hoàn tất xác minh rồi thử lại riêng node này.',
      action: { kind: 'REFRESH_FLOW' },
      actionLabel: 'Mở tab Flow',
      secondaryAction: { kind: 'RETRY' },
      secondaryActionLabel: 'Thử lại riêng node này',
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

  if (combined.includes('EXTEND_MODE_NOT_ENGAGED')) {
    return {
      message: 'Flow chưa chuyển sang chế độ "Mở rộng" nên FlowGraph chưa gửi yêu cầu (không tốn credit). Hãy bấm Thử lại; nếu vẫn lỗi, mở tab Flow để kiểm tra trình chỉnh sửa video.',
      action: { kind: 'RETRY' },
      actionLabel: 'Thử lại',
      raw: raw || code || 'EXTEND_MODE_NOT_ENGAGED',
    };
  }

  // Live 2026-10-31: Flow's Extend editor only offered "Veo 3.1 - Lite".
  if (combined.includes('EXTEND_MODEL_MISMATCH')) {
    const detail = raw.replace(/^.*?EXTEND_MODEL_MISMATCH:\s*/s, '').trim();
    return {
      message: detail || 'Flow không hỗ trợ mô hình đã chọn khi Mở rộng video. Hãy chọn "Veo 3.1 - Lite" trên node Extend rồi bấm Thử lại.',
      action: { kind: 'RETRY' },
      actionLabel: 'Thử lại',
      raw: raw || code || 'EXTEND_MODEL_MISMATCH',
    };
  }

  // Live 2026-10-31 02:07: the Flow tab renderer died mid-generation.
  if (code === 'FLOW_TAB_LOST' || combined.includes('FLOW_TAB_LOST')) {
    const detail = raw.replace(/^.*?FLOW_TAB_LOST(?:\[[A-Z]+\])?:\s*/s, '').trim();
    return {
      message: detail || 'Mất kết nối với tab Google Flow trong lúc đang tạo media. Hãy tải lại tab Flow, kiểm tra kết quả rồi bấm Thử lại.',
      action: { kind: 'RETRY' },
      actionLabel: 'Thử lại',
      raw: raw || code || 'FLOW_TAB_LOST',
    };
  }

  if (code === 'UI_NOT_READY' || /did not become ready/i.test(raw)) {
    return {
      message: 'Trang Google Flow chưa sẵn sàng (tải chậm). Hãy đợi tab Flow tải xong rồi bấm Thử lại.',
      action: { kind: 'RETRY' },
      actionLabel: 'Thử lại',
      raw: raw || code || 'UI_NOT_READY',
    };
  }

  const is4kQuota = QUOTA_4K_TARGET_RE.test(combined) && (
    code === 'CREDIT_EXHAUSTED' ||
    code === 'QUOTA_4K' ||
    parseFlowFailureKind(combined) === 'QUOTA' ||
    QUOTA_4K_SIGNAL_RE.test(combined)
  );
  if (is4kQuota) {
    return {
      message: 'Đã chạm hạn mức hoặc giới hạn gói cho đầu ra 4K. Hãy hạ độ phân giải xuống 1080p rồi thử lại riêng node này.',
      action: { kind: 'RETRY' },
      actionLabel: 'Thử lại riêng node này',
      secondaryAction: { kind: 'DOWNGRADE_1080P' },
      secondaryActionLabel: 'Hạ xuống 1080p',
      raw: raw || code || 'QUOTA_4K',
    };
  }

  if (combined.includes('FLOW_GENERATION_FAILED')) {
    const kind = parseFlowFailureKind(combined) ?? 'TRANSIENT';
    const retries = Number(/retries=(\d+)/.exec(raw)?.[1] ?? 0);
    const rawCode = raw || code || 'FLOW_GENERATION_FAILED';
    if (kind === 'POLICY') {
      const isThirdParty = /bên thứ ba|nhà cung cấp nội dung|third[- ]?party|copyright|bản quyền|trademark/i.test(rawCode);
      return {
        message: isThirdParty
          ? 'Google Flow từ chối tạo video theo chính sách bản quyền / nhà cung cấp nội dung bên thứ ba. Hãy sửa prompt (tránh tên phim, nhân vật, thương hiệu hoặc tài sản có bản quyền) rồi bấm Thử lại.'
          : 'Google Flow từ chối nội dung này theo chính sách. Hãy sửa prompt (bỏ tên người thật, thương hiệu hoặc chi tiết nhạy cảm) rồi bấm Thử lại.',
        action: { kind: 'RETRY' },
        actionLabel: 'Thử lại',
        raw: rawCode,
      };
    }
    if (kind === 'QUOTA') {
      return {
        message: 'Google Flow báo đã chạm hạn mức hoặc giới hạn tốc độ. Hãy đợi vài phút (hoặc kiểm tra credit) rồi bấm Thử lại.',
        action: { kind: 'RETRY' },
        actionLabel: 'Thử lại',
        raw: rawCode,
      };
    }
    if (kind === 'SESSION') {
      return {
        message: 'Google Flow cần xác minh phiên: hãy mở tab Flow và đăng nhập/xác minh, rồi thử lại riêng node này.',
        action: { kind: 'REFRESH_FLOW' },
        actionLabel: 'Mở tab Flow',
        secondaryAction: { kind: 'RETRY' },
        secondaryActionLabel: 'Thử lại riêng node này',
        raw: rawCode,
      };
    }
    if (kind === 'TIMEOUT') {
      return {
        message: 'Google Flow báo hết thời gian khi tạo media. Hãy thử lại sau ít phút.',
        action: { kind: 'RETRY' },
        actionLabel: 'Thử lại',
        raw: rawCode,
      };
    }
    return {
      message: retries > 0
        ? `Google Flow báo "Không thành công": không tạo được media này, kể cả sau ${retries} lần tự thử lại. Đây không phải lỗi hết thời gian; hãy đợi một lát rồi bấm Thử lại, hoặc đổi prompt/model.`
        : 'Google Flow báo "Không thành công": không tạo được media này. Đây không phải lỗi hết thời gian; hãy đổi prompt/model hoặc thử lại sau.',
      action: { kind: 'RETRY' },
      actionLabel: 'Thử lại',
      raw: rawCode,
    };
  }

  // The bridge ceiling fired (often surfaced as PROVIDER_ERROR). The render may
  // still be running in Flow, so ask the user to check the tab before retrying.
  if (/Provider request timed out/i.test(raw)) {
    return {
      message: 'Quá thời gian chờ Google Flow phản hồi. Media có thể vẫn đang được tạo — hãy kiểm tra tab Flow rồi bấm Thử lại.',
      action: { kind: 'RETRY' },
      actionLabel: 'Thử lại',
      raw,
    };
  }

  if (code === 'TIMEOUT' || CDP_TIMEOUT_RE.test(raw)) {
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

  if (combined.includes('BATCH_OUTPUT_NOT_SUPPORTED')) {
    return {
      message: 'Tạo hàng loạt ảnh (x2–x4) tạm thời bị khóa cho đến khi hợp đồng nhiều đầu ra được xác minh. Hãy đặt số lượng ảnh về x1 rồi chạy lại.',
      raw: raw || code || 'BATCH_OUTPUT_NOT_SUPPORTED',
    };
  }

  if (/Image upscale is blocked/i.test(raw)) {
    return {
      message: 'Nâng cấp ảnh (Image Upscale) hiện tạm khóa vì chưa xác minh được đối chiếu chính xác giữa thao tác và tệp tải về.',
      raw: raw || code || 'IMAGE_UPSCALE_BLOCKED',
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

  if ((!code || code === 'MEDIA_FAILED') && STITCH_COVERAGE_RE.test(raw)) {
    return {
      message: 'Stitch: video ghép chưa đạt kiểm tra độ đầy đủ. Chưa lưu hoặc xuất file. Giữ Studio mở, thử đoạn ngắn hơn rồi chạy lại.',
      action: { kind: 'RETRY' },
      actionLabel: 'Thử lại',
      raw,
    };
  }

  // Unknown: show the raw message (or a generic line if there is none), and keep
  // the raw text so nothing is hidden from the user.
  return {
    message: raw || 'Đã xảy ra lỗi khi chạy node này.',
    action: { kind: 'RETRY' },
    actionLabel: 'Thử lại',
    raw: raw || code || 'UNKNOWN',
  };
}
