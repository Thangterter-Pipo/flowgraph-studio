import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isFlowRecaptchaTimeoutException } from '../../src/background/swFlowPageSignals';

const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const recaptchaTimeout = {
  timestamp: 2_000_000,
  exceptionDetails: {
    text: 'Uncaught (in promise)',
    exception: { description: 'Error: Timed out.\n    at https://www.gstatic.com/recaptcha/releases/x/recaptcha__vi.js:277:375' },
  },
};

describe('Flow reCAPTCHA timeout signal (diagnostic only)', () => {
  it('recognises the reCAPTCHA "Timed out" page exception after submit', () => {
    expect(isFlowRecaptchaTimeoutException(recaptchaTimeout, 1_999_000)).toBe(true);
  });
  it('ignores exceptions from before the submit (Runtime.enable replays old ones)', () => {
    expect(isFlowRecaptchaTimeoutException(recaptchaTimeout, 2_000_001)).toBe(false);
  });
  it('ignores unrelated page exceptions', () => {
    expect(isFlowRecaptchaTimeoutException({ timestamp: 2_000_000, exceptionDetails: { exception: { description: 'Error: Timed out.' }, url: 'https://flow.google.com/app.js' } }, 0)).toBe(false);
  });
  it('only records a trace marker; it never fails a node (I2V succeeded despite it)', () => {
    const start = sw.indexOf('const maxWaitMs = isVideoKind(payload.kind)');
    const tail = sw.slice(start);
    expect(tail).toContain('flow-recaptcha-timeout');
    expect(tail).toContain('chrome.debugger.onEvent.removeListener(onFlowPageException)');
    expect(sw).not.toContain('FLOW_RECAPTCHA_TIMEOUT_TAG');
  });
});

describe('video tile opener on the Extend editor', () => {
  const body = () => {
    const start = sw.indexOf('const openVideoTileAndGetId = async (');
    return sw.slice(start, sw.indexOf('const beforeIds = (await readMediaIds())', start));
  };
  it('ignores the already-open source editor id', () => {
    expect(body()).toMatch(/m\[1\] === startEditId\) continue;/);
  });
  it('does not navigate away from the editor when no new clip id appeared', () => {
    expect(body()).toMatch(/if \(!startEditId\) \{\s*await debuggerSendCommand\(target, 'Page\.navigate', \{ url: galleryUrl \}\)/);
  });
});
