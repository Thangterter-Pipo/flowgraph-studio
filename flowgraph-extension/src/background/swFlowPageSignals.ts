// swFlowPageSignals.ts - recognise provider-side failure signals that Google
// Flow only reports on its own page (not in our DOM polling).

type ExceptionThrownParams = {
  timestamp?: number;
  exceptionDetails?: {
    text?: string;
    url?: string;
    exception?: { description?: string };
  };
};

// Diagnostic only: live e2e 2026-10-30 saw this exception both around failed
// Extends and during an I2V that succeeded. We never solve or bypass reCAPTCHA.
export function isFlowRecaptchaTimeoutException(params: unknown, sinceMs: number): boolean {
  const p = (params ?? {}) as ExceptionThrownParams;
  if (typeof p.timestamp === 'number' && p.timestamp < sinceMs) return false;
  const details = p.exceptionDetails ?? {};
  const text = `${details.text ?? ''} ${details.exception?.description ?? ''}`;
  const where = `${details.url ?? ''} ${details.exception?.description ?? ''}`;
  return /timed out/i.test(text) && /recaptcha/i.test(where);
}