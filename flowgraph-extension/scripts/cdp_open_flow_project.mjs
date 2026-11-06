const PROJECT = 'https://flow.google.com/project/dfbb6531-5dee-4592-982a-f721e2aed98d';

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

const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
let flow = tabs.find((t) => t.type === 'page' && /flow\.google/.test(t.url || ''));
if (!flow) {
  flow = await (await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent(PROJECT), { method: 'PUT' })).json();
  await sleep(5000);
}
const { ws, call } = await connect(flow.webSocketDebuggerUrl);
try {
  await call('Page.navigate', { url: PROJECT });
  await sleep(12000);
  const r = await call('Runtime.evaluate', {
    expression: '({ href: location.href, title: document.title })',
    returnByValue: true,
  });
  console.log(JSON.stringify(r.result?.value ?? r, null, 2));
} finally {
  ws.close();
}
const after = await (await fetch('http://127.0.0.1:9222/json/list')).json();
console.log(
  after
    .filter((t) => t.type === 'page' || t.type === 'service_worker')
    .map((t) => t.type + '|' + t.url)
    .join('\n'),
);
