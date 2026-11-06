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

const url = 'chrome://extensions/?errors=doibgbebcgbecadimjcclbbhpaodijdp';
const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
let page = tabs.find((t) => t.type === 'page' && (t.url || '').includes('errors=doibgbe'));
if (!page) {
  page = await (await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url), { method: 'PUT' })).json();
  await sleep(3000);
}
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Page.bringToFront', {});
await call('Runtime.enable', {});
await sleep(1500);
const result = await call('Runtime.evaluate', {
  expression: `(() => {
    const collect = (root, depth = 0) => {
      if (!root || depth > 6) return [];
      const out = [];
      const text = (root.innerText || '').replace(/\\s+/g, ' ').trim();
      if (text) out.push(text.slice(0, 3000));
      const children = root.children ? [...root.children] : [];
      for (const child of children) {
        if (child.shadowRoot) out.push(...collect(child.shadowRoot, depth + 1));
      }
      // also pierce known custom elements
      root.querySelectorAll?.('*')?.forEach?.((el) => {
        if (el.shadowRoot) out.push(...collect(el.shadowRoot, depth + 1));
      });
      return out;
    };
    const texts = collect(document).filter(Boolean);
    const uniq = [...new Set(texts)].sort((a, b) => b.length - a.length).slice(0, 8);
    return { href: location.href, title: document.title, texts: uniq };
  })()`,
  returnByValue: true,
});
console.log(JSON.stringify(result.result?.value ?? result, null, 2));
ws.close();
