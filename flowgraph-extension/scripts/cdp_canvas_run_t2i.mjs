// Back up the project workflow, load a Prompt -> T2I graph, click the canvas Run button, report the outcome.
// Usage: node scripts/cdp_canvas_run_t2i.mjs            (backup + run)
//        node scripts/cdp_canvas_run_t2i.mjs --restore <backupKey>
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXT_ID = 'doibgbebcgbecadimjcclbbhpaodijdp';
const PROJECT = '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32';
const WF_KEY = `flowgraph.workflow.v1.${PROJECT}.main`;
const CDP = process.env.CDP_BASE || 'http://127.0.0.1:9222';
const PORT = 3081;
const VIA_FLOW_UI = process.argv.includes('--flow-ui');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function studioTarget() {
  const tabs = await (await fetch(`${CDP}/json/list`)).json();
  const t = tabs.find((x) => x.type === 'page' && x.url.startsWith(`chrome-extension://${EXT_ID}/studio.html`));
  if (!t) throw new Error('Studio tab not open');
  return t;
}

async function session(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 0;
  const call = (method, params = {}, limit = 60_000) => new Promise((res, rej) => {
    const my = ++id;
    const t = setTimeout(() => rej(new Error(`${method} timeout`)), limit);
    ws.addEventListener('message', function h(e) {
      const m = JSON.parse(e.data);
      if (m.id !== my) return;
      clearTimeout(t); ws.removeEventListener('message', h);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    });
    ws.send(JSON.stringify({ id: my, method, params }));
  });
  const evaluate = async (expression, awaitPromise = false) => {
    const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  return { call, evaluate, close: () => ws.close() };
}

const SANITIZE_NODE = `(n) => {
  const d = n.data || {};
  const p = d.preview && typeof d.preview === 'object' ? d.preview : undefined;
  const media = p?.media || p;
  return { id: n.id, kind: d.kind, status: d.status, errorCode: d.errorCode, errorMessage: d.errorMessage ? String(d.errorMessage).slice(0, 300) : undefined,
    mediaId: media?.mediaId, mediaType: media?.type, mediaProjectId: media?.projectId,
    hasPreviewUrl: typeof (media?.previewUrl || p?.url) === 'string', hasRunReceipt: Boolean(d.runReceipt) };
}`;

const restoreIdx = process.argv.indexOf('--restore');
if (restoreIdx > 0) {
  const backupKey = process.argv[restoreIdx + 1];
  const s = await session(await studioTarget());
  try {
    const out = await s.evaluate(`(() => {
      const raw = localStorage.getItem(${JSON.stringify(backupKey)});
      if (!raw) return { ok: false, reason: 'backup missing' };
      localStorage.setItem(${JSON.stringify(WF_KEY)}, raw);
      const w = JSON.parse(raw);
      return { ok: true, nodes: w.nodes.map(n => n.data?.kind), edges: w.edges.length };
    })()`);
    console.log('RESTORE', JSON.stringify(out));
    if (out.ok) { await s.call('Page.reload', {}); await sleep(6000); }
  } finally { s.close(); }
  const s2 = await session(await studioTarget());
  try {
    console.log('CANVAS_AFTER_RESTORE', JSON.stringify(await s2.evaluate(`[...document.querySelectorAll('.react-flow__node')].map(n => (n.innerText || '').split('\\n')[0])`)));
  } finally { s2.close(); }
  await sleep(300);
  process.exit(0);
}

const box = { snaps: [], done: null };
const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', `chrome-extension://${EXT_ID}`);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (req.url === '/canvas-snap') { box.snaps.push(body); console.log('SNAP', JSON.stringify(body)); }
      if (req.url === '/canvas-done') box.done = body;
      res.writeHead(200); res.end('{}');
    } catch (e) { res.writeHead(400); res.end(String(e)); }
  });
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

let backupKey;
{
  const s = await session(await studioTarget());
  try {
    const prep = await s.evaluate(`(() => {
      const raw = localStorage.getItem(${JSON.stringify(WF_KEY)});
      if (!raw) return { ok: false, reason: 'no saved workflow' };
      const backupKey = 'flowgraph.qa.canvasRun.backup.' + Date.now();
      localStorage.setItem(backupKey, raw);
      const w = JSON.parse(raw);
      const prompt = w.nodes.find(n => n.data?.kind === 'prompt');
      const t2i = w.nodes.find(n => n.data?.kind === 't2i');
      const idle = w.nodes.find(n => n.data?.kind === 'download')?.data?.status;
      if (!prompt || !t2i) return { ok: false, reason: 'missing prompt or t2i node' };
      const edge = w.edges.find(e => e.source === prompt.id && e.target === t2i.id);
      if (!edge) return { ok: false, reason: 'prompt is not wired to t2i' };
      const clean = (n) => {
        const d = { ...n.data };
        for (const k of ['preview', 'errorMessage', 'errorCode', 'errorRetryable', 'diagnosticId', 'cacheHit', 'runReceipt', 'evidence']) delete d[k];
        if (idle !== undefined) d.status = idle; else delete d.status;
        return { ...n, data: d };
      };
      const minimal = { ...w, name: (w.name || 'Workflow') + ' · canvas-run test', nodes: [clean(prompt), clean(t2i)], edges: [edge] };
      localStorage.setItem(${JSON.stringify(WF_KEY)}, JSON.stringify(minimal));
      return { ok: true, backupKey, kinds: minimal.nodes.map(n => n.data.kind), batchCount: t2i.data?.config?.batchCount, idleStatus: idle };
    })()`);
    console.log('PREP', JSON.stringify(prep));
    if (!prep.ok) throw new Error(prep.reason);
    backupKey = prep.backupKey;
    if (String(prep.batchCount) !== '1') throw new Error('batchCount is not 1; refusing to spend extra credits');
    await s.call('Page.reload', {});
  } finally { s.close(); }
}
await sleep(7000);

