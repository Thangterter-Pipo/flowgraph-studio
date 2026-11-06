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
  async function call(method, params = {}, limit = 60_000) {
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
let studio = tabs.find((t) => t.type === 'page' && String(t.url || '').includes(`chrome-extension://${EXT}/studio.html`));
if (!studio) {
  studio = await (
    await fetch(
      'http://127.0.0.1:9222/json/new?' + encodeURIComponent(`chrome-extension://${EXT}/studio.html`),
      { method: 'PUT' },
    )
  ).json();
  await sleep(3000);
}

const { ws, call } = await connect(studio.webSocketDebuggerUrl);
await call('Runtime.enable', {});

const probe = await call(
  'Runtime.evaluate',
  {
    expression: `(async () => {
      function send(type, ms) {
        return new Promise((resolve) => {
          const timer = setTimeout(() => resolve({ type, timeout: true }), ms);
          try {
            chrome.runtime.sendMessage({ type, requestId: 'rt-' + type + '-' + Date.now() }, (reply) => {
              clearTimeout(timer);
              resolve({ type, reply, lastError: chrome.runtime.lastError?.message || null });
            });
          } catch (e) {
            clearTimeout(timer);
            resolve({ type, error: String(e) });
          }
        });
      }
      // Unknown type should return false from listener quickly → lastError receiving end
      const unknown = await send('FLOWGRAPH_DOES_NOT_EXIST', 3000);
      // Account status may hang — give longer
      const status = await send('FLOWGRAPH_ACCOUNT_STATUS', 15000);
      const credits = await send('FLOWGRAPH_CREDITS', 15000);
      return { unknown, status, credits };
    })()`,
    returnByValue: true,
    awaitPromise: true,
  },
  60_000,
);

console.log(JSON.stringify(probe.result?.value ?? probe, null, 2));
ws.close();
