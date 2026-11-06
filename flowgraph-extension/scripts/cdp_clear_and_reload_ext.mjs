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

// 1) Clear errors page
{
  const page = await (
    await fetch(
      'http://127.0.0.1:9222/json/new?' + encodeURIComponent(`chrome://extensions/?errors=${EXT}`),
      { method: 'PUT' },
    )
  ).json();
  await sleep(2500);
  const { ws, call } = await connect(page.webSocketDebuggerUrl);
  await call('Runtime.enable', {});
  const cleared = await call('Runtime.evaluate', {
    expression: `(() => {
      const walk = (n, d = 0) => {
        if (!n || d > 10) return null;
        const buttons = [...(n.querySelectorAll?.('cr-button, button') || [])];
        const clear = buttons.find((b) => /xoá tất cả|clear all|clear/i.test(b.innerText || ''));
        if (clear) { clear.click(); return 'clicked'; }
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
  console.log('CLEAR', JSON.stringify(cleared.result?.value ?? cleared));
  ws.close();
}

await sleep(1000);

// 2) Reload extension
{
  const page = await (
    await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('chrome://extensions/'), {
      method: 'PUT',
    })
  ).json();
  await sleep(2500);
  const { ws, call } = await connect(page.webSocketDebuggerUrl);
  await call('Runtime.enable', {});
  const reloaded = await call('Runtime.evaluate', {
    expression: `(() => {
      const mgr = document.querySelector('extensions-manager');
      const itemList = mgr?.shadowRoot?.querySelector('extensions-item-list');
      const item = [...(itemList?.shadowRoot?.querySelectorAll('extensions-item') || [])]
        .find((i) => (i.id || i.getAttribute('id')) === ${JSON.stringify(EXT)});
      const reload = item?.shadowRoot?.querySelector('#dev-reload-button');
      if (!reload) return { ok: false, reason: 'no-reload' };
      reload.click();
      return { ok: true };
    })()`,
    returnByValue: true,
  });
  console.log('RELOAD', JSON.stringify(reloaded.result?.value ?? reloaded));
  ws.close();
}

await sleep(4000);
await fetch(
  'http://127.0.0.1:9222/json/new?' +
    encodeURIComponent(`chrome-extension://${EXT}/studio.html`),
  { method: 'PUT' },
);
await sleep(3000);
const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
console.log(
  tabs
    .filter((t) => t.type === 'service_worker' || String(t.url || '').includes(EXT))
    .map((t) => t.type + '|' + t.url)
    .join('\n') || 'NO_SW',
);