{
  const s = await session(await studioTarget());
  try {
    const kick = await s.evaluate(`(async () => {
      const ready = () => document.querySelectorAll('.react-flow__node').length === 2 && !document.querySelector('.canvas-gate-overlay')
        && [...document.querySelectorAll('button')].some(b => /Chạy nhanh|^\\s*Chạy\\s*$/.test(b.innerText || '') && !b.getAttribute('aria-label') && !b.disabled);
      for (let i = 0; i < 45 && !ready(); i++) await new Promise(r => setTimeout(r, 1000));
      const nodes = [...document.querySelectorAll('.react-flow__node')];
      const kinds = nodes.map(n => (n.innerText || '').split('\\n')[0]);
      if (nodes.length !== 2) return { ok: false, reason: 'canvas has ' + nodes.length + ' nodes', kinds };
      if (document.querySelector('.canvas-gate-overlay')) return { ok: false, reason: 'project gate is showing', kinds };
      const runBtn = [...document.querySelectorAll('button')].find(b => /Chạy nhanh|^\\s*Chạy\\s*$/.test(b.innerText || '') && !b.getAttribute('aria-label'));
      if (!runBtn || runBtn.disabled) return { ok: false, reason: 'run button missing or disabled', kinds };
      const post = (path, body) => fetch('http://127.0.0.1:${PORT}' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
      const snap = () => ({
        t: Date.now(),
        running: [...document.querySelectorAll('button')].some(b => b.getAttribute('aria-label') === 'Dừng workflow'),
        toast: document.querySelector('.run-feedback-toast')?.innerText ?? null,
        nodes: [...document.querySelectorAll('.react-flow__node')].map(n => ({ id: n.getAttribute('data-id'), cls: [...n.querySelector(':scope > *')?.classList || []].join(' ').slice(0, 120), text: (n.innerText || '').replace(/\\s+/g, ' ').slice(0, 160) })),
      });
      const started = Date.now();
      let sawRunning = false, last = '';
      const timer = setInterval(() => {
        const s = snap();
        sawRunning ||= s.running;
        const sig = JSON.stringify(s.nodes.map(n => n.text)) + s.running;
        if (sig !== last) { last = sig; post('/canvas-snap', s); }
        if ((sawRunning && !s.running) || Date.now() - started > 360000) { clearInterval(timer); post('/canvas-done', { ...s, sawRunning, timedOut: !(sawRunning && !s.running), ms: Date.now() - started }); }
      }, 1500);
      if (${VIA_FLOW_UI}) {
        const menuBtn = document.querySelector('button[aria-label="Tùy chọn chạy"]');
        if (!menuBtn || menuBtn.disabled) { clearInterval(timer); return { ok: false, reason: 'run options button missing or disabled', kinds }; }
        menuBtn.click();
        let item = null;
        for (let i = 0; i < 20 && !item; i++) { await new Promise(r => setTimeout(r, 100)); item = document.querySelector('.run-flow-ui-btn'); }
        if (!item) { clearInterval(timer); return { ok: false, reason: 'Flow UI menu item not found', kinds }; }
        item.click();
        return { ok: true, kinds, clicked: (item.innerText || '').trim() };
      }
      runBtn.click();
      return { ok: true, kinds, clicked: (runBtn.innerText || '').trim() };
    })()`, true);
    console.log('KICK', JSON.stringify(kick));
    if (!kick.ok) throw new Error(kick.reason);
  } finally { s.close(); }
}

const deadline = Date.now() + 400_000;
while (!box.done && Date.now() < deadline) await sleep(2000);
server.close();

let saved = null;
{
  const s = await session(await studioTarget());
  try {
    saved = await s.evaluate(`(() => {
      const w = JSON.parse(localStorage.getItem(${JSON.stringify(WF_KEY)}) || 'null');
      const hist = JSON.parse(localStorage.getItem('flowgraph.runHistory.v1') || '[]');
      const latest = Array.isArray(hist) ? hist[hist.length - 1] ?? hist[0] : (hist.runs?.[0] ?? null);
      return {
        nodes: (w?.nodes || []).map(${SANITIZE_NODE}),
        latestRun: latest ? { keys: Object.keys(latest), status: latest.status ?? latest.state, startedAt: latest.startedAt, finishedAt: latest.finishedAt ?? latest.endedAt } : null,
      };
    })()`);
  } finally { s.close(); }
}

const evidenceDir = resolve(root, '../evidence');
mkdirSync(evidenceDir, { recursive: true });
const out = resolve(evidenceDir, `LIVE_CANVAS_RUN_T2I${VIA_FLOW_UI ? '_FLOWUI' : ''}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), projectId: PROJECT, backupKey, done: box.done, snapCount: box.snaps.length, saved }, null, 2));
console.log(JSON.stringify({ evidence: out, backupKey, done: box.done, saved }, null, 2));
