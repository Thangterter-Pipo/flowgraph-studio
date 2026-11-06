// _e2e_ui.mjs - drive the FlowGraph Studio UI with real CDP Input events (mouse/keyboard).
// Usage: node _e2e_ui.mjs <cmd> [...args]
//   nodes                              dump nodes (id,title,rect,handles)
//   palette <title>                    double-click the palette row whose title equals <title>
//   drag <x1> <y1> <x2> <y2>           mouse drag in CSS px
//   movenode <nodeId> <x> <y>          drag node header so its top-left lands at (x,y)
//   wire <srcId> <srcHandle> <tgtId> <tgtHandle>   drag from source handle to target handle
//   prompt <nodeId> <utf8TextFile>     click-to-edit the prompt and type text (Input.insertText)
//   key <Key> [ctrl]                   key press (e.g. a ctrl, Delete, Escape)
//   click <x> <y>                      single real click
import { readFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tabs = await (await fetch(BASE + '/json/list')).json();
const t = tabs.find((x) => x.type === 'page' && String(x.url).includes('studio.html'));
if (!t) { console.log('NO_STUDIO'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 1; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } });
const call = (method, params = {}) => new Promise((res, rej) => { const my = id++; pending.set(my, { res, rej }); ws.send(JSON.stringify({ id: my, method, params })); });
const ev = async (expr) => { const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
const mouse = (type, x, y, extra = {}) => call('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, ...extra });
async function click(x, y, count = 1) { await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); for (let c = 1; c <= count; c++) { await mouse('mousePressed', x, y, { clickCount: c }); await mouse('mouseReleased', x, y, { clickCount: c }); } }
async function drag(x1, y1, x2, y2) {
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 });
  await mouse('mousePressed', x1, y1, { clickCount: 1 });
  const steps = 14;
  for (let i = 1; i <= steps; i++) { await mouse('mouseMoved', x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps); await sleep(25); }
  await sleep(120);
  await mouse('mouseReleased', x2, y2, { clickCount: 1 });
}
const NODES = `JSON.stringify([...document.querySelectorAll('.react-flow__node')].map(n=>{const r=n.getBoundingClientRect();const title=(n.querySelector('.flow-card-title, .node-title, h3, header')?.innerText||n.innerText).split('\\n')[0];return {id:n.dataset.id,title,sel:n.classList.contains('selected'),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),handles:[...n.querySelectorAll('.react-flow__handle')].map(h=>{const q=h.getBoundingClientRect();return (h.classList.contains('source')?'S:':'T:')+(h.dataset.handleid||'')+'@'+Math.round(q.x+q.width/2)+','+Math.round(q.y+q.height/2)})}}))`;
async function handlePos(nodeId, handleId, kind) {
  return await ev(`(()=>{const h=document.querySelector('.react-flow__node[data-id="${nodeId}"] .react-flow__handle.${kind}[data-handleid="${handleId}"]');if(!h)return null;const q=h.getBoundingClientRect();return {x:q.x+q.width/2,y:q.y+q.height/2}})()`);
}
const [cmd, ...a] = process.argv.slice(2);
try {
  if (cmd === 'nodes') console.log(await ev(NODES));
  else if (cmd === 'palette') {
    const p = await ev(`(()=>{const want=${JSON.stringify(a[0])};const rows=[...document.querySelectorAll('.palette-node')];const r=rows.find(r=>r.innerText.split('\\n').map(s=>s.trim()).includes(want));if(!r)return {err:'no row',all:rows.map(r=>r.innerText.split('\\n')[0])};r.scrollIntoView({block:'center'});const q=r.getBoundingClientRect();return {x:q.x+q.width/2,y:q.y+q.height/2,dis:r.getAttribute('aria-disabled')}})()`);
    if (p.err) { console.log(JSON.stringify(p)); process.exit(2); }
    await sleep(200); await click(p.x, p.y, 2); await sleep(600);
    console.log('PALETTE_ADDED', a[0], JSON.stringify(p), await ev(`JSON.stringify([...document.querySelectorAll('.react-flow__node.selected')].map(n=>n.dataset.id))`));
  } else if (cmd === 'drag') { await drag(+a[0], +a[1], +a[2], +a[3]); console.log('DRAG_OK'); }
  else if (cmd === 'movenode') {
    const r = await ev(`(()=>{const n=document.querySelector('.react-flow__node[data-id="${a[0]}"]');const q=n.getBoundingClientRect();return {x:q.x,y:q.y,w:q.width}})()`);
    const gx = r.x + Math.min(60, r.w / 3), gy = r.y + 8;
    await drag(gx, gy, +a[1] + (gx - r.x), +a[2] + (gy - r.y)); console.log('MOVED', a[0]);
  } else if (cmd === 'wire') {
    const s = await handlePos(a[0], a[1], 'source'); const d = await handlePos(a[2], a[3], 'target');
    if (!s || !d) { console.log('NO_HANDLE', JSON.stringify({ s, d })); process.exit(3); }
    await drag(s.x, s.y, d.x, d.y); await sleep(400);
    const n = await ev(`document.querySelectorAll('.react-flow__edge').length`);
    console.log('WIRED', a.join(' '), 'edges=' + n);
  } else if (cmd === 'prompt') {
    const text = readFileSync(a[1], 'utf8');
    const p = await ev(`(()=>{const v=document.querySelector('.react-flow__node[data-id="${a[0]}"] .prompt-display-view');if(!v)return null;const q=v.getBoundingClientRect();return {x:q.x+q.width/2,y:q.y+q.height/2}})()`);
    if (!p) { console.log('NO_PROMPT_VIEW'); process.exit(4); }
    await click(p.x, p.y); await sleep(400);
    const focused = await ev(`document.activeElement && document.activeElement.className`);
    if (a[2] === 'replace') { for (const type of ['rawKeyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 }); await sleep(150); }
    await call('Input.insertText', { text }); await sleep(300);
    console.log('TYPED', a[0], 'focused=' + focused, 'len=' + text.length);
  } else if (cmd === 'key') {
    const mod = a[1] === 'ctrl' ? 2 : 0; const key = a[0];
    const code = key.length === 1 ? 'Key' + key.toUpperCase() : key;
    const vk = { Delete: 46, Escape: 27, Backspace: 8 }[key] || key.toUpperCase().charCodeAt(0);
    await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, modifiers: mod, windowsVirtualKeyCode: vk });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers: mod, windowsVirtualKeyCode: vk });
    console.log('KEY_OK', key, mod);
  } else if (cmd === 'click') { await click(+a[0], +a[1]); console.log('CLICK_OK'); }
  else if (cmd === 'wheel') { await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: +a[0], y: +a[1], deltaX: 0, deltaY: +a[2] }); console.log('WHEEL_OK'); }
  else if (cmd === 'ctl') { console.log(await ev(`JSON.stringify([...document.querySelectorAll('.react-flow__node[data-id="${a[0]}"] button, .react-flow__node[data-id="${a[0]}"] select')].map((b)=>{const r=b.getBoundingClientRect();return (b.tagName==='SELECT'?'SEL['+b.value+']':(b.innerText||b.title||'').trim().slice(0,30))+'@'+Math.round(r.x+r.width/2)+','+Math.round(r.y+r.height/2)}))`)); }
  else console.log('UNKNOWN', cmd);
} finally { ws.close(); }