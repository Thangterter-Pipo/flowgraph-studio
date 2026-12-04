import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readThemeCss } from '../helpers/readThemeCss';
import { friendlyError } from '../../src/ui/studio/errorCopy';

// Live e2e 2026-10-30 21:27 and 23:33: Flow showed its own card "Không thành
// công · Rất tiếc, không tạo được video này" for a really submitted Extend, yet
// the node kept waiting. 23:33 showed why: the failure-card baseline was read
// AFTER the submit settled, so a card Flow rendered within seconds was counted as
// pre-existing, and the video-attribution branch never checked for cards.
const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const loopStart = sw.indexOf('const maxWaitMs = isVideoKind(payload.kind)');
const loopBody = sw.slice(loopStart, sw.indexOf("'Timed out waiting for generated media", loopStart));

describe('Flow provider failure card ends the media wait', () => {
  it('takes the failure-card baseline before the Generate click', () => {
    const baseline = sw.indexOf('let failCardsAtSubmit = ');
    expect(baseline).toBeGreaterThan(0);
    expect(baseline).toBeLessThan(sw.indexOf('await clickAtCenter(fresh.x, fresh.y)'));
    expect(sw.slice(baseline - 4000, baseline)).toContain('Không thành công');
  });
  it('checks for a new failure card on every wait tick, before any branch', () => {
    const tick = loopBody.indexOf('waitTick += 1;');
    const check = loopBody.indexOf('await handleFlowFailure();', tick);
    expect(check).toBeGreaterThan(tick);
    expect(check).toBeLessThan(loopBody.indexOf('if (!wantVideo)', tick));
    expect(loopBody).not.toContain('failIfFlowRefused');
  });
  it('retries only transient failures, via Flow\'s own retry button, never delete/undo', () => {
    const start = sw.indexOf('const handleFlowFailure = async');
    const body = sw.slice(start, sw.indexOf('};', sw.indexOf("formatFlowFailureMessage(", start)));
    expect(body).toContain('classifyFlowFailure(');
    expect(body).toContain('planFlowFailureResponse(');
    expect(body).toContain('clickAtCenter(');
    const reader = sw.slice(sw.indexOf('const readFlowFailureCard = '), start);
    expect(reader).toMatch(/refresh/);
    expect(reader).toMatch(/delete\|undo/);
    expect(reader).toContain('chrome.scripting.executeScript');
    expect(body).not.toMatch(/^\s*if\s*\(\s*pipelined\s*\)\s*return\s*;/m);
    expect(body).toContain('readFlowFailureCard(pipelined)');
  });
  it('records Flow network error codes for the trace', () => {
    expect(sw).toContain('extractFlowErrorCode(');
    expect(sw).toMatch(/Network\.responseReceived/);
  });
});

describe('Vietnamese copy per Flow failure kind', () => {
  it('transient: says Flow refused it after automatic retries, not a timeout', () => {
    const copy = friendlyError('FLOW_GENERATION_FAILED[TRANSIENT]: Google Flow did not create this media. raw="Không thành công" retries=2', 'MEDIA_FAILED');
    expect(copy.message).toMatch(/Không thành công/);
    expect(copy.message).toMatch(/2 lần/);
    expect(copy.message).not.toMatch(/Quá thời gian/);
    expect(copy.actionLabel).toBe('Thử lại');
  });
  it('old untagged messages still read as a Flow refusal', () => {
    const copy = friendlyError('FLOW_GENERATION_FAILED: Google Flow reported a failed generation', 'MEDIA_FAILED');
    expect(copy.message).toMatch(/Không thành công/);
  });
  it('policy: suggests editing the prompt', () => {
    const copy = friendlyError('FLOW_GENERATION_FAILED[POLICY]: x retries=0', 'MEDIA_FAILED');
    expect(copy.message).toMatch(/chính sách/);
    expect(copy.message).toMatch(/sửa prompt/);
    const thirdParty = friendlyError(
      'FLOW_GENERATION_FAILED[POLICY]: Google Flow did not create this media. raw="Không thành công · Tôi không thể tạo video mà bạn yêu cầu ngay bây giờ do lợi ích của các nhà cung cấp nội dung bên thứ ba." retries=0',
      'MEDIA_FAILED',
    );
    expect(thirdParty.message).toMatch(/nhà cung cấp nội dung bên thứ ba/);
    expect(thirdParty.message).toMatch(/sửa prompt/);
  });
  it('quota: tells the user to wait instead of hammering', () => {
    const copy = friendlyError('FLOW_GENERATION_FAILED[QUOTA]: x retries=0', 'MEDIA_FAILED');
    expect(copy.message).toMatch(/đợi/);
  });
  it('session: asks to open the Flow tab and sign in / verify', () => {
    const copy = friendlyError('FLOW_GENERATION_FAILED[SESSION]: x retries=0', 'MEDIA_FAILED');
    expect(copy.message).toMatch(/mở tab Flow và đăng nhập\/xác minh/);
    expect(copy.action?.kind).toBe('REFRESH_FLOW');
  });
});

describe('node retry action styling', () => {
  it('is monochrome with no glow', () => {
    const css = readThemeCss(resolve(__dirname, '../../src/ui/theme.css'));
    const rule = css.slice(css.indexOf('.node-error-action {'), css.indexOf('}', css.indexOf('.node-error-action {')));
    expect(rule).toContain('background: transparent');
    expect(rule).toContain('border: 1px solid currentColor');
    expect(rule).not.toMatch(/box-shadow|--mf-danger/);
    const hover = css.slice(css.indexOf('.node-error-action:hover'), css.indexOf('}', css.indexOf('.node-error-action:hover')));
    expect(hover).not.toMatch(/filter|box-shadow/);
  });
});