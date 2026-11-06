const EXT = 'doibgbebcgbecadimjcclbbhpaodijdp';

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
  async function call(method, params = {}, limit = 30_000) {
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

async function findItemEval(action) {
  return `(() => {
    const mgr = document.querySelector('extensions-manager');
    const itemList = mgr?.shadowRoot?.querySelector('extensions-item-list');
    const item = [...(itemList?.shadowRoot?.querySelectorAll('extensions-item') || [])]
      .find((i) => (i.id || i.getAttribute('id')) === ${JSON.stringify(EXT)});
    if (!item?.shadowRoot) return { ok: false, reason: 'no-item' };
    const enable = item.shadowRoot.querySelector('#enableToggle, cr-toggle#enableToggle');
    const reload = item.shadowRoot.querySelector('#dev-reload-button');
    const errors = item.shadowRoot.querySelector('#errors-button, a.errors-link, #errors');
    const isOn = () => Boolean(enable?.checked || enable?.hasAttribute('checked') || enable?.getAttribute('aria-pressed') === 'true');
    const before = isOn();
    ${action}
    return { ok: true, before, after: isOn() };
  })()`;
}

const page = await (
  await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('chrome://extensions/'), {
    method: 'PUT',
  })
).json();
await sleep(2500);
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Page.bringToFront', {});
await call('Runtime.enable', {});

// Clear errors if button exists
await call('Runtime.evaluate', {
  expression: `(() => {
    const mgr = document.querySelector('extensions-manager');
    const itemList = mgr?.shadowRoot?.querySelector('extensions-item-list');
    const item = [...(itemList?.shadowRoot?.querySelectorAll('extensions-item') || [])]
      .find((i) => (i.id || i.getAttribute('id')) === ${JSON.stringify(EXT)});
    const btn = item?.shadowRoot?.querySelector('#errors-button');
    if (btn) btn.click();
    return Boolean(btn);
  })()`,
  returnByValue: true,
});
await sleep(1000);
await call('Runtime.evaluate', {
  expression: `(() => {
    const mgr = document.querySelector('extensions-manager');
    const errPage = mgr?.shadowRoot?.querySelector('extensions-error-page');
    const clear = errPage?.shadowRoot?.querySelector('#clear-all-button, cr-button#clear-all-button');
    if (clear) { clear.click(); return 'cleared'; }
    // try walk
    function findClear(root, d=0) {
      if (!root || d>8) return null;
      const el = root.querySelector?.('#clear-all-button');
      if (el) return el;
      for (const n of root.querySelectorAll?.('*') || []) {
        if (n.shadowRoot) { const f = findClear(n.shadowRoot, d+1); if (f) return f; }
      }
      return null;
    }
    const c = findClear(document);
    if (c) { c.click(); return 'cleared-walk'; }
    return 'no-clear';
  })()`,
  returnByValue: true,
});
console.log('clear', 'done');
await sleep(500);

// Navigate back to extensions list
await call('Page.navigate', { url: 'chrome://extensions/' });
await sleep(2000);

// Disable
let r = await call('Runtime.evaluate', {
  expression: await findItemEval(`
    if (before && enable) enable.click();
  `),
  returnByValue: true,
});
console.log('DISABLE', JSON.stringify(r.result?.value ?? r));
await sleep(2500);

// Enable
r = await call('Runtime.evaluate', {
  expression: await findItemEval(`
    if (!before && enable) enable.click();
  `),
  returnByValue: true,
});
console.log('ENABLE', JSON.stringify(r.result?.value ?? r));
await sleep(3000);

// Reload once
r = await call('Runtime.evaluate', {
  expression: await findItemEval(`
    if (reload && before) reload.click();
  `),
  returnByValue: true,
});
console.log('RELOAD', JSON.stringify(r.result?.value ?? r));
await sleep(4000);

ws.close();

const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
console.log(
  'TARGETS\n' +
    tabs
      .filter((t) => t.type === 'service_worker' || String(t.url || '').includes(EXT))
      .map((t) => t.type + '|' + t.url)
      .join('\n'),
);
