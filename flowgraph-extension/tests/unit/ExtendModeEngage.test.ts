import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Live e2e 2026-10-30 23:33 root cause: the editor's Extend entry point is now a
// Vietnamese "Thêm đoạn video" (icon "add") button that opens a menu with
// "Mở rộng (Veo 3.1 - Lite)". The binder only looked for aria "Add clip" /
// icon "add_2", found nothing, and silently fell through, so our prompt went
// into the EDIT composer ("Mô tả cách chỉnh sửa video này…"). Flow answered
// that edit with "Không thành công". A manual Extend through the menu ("Tiếp
// theo là gì?" composer + "Mở rộng" chip) was accepted and rendered.
const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8').replace(/\r\n/g, '\n');
const start = sw.indexOf('// In /edit/<mediaId> editor, the video is ALREADY the active canvas media!');
const body = sw.slice(start, sw.indexOf('// STRICT VERIFICATION', start));

const engageModule = readFileSync(resolve(__dirname, '../../src/background/flowExtendMode.ts'), 'utf8');

describe('Extend Forward engages Flow\'s real Extend mode', () => {
  it('finds the Vietnamese "Thêm đoạn video" button as well as the legacy one', () => {
    expect(engageModule).toContain('Thêm đoạn video');
    expect(engageModule).toContain('Add clip');
    expect(body).toContain('EXTEND_ENGAGE_EXPRESSION');
  });
  it('picks the "Mở rộng" menu item and verifies the Extend chip before typing', () => {
    expect(engageModule).toContain('extend-clip-option');
    expect(engageModule).toContain('Thoát khỏi chế độ mở rộng');
  });
  it('fails closed (no adapter retries) instead of submitting through the edit composer', () => {
    expect(body).toContain('EXTEND_MODE_NOT_ENGAGED');
    expect(body).toMatch(/EXTEND_MODE_NOT_ENGAGED[^;]*false,\n\s*\)/);
  });
  it('self-heals with a bounded number of engage attempts', () => {
    expect(body).toMatch(/attempt < EXTEND_ENGAGE_ATTEMPTS/);
    expect(sw).toMatch(/const EXTEND_ENGAGE_ATTEMPTS = 3;/);
  });
  // Live 2026-10-31 00:17: with the Chrome window hidden, Flow's menu never
  // opened (document.visibilityState=hidden); focus emulation made it open.
  it('enables focus emulation so Flow menus open in a hidden window', () => {
    expect(body.indexOf('Emulation.setFocusEmulationEnabled')).toBeGreaterThan(-1);
    expect(body.indexOf('Emulation.setFocusEmulationEnabled')).toBeLessThan(body.indexOf('EXTEND_ENGAGE_EXPRESSION'));
  });
  it('never opens Settings to switch model or duration in extend mode', () => {
    expect(sw).toMatch(/if \(extendForwardRun\) return;/);
    expect(sw).toMatch(/extendModeAllowsWrite\(settingWrites\[index\]\.field\)/);
  });
  it('supports right-click gallery menu fallback, fail-closed submenu check, and SceneBuilder toast handoff', () => {
    expect(sw).toContain('SCENE_BUILDER_TOAST_BUTTON_EXPRESSION');
    expect(sw).toContain("diag: 'no-new-scene-item'");
    expect(sw).toContain("button: 'right'");
  });
  it('confirms SceneBuilder fZytfe extend submissions without composer clearing and guards against parent-clip misattribution', () => {
    expect(sw).toContain('isExtendRpcSubmitConfirmed({');
    expect(sw).toContain("submitTrace.push('extend-rpc-confirmed')");
    expect(sw).toContain("el.closest('flow-edit-video-prompt-box, [contenteditable=\"true\"]')");
    expect(sw).toContain('if (extendForwardRun && (!entry.prompt || !exactEditorPromptMatches(entry.prompt, normalizedPrompt))) continue;');
  });
});
