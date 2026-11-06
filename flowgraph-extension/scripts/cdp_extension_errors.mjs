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

const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
let page = tabs.find((t) => t.type === 'page' && (t.url || '').includes('chrome://extensions'));
if (!page) {
  page = await (
    await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('chrome://extensions/'), {
      method: 'PUT',
    })
  ).json();
  await sleep(2500);
}
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Page.bringToFront', {});
await call('Runtime.enable', {});

// Click errors button then scrape the error page/dialog.
const clicked = await call('Runtime.evaluate', {
  expression: `(() => {
    const mgr = document.querySelector('extensions-manager');
    const itemList = mgr?.shadowRoot?.querySelector('extensions-item-list');
    const item = [...(itemList?.shadowRoot?.querySelectorAll('extensions-item') || [])]
      .find((i) => (i.id || i.getAttribute('id')) === ${JSON.stringify(EXT)});
    const btn = item?.shadowRoot?.querySelector('#errors-button, .errors-button, cr-button#errors-button');
    if (!btn) return { ok: false, reason: 'no-errors-button' };
    btn.click();
    return { ok: true };
  })()`,
  returnByValue: true,
});
console.log('CLICK', JSON.stringify(clicked.result?.value ?? clicked));
await sleep(2000);

const errors = await call('Runtime.evaluate', {
  expression: `(() => {
    const mgr = document.querySelector('extensions-manager');
    // Detail view / error page lives under extensions-manager
    const detail = mgr?.shadowRoot?.querySelector('extensions-detail-view, extensions-error-page, extensions-item-list');
    const text = (mgr?.shadowRoot?.innerText || document.body.innerText || '').replace(/\\s+/g, ' ').trim();
    const cards = [...(mgr?.shadowRoot?.querySelectorAll('extensions-error-page, .error-item, li, .error') || [])]
      .map((el) => (el.innerText || '').replace(/\\s+/g, ' ').trim())
      .filter((t) => t.length > 8)
      .slice(0, 20);
    // Also try open activity log / inspect views
    const itemList = mgr?.shadowRoot?.querySelector('extensions-item-list');
    const item = [...(itemList?.shadowRoot?.querySelectorAll('extensions-item') || [])]
      .find((i) => (i.id || i.getAttribute('id')) === ${JSON.stringify(EXT)});
    const itemText = (item?.shadowRoot?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 1500);
    return { text: text.slice(0, 4000), cards, itemText };
  })()`,
  returnByValue: true,
});
console.log(JSON.stringify(errors.result?.value ?? errors, null, 2));
ws.close();
