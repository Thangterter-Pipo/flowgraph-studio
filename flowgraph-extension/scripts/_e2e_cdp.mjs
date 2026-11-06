// _e2e_cdp.mjs - short-lived CDP helper for the FlowGraph live e2e diagnosis run.
// Usage:
//   node _e2e_cdp.mjs targets
//   node _e2e_cdp.mjs shot <urlSubstr> <outPng> [front]
//   node _e2e_cdp.mjs eval <urlSubstr> <jsFile>
//   node _e2e_cdp.mjs swtail <seconds> <outLog>
// Sessions are opened and closed immediately (except swtail on the service worker).
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:9222';
const EXT = 'doibgbebcgbecadimjcclbbhpaodijdp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function list() { return await (await fetch(BASE + '/json/list')).json(); }
async function connect(wsUrl, onEvent) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 1; const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    else if (m.method && onEvent) onEvent(m);
  });
  const call = (method, params = {}, limit = 30000) => new Promise((res, rej) => {
    const my = id++; const tm = setTimeout(() => { pending.delete(my); rej(new Error('timeout ' + method)); }, limit);
    pending.set(my, { res: (v) => { clearTimeout(tm); res(v); }, rej: (e) => { clearTimeout(tm); rej(e); } });
    ws.send(JSON.stringify({ id: my, method, params }));
  });
  return { ws, call };
}
function pick(tabs, sub) {
  return tabs.find((t) => t.type === 'page' && String(t.url || '').includes(sub));
}
const [cmd, a1, a2, a3] = process.argv.slice(2);
if (cmd === 'targets') {
  const tabs = await list();
  console.log(JSON.stringify(tabs.map((t) => ({ type: t.type, title: String(t.title || '').slice(0, 60), url: String(t.url || '').slice(0, 120) })), null, 1));
} else if (cmd === 'shot') {
  const t = pick(await list(), a1); if (!t) { console.log('NO_TARGET ' + a1); process.exit(1); }
  const { ws, call } = await connect(t.webSocketDebuggerUrl);
  try {
    if (a3 === 'front') { await call('Page.bringToFront'); await sleep(800); }
    const r = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 45000);
    writeFileSync(a2, Buffer.from(r.data, 'base64'));
    console.log('SHOT_OK ' + a2);
  } finally { ws.close(); }
} else if (cmd === 'eval') {
  const t = pick(await list(), a1); if (!t) { console.log('NO_TARGET ' + a1); process.exit(1); }
  const expr = readFileSync(a2, 'utf8');
  const { ws, call } = await connect(t.webSocketDebuggerUrl);
  try {
    const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, 120000);
    console.log(JSON.stringify(r.result?.value ?? r.exceptionDetails ?? r, null, 1));
  } finally { ws.close(); }
} else if (cmd === 'swtail') {
  const secs = Number(a1 || 60); const out = a2;
  const deadline = Date.now() + secs * 1000;
  let attached = null;
  const fmt = (m) => {
    if (m.method === 'Runtime.consoleAPICalled') return `${new Date().toISOString()} ${m.params.type}: ` + (m.params.args || []).map((x) => x.value !== undefined ? (typeof x.value === 'string' ? x.value : JSON.stringify(x.value)) : (x.description || '')).join(' ').slice(0, 1500);
    if (m.method === 'Runtime.exceptionThrown') return `${new Date().toISOString()} EXCEPTION: ` + String(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 1500);
    if (m.method === 'Log.entryAdded') return `${new Date().toISOString()} LOG.${m.params.entry.level}: ` + String(m.params.entry.text || '').slice(0, 1500) + ' ' + (m.params.entry.url || '');
    return null;
  };
  while (Date.now() < deadline) {
    if (!attached) {
      const sw = (await list()).find((t) => t.type === 'service_worker' && String(t.url || '').includes(EXT));
      if (sw) {
        try {
          const c = await connect(sw.webSocketDebuggerUrl, (m) => { const s = fmt(m); if (s) appendFileSync(out, s + '\n'); });
          c.ws.addEventListener('close', () => { attached = null; appendFileSync(out, `${new Date().toISOString()} [tail] SW session closed\n`); });
          await c.call('Runtime.enable'); await c.call('Log.enable').catch(() => {});
          attached = c; appendFileSync(out, `${new Date().toISOString()} [tail] attached ${sw.url}\n`);
        } catch (e) { appendFileSync(out, `${new Date().toISOString()} [tail] attach failed ${e.message}\n`); }
      }
    }
    await sleep(3000);
  }
  try { attached?.ws.close(); } catch {}
  console.log('TAIL_DONE');
} else if (cmd === 'click') {
  // node _e2e_cdp.mjs click <urlSubstr> <x> <y>
  const t = pick(await list(), a1); if (!t) { console.log('NO_TARGET ' + a1); process.exit(1); }
  const { ws, call } = await connect(t.webSocketDebuggerUrl);
  try {
    const x = Number(a2), y = Number(a3);
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    console.log('CLICK_OK ' + x + ',' + y);
  } finally { ws.close(); }
} else if (cmd === 'clicktext') {
  // node _e2e_cdp.mjs clicktext <urlSubstr> <text> [index] [withinText]
  const t = pick(await list(), a1); if (!t) { console.log('NO_TARGET ' + a1); process.exit(1); }
  const idx = Number(process.argv[5] || 0); const within = process.argv[6] || '';
  const { ws, call } = await connect(t.webSocketDebuggerUrl);
  try {
    const expr = `(() => { const want = ${JSON.stringify(a2)}; const within = ${JSON.stringify(within)};
      let pool = [...document.querySelectorAll('button, [role=button], a, [aria-label]')];
      if (within) { pool = pool.filter(b => { let p = b; for (let i = 0; i < 8 && p; i++, p = p.parentElement) { if ((p.innerText || '').includes(within)) return true; } return false; }); }
      const m = pool.filter(b => ((b.innerText || '').trim().includes(want) || (b.getAttribute('aria-label') || '').includes(want)) && b.getBoundingClientRect().width > 0).sort((p, q) => (p.innerText || '').length - (q.innerText || '').length);
      const b = m[${idx}]; if (!b) return { found: m.length };
      b.scrollIntoView({ block: 'center', inline: 'center' }); const r = b.getBoundingClientRect();
      return { found: m.length, x: r.left + r.width / 2, y: r.top + r.height / 2, txt: (b.innerText || b.getAttribute('aria-label') || '').slice(0, 60) }; })()`;
    const r = (await call('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;
    if (r.x === undefined) { console.log('NOT_FOUND ' + JSON.stringify(r)); process.exitCode = 2; }
    else {
      await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
      await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 });
      await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 });
      console.log('CLICKED ' + JSON.stringify(r));
    }
  } finally { ws.close(); }
} else {
  console.log('unknown cmd');
}