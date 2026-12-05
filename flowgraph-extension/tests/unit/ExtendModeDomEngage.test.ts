// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  EXTEND_CHIP_TEXT_EXPRESSION,
  EXTEND_ENGAGE_EXPRESSION,
  SCENE_BUILDER_TOAST_BUTTON_EXPRESSION,
  extendChipModelLabel,
  extendModeAllowsWrite,
  extendSubmitUsedWrongRpc,
  isExtendForwardPayload,
  isExtendRpcSubmitConfirmed,
} from '../../src/background/flowExtendMode';

// Mirrors Flow's live editor DOM (2026-10-31 09:40 UTC+7).
function mountFlowEditor(opts: { menuOpens?: boolean } = {}) {
  document.body.innerHTML = `
    <div class="timeline"><button aria-label="Thêm đoạn video"><i>add</i></button></div>
    <div class="composer">
      <button aria-label="Thêm thành phần vào ô nhập câu lệnh">add</button>
      <button aria-label="Bắt đầu tạo">arrow_forward</button>
    </div>
    <div class="cdk-overlay-container"></div>`;
  const clicks: string[] = [];
  const add = document.querySelector('button[aria-label="Thêm đoạn video"]') as HTMLButtonElement;
  add.addEventListener('click', () => {
    clicks.push('add');
    if (opts.menuOpens === false) return;
    const overlay = document.querySelector('.cdk-overlay-container')!;
    overlay.innerHTML = `
      <div class="cdk-overlay-pane"><div role="menu" class="extend-menu-panel">
        <flow-menu-item class="add-clip-option"><button role="menuitem" class="new-clip">add Thêm đoạn video</button></flow-menu-item>
        <flow-menu-item class="extend-clip-option"><button role="menuitem" class="mat-mdc-menu-trigger">keyboard_double_arrow_right Mở rộng (Veo 3.1 - Lite)</button></flow-menu-item>
      </div></div>`;
    overlay.querySelector('.new-clip')!.addEventListener('click', () => clicks.push('NEW_CLIP'));
    overlay.querySelector('.extend-clip-option button')!.addEventListener('click', () => {
      clicks.push('extend');
      overlay.innerHTML = '';
      const chip = document.createElement('button');
      chip.className = 'mdc-button extend-mode-chip';
      chip.setAttribute('aria-label', 'Thoát khỏi chế độ mở rộng');
      chip.innerText = 'Mở rộng (Veo 3.1 - Lite) close';
      chip.textContent = 'Mở rộng (Veo 3.1 - Lite) close';
      document.querySelector('.composer')!.insertBefore(chip, document.querySelector('[aria-label="Bắt đầu tạo"]'));
    });
  });
  return clicks;
}

const run = <T>(expression: string): Promise<T> => (0, eval)(expression) as Promise<T>;

beforeEach(() => {
  // happy-dom has no layout; treat every attached element as visible.
  Element.prototype.getBoundingClientRect = function () {
    return { x: 0, y: 0, left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10, toJSON() {} } as DOMRect;
  };
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    get() { return this.textContent; },
    set(v: string) { this.textContent = v; },
  });
});

