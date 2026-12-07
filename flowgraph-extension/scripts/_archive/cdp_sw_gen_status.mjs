const EXT = 'doibgbebcgbecadimjcclbbhpaodijdp';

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
      const args = (m.params?.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      logs.push(`${m.params?.type}: ${String(args).slice(0, 400)}`);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      logs.push(`EX: ${m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text || ''}`.slice(0, 500));
    }
  });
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
  return { ws, call, logs };
}

const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const sw = tabs.find((t) => t.type === 'service_worker' && String(t.url || '').includes(EXT));
if (!sw) {
  console.log('NO_SW');
  process.exit(1);
}
const { ws, call, logs } = await connect(sw.webSocketDebuggerUrl);
await call('Runtime.enable', {});
await call('Console.enable', {}).catch(() => {});
// Peek at any global abort/pending maps if exposed; otherwise just recent console
await new Promise((r) => setTimeout(r, 2500));
console.log(JSON.stringify({ logCount: logs.length, logs: logs.slice(-40) }, null, 2));
ws.close();
