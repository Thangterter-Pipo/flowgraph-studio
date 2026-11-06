const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = tabs.find((x) => x.type === 'page' && x.url.includes('studio.html'));
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 1; const send = (method, params = {}) => new Promise((res) => { const my = id++; ws.addEventListener('message', function h(e) { const m = JSON.parse(e.data); if (m.id === my) { ws.removeEventListener('message', h); res(m.result); } }); ws.send(JSON.stringify({ id: my, method, params })); });
const r = await send('Runtime.evaluate', { expression: `(async()=>{ const tabs = await chrome.tabs.query({}); return tabs.map(t=>({id:t.id, url:(t.url||'').slice(0,80), discarded:t.discarded, frozen:t.frozen, status:t.status, active:t.active, autoDiscardable:t.autoDiscardable, windowId:t.windowId})); })()`, returnByValue: true, awaitPromise: true });
console.log(JSON.stringify(r.result.value, null, 1)); ws.close();