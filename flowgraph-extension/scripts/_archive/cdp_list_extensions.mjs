const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
let page = tabs.find((t) => (t.url || '').startsWith('chrome://extensions'));
if (!page) {
  page = await (await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('chrome://extensions'), { method: 'PUT' })).json();
  await new Promise((r) => setTimeout(r, 2500));
}
const latest = await (await fetch('http://127.0.0.1:9222/json/list')).json();
page = latest.find((t) => (t.url || '').startsWith('chrome://extensions')) || page;
if (!page?.webSocketDebuggerUrl) throw new Error('extensions page missing');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', rej, { once: true });
});
let id = 1;
async function call(method, params = {}) {
  const my = id++;
  const p = new Promise((resolve, reject) => {
    const tm = setTimeout(() => reject(new Error('timeout ' + method)), 30000);
    ws.addEventListener('message', function handle(e) {
      const m = JSON.parse(e.data);
      if (m.id !== my) return;
      clearTimeout(tm);
      ws.removeEventListener('message', handle);
      if (m.error) reject(new Error(m.error.message));
      else resolve(m.result);
    });
  });
  ws.send(JSON.stringify({ id: my, method, params }));
  return p;
}

await call('Runtime.enable');
const result = await call('Runtime.evaluate', {
  expression: `(() => {
    const out = [];
    const visit = (root, depth=0) => {
      if (!root || depth > 8) return;
      const nodes = root.querySelectorAll ? root.querySelectorAll('*') : [];
      for (const node of nodes) {
        if (node.tagName === 'EXTENSIONS-ITEM') {
          const id = node.getAttribute('id') || node.id || '';
          let name = '';
          try { name = node.shadowRoot?.querySelector('#name')?.textContent?.trim() || ''; } catch {}
          out.push({ id, name });
        }
        if (node.shadowRoot) visit(node.shadowRoot, depth + 1);
      }
    };
    visit(document);
    return {
      href: location.href,
      count: out.length,
      extensions: out,
      bodyText: (document.body?.innerText || '').slice(0, 1500),
    };
  })()`,
  returnByValue: true,
});
console.log(JSON.stringify(result.result?.value || result, null, 2));
ws.close();
