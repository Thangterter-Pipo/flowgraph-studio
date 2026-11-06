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

const EXT = 'doibgbebcgbecadimjcclbbhpaodijdp';
const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
let studio = tabs.find((t) => t.type === 'page' && (t.url || '').includes(`chrome-extension://${EXT}/studio.html`));
if (!studio) {
  studio = await (
    await fetch(
      'http://127.0.0.1:9222/json/new?' + encodeURIComponent(`chrome-extension://${EXT}/studio.html`),
      { method: 'PUT' },
    )
  ).json();
  await sleep(4000);
}
const { ws, call } = await connect(studio.webSocketDebuggerUrl);
await call('Runtime.enable', {});
const probe = await call('Runtime.evaluate', {
  expression: `(async () => {
    const out = {
      href: location.href,
      runtimeId: chrome?.runtime?.id || null,
      manifest: null,
      ping: null,
      lastError: null,
    };
    try { out.manifest = chrome.runtime.getManifest?.()?.version || null; } catch (e) { out.manifest = String(e); }
    try {
      out.ping = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve({ timeout: true }), 5000);
        try {
          chrome.runtime.sendMessage({ type: 'FLOWGRAPH_ACCOUNT_STATUS', requestId: 'probe-' + Date.now() }, (reply) => {
            clearTimeout(timer);
            resolve({ reply, lastError: chrome.runtime.lastError?.message || null });
          });
        } catch (e) {
          clearTimeout(timer);
          resolve({ error: String(e) });
        }
      });
    } catch (e) {
      out.ping = { error: String(e) };
    }
    return out;
  })()`,
  returnByValue: true,
  awaitPromise: true,
}, 20_000);
console.log(JSON.stringify(probe.result?.value ?? probe, null, 2));
ws.close();

await sleep(1000);
const after = await (await fetch('http://127.0.0.1:9222/json/list')).json();
console.log(
  after
    .filter((t) => t.type === 'service_worker' || String(t.url || '').includes(EXT))
    .map((t) => t.type + '|' + t.url)
    .join('\n') || 'NONE',
);
