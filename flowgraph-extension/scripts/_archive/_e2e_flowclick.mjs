// _e2e_flowclick.mjs - real CDP mouse click (or text insert) on the Google Flow tab.
// Usage: node _e2e_flowclick.mjs click <x> <y> | type <utf8File>
import { readFileSync } from 'node:fs';
const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = tabs.find((x) => x.type === 'page' && String(x.url).includes('flow.google.com/project'));
if (!t) { console.log('NO_FLOW'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res) => ws.addEventListener('open', res, { once: true }));
let id = 1; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const call = (method, params = {}) => new Promise((res) => { const my = id++; pending.set(my, res); ws.send(JSON.stringify({ id: my, method, params })); });
const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'click') {
  const x = +a, y = +b;
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  console.log('FLOW_CLICK_OK', x, y);
} else if (cmd === 'type') {
  await call('Input.insertText', { text: readFileSync(a, 'utf8').trim() });
  console.log('FLOW_TYPED');
}
ws.close();