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

const url = `chrome://extensions/?errors=${EXT}`;
const page = await (await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url), { method: 'PUT' })).json();
await sleep(2500);
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Runtime.enable', {});
const dump = await call('Runtime.evaluate', {
  expression: `(() => {
    const text = (document.body?.innerText || '').slice(0, 8000);
    const mgr = document.querySelector('extensions-manager');
    const detail = mgr?.shadowRoot?.querySelector('extensions-error-page, extensions-detail-view, extensions-item-list');
    const nested = detail?.shadowRoot?.innerText || '';
    const items = [...(detail?.shadowRoot?.querySelectorAll('extensions-error, .error-item, li, .error') || [])]
      .map((el) => (el.innerText || el.textContent || '').trim())
      .filter(Boolean)
      .slice(0, 20);
    // walk all shadow roots shallow
    function walk(root, depth = 0) {
      if (!root || depth > 6) return [];
      const out = [];
      const nodes = root.querySelectorAll ? [...root.querySelectorAll('*')] : [];
      for (const n of nodes) {
        if (n.shadowRoot) out.push(...walk(n.shadowRoot, depth + 1));
        const t = (n.innerText || '').trim();
        if (t && /error|Exception|Status code|Uncaught|TypeError|ReferenceError|SyntaxError/i.test(t) && t.length < 2000) {
          out.push(t.slice(0, 500));
        }
      }
      return out;
    }
    const walked = walk(document).slice(0, 30);
    return { text: text.slice(0, 1500), nested: nested.slice(0, 3000), items, walked };
  })()`,
  returnByValue: true,
});
console.log(JSON.stringify(dump.result?.value ?? dump, null, 2));
ws.close();
