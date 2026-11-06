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
      const args = (m.params?.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      logs.push(`${m.params?.type}: ${args}`.slice(0, 500));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      logs.push(`EXCEPTION: ${m.params?.exceptionDetails?.text || ''} ${m.params?.exceptionDetails?.exception?.description || ''}`.slice(0, 800));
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
const sw = tabs.find(
  (t) => t.type === 'service_worker' && String(t.url || '').includes(EXT),
);
if (!sw) {
  console.log('NO_SW_TARGET');
  process.exit(1);
}
console.log('SW', sw.url, sw.webSocketDebuggerUrl ? 'hasWS' : 'noWS');

const { ws, call, logs } = await connect(sw.webSocketDebuggerUrl);
await call('Runtime.enable', {});
await call('Console.enable', {}).catch(() => {});

const alive = await call('Runtime.evaluate', {
  expression: `({
    selfType: typeof self,
    chromeRuntime: typeof chrome?.runtime,
    listeners: typeof chrome?.runtime?.onMessage,
    href: self.location?.href || null,
  })`,
  returnByValue: true,
});
console.log('ALIVE', JSON.stringify(alive.result?.value ?? alive));

// Try to see if handleRequest / message path exists in global scope (IIFE may hide)
const globals = await call('Runtime.evaluate', {
  expression: `Object.getOwnPropertyNames(self).filter(k => /flow|FLOW|handle|batch/i.test(k)).slice(0, 40)`,
  returnByValue: true,
});
console.log('GLOBALS', JSON.stringify(globals.result?.value ?? globals));

await sleep(1500);
console.log('LOGS', JSON.stringify(logs, null, 2));
ws.close();
