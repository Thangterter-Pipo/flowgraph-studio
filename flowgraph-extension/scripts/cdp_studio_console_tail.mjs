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
  const logs = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.consoleAPICalled') {
      const args = (m.params?.args || []).map((a) => a.value ?? a.description ?? JSON.stringify(a)).join(' ');
      logs.push(`${m.params?.type}: ${String(args).slice(0, 600)}`);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params?.exceptionDetails;
      logs.push(`EXCEPTION: ${(d?.text || '') + ' ' + (d?.exception?.description || '')}`.slice(0, 800));
    }
  });
  async function call(method, params = {}, limit = 20_000) {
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
  return { ws, call, logs };
}

const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const studios = tabs.filter((t) => t.type === 'page' && String(t.url || '').includes(`chrome-extension://${EXT}/studio.html`));
console.log('studios', studios.length);
for (const studio of studios.slice(0, 2)) {
  const { ws, call, logs } = await connect(studio.webSocketDebuggerUrl);
  await call('Runtime.enable', {});
  await call('Console.enable', {}).catch(() => {});
  const state = await call('Runtime.evaluate', {
    expression: `({
      href: location.href,
      hasHarness: typeof window.__liveCreditMatrix === 'function' || typeof window.runLiveCreditNodesMatrix === 'function',
      keys: Object.keys(window).filter(k => /live|credit|matrix|harness|flowgraph/i.test(k)).slice(0, 30),
      lsGate: (() => { try { return Object.keys(localStorage).filter(k=>/flow|account|project/i.test(k)).slice(0,20); } catch { return []; } })(),
    })`,
    returnByValue: true,
  });
  console.log('STATE', JSON.stringify(state.result?.value ?? state));
  await sleep(2000);
  console.log('LOGS', JSON.stringify(logs.slice(-30), null, 2));
  ws.close();
}
