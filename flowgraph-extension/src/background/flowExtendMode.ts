// flowExtendMode.ts — how FlowGraph puts Flow's /edit/<mediaId> editor into the
// real "Mở rộng" (Extend) mode and proves it before submitting.
//
// Live DOM 2026-10-31 09:40 (UTC+7), Flow editor:
//   timeline button  aria-label="Thêm đoạn video" (icon "add")
//     -> mat-menu  div[role=menu].extend-menu-panel
//          "Thêm đoạn video"                 (adds a NEW clip: YhhmEf + veo_3_1_t2v_lite)
//          flow-menu-item.extend-clip-option > button[role=menuitem]
//          "Mở rộng (Veo 3.1 - Lite)"         (true extension: fZytfe + veo_3_1_extension_lite)
//   engaged chip     button.extend-mode-chip aria-label="Thoát khỏi chế độ mở rộng"
//                    text "Mở rộng (Veo 3.1 - Lite) close"
// A CDP pointer click on the timeline button did NOT open the menu (tooltip only),
// which is the user's "Flow chưa chuyển sang chế độ Mở rộng" failure; a DOM
// .click() opens it and engages the chip deterministically. In extend mode the
// composer has no Settings/model trigger: opening Settings to "switch model"
// leaves extend mode, and the next Generate becomes a new T2V clip (YhhmEf).

export const EXTEND_CHIP_SELECTOR = [
  'button[aria-label="Thoát khỏi chế độ mở rộng"]',
  'button[aria-label="Exit extend mode"]',
  'button[class*="extend-mode"]',
].join(', ');

/** Page expression: visible extend chip text, or '' when extend mode is not engaged. */
export const EXTEND_CHIP_TEXT_EXPRESSION = `(() => {
  const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const direct = [...document.querySelectorAll(${JSON.stringify(EXTEND_CHIP_SELECTOR)})].find(visible);
  if (direct) return clean(direct.innerText);
  const byText = [...document.querySelectorAll('button')].find((b) => visible(b)
    && /^(Mở rộng|Kéo dài|Extend)\\b/i.test(clean(b.innerText)) && /close$/.test(clean(b.innerText))
    && !b.closest('[role="menu"], .cdk-overlay-pane'));
  return byText ? clean(byText.innerText) : '';
})()`;

/**
 * Page expression (awaitPromise): engage Flow's Extend mode with DOM clicks.
 * Resolves { ok, stage, chip }. Never clicks "Thêm đoạn video" inside the menu
 * (that item creates a new clip instead of extending the source).
 */
export const EXTEND_ENGAGE_EXPRESSION = `(async () => {
  const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const chipText = () => ${EXTEND_CHIP_TEXT_EXPRESSION};
  const already = chipText();
  if (already) return { ok: true, stage: 'already', chip: already };
  const isAdd = (b) => {
    if (b.closest('[role="menu"], .cdk-overlay-pane')) return false;
    const aria = (b.getAttribute('aria-label') || '').trim();
    const icon = clean(b.querySelector('mat-icon, i')?.textContent || '');
    return aria === 'Thêm đoạn video' || aria === 'Add clip' || clean(b.innerText) === 'add_2' || icon === 'add_2';
  };
  let add;
  for (let i = 0; i < 40 && !add; i += 1) {
    add = [...document.querySelectorAll('button')].find(isAdd);
    if (!add) await sleep(250);
  }
  if (!add) return { ok: false, stage: 'no-add-button', chip: '' };
  const findItem = () => {
    const tagged = document.querySelector('flow-menu-item.extend-clip-option button, flow-menu-item.extend-clip-option [role="menuitem"]');
    if (tagged) return tagged;
    return [...document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] button, .cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane button')]
      .find((b) => /^(?:keyboard_double_arrow_right\\s*|fast_forward\\s*|»\\s*)?(Mở rộng|Kéo dài|Extend)\\b/i.test(clean(b.innerText))) || null;
  };
  let item = findItem();
  for (let open = 0; open < 3 && !item; open += 1) {
    add.click();
    for (let i = 0; i < 12 && !item; i += 1) { await sleep(150); item = findItem(); }
  }
  if (!item) return { ok: false, stage: 'no-extend-item', chip: '' };
  const itemText = clean(item.innerText).replace(/^keyboard_double_arrow_right\\s*/, '');
  const ir = item.getBoundingClientRect();
  const itemRect = ir.width > 0 && ir.height > 0 ? { x: ir.left + ir.width / 2, y: ir.top + ir.height / 2 } : null;
  item.click();
  for (let i = 0; i < 20; i += 1) {
    const chip = chipText();
    if (chip) return { ok: true, stage: 'engaged', chip, item: itemText };
    await sleep(150);
  }
  return { ok: false, stage: 'chip-not-visible', chip: '', item: itemText, itemRect };
})()`;

/** "Mở rộng (Veo 3.1 - Lite) close" -> "Veo 3.1 - Lite". */
export function extendChipModelLabel(chipText: string): string {
  const match = String(chipText ?? '').match(/\(([^)]+)\)/);
  return match ? match[1].replace(/\s+/g, ' ').trim() : '';
}

export function isExtendForwardPayload(payload: { kind?: string; mode?: string; videoInput?: { mediaId?: string } }): boolean {
  return payload.kind === 'extend' && (payload.mode ?? 'Extend Forward') === 'Extend Forward' && Boolean(payload.videoInput?.mediaId);
}

/**
 * Which composer writes are allowed once Flow is in extend mode. The extend item
 * fixes the model (Flow only offers its Lite extension model) and the clip length,
 * and its composer has no Settings trigger, so model/duration/batch/seed writes
 * would either do nothing or knock Flow out of extend mode.
 */
export function extendModeAllowsWrite(field: string): boolean {
  return field === 'prompt';
}

/** Page expression: find the visible "Chuyển sang Trình dựng cảnh" / "Go to SceneBuilder" toast button after creating a new scene. */
export const SCENE_BUILDER_TOAST_BUTTON_EXPRESSION = `(() => {
  const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
  const btn = [...document.querySelectorAll('button, a[role="button"]')]
    .find((b) => {
      const r = b.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const text = clean(b.innerText || b.getAttribute('aria-label') || '');
      return /Chuyển sang Trình dựng cảnh|Mở trong Trình dựng cảnh|Go to Scene\\s*Builder|Open in Scene\\s*Builder|Go to scene/i.test(text);
    });
  if (!btn) return null;
  const r = btn.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: clean(btn.innerText || btn.getAttribute('aria-label') || '') };
})()`;

/** Result of a Flow generate RPC is only a true extension when Flow used fZytfe. */
export const FLOW_EXTEND_RPC = 'fZytfe';
export function extendSubmitUsedWrongRpc(rpc: string): boolean {
  const id = String(rpc ?? '').trim();
  return Boolean(id) && id !== FLOW_EXTEND_RPC;
}

/**
 * In Flow's SceneBuilder (/scene/<sceneId>) Extend mode, Generate sends the real
 * fZytfe batchexecute RPC and starts rendering without clearing the ProseMirror
 * composer text. Confirming submit from a non-error fZytfe reply carrying hint
 * UUIDs avoids duplicate clicks/Enter retries while rejecting wrong RPCs or errors.
 */
export function isExtendRpcSubmitConfirmed(params: {
  extendForward: boolean;
  extendRpcResponseCount: number;
  extendRpcHintCount: number;
  flowNetworkErrorCode?: string;
}): boolean {
  return params.extendForward
    && params.extendRpcResponseCount > 0
    && params.extendRpcHintCount > 0
    && !params.flowNetworkErrorCode;
}
