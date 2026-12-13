// @vitest-environment happy-dom
// Regression: Flow's IMAGE-mode composer moved aspect ratio into a nested dropdown
// (live 2026-12-06: settings button aria-label="Tỷ lệ khung hình: 16:9",
// aria-haspopup="menu" -> .aspect-ratio-menu-panel with 14 [role=menuitemradio]
// items such as "16:9 Màn hình rộng" / "9:16 Tin bài"). writeAspectRatio only knew
// the legacy toggle group, so 9:16 <-> 16:9 never switched unless Flow already
// matched. VIDEO mode still renders the legacy "crop_16_9 16:9 / crop_9_16 9:16"
// toggles, which must keep working. Also covers the stale closed submenu that
// Angular keeps mounted (mat-menu-panel-exit-animation) in a background tab.
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SOURCE = readFileSync(resolve(__dirname, '../../public/content/flow-content-script.js'), 'utf8');

function extractFunction(name: string): string {
  const re = new RegExp(`\\n\\s*(?:async\\s+)?function ${name}\\(`);
  const match = re.exec(SOURCE);
  if (!match) throw new Error(`function ${name} not found in content script`);
  const start = match.index + 1;
  const open = SOURCE.indexOf('{', SOURCE.indexOf(')', start));
  let depth = 0;
  for (let i = open; i < SOURCE.length; i += 1) {
    const ch = SOURCE[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return SOURCE.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced function ${name}`);
}

function extractConst(name: string): string {
  const match = new RegExp(`\\n\\s*(const ${name} = [^\\n]+;)`).exec(SOURCE);
  if (!match) throw new Error(`const ${name} not found`);
  return match[1];
}

const FUNCTIONS = [
  'normalizeSettingText', 'isComposerSettingsMenuText', 'findOpenMenus', 'clickMenuItemLike',
  'findSettingsChip', 'findModelChip', 'closeOpenMenus', 'openComposerSettings', 'aspectRatioFromChip',
  'selectedAspectRatioInMenu', 'writeAspectRatio', 'findNestedAspectRatioTrigger',
  'aspectRatioFromNestedTrigger', 'strictAspectRatioFromChip', 'aspectRatioMenuItemValue',
  'findAspectRatioMenuItems', 'liveComposerSettingsMenu', 'nestedAspectRatioApplied', 'writeNestedAspectRatio',
];

type WriteResult = { ok: boolean; code?: string; value?: string; message?: string; detail?: unknown };
function loadWriter(): (value: string, originEventId?: string) => Promise<WriteResult> {
  const body = `
    const echoSuppression = new Map();
    const suppressEcho = (field, value) => echoSuppression.set(field, value);
    const emitSyncState = () => {};
    const syncSleep = () => new Promise((r) => setTimeout(r, 0));
    ${extractConst('ASPECT_RATIO_TRIGGER_ARIA_RE')}
    ${FUNCTIONS.map(extractFunction).join('\n')}
    return writeAspectRatio;`;
  return new Function(body)() as (value: string, originEventId?: string) => Promise<WriteResult>;
}

const RATIOS: Array<[string, string]> = [
  ['8:1', 'Biểu ngữ rộng'], ['4:1', 'Toàn cảnh'], ['21:9', 'Điện ảnh'], ['16:9', 'Màn hình rộng'],
  ['3:2', 'Ảnh'], ['4:3', 'TV'], ['5:4', 'In'], ['1:8', 'Hình chữ nhật đứng'], ['1:4', 'Biểu ngữ dọc'],
  ['9:16', 'Tin bài'], ['2:3', 'Áp phích'], ['3:4', 'Chân dung'], ['4:5', 'Bài đăng mạng xã hội'], ['1:1', 'Ảnh đại diện'],
];
const ICON: Record<string, string> = { '16:9': 'crop_16_9', '9:16': 'crop_9_16', '1:1': 'crop_square' };

interface Harness { clicks: string[]; setChipRatio: (r: string) => void }

function mountImageMode(initial: string, opts: { commit?: boolean; chipFollows?: boolean } = {}): Harness {
  const commit = opts.commit ?? true;
  const chipFollows = opts.chipFollows ?? true;
  const clicks: string[] = [];
  document.body.innerHTML = `
    <flow-prompt-box><button class="settings-trigger-button" aria-label="Điều kiện kích hoạt cài đặt">
      <span class="settings-summary">🍌 Nano Banana Pro <mat-icon class="google-symbols" id="chipIcon">${ICON[initial] ?? 'crop_free'}</mat-icon> x1</span>
    </button></flow-prompt-box>
    <div class="cdk-overlay-container">
      <div class="cdk-overlay-pane" id="settingsPane"><flow-prompt-box-settings><div class="settings-content">
        <flow-toggles aria-label="Chế độ"><mat-button-toggle-group role="radiogroup">
          <button type="button" class="mat-button-toggle-button" role="radio" aria-checked="true"><mat-icon class="google-symbols">image</mat-icon><span class="toggle-text">Hình ảnh</span></button>
          <button type="button" class="mat-button-toggle-button" role="radio" aria-checked="false"><mat-icon class="google-symbols">videocam</mat-icon><span class="toggle-text">Video</span></button>
        </mat-button-toggle-group></flow-toggles>
        <button id="ratioTrigger" aria-label="Tỷ lệ khung hình: ${initial}" aria-haspopup="menu" aria-expanded="false" class="mat-mdc-menu-trigger">${initial} <mat-icon class="google-symbols">arrow_drop_down</mat-icon></button>
        <button aria-label="Chọn nhóm mô hình" aria-haspopup="menu" class="mat-mdc-menu-trigger">🍌 Nano Banana Pro <mat-icon class="google-symbols">arrow_drop_down</mat-icon></button>
        <mat-button-toggle-group role="radiogroup"><button type="button" class="mat-button-toggle-button" role="radio" aria-checked="true">x1</button></mat-button-toggle-group>
      </div></flow-prompt-box-settings></div>
    </div>`;
  const trigger = document.getElementById('ratioTrigger')!;
  const chipIcon = document.getElementById('chipIcon')!;
  const setChipRatio = (r: string) => { chipIcon.textContent = ICON[r] ?? 'crop_free'; };
  let current = initial;
  trigger.addEventListener('click', () => {
    clicks.push('trigger');
    const pane = document.createElement('div');
    pane.className = 'cdk-overlay-pane';
    pane.innerHTML = `<div role="menu" class="mat-mdc-menu-panel aspect-ratio-menu-panel flow-menu-panel"><div class="aspect-ratio-menu-content">
      ${RATIOS.map(([r, caption]) => `<flow-menu-item><button mat-menu-item class="mat-mdc-menu-item" role="menuitemradio" aria-checked="${r === current}" data-r="${r}">
        <span class="mat-mdc-menu-item-text"><span class="content"><span class="item-text"><span class="label">${r}</span><span class="caption"> ${caption} </span></span></span></span></button></flow-menu-item>`).join('')}
    </div></div>`;
    document.querySelector('.cdk-overlay-container')!.appendChild(pane);
    const panel = pane.querySelector('[role="menu"]')!;
    pane.querySelectorAll('[role="menuitemradio"]').forEach((item) => {
      item.addEventListener('click', () => {
        const r = (item as HTMLElement).dataset.r!;
        clicks.push(`item:${r}`);
        // Background tab: the closed panel stays mounted mid exit-animation.
        panel.classList.add('mat-menu-panel-exit-animation');
        if (!commit) return;
        current = r;
        trigger.setAttribute('aria-label', `Tỷ lệ khung hình: ${r}`);
        trigger.firstChild!.textContent = `${r} `;
        if (chipFollows) setChipRatio(r);
      });
    });
  });
  return { clicks, setChipRatio };
}

function mountVideoMode(initial: '16:9' | '9:16'): Harness {
  const clicks: string[] = [];
  const toggle = (r: string, icon: string) => `<mat-button-toggle class="mat-button-toggle ${r === initial ? 'mat-button-toggle-checked' : ''}">
      <button type="button" class="mat-button-toggle-button" role="radio" aria-checked="${r === initial}" data-r="${r}"><span class="toggle-label"><mat-icon class="google-symbols">${icon}</mat-icon><span class="toggle-text">${r}</span></span></button></mat-button-toggle>`;
  document.body.innerHTML = `
    <flow-prompt-box><button class="settings-trigger-button" aria-label="Điều kiện kích hoạt cài đặt">
      <span class="settings-summary">Video · 720p · 8 giây <mat-icon class="google-symbols" id="chipIcon">${ICON[initial]}</mat-icon> x1</span>
    </button></flow-prompt-box>
    <div class="cdk-overlay-pane" id="settingsPane"><flow-prompt-box-settings>
      <flow-toggles aria-label="Chế độ"><button type="button" class="mat-button-toggle-button" role="radio" aria-checked="false"><span class="toggle-text">Hình ảnh</span></button>
      <button type="button" class="mat-button-toggle-button" role="radio" aria-checked="true"><span class="toggle-text">Video</span></button></flow-toggles>
      <flow-toggles aria-label="Tỷ lệ khung hình"><mat-button-toggle-group role="radiogroup">${toggle('16:9', 'crop_16_9')}${toggle('9:16', 'crop_9_16')}</mat-button-toggle-group></flow-toggles>
      <button aria-label="Chọn nhóm mô hình" aria-haspopup="menu">Veo 3.1 - Fast arrow_drop_down</button>
    </flow-prompt-box-settings></div>`;
  const chipIcon = document.getElementById('chipIcon')!;
  document.querySelectorAll('[data-r]').forEach((btn) => btn.addEventListener('click', () => {
    const r = (btn as HTMLElement).dataset.r!;
    clicks.push(`toggle:${r}`);
    document.querySelectorAll('[data-r]').forEach((b) => {
      b.setAttribute('aria-checked', String(b === btn));
      b.closest('mat-button-toggle')!.classList.toggle('mat-button-toggle-checked', b === btn);
    });
    chipIcon.textContent = ICON[r];
  }));
  return { clicks, setChipRatio: (r) => { chipIcon.textContent = ICON[r]; } };
}

let writeAspectRatio: ReturnType<typeof loadWriter>;
beforeEach(() => {
  document.body.innerHTML = '';
  writeAspectRatio = loadWriter();
});

describe('writeAspectRatio — nested IMAGE-mode dropdown', () => {
  it('switches 16:9 -> 9:16 through the nested menuitemradio and verifies trigger + chip', async () => {
    const h = mountImageMode('16:9');
    const res = await writeAspectRatio('9:16', 'evt-1');
    expect(res).toMatchObject({ ok: true, value: '9:16' });
    expect(h.clicks).toEqual(['trigger', 'item:9:16']);
    expect(document.getElementById('ratioTrigger')!.getAttribute('aria-label')).toBe('Tỷ lệ khung hình: 9:16');
    expect(document.getElementById('chipIcon')!.textContent).toBe('crop_9_16');
  });

  it('switches back 9:16 -> 16:9 and never clicks a stale exit-animation panel item', async () => {
    const h = mountImageMode('16:9');
    expect((await writeAspectRatio('9:16')).ok).toBe(true);
    // The first submenu stays mounted (stale) after selection.
    expect(document.querySelectorAll('.aspect-ratio-menu-panel.mat-menu-panel-exit-animation').length).toBe(1);
    const res = await writeAspectRatio('16:9');
    expect(res).toMatchObject({ ok: true, value: '16:9' });
    expect(h.clicks).toEqual(['trigger', 'item:9:16', 'trigger', 'item:16:9']);
  });

  it('matches the ratio label exactly (1:1 is not 21:9 / 1:8, 9:16 is not 16:9)', async () => {
    const h = mountImageMode('16:9');
    expect((await writeAspectRatio('1:1')).ok).toBe(true);
    expect(h.clicks).toEqual(['trigger', 'item:1:1']);
  });

  it('is a no-op when Flow already matches', async () => {
    const h = mountImageMode('9:16');
    expect(await writeAspectRatio('9:16')).toMatchObject({ ok: true, value: '9:16' });
    expect(h.clicks).toEqual([]);
  });

  it('fails closed with INVALID_VALUE for a ratio the dropdown does not offer', async () => {
    const h = mountImageMode('16:9');
    const res = await writeAspectRatio('7:5');
    expect(res).toMatchObject({ ok: false, code: 'INVALID_VALUE' });
    expect(h.clicks).toEqual(['trigger']);
  });

  it('fails closed with UI_NOT_READY when the selection does not commit', async () => {
    mountImageMode('16:9', { commit: false });
    const res = await writeAspectRatio('9:16');
    expect(res).toMatchObject({ ok: false, code: 'UI_NOT_READY' });
  });

  it('fails closed when the trigger changed but the composer chip still shows the old ratio', async () => {
    mountImageMode('16:9', { chipFollows: false });
    const res = await writeAspectRatio('9:16');
    expect(res).toMatchObject({ ok: false, code: 'UI_NOT_READY' });
  });

  it('recognizes non-leading ratio labels like "Dọc (9:16)" in the nested dropdown', async () => {
    const h = mountImageMode('16:9');
    const origTrigger = document.getElementById('ratioTrigger')!;
    origTrigger.setAttribute('aria-label', 'Tỷ lệ: 16:9');
    const res = await writeAspectRatio('9:16');
    expect(res).toMatchObject({ ok: true, value: '9:16' });
    expect(h.clicks).toEqual(['trigger', 'item:9:16']);
  });
});

describe('writeAspectRatio — legacy VIDEO-mode toggle group (backward compatibility)', () => {
  it('switches 16:9 -> 9:16 via the toggle and verifies the commit', async () => {
    const h = mountVideoMode('16:9');
    expect(await writeAspectRatio('9:16')).toMatchObject({ ok: true, value: '9:16' });
    expect(h.clicks).toEqual(['toggle:9:16']);
  });

  it('switches 9:16 -> 16:9 via the toggle', async () => {
    const h = mountVideoMode('9:16');
    expect(await writeAspectRatio('16:9')).toMatchObject({ ok: true, value: '16:9' });
    expect(h.clicks).toEqual(['toggle:16:9']);
  });
});
