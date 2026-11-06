const BASE = 'http://127.0.0.1:9222';
const tabs = await (await fetch(BASE + '/json/list')).json();
const t = tabs.find((x) => x.type === 'page' && String(x.url).includes('flow.google.com/project'));
if (!t) throw new Error('no flow tab');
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
    const url = m.params?.request?.url || '';
    if (/video|media|asb|batchexecute/i.test(url)) urls.push(url.slice(0, 180));
  }
});
const call = (method, params = {}) => new Promise((res, rej) => {
  const my = id++;
  const tm = setTimeout(() => rej(new Error('timeout ' + method)), 20000);
  pending.set(my, { res: (v) => { clearTimeout(tm); res(v); }, rej: (e) => { clearTimeout(tm); rej(e); } });
  ws.send(JSON.stringify({ id: my, method, params }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await call('Network.enable');
  await call('Runtime.evaluate', {
    expression: `(() => { const b=[...document.querySelectorAll('button')].find(x=>(x.getAttribute('aria-label')||'')==='Tải xuống'); if(!b) return null; b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()`,
    returnByValue: true,
  });
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2200, y: 620 });
  await sleep(400);
  const pos = await call('Runtime.evaluate', {
    expression: `(() => { const b=[...document.querySelectorAll('button')].find(x=>(x.getAttribute('aria-label')||'')==='Tải xuống' && x.getBoundingClientRect().width>0); if(!b) return null; const r=b.getBoundingClientRect(); const x=r.left+r.width/2,y=r.top+r.height/2; const hit=document.elementFromPoint(x,y); return {x,y,hit:hit&&(hit===b||b.contains(hit))}; })()`,
    returnByValue: true,
  });
  const p = pos.result?.value;
  console.log('POS', JSON.stringify(p));
  if (p?.hit) {
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await sleep(2500);
  }
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/ig;
  const ids = new Set();
  for (const url of urls) for (const m of url.match(uuid) || []) ids.add(m.toLowerCase());
  console.log(JSON.stringify({ requests: urls.length, ids: [...ids], sample: urls.slice(0, 6) }, null, 2));
} finally {
  ws.close();
}
