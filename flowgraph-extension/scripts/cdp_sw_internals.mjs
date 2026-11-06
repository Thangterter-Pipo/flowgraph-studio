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
  await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('chrome://serviceworker-internals/'), {
    method: 'PUT',
  })
).json();
await sleep(3500);
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Runtime.enable', {});
const r = await call('Runtime.evaluate', {
  expression: `(() => {
    const text = document.body.innerText || '';
    const lines = text.split(/\\n/).map((s) => s.trim()).filter(Boolean);
    const hits = lines.filter((l) => /doibgbe|flowgraph|Error|exception|Failed|Uncaught|STOPPED|RUNNING/i.test(l));
    return { total: lines.length, hits: hits.slice(0, 60), sample: lines.slice(0, 40) };
  })()`,
  returnByValue: true,
});
console.log(JSON.stringify(r.result?.value ?? r, null, 2));
ws.close();
