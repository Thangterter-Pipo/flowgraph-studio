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

const urls = [
  'chrome://extensions/?id=doibgbebcgbecadimjcclbbhpaodijdp',
  'chrome://extensions/?errors=doibgbebcgbecadimjcclbbhpaodijdp',
];

for (const url of urls) {
  const page = await (
    await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url), { method: 'PUT' })
  ).json();
  await sleep(4000);
  const { ws, call } = await connect(page.webSocketDebuggerUrl);
  await call('Runtime.enable', {});
  const r = await call('Runtime.evaluate', {
    expression: `(() => {
      const all = [];
      const walk = (n, d = 0) => {
        if (!n || d > 12) return;
        const t = (n.innerText || '').replace(/\\s+/g, ' ').trim();
        if (t && t.length > 0 && t.length < 2500) all.push(t);
        if (n.shadowRoot) walk(n.shadowRoot, d + 1);
        for (const c of n.children || []) walk(c, d + 1);
      };
      walk(document.documentElement);
      const uniq = [...new Set(all)].sort((a, b) => b.length - a.length);
      return { href: location.href, texts: uniq.slice(0, 15) };
    })()`,
    returnByValue: true,
  });
  console.log('====', url);
  console.log(JSON.stringify(r.result?.value ?? r, null, 2));
  ws.close();
}
