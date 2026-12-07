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
  async function call(method, params = {}, limit = 45_000) {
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

async function openAndRead(url) {
  const tab = await (
    await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url), { method: 'PUT' })
  ).json();
  await sleep(8000);
  const { ws, call } = await connect(tab.webSocketDebuggerUrl);
  try {
    const r = await call('Runtime.evaluate', {
      expression: `({ href: location.href, title: document.title, hasAccount: !!document.querySelector('[aria-label*=\"Google Account\"], [aria-label*=\"Tài khoản Google\"], a[href*=\"accounts.google\"]') })`,
      returnByValue: true,
    });
    return r.result?.value ?? r;
  } finally {
    ws.close();
  }
}

const checks = [
  'https://myaccount.google.com/',
  'https://labs.google/fx',
  'https://flow.google.com/',
];
for (const url of checks) {
  try {
    const info = await openAndRead(url);
    console.log(JSON.stringify({ url, info }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ url, error: String(error) }));
  }
}