describe('Flow Extend mode engagement (DOM clicks, live structure)', () => {
  it('opens the timeline menu and clicks the "Mở rộng" item, never "Thêm đoạn video"', async () => {
    const clicks = mountFlowEditor();
    const result = await run<{ ok: boolean; chip: string; stage: string }>(EXTEND_ENGAGE_EXPRESSION);
    expect(result.ok).toBe(true);
    expect(result.stage).toBe('engaged');
    expect(result.chip).toContain('Mở rộng (Veo 3.1 - Lite)');
    expect(clicks).toEqual(['add', 'extend']);
    expect(clicks).not.toContain('NEW_CLIP');
  });

  it('is idempotent when the extend chip is already engaged', async () => {
    const clicks = mountFlowEditor();
    await run(EXTEND_ENGAGE_EXPRESSION);
    const again = await run<{ ok: boolean; stage: string }>(EXTEND_ENGAGE_EXPRESSION);
    expect(again).toMatchObject({ ok: true, stage: 'already' });
    expect(clicks).toEqual(['add', 'extend']);
  });

  it('reports a precise stage (and never submits) when the menu cannot open', async () => {
    mountFlowEditor({ menuOpens: false });
    const result = await run<{ ok: boolean; stage: string }>(EXTEND_ENGAGE_EXPRESSION);
    expect(result).toMatchObject({ ok: false, stage: 'no-extend-item' });
  }, 20_000);

  it('reads the chip text only from the composer, not from an open menu', async () => {
    mountFlowEditor();
    expect(await run<string>(EXTEND_CHIP_TEXT_EXPRESSION)).toBe('');
    (document.querySelector('button[aria-label="Thêm đoạn video"]') as HTMLButtonElement).click();
    expect(await run<string>(EXTEND_CHIP_TEXT_EXPRESSION)).toBe('');
  });

  it('engages Scene Builder "Kéo dài" menu item inside .cdk-overlay-pane even without role="menu"', async () => {
    document.body.innerHTML = `
      <div class="timeline"><button aria-label="Thêm đoạn video">add</button></div>
      <div class="composer"><button aria-label="Bắt đầu tạo">arrow_forward</button></div>
      <div class="cdk-overlay-container"></div>`;
    const clicks: string[] = [];
    document.querySelector('button[aria-label="Thêm đoạn video"]')!.addEventListener('click', () => {
      clicks.push('add');
      const overlay = document.querySelector('.cdk-overlay-container')!;
      overlay.innerHTML = `
        <div class="cdk-overlay-pane"><div class="scene-popover">
          <div><button role="menuitem" class="new-clip">Thêm đoạn video</button></div>
          <div><button role="menuitem" class="extend-opt">Kéo dài</button></div>
        </div></div>`;
      overlay.querySelector('.new-clip')!.addEventListener('click', () => clicks.push('NEW_CLIP'));
      overlay.querySelector('.extend-opt')!.addEventListener('click', () => {
        clicks.push('extend');
        overlay.innerHTML = '';
        const chip = document.createElement('button');
        chip.setAttribute('aria-label', 'Thoát khỏi chế độ mở rộng');
        chip.innerText = 'Kéo dài close';
        document.querySelector('.composer')!.appendChild(chip);
      });
    });
    const result = await run<{ ok: boolean; stage: string; chip: string }>(EXTEND_ENGAGE_EXPRESSION);
    expect(result).toMatchObject({ ok: true, stage: 'engaged', chip: 'Kéo dài close' });
    expect(clicks).toEqual(['add', 'extend']);
  });

  it('locates Flow\'s post-"Cảnh mới" SceneBuilder toast button in Vietnamese and English', async () => {
    document.body.innerHTML = `
      <div><button>Đóng</button><button>Chuyển sang Trình dựng cảnh</button></div>`;
    const viHit = await run<{ x: number; y: number; text: string } | null>(SCENE_BUILDER_TOAST_BUTTON_EXPRESSION);
    expect(viHit).toMatchObject({ text: 'Chuyển sang Trình dựng cảnh' });

    document.body.innerHTML = `<div><button>Go to SceneBuilder</button></div>`;
    const enHit = await run<{ x: number; y: number; text: string } | null>(SCENE_BUILDER_TOAST_BUTTON_EXPRESSION);
    expect(enHit).toMatchObject({ text: 'Go to SceneBuilder' });

    document.body.innerHTML = `<div><button>Đóng</button></div>`;
    expect(await run(SCENE_BUILDER_TOAST_BUTTON_EXPRESSION)).toBeNull();
  });
});

describe('extend mode policy helpers', () => {
  it('parses the committed model from the chip', () => {
    expect(extendChipModelLabel('Mở rộng (Veo 3.1 - Lite) close')).toBe('Veo 3.1 - Lite');
    expect(extendChipModelLabel('')).toBe('');
  });
  it('only lets the prompt be written once extend mode is engaged', () => {
    expect(extendModeAllowsWrite('prompt')).toBe(true);
    for (const field of ['model', 'durationSeconds', 'batchCount', 'seed', 'aspectRatio', 'targetResolution']) {
      expect(extendModeAllowsWrite(field)).toBe(false);
    }
  });
  it('recognises Extend Forward payloads only', () => {
    expect(isExtendForwardPayload({ kind: 'extend', mode: 'Extend Forward', videoInput: { mediaId: 'x' } })).toBe(true);
    expect(isExtendForwardPayload({ kind: 'extend', mode: 'Edit Video', videoInput: { mediaId: 'x' } })).toBe(false);
    expect(isExtendForwardPayload({ kind: 'i2v' })).toBe(false);
  });
  it('treats any non-fZytfe generate RPC during extend as the wrong request', () => {
    expect(extendSubmitUsedWrongRpc('fZytfe')).toBe(false);
    expect(extendSubmitUsedWrongRpc('YhhmEf')).toBe(true);
    expect(extendSubmitUsedWrongRpc('')).toBe(false);
  });
  it('confirms SceneBuilder extend submission only on a non-error fZytfe reply with hint UUIDs', () => {
    expect(isExtendRpcSubmitConfirmed({
      extendForward: true,
      extendRpcResponseCount: 1,
      extendRpcHintCount: 4,
      flowNetworkErrorCode: undefined,
    })).toBe(true);
    expect(isExtendRpcSubmitConfirmed({
      extendForward: false,
      extendRpcResponseCount: 1,
      extendRpcHintCount: 4,
    })).toBe(false);
    expect(isExtendRpcSubmitConfirmed({
      extendForward: true,
      extendRpcResponseCount: 0,
      extendRpcHintCount: 4,
    })).toBe(false);
    expect(isExtendRpcSubmitConfirmed({
      extendForward: true,
      extendRpcResponseCount: 1,
      extendRpcHintCount: 0,
    })).toBe(false);
    expect(isExtendRpcSubmitConfirmed({
      extendForward: true,
      extendRpcResponseCount: 1,
      extendRpcHintCount: 4,
      flowNetworkErrorCode: 'http429',
    })).toBe(false);
  });
});
