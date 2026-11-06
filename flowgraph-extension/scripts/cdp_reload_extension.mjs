/** Reload unpacked FlowGraph via its service worker chrome.runtime.reload(). */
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

async function listTabs() {
  return await (await fetch('http://127.0.0.1:9222/json/list')).json();
}

async function reloadViaServiceWorker() {
  const tabs = await listTabs();
  const sw = tabs.find(
    (t) => t.type === 'service_worker' && (t.url || '').includes(`chrome-extension://${EXT}/`),
  );
  if (!sw?.webSocketDebuggerUrl) return { ok: false, reason: 'no-sw' };
  const { ws, call } = await connect(sw.webSocketDebuggerUrl);
  try {
    await call('Runtime.enable', {});
    // runtime.reload() disconnects this SW immediately.
    await call(
      'Runtime.evaluate',
      { expression: 'chrome.runtime.reload()', returnByValue: true },
      5_000,
    ).catch(() => undefined);
    return { ok: true, via: 'sw-runtime-reload' };
  } finally {
    try {
      ws.close();
    } catch {
      /* ignore */
    }
  }
}

async function reloadViaExtensionsPage() {
  let tabs = await listTabs();
  let page = tabs.find((t) => t.type === 'page' && (t.url || '').includes('chrome://extensions'));
  if (!page) {
    page = await (
      await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('chrome://extensions/'), {
        method: 'PUT',
      })
    ).json();
    await sleep(3000);
    tabs = await listTabs();
    page = tabs.find((t) => t.type === 'page' && (t.url || '').includes('chrome://extensions')) || page;
  }
  if (!page?.webSocketDebuggerUrl) return { ok: false, reason: 'no-extensions-page' };

  const { ws, call } = await connect(page.webSocketDebuggerUrl);
  try {
    await call('Page.bringToFront', {});
    await call('Page.reload', { ignoreCache: true }).catch(() => undefined);
    await sleep(2500);
    await call('Runtime.enable', {});
    const expression = `(() => {
      const mgr = document.querySelector('extensions-manager');
      if (!mgr?.shadowRoot) return { ok: false, reason: 'no-manager' };
      const itemList = mgr.shadowRoot.querySelector('extensions-item-list');
      if (!itemList?.shadowRoot) return { ok: false, reason: 'no-item-list' };
      const items = [...itemList.shadowRoot.querySelectorAll('extensions-item')];
      for (const item of items) {
        const id = item.getAttribute('id') || item.id;
        if (id !== ${JSON.stringify(EXT)}) continue;
        const sr = item.shadowRoot;
        const reload = sr?.querySelector('#dev-reload-button, cr-icon-button#dev-reload-button');
        if (reload) { reload.click(); return { ok: true, via: 'reload-btn', id }; }
        return { ok: false, reason: 'no-reload-btn', id };
      }
      return {
        ok: false,
        reason: 'ext-not-found',
        count: items.length,
        ids: items.map((i) => i.id || i.getAttribute('id')),
      };
    })()`;
    const result = await call('Runtime.evaluate', { expression, returnByValue: true });
    return result.result?.value ?? { ok: false, reason: 'eval-empty' };
  } finally {
    ws.close();
  }
}

let result = await reloadViaServiceWorker();
if (!result.ok) result = await reloadViaExtensionsPage();
console.log(JSON.stringify(result));
await sleep(4000);
const after = await listTabs();
console.log(
  after
    .filter((t) => t.type === 'service_worker' && (t.url || '').includes(EXT))
    .map((t) => t.url)
    .join('\n') || 'NO_SW',
);
if (!result.ok) process.exitCode = 1;
