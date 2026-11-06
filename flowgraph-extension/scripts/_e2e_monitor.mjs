// _e2e_monitor.mjs - poll Studio node statuses with short CDP sessions, screenshot on change.
import { writeFileSync, appendFileSync } from 'node:fs';
const [ev, maxMin = '30'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withStudio(fn) {
  const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const t = tabs.find((x) => x.type === 'page' && String(x.url).includes('studio.html'));
  if (!t) throw new Error('no studio');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 1; const pend = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const call = (method, params = {}) => new Promise((res, rej) => { const my = id++; const tm = setTimeout(() => rej(new Error('timeout ' + method)), 45000); pend.set(my, (m) => { clearTimeout(tm); m.error ? rej(new Error(m.error.message)) : res(m.result); }); ws.send(JSON.stringify({ id: my, method, params })); });
  try { return await fn(call); } finally { ws.close(); }
}
const STATE = `(() => { const nodes = [...document.querySelectorAll('.react-flow__node')].map(n => { const el = n.querySelector('[class*="status"], [data-status]'); const cls = String(n.firstElementChild?.className || ''); const st = (cls.match(/\\b(idle|queued|running|success|error|failed|cached|skipped|blocked|pending|undefined)\\b/) || [])[1] || ''; return { id: n.dataset.id, st, err: (n.querySelector('[class*="error"]')?.innerText || '').replace(/\\s+/g, ' ').slice(0, 300), vid: !!n.querySelector('video'), img: !!n.querySelector('img'), txt: (n.innerText || '').replace(/\\s+/g, ' ').slice(0, 160) }; });
  const runBtn = document.querySelector('[aria-label="Chạy workflow"]');
  const toast = [...document.querySelectorAll('[role=alert], [class*="toast"], [class*="feedback"], [class*="run-error"], [class*="banner"]')].map(e => (e.innerText || '').replace(/\\s+/g, ' ').slice(0, 300)).filter(Boolean).slice(0, 6);
  const logs = (window.__e2eLogs || []).splice(0);
  return { t: new Date().toISOString(), run: (runBtn?.innerText || '').replace(/\\s+/g, ' '), runDisabled: runBtn?.disabled, toast, nodes, logs, diag: window.__runDiagnostic || null, lastEvt: window.__lastLiveEvent ? JSON.stringify(window.__lastLiveEvent).slice(0, 400) : null }; })()`;
const deadline = Date.now() + Number(maxMin) * 60000;
let prevSig = ''; let n = 0; let idleStreak = 0; const t0 = Date.now();
while (Date.now() < deadline) {
  try {
    const s = await withStudio(async (call) => (await call('Runtime.evaluate', { expression: STATE, returnByValue: true })).result.value);
    for (const l of s.logs) appendFileSync(ev + '\\studio_console.log', l + '\n');
    s.logs = s.logs.length;
    const sig = JSON.stringify(s.nodes.map((x) => [x.id, x.st, x.vid, x.img, x.err.slice(0, 40)])) + s.toast.join('|');
    appendFileSync(ev + '\\monitor.jsonl', JSON.stringify(s) + '\n');
    const elapsed = Math.round((Date.now() - t0) / 1000);
    console.log(`[${elapsed}s] run="${s.run}" ` + s.nodes.map((x) => `${x.id}:${x.st || '?'}${x.vid ? '+V' : ''}${x.img ? '+I' : ''}`).join(' '));
    if (sig !== prevSig) {
      prevSig = sig; n += 1;
      await withStudio(async (call) => { const r = await call('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${ev}\\run_${process.env.E2E_TAG || ''}${String(n).padStart(2, '0')}_${elapsed}s.png`, Buffer.from(r.data, 'base64')); });
      idleStreak = 0;
    } else idleStreak += 1;
    const busy = s.nodes.some((x) => ['running', 'queued', 'pending'].includes(x.st));
    if (process.env.E2E_SETTLE === '1' && elapsed > 90 && !busy && idleStreak >= 4) { console.log('SETTLED'); break; }
  } catch (e) { console.log('poll error ' + e.message); }
  await sleep(20000);
}
console.log('MONITOR_DONE');