// _e2e_extend_probe.mjs - navigate the Flow tab to a clip editor and report what the Extend binder would find (read-only DOM probe).
const id = process.argv[2];
const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const t = tabs.find((x) => x.type === 'page' && String(x.url).includes('flow.google.com/project'));
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res) => ws.addEventListener('open', res, { once: true }));
let n = 1; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const call = (method, params = {}) => new Promise((res) => { const my = n++; pending.set(my, res); ws.send(JSON.stringify({ id: my, method, params })); });
const ev = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
const base = String(t.url).replace(/\/(edit|scene)\/.*$/, '');
if (id) { await call('Page.navigate', { url: `${base}/edit/${id}` }); }
for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); if (await ev(`document.readyState==='complete' && !!document.querySelector('button.settings-trigger-button, button[aria-label]')`)) break; }
await new Promise((r) => setTimeout(r, 2500));
console.log(await ev(`JSON.stringify({url:location.pathname, vis:document.visibilityState, add:[...document.querySelectorAll('button')].filter(b=>/Thêm đoạn video|Add clip/.test(b.getAttribute('aria-label')||'')||(b.innerText||'').trim()==='add_2').map(b=>{const r=b.getBoundingClientRect();return (b.getAttribute('aria-label')||b.innerText)+'@'+Math.round(r.x)+','+Math.round(r.y)+' w'+Math.round(r.width)}), chips:[...document.querySelectorAll('button')].filter(b=>/Mở rộng|Extend/i.test(b.innerText||'')).map(b=>(b.innerText||'').replace(/\\s+/g,' ').trim())})`));
const click = async (x, y) => { await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 }); await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 }); };
if (process.argv[5] === 'focus') { await call('Emulation.setFocusEmulationEnabled', { enabled: true }); console.log('vis-after-focus', await ev('document.visibilityState+"/"+document.hasFocus()')); }
if (process.argv[3] === 'engage') {
  const a = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.getBoundingClientRect().width>0&&(b.getAttribute('aria-label')||'')==='Thêm đoạn video');if(!b)return null;const r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
  console.log('add', JSON.stringify(a)); if (a) await click(a.x, a.y);
  await new Promise((r) => setTimeout(r, 800));
  const items = await ev(`JSON.stringify([...document.querySelectorAll('button, [role="menuitem"]')].filter(b=>b.getBoundingClientRect().width>0&&/(Mở rộng|Extend)/i.test((b.innerText||''))).map(b=>{const r=b.getBoundingClientRect();return {t:(b.innerText||'').replace(/\\s+/g,' ').trim(),x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),tag:b.tagName}}))`);
  console.log('items', items);
  const it = JSON.parse(items||'[]').find(i=>!/close/.test(i.t));
  if (it && process.argv[4] === 'click') { await click(it.x, it.y); await new Promise((r) => setTimeout(r, 800)); console.log('chip', await ev(`JSON.stringify([...document.querySelectorAll('button')].filter(b=>/Mở rộng|Extend/i.test(b.innerText||'')).map(b=>(b.innerText||'').replace(/\\s+/g,' ').trim()))`)); }
}
ws.close();