const BASE = 'http://127.0.0.1:9222';
const tabs = await (await fetch(BASE + '/json/list')).json();
const t = tabs.find((x) => x.type === 'page' && String(x.url).includes('flow.google.com/project'));
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 1;
const pending = new Map();
const urls = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
  } else if (m.method === 'Network.requestWillBeSent') {
    urls.push(String(m.params?.request?.url || '').slice(0, 220));
  }
});
const call = (method, params = {}) => new Promise((res, rej) => {
  const my = id++;
  const tm = setTimeout(() => rej(new Error('timeout ' + method)), 20000);
  pending.set(my, { res: (v) => { clearTimeout(tm); res(v); }, rej: (err) => { clearTimeout(tm); rej(err); } });
  ws.send(JSON.stringify({ id: my, method, params }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await call('Network.enable');
  const pos = await call('Runtime.evaluate', {
    expression: `(() => { const items=[...document.querySelectorAll('[role=menuitem], button, a')].filter(el=>/720p/i.test(el.innerText||'') && !/gif/i.test(el.innerText||'') && el.getBoundingClientRect().width>0); const el=items[0]; if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2,txt:(el.innerText||'').replace(/\\s+/g,' ').trim().slice(0,40)}; })()`,
    returnByValue: true,
  });
  const p = pos.result?.value;
  console.log('ITEM', JSON.stringify(p));
  if (!p) process.exitCode = 2;
  else {
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await sleep(3000);
  }
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/ig;
  const ids = new Set();
  for (const url of urls) for (const m of url.match(uuid) || []) ids.add(m.toLowerCase());
  console.log(JSON.stringify({ n: urls.length, ids: [...ids], sample: urls.filter((u) => /video|asb|flow-content/i.test(u)).slice(0, 8) }));
} finally { ws.close(); }
