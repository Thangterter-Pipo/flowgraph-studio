// flowFailureClassifier.ts — classify what Google Flow said when a generation
// did not produce media, and decide how the service worker should respond.
//
// Live e2e 2026-10-30 23:33: an Extend on a fresh Veo 3.1 Fast 8s clip ended in
// Flow's own card "Không thành công · Rất tiếc, không tạo được video này" (with
// Flow's retry / undo / delete buttons). Only that generic failure is worth an
// automatic retry, and only through Flow's own retry button. Policy, quota and
// session problems are surfaced to the user instead of hammering Flow. We never
// click delete or undo and never interact with reCAPTCHA.

export type FlowFailureKind = 'TRANSIENT' | 'POLICY' | 'QUOTA' | 'SESSION' | 'TIMEOUT' | 'UNKNOWN';

/** Backoff before each automatic retry via Flow's retry button (max 2). */
export const FLOW_RETRY_DELAYS_MS: readonly number[] = [10_000, 30_000];

const POLICY_RE = /vi phạm|chính sách|policy|policies|unsafe|safety|nội dung (?:bị chặn|nhạy cảm|không phù hợp)|lợi ích của các nhà cung cấp|nhà cung cấp nội dung bên thứ ba|third[- ]?party (?:content|provider)|tôi không thể tạo video[^.\n]*(?:bên thứ ba|câu lệnh|chính sách|hoàn tiền)|chỉnh sửa câu lệnh|edit(?:ing)? (?:your |the )?prompt|copyright|bản quyền|trademark|prominent people|người nổi tiếng|PUBLIC_ERROR_(?:[A-Z_]*(?:UNSAFE|SAFETY|POLICY|PROMINENT|MINOR|CHILD|SEXUAL|VIOLEN|THIRD_PARTY|COPYRIGHT|TRADEMARK|CELEBRITY|LIKENESS|IP_)[A-Z_]*)/i;
const QUOTA_RE = /hạn mức|quota|rate.?limit|RESOURCE_EXHAUSTED|\bhttp429\b|\b429\b|hết lượt|not enough credits|hết credit|credits? (?:exhausted|remaining: 0)|too many requests|thử lại sau ít phút|PUBLIC_ERROR_[A-Z_]*(?:QUOTA|LIMIT|CREDIT)[A-Z_]*/i;
const SESSION_RE = /recaptcha|captcha|đăng nhập|sign.?in|session|UNAUTHENTICATED|PERMISSION_DENIED|\bhttp40[13]\b|xác minh|verify you are human|UNUSUAL_ACTIVITY|hoạt động bất thường|tiện ích trình duyệt sửa đổi trang|tiện ích mở rộng.*sửa đổi trang|unusual activity|extensions? modifying (?:the )?page|browser extensions? that modify/i;
const TIMEOUT_RE = /DEADLINE_EXCEEDED|timed? ?out|timeout|hết thời gian|quá thời gian/i;
const TRANSIENT_RE = /không thành công|không tạo được|failed|something went wrong|đã xảy ra lỗi|có lỗi xảy ra|\bINTERNAL\b|\bUNAVAILABLE\b|\bhttp5\d\d\b/i;

/** Classify Flow's visible failure text plus an optional network error code. */
export function classifyFlowFailure(text: string | undefined, code?: string): FlowFailureKind {
  const combined = `${code ?? ''} ${text ?? ''}`;
  if (POLICY_RE.test(combined)) return 'POLICY';
  if (QUOTA_RE.test(combined)) return 'QUOTA';
  if (SESSION_RE.test(combined)) return 'SESSION';
  if (TIMEOUT_RE.test(combined)) return 'TIMEOUT';
  if (TRANSIENT_RE.test(combined)) return 'TRANSIENT';
  return 'UNKNOWN';
}

const CODE_RE = /\b(PUBLIC_ERROR_[A-Z0-9_]+|RESOURCE_EXHAUSTED|PERMISSION_DENIED|UNAUTHENTICATED|DEADLINE_EXCEEDED|INVALID_ARGUMENT|FAILED_PRECONDITION|UNAVAILABLE)\b/;

/** First Flow/gRPC error code found in a (possibly XSSI-prefixed) response body. */
export function extractFlowErrorCode(body: string | undefined): string | undefined {
  if (!body) return undefined;
  const match = CODE_RE.exec(body);
  return match ? match[1] : undefined;
}

export type FlowFailurePlan = { action: 'RETRY'; delayMs: number } | { action: 'FAIL' };

/** Transient failures get up to two Flow-UI retries with backoff; nothing else does. */
export function planFlowFailureResponse(kind: FlowFailureKind, retriesUsed: number): FlowFailurePlan {
  if (kind !== 'TRANSIENT') return { action: 'FAIL' };
  const delayMs = FLOW_RETRY_DELAYS_MS[retriesUsed];
  return delayMs === undefined ? { action: 'FAIL' } : { action: 'RETRY', delayMs };
}

export interface FlowFailureDetails {
  kind: FlowFailureKind;
  raw: string;
  code?: string;
  retries: number;
  trace?: string;
}

/** Machine-readable error message the Studio copy layer parses back. */
export function formatFlowFailureMessage(details: FlowFailureDetails): string {
  const raw = details.raw.replace(/\s+/g, ' ').replace(/"/g, "'").trim().slice(0, 240);
  return `FLOW_GENERATION_FAILED[${details.kind}]: Google Flow did not create this media. raw="${raw}"`
    + `${details.code ? ` code=${details.code}` : ''} retries=${details.retries}`
    + `${details.trace ? ` Trace ${details.trace}` : ''}`;
}

export function parseFlowFailureKind(message: string | undefined): FlowFailureKind | undefined {
  const text = message ?? '';
  const tagged = /FLOW_GENERATION_FAILED\[([A-Z]+)\]/.exec(text);
  if (tagged) return tagged[1] as FlowFailureKind;
  return text.includes('FLOW_GENERATION_FAILED') ? 'TRANSIENT' : undefined;
}