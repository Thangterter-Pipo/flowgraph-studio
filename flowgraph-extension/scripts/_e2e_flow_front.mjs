const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = tabs.find((x) => x.type === 'page' && x.url.includes('flow.google.com'));
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
ws.send(JSON.stringify({ id: 1, method: 'Page.bringToFront' })); await new Promise((r) => setTimeout(r, 800)); ws.close(); console.log('FLOW_FRONT');