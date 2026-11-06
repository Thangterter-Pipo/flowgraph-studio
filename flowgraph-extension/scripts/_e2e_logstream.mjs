// _e2e_logstream.mjs - stream console/exception/log/network errors from FlowGraph CDP targets.
// node _e2e_logstream.mjs <evidenceDir> <minutes> [--flow]
import { appendFileSync, readFileSync, existsSync } from 'node:fs';
const [ev, mins = '60'] = process.argv.slice(2);
const withFlow = process.argv.includes('--flow');
const EXT = 'doibgbebcgbecadimjcclbbhpaodijdp';
const OUT = ev + '\\live_errors.jsonl';
const stepFile = ev + '\\current_step.txt';
const step = () => { try { return existsSync(stepFile) ? readFileSync(stepFile, 'utf8').trim() : ''; } catch { return ''; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const attached = new Map();
function label(t) {
  const u = String(t.url || '');
  if (t.type === 'service_worker' && u.includes(EXT)) return 'sw';
  if (t.type === 'page' && u.includes(EXT + '/studio.html')) return 'studio';
  if (t.type === 'page' && u.includes(EXT + '/sidepanel.html')) return 'sidepanel';
  if (withFlow && t.type === 'page' && u.includes('flow.google.com')) return 'flow';
  return null;
}
function write(rec) { appendFileSync(OUT, JSON.stringify({ ts: new Date().toISOString(), step: step(), ...rec }) + '\n'); }
const loc = (st) => { const f = st?.callFrames?.[0]; return f ? `${String(f.url).split('/').slice(-2).join('/')}:${f.lineNumber + 1}:${f.columnNumber + 1}` : ''; };
async function attach(t, name) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 1; const reqs = new Map();
  const send = (method, params = {}) => ws.send(JSON.stringify({ id: id++, method, params }));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data); const p = m.params || {};
    if (m.method === 'Runtime.consoleAPICalled') {
      const text = (p.args || []).map((x) => x.value !== undefined ? (typeof x.value === 'string' ? x.value : JSON.stringify(x.value)) : (x.description || '')).join(' ').slice(0, 2000);
      write({ target: name, kind: 'console.' + p.type, text, src: loc(p.stackTrace) });
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = p.exceptionDetails || {};
      write({ target: name, kind: 'exception', text: String(d.exception?.description || d.text || '').slice(0, 2000), src: d.url ? `${String(d.url).split('/').slice(-2).join('/')}:${d.lineNumber + 1}` : loc(d.stackTrace) });
    } else if (m.method === 'Log.entryAdded') {
      const en = p.entry || {};
      if (en.level === 'error' || en.level === 'warning') write({ target: name, kind: 'log.' + en.level + '.' + en.source, text: String(en.text || '').slice(0, 2000), src: en.url ? `${en.url}:${en.lineNumber ?? ''}` : '' });
    } else if (m.method === 'Network.requestWillBeSent') {
      reqs.set(p.requestId, { url: p.request?.url, method: p.request?.method });
      if (reqs.size > 5000) reqs.clear();
    } else if (m.method === 'Network.responseReceived') {
      const s = p.response?.status;
      if (s >= 400) write({ target: name, kind: 'net.http' + s, text: `${reqs.get(p.requestId)?.method || ''} ${String(p.response?.url || '').split('?')[0]}`, src: '' });
    } else if (m.method === 'Network.loadingFailed') {
      if (p.canceled) return;
      const r = reqs.get(p.requestId);
      write({ target: name, kind: 'net.failed', text: `${p.errorText} ${p.blockedReason || ''} ${p.corsErrorStatus ? JSON.stringify(p.corsErrorStatus) : ''} ${r?.method || ''} ${String(r?.url || '').split('?')[0]}`, src: p.type || '' });
    }
  });
  ws.addEventListener('close', () => { attached.delete(t.id); write({ target: name, kind: 'stream.detached', text: t.url }); });
  send('Runtime.enable'); send('Log.enable'); send('Network.enable', { maxTotalBufferSize: 1000000 });
  if (t.type === 'service_worker') send('Runtime.runIfWaitingForDebugger');
  attached.set(t.id, ws);
  write({ target: name, kind: 'stream.attached', text: t.url });
}
const deadline = Date.now() + Number(mins) * 60000;
while (Date.now() < deadline) {
  try {
    const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
    for (const t of tabs) { const n = label(t); if (n && !attached.has(t.id)) await attach(t, n).catch((e) => write({ target: n, kind: 'stream.attachFailed', text: e.message })); }
  } catch (e) { write({ target: 'stream', kind: 'stream.listFailed', text: e.message }); }
  await sleep(2000);
}
for (const ws of attached.values()) try { ws.close(); } catch {}
console.log('LOGSTREAM_DONE');