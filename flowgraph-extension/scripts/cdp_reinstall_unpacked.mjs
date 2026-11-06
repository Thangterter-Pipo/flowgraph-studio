/** Remove FlowGraph then Load unpacked from dist/. */
const EXT = 'doibgbebcgbecadimjcclbbhpaodijdp';
const DIST = 'E:\\\\Flow_veo\\\\flowgraph-extension\\\\dist';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  let id = 1;
  async function call(method, params = {}, limit = 60_000) {
    const my = id++;
    const p = new Promise((res, rej) => {
      const tm = setTimeout(() => rej(new Error('timeout ' + method)), limit);
      function h(e) {
        const m = JSON.parse(e.data);
        if (m.id !== my) return;
        clearTimeout(tm);
        ws.removeEventListener('message', h);
        if (m.error) rej(new Error(m.error.message));
        else res(m.result);
      }
      ws.addEventListener('message', h);
    });
    ws.send(JSON.stringify({ id: my, method, params }));
    return p;
  }
  return { ws, call };
}

const page = await (
  await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('chrome://extensions/'), {
    method: 'PUT',
  })
).json();
await sleep(3000);
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Page.bringToFront', {});
await call('Runtime.enable', {});

// Ensure developer mode
await call('Runtime.evaluate', {
  expression: `(() => {
    const mgr = document.querySelector('extensions-manager');
    const toolbar = mgr?.shadowRoot?.querySelector('extensions-toolbar');
    const toggle = toolbar?.shadowRoot?.querySelector('#devMode, cr-toggle#devMode');
    if (toggle && !(toggle.checked || toggle.hasAttribute('checked'))) toggle.click();
    return true;
  })()`,
  returnByValue: true,
});
await sleep(800);

// Remove existing extension if present
const removed = await call('Runtime.evaluate', {
  expression: `(() => {
    const mgr = document.querySelector('extensions-manager');
    const itemList = mgr?.shadowRoot?.querySelector('extensions-item-list');
    const item = [...(itemList?.shadowRoot?.querySelectorAll('extensions-item') || [])]
      .find((i) => (i.id || i.getAttribute('id')) === ${JSON.stringify(EXT)});
    if (!item) return { ok: true, removed: false };
    const removeBtn = item.shadowRoot?.querySelector('#remove-button, cr-button#removeButton, .remove-button');
    if (!removeBtn) return { ok: false, reason: 'no-remove-btn' };
    removeBtn.click();
    return { ok: true, removed: true };
  })()`,
  returnByValue: true,
});
console.log('REMOVE_CLICK', JSON.stringify(removed.result?.value ?? removed));
await sleep(800);

// Confirm dialog if any
const confirmed = await call('Runtime.evaluate', {
  expression: `(() => {
    const dialogs = [...document.querySelectorAll('cr-dialog, dialog, .cr-dialog-host')];
    // pierce shadows for confirm
    const walk = (n, d = 0) => {
      if (!n || d > 8) return null;
      const btns = [...(n.querySelectorAll?.('cr-button, button') || [])];
      const yes = btns.find((b) => /remove|xoá|xóa|ok|yes|đồng ý/i.test((b.innerText || '') + ' ' + (b.getAttribute('aria-label') || '')));
      if (yes) { yes.click(); return 'clicked'; }
      if (n.shadowRoot) {
        const hit = walk(n.shadowRoot, d + 1);
        if (hit) return hit;
      }
      for (const c of n.children || []) {
        const hit = walk(c, d + 1);
        if (hit) return hit;
      }
      return null;
    };
    return { result: walk(document.documentElement) };
  })()`,
  returnByValue: true,
});
console.log('CONFIRM', JSON.stringify(confirmed.result?.value ?? confirmed));
await sleep(1500);

// Prefer chrome.developerPrivate if exposed to extensions page (Chrome WebUI).
const loaded = await call('Runtime.evaluate', {
  expression: `(async () => {
    const api = chrome.developerPrivate || chrome.management;
    if (chrome.developerPrivate?.loadUnpacked) {
      try {
        // loadUnpacked usually opens a folder picker — cannot automate path easily.
        return { ok: false, reason: 'loadUnpacked-requires-native-file-dialog' };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    }
    return {
      ok: false,
      reason: 'no-programmatic-load',
      hasDeveloperPrivate: Boolean(chrome.developerPrivate),
      keys: Object.keys(chrome.developerPrivate || {}),
    };
  })()`,
  returnByValue: true,
  awaitPromise: true,
});
console.log('LOAD', JSON.stringify(loaded.result?.value ?? loaded));
ws.close();
