import { readFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:9222';
const expr = readFileSync('E:/Flow_veo/evidence/_probe_hotbar.js', 'utf8');
const tabs = await (await fetch(BASE + '/json/list')).json();
const t = tabs.find((x) => x.type === 'page' && String(x.url).includes('flow.google.com'));
if (!t) throw new Error('no flow tab');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 1;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
  }
});
const call = (method, params = {}) => new Promise((res, rej) => {
  const my = id++;
  pending.set(my, { res, rej });
  ws.send(JSON.stringify({ id: my, method, params }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2200, y: 620 });
  await sleep(500);
  const hovered = await call('Runtime.evaluate', { expression: expr, returnByValue: true });
  console.log('AFTER_HOVER', JSON.stringify(hovered.result?.value));
  const save = hovered.result?.value?.buttons?.find((b) => b.aria === 'Lưu vào dự án' && b.hit === 'self');
  if (!save) {
    console.log('SAVE_NOT_HITTABLE');
    process.exitCode = 2;
  } else {
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: save.x, y: save.y });
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: save.x, y: save.y, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: save.x, y: save.y, button: 'left', clickCount: 1 });
    console.log('SAVED_CLICK', save.x, save.y);
  }
} finally {
  ws.close();
}
