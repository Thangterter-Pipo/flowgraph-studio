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

const page = await (
  await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('chrome://extensions/'), {
    method: 'PUT',
  })
).json();
await sleep(3000);
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Page.bringToFront', {});
await call('Runtime.enable', {});

for (let attempt = 0; attempt < 3; attempt += 1) {
  const result = await call('Runtime.evaluate', {
    expression: `(() => {
      const mgr = document.querySelector('extensions-manager');
      const itemList = mgr?.shadowRoot?.querySelector('extensions-item-list');
      const item = [...(itemList?.shadowRoot?.querySelectorAll('extensions-item') || [])]
        .find((i) => (i.id || i.getAttribute('id')) === ${JSON.stringify(EXT)});
      if (!item?.shadowRoot) return { ok: false, reason: 'no-item' };
      const enable = item.shadowRoot.querySelector('#enableToggle, cr-toggle#enableToggle');
      const reload = item.shadowRoot.querySelector('#dev-reload-button');
      const before = enable ? Boolean(enable.checked || enable.hasAttribute('checked') || enable.getAttribute('aria-pressed') === 'true') : null;
      if (enable && !before) {
        enable.click();
      }
      const after = enable ? Boolean(enable.checked || enable.hasAttribute('checked') || enable.getAttribute('aria-pressed') === 'true') : null;
      if (after && reload) reload.click();
      return { ok: true, before, after, reloaded: Boolean(after && reload) };
    })()`,
    returnByValue: true,
  });
  console.log('ATTEMPT', attempt, JSON.stringify(result.result?.value ?? result));
  await sleep(2000);
  const enabled = result.result?.value?.after;
  if (enabled) break;
}

ws.close();
await sleep(5000);
await fetch(
  'http://127.0.0.1:9222/json/new?' + encodeURIComponent(`chrome-extension://${EXT}/studio.html`),
  { method: 'PUT' },
);
await sleep(3000);
const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
console.log(
  tabs
    .filter((t) => t.type === 'service_worker' || String(t.url || '').includes(EXT))
    .map((t) => t.type + '|' + t.url)
    .join('\n') || 'NONE',
);
