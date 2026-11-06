import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Live e2e 2026-10-30: I2V/Extend failed with "Flow settings menu did not open."
// The synthetic chip click DID open the composer settings overlay, but its text
// in VIDEO/Components mode no longer contains Image/Video tab labels, while the
// stale media-picker overlay does ("image Hình ảnh"). The recognizer must accept
// the former and reject the latter.
const SETTINGS_VIDEO_COMPONENTS =
  'crop_free Khung hình chrome_extension Thành phần crop_16_9 16:9 crop_9_16 9:16 Veo 3.1 - Fast arrow_drop_down Độ dài dựa trên thành phần · 4 giây Quá trình tạo sẽ tốn 20 tín dụng';
const ASSET_PICKER =
  'Tháng 10 03 - 15:47 dashboard Tất cả image Hình ảnh voice_selection Giọng nói accessibility_new Nhân vật face Hình đại diện drive_folder_upload Tệp tải lên upload Tải nội dung nghe nhìn lên search Gần đây Red paper boat on lake Hình ảnh';
const SETTINGS_LEGACY_TABS = 'image Hình ảnh videocam Video crop_16_9 16:9 x1 x2 Nano Banana 2';

function loadRecognizer(): (text: string) => boolean {
  const source = readFileSync(resolve(__dirname, '../../public/content/flow-content-script.js'), 'utf8');
  const match = source.match(/function isComposerSettingsMenuText\(text\) \{[\s\S]*?\r?\n {2}\}\r?\n/);
  expect(match, 'isComposerSettingsMenuText must exist in the content script').not.toBeNull();
  // eslint-disable-next-line no-new-func
  return new Function(`${match![0]}; return isComposerSettingsMenuText;`)() as (text: string) => boolean;
}

describe('Flow composer settings menu recognizer', () => {
  it('accepts the VIDEO/Components settings pane that has no Image/Video tabs', () => {
    expect(loadRecognizer()(SETTINGS_VIDEO_COMPONENTS)).toBe(true);
  });
  it('rejects the media/asset picker overlay even though it says "image Hình ảnh"', () => {
    expect(loadRecognizer()(ASSET_PICKER)).toBe(false);
  });
  it('still accepts the legacy settings pane with Image/Video tabs', () => {
    expect(loadRecognizer()(SETTINGS_LEGACY_TABS)).toBe(true);
  });
  it('openComposerSettings uses the recognizer instead of the raw Image/Video regex', () => {
    const source = readFileSync(resolve(__dirname, '../../public/content/flow-content-script.js'), 'utf8');
    const body = source.slice(source.indexOf('async function openComposerSettings()'), source.indexOf('function findSettingsTab('));
    expect(body).not.toContain('/Hình ảnh|Video|image|videocam/i.test');
    expect(body.match(/isComposerSettingsMenuText\(/g)?.length).toBe(3);
  });
});