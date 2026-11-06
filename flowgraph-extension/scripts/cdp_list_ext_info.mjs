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
await sleep(2500);
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Runtime.enable', {});

const info = await call('Runtime.evaluate', {
  expression: `(async () => {
    const out = [];
    if (chrome.management?.getAll) {
      const all = await chrome.management.getAll();
      for (const e of all) {
        out.push({
          id: e.id,
          name: e.name,
          enabled: e.enabled,
          type: e.type,
          version: e.version,
          installType: e.installType,
        });
      }
    }
    // also DOM scrape
    const mgr = document.querySelector('extensions-manager');
    const itemList = mgr?.shadowRoot?.querySelector('extensions-item-list');
    const items = [...(itemList?.shadowRoot?.querySelectorAll('extensions-item') || [])].map((i) => {
      const id = i.id || i.getAttribute('id');
      const name = i.shadowRoot?.querySelector('#name')?.textContent?.trim();
      const enable = i.shadowRoot?.querySelector('#enableToggle, cr-toggle#enableToggle');
      const on = Boolean(enable?.checked || enable?.hasAttribute('checked') || enable?.getAttribute('aria-pressed') === 'true');
      const errors = i.shadowRoot?.querySelector('#errors-button')?.textContent?.trim();
      return { id, name, on, errors };
    });
    return { management: out, dom: items };
  })()`,
  awaitPromise: true,
  returnByValue: true,
});
console.log(JSON.stringify(info.result?.value ?? info, null, 2));

const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
console.log(
  'TARGETS\n' +
    tabs.map((t) => `${t.type}|${t.url || t.title || ''}`).slice(0, 40).join('\n'),
);
ws.close();
