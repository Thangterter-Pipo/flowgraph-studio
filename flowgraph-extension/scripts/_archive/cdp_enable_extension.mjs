/** Enable developer mode + reload FlowGraph unpacked extension. */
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

let tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
let page = tabs.find((t) => t.type === 'page' && (t.url || '').includes('chrome://extensions'));
if (!page) {
  page = await (
    await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('chrome://extensions/'), {
      method: 'PUT',
    })
  ).json();
  await sleep(3000);
}
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Page.bringToFront', {});
await call('Page.navigate', { url: 'chrome://extensions/' });
await sleep(3500);
await call('Runtime.enable', {});
const result = await call('Runtime.evaluate', {
  expression: `(() => {
    const mgr = document.querySelector('extensions-manager');
    if (!mgr?.shadowRoot) {
      return { ok: false, reason: 'no-manager', title: document.title, href: location.href };
    }
    const toolbar = mgr.shadowRoot.querySelector('extensions-toolbar');
    let flippedDevMode = false;
    if (toolbar?.shadowRoot) {
      const toggle = toolbar.shadowRoot.querySelector('#devMode, cr-toggle#devMode');
      if (toggle) {
        const checked = toggle.checked || toggle.hasAttribute('checked') || toggle.getAttribute('aria-pressed') === 'true';
        if (!checked) { toggle.click(); flippedDevMode = true; }
      }
    }
    const itemList = mgr.shadowRoot.querySelector('extensions-item-list');
    if (!itemList?.shadowRoot) return { ok: false, reason: 'no-item-list', flippedDevMode };
    const items = [...itemList.shadowRoot.querySelectorAll('extensions-item')];
    const ids = items.map((i) => i.id || i.getAttribute('id'));
    const target = items.find((i) => (i.id || i.getAttribute('id')) === ${JSON.stringify(EXT)});
    if (!target) return { ok: false, reason: 'ext-not-found', ids, flippedDevMode };
    const sr = target.shadowRoot;
    const enable = sr?.querySelector('#enableToggle, cr-toggle#enableToggle');
    const reload = sr?.querySelector('#dev-reload-button, cr-icon-button#dev-reload-button');
    const errorsBtn = sr?.querySelector('#errors-button');
    const enabled = enable ? Boolean(enable.checked || enable.hasAttribute('checked')) : null;
    if (enable && enabled === false) enable.click();
    if (reload) reload.click();
    return {
      ok: true,
      ids,
      enabled,
      hadReload: Boolean(reload),
      hadErrors: Boolean(errorsBtn),
      flippedDevMode,
    };
  })()`,
  returnByValue: true,
});
console.log(JSON.stringify(result.result?.value ?? result));
ws.close();
await sleep(4500);
tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
console.log(
  tabs
    .filter((t) => t.type === 'service_worker')
    .map((t) => t.url)
    .join('\n') || 'NO_SW',
);
