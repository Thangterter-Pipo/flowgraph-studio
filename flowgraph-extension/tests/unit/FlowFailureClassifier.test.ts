import { describe, expect, it } from 'vitest';
import {
  classifyFlowFailure,
  extractFlowErrorCode,
  planFlowFailureResponse,
  FLOW_RETRY_DELAYS_MS,
  formatFlowFailureMessage,
  parseFlowFailureKind,
} from '../../src/background/flowFailureClassifier';

// Live 2026-10-30 23:33: an Extend on a fresh Veo 3.1 Fast 8s clip came back as
// Flow's own card "Không thành công · Rất tiếc, không tạo được video này" with
// retry / undo / delete buttons. Each kind of Flow failure needs its own handling.
describe('classifyFlowFailure', () => {
  it('treats the generic "Không thành công" card as a transient generation failure', () => {
    expect(classifyFlowFailure('warningKhông thành công Rất tiếc, không tạo được video này. refreshundodelete')).toBe('TRANSIENT');
    expect(classifyFlowFailure('Generation failed. Something went wrong')).toBe('TRANSIENT');
  });
  it('recognises policy / content rejections', () => {
    expect(classifyFlowFailure('Không thành công · Yêu cầu này vi phạm chính sách của chúng tôi')).toBe('POLICY');
    expect(classifyFlowFailure('failed', 'PUBLIC_ERROR_UNSAFE_GENERATION')).toBe('POLICY');
    expect(classifyFlowFailure('This prompt may violate our policies about prominent people')).toBe('POLICY');
    expect(
      classifyFlowFailure(
        'Không thành công · Tôi không thể tạo video mà bạn yêu cầu ngay bây giờ do lợi ích của các nhà cung cấp nội dung bên thứ ba. Vui lòng chỉnh sửa câu lệnh rồi thử lại. · Bạn sẽ được hoàn tiền cho lượt tạo này.',
      ),
    ).toBe('POLICY');
    expect(classifyFlowFailure('Could not generate video due to third-party content providers. Please edit your prompt and try again.')).toBe('POLICY');
  });
  it('recognises quota and rate limits', () => {
    expect(classifyFlowFailure('Bạn đã đạt đến hạn mức tạo video')).toBe('QUOTA');
    expect(classifyFlowFailure('', 'RESOURCE_EXHAUSTED')).toBe('QUOTA');
    expect(classifyFlowFailure('', 'http429')).toBe('QUOTA');
    expect(classifyFlowFailure('Not enough credits')).toBe('QUOTA');
  });
  it('recognises session / reCAPTCHA problems', () => {
    expect(classifyFlowFailure('reCAPTCHA verification failed')).toBe('SESSION');
    expect(classifyFlowFailure('', 'UNAUTHENTICATED')).toBe('SESSION');
    expect(classifyFlowFailure('Vui lòng đăng nhập lại')).toBe('SESSION');
    expect(
      classifyFlowFailure(
        'Không thành công Chúng tôi nhận thấy có hoạt động bất thường nào đó. Xin lưu ý rằng các tiện ích trình duyệt sửa đổi trang có thể gây ra vấn đề. Bạn sẽ được hoàn tiền cho lượt tạo này.',
      ),
    ).toBe('SESSION');
    expect(
      classifyFlowFailure(
        'Failed We noticed some unusual activity. Please note that browser extensions modifying the page can cause issues.',
      ),
    ).toBe('SESSION');
  });
  it('recognises timeouts', () => {
    expect(classifyFlowFailure('', 'DEADLINE_EXCEEDED')).toBe('TIMEOUT');
    expect(classifyFlowFailure('Request timed out')).toBe('TIMEOUT');
  });
  it('falls back to TRANSIENT only for failure wording, UNKNOWN otherwise', () => {
    expect(classifyFlowFailure('lorem ipsum')).toBe('UNKNOWN');
  });
});

describe('extractFlowErrorCode', () => {
  it('pulls a Flow/gRPC error code from a response body', () => {
    expect(extractFlowErrorCode(')]}\'\n[["wrb.fr","x",null,null,null,[8,null,[["type.googleapis.com/google.rpc.ErrorInfo",["PUBLIC_ERROR_QUOTA_EXCEEDED"]]]]]]')).toBe('PUBLIC_ERROR_QUOTA_EXCEEDED');
    expect(extractFlowErrorCode('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}')).toBe('RESOURCE_EXHAUSTED');
    expect(extractFlowErrorCode('{"media":[{"name":"abc"}]}')).toBeUndefined();
  });
});

describe('planFlowFailureResponse', () => {
  it('retries a transient failure twice with ~10s then ~30s backoff, then fails', () => {
    expect(FLOW_RETRY_DELAYS_MS).toEqual([10_000, 30_000]);
    expect(planFlowFailureResponse('TRANSIENT', 0)).toEqual({ action: 'RETRY', delayMs: 10_000 });
    expect(planFlowFailureResponse('TRANSIENT', 1)).toEqual({ action: 'RETRY', delayMs: 30_000 });
    expect(planFlowFailureResponse('TRANSIENT', 2)).toEqual({ action: 'FAIL' });
  });
  it('never auto-retries policy, quota, session, timeout or unknown failures', () => {
    for (const kind of ['POLICY', 'QUOTA', 'SESSION', 'TIMEOUT', 'UNKNOWN'] as const) {
      expect(planFlowFailureResponse(kind, 0)).toEqual({ action: 'FAIL' });
    }
  });
});

describe('failure message round trip', () => {
  it('embeds the kind, raw text, code and retry count so the UI can explain it', () => {
    const msg = formatFlowFailureMessage({ kind: 'POLICY', raw: 'vi phạm chính sách', code: 'PUBLIC_ERROR_UNSAFE_GENERATION', retries: 0, trace: 'w5s' });
    expect(msg).toMatch(/^FLOW_GENERATION_FAILED\[POLICY\]/);
    expect(msg).toContain('raw="vi phạm chính sách"');
    expect(msg).toContain('code=PUBLIC_ERROR_UNSAFE_GENERATION');
    expect(parseFlowFailureKind(msg)).toBe('POLICY');
    expect(parseFlowFailureKind('FLOW_GENERATION_FAILED: old style')).toBe('TRANSIENT');
    expect(parseFlowFailureKind('something else')).toBeUndefined();
  });
});