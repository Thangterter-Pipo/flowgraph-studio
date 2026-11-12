// Inject tests/browser/live_single_extend.e2e.ts into Studio, run one Extend on an existing video, collect the result.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const evidenceDir = resolve(root, '../evidence');
const EXT_ID = 'doibgbebcgbecadimjcclbbhpaodijdp';
const CDP = process.env.CDP_BASE || 'http://127.0.0.1:9222';
const RESULT_PORT = 3083;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const inputVideoId = process.argv[2] || 'fde3fd13-cc76-4c76-aea6-38236f7e9b0f';

const box = { done: false, payload: null };
const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', `chrome-extension://${EXT_ID}`);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (req.method === 'POST' && req.url === '/single-extend-result') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { box.payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); box.done = true; res.writeHead(200); res.end('{"ok":true}'); }
      catch (e) { res.writeHead(400); res.end(String(e)); }
    });
    return;
  }
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(RESULT_PORT, '127.0.0.1', r));

const tabs = await (await fetch(`${CDP}/json/list`)).json();
const studio = tabs.find((t) => t.type === 'page' && t.url.startsWith(`chrome-extension://${EXT_ID}/studio.html`));
if (!studio) throw new Error('Studio tab not open');

const compiled = await build({
  entryPoints: [resolve(root, 'tests/browser/live_single_extend.e2e.ts')],
  bundle: true, write: false, format: 'iife', platform: 'browser', target: 'chrome110', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const code = compiled.outputFiles[0].text;

// Release the Studio CDP session right after kicking off: an open session breaks chrome.debugger in FLOW_UI mode.
const ws = new WebSocket(studio.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 0;
const call = (method, params) => new Promise((res, rej) => {
  const my = ++id;
  const t = setTimeout(() => rej(new Error(`${method} timeout`)), 60_000);
  ws.addEventListener('message', function h(e) {
    const m = JSON.parse(e.data);
    if (m.id !== my) return;
    clearTimeout(t); ws.removeEventListener('message', h);
    m.error ? rej(new Error(m.error.message)) : res(m.result);
  });
  ws.send(JSON.stringify({ id: my, method, params }));
});
const injected = await call('Runtime.evaluate', { expression: `${code};Boolean(window.__liveSingleExtend)`, returnByValue: true });
if (!injected.result?.value) throw new Error('Harness inject failed: ' + JSON.stringify(injected.exceptionDetails?.text ?? injected));
await call('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => { window.__liveSingleExtend.run(${JSON.stringify(inputVideoId)}).then((r) => fetch('http://127.0.0.1:${RESULT_PORT}/single-extend-result', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) }).catch(() => {})); return true; })()`,
});
ws.close();
console.log('KICKED_OFF_EXTEND', new Date().toISOString(), 'videoId:', inputVideoId);

// Video extend takes ~2-5 minutes
const deadline = Date.now() + 600_000;
let lastLog = Date.now();
while (!box.done && Date.now() < deadline) {
  await sleep(3000);
  if (Date.now() - lastLog > 15000) {
    console.log('WAITING_FOR_EXTEND_RESULT...', Math.round((Date.now() - (deadline - 600_000)) / 1000), 's');
    lastLog = Date.now();
  }
}
server.close();
if (!box.done) { console.error('TIMEOUT waiting for Extend result'); process.exit(1); }

mkdirSync(evidenceDir, { recursive: true });
const out = resolve(evidenceDir, `LIVE_SINGLE_EXTEND_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), result: box.payload }, null, 2));
console.log(JSON.stringify({ evidence: out, result: box.payload }, null, 2));
if (!box.payload?.ok) process.exitCode = 2;
