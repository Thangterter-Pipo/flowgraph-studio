const EXT = 'doibgbebcgbecadimjcclbbhpaodijdp';

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  let id = 1;
  async function call(method, params = {}, limit = 15_000) {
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
const studios = tabs.filter((t) => t.type === 'page' && String(t.url || '').includes(`chrome-extension://${EXT}/studio.html`));
for (const studio of studios) {
  const { ws, call } = await connect(studio.webSocketDebuggerUrl);
  await call('Runtime.enable', {});
  const r = await call('Runtime.evaluate', {
    expression: `(() => {
      const s = window.__liveCreditMatrixState;
      let safe = null;
      try {
        safe = s ? JSON.parse(JSON.stringify({
          running: s.running,
          done: s.done,
          payloadOk: s.payload?.ok ?? null,
          results: (s.payload?.value?.results || []).map(x => ({ kind: x.kind, ok: x.ok, error: (x.error||'').slice(0,120), ms: x.ms })),
          error: s.payload?.error || null,
        })) : null;
      } catch (e) { safe = { serializeError: String(e), running: s?.running, done: s?.done }; }
      return {
        hasMatrix: Boolean(window.__liveCreditMatrix),
        hasRun: typeof window.__liveCreditMatrix?.run === 'function',
        state: safe,
      };
    })()`,
    returnByValue: true,
  });
  console.log(JSON.stringify(r.result?.value ?? r, null, 2));
  ws.close();
}
