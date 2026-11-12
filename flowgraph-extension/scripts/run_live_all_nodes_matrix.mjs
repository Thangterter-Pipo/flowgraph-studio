/**
 * Runner for live all nodes matrix E2E test suite.
 * Injects tests/browser/live_all_nodes_matrix.e2e.ts into Studio and streams progress.
 */
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const evidenceDir = resolve(root, '../evidence');
mkdirSync(evidenceDir, { recursive: true });
writeFileSync(resolve(evidenceDir, 'matrix_live_progress.log'), `=== LIVE ALL NODES MATRIX RUN: ${new Date().toISOString()} ===\n`);

const EXT_ID = 'doibgbebcgbecadimjcclbbhpaodijdp';
const CDP = process.env.CDP_BASE || 'http://127.0.0.1:9222';
const PROGRESS_PORT = 3085;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const box = {
  done: false,
  results: [],
  payload: null,
};

const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', `chrome-extension://${EXT_ID}`);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'POST' && req.url === '/progress') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const item = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        box.results.push(item);
        const mark = item.ok ? '✓ PASS' : '✗ FAIL';
        const detail = item.mediaId ? `mediaId=${item.mediaId}` : item.textOutput ? `text=${item.textOutput.slice(0, 40)}...` : item.error || '';
        const line = `[${mark}] [Layer ${item.layer}] [${item.group}] ${item.title} (${Math.round(item.ms / 1000)}s) -> ${detail}`;
        console.log(line);
        try {
          const logPath = resolve(evidenceDir, 'matrix_live_progress.log');
          writeFileSync(logPath, line + '\n', { flag: 'a' });
        } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch (e) {
        res.writeHead(400);
        res.end(String(e));
      }
    });
    return;
  }

  if (req.method === 'POST' && req.url === '/done') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        box.payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        box.done = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch (e) {
        res.writeHead(400);
        res.end(String(e));
      }
    });
    return;
  }

  res.writeHead(404);
  res.end();
});

await new Promise((r) => server.listen(PROGRESS_PORT, '127.0.0.1', r));
console.log(`[*] Progress server listening on http://127.0.0.1:${PROGRESS_PORT}`);

// Find Studio tab
const tabs = await (await fetch(`${CDP}/json`)).json();
let studio = tabs.find((t) => t.type === 'page' && t.url?.startsWith(`chrome-extension://${EXT_ID}/studio.html`));
if (!studio) {
  console.log('[*] Studio tab not found, creating new studio tab via PUT...');
  const studioUrl = `chrome-extension://${EXT_ID}/studio.html`;
  await fetch(`${CDP}/json/new?${encodeURIComponent(studioUrl)}`, { method: 'PUT' });
  await sleep(2000);
  const updatedTabs = await (await fetch(`${CDP}/json`)).json();
  studio = updatedTabs.find((t) => t.type === 'page' && t.url?.startsWith(`chrome-extension://${EXT_ID}/studio.html`));
}
if (!studio || !studio.webSocketDebuggerUrl) {
  server.close();
  throw new Error('Studio tab unavailable or has no webSocketDebuggerUrl');
}

console.log(`[*] Compiling tests/browser/live_all_nodes_matrix.e2e.ts...`);
const compiled = await build({
  entryPoints: [resolve(root, 'tests/browser/live_all_nodes_matrix.e2e.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'chrome110',
  logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const code = compiled.outputFiles[0].text;
console.log(`[+] Bundled successfully (${(code.length / 1024).toFixed(1)} KB)`);

// Connect CDP to Studio to inject and kick off
const ws = new WebSocket(studio.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', rej, { once: true });
});

let id = 100;
const call = (method, params) =>
  new Promise((res, rej) => {
    const my = ++id;
    const t = setTimeout(() => rej(new Error(`${method} timeout`)), 60_000);
    ws.addEventListener('message', function h(e) {
      const m = JSON.parse(e.data);
      if (m.id !== my) return;
      clearTimeout(t);
      ws.removeEventListener('message', h);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    });
    ws.send(JSON.stringify({ id: my, method, params }));
  });

console.log('[*] Injecting live matrix harness into Studio...');
const injected = await call('Runtime.evaluate', {
  expression: `${code};Boolean(window.__liveAllNodesMatrix)`,
  returnByValue: true,
});
if (!injected.result?.value) {
  server.close();
  ws.close();
  throw new Error('Harness injection failed: ' + JSON.stringify(injected));
}

const MATRIX_MODE = process.env.MATRIX_MODE || 'full';
console.log(`[*] Starting window.__liveAllNodesMatrix.run({ mode: '${MATRIX_MODE}' })...`);
await call('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    window.__liveAllNodesMatrix.run({ mode: ${JSON.stringify(MATRIX_MODE)} })
      .then((payload) => {
        console.log('[Matrix Completed]', payload);
      })
      .catch((err) => {
        console.error('[Matrix Fatal Error]', err);
        fetch('http://127.0.0.1:${PROGRESS_PORT}/done', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ok: false, error: String(err?.message || err) })
        }).catch(() => {});
      });
    return true;
  })()`,
});

// Close WebSocket so chrome.debugger can attach freely without conflict
ws.close();
console.log('[+] Matrix started! WebSocket closed to prevent debugger contention.');
console.log('[*] Waiting for test results (streaming live)...');

const deadline = Date.now() + 1_500_000; // 25 min ceiling
while (!box.done && Date.now() < deadline) {
  await sleep(2500);
}

server.close();

if (!box.done) {
  console.error('[-] Timeout waiting for all nodes matrix to complete!');
  process.exitCode = 1;
} else {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = resolve(evidenceDir, `LIVE_ALL_NODES_MATRIX_${timestamp}.json`);
  const finalPayload = {
    at: new Date().toISOString(),
    results: box.results,
    payload: box.payload,
  };
  writeFileSync(outPath, JSON.stringify(finalPayload, null, 2));
  console.log(`\n[OK] Đã hoàn thành toàn bộ test matrix! Bằng chứng đã lưu tại:`);
  console.log(`  - File: ${outPath}`);
  console.log(`  - Tổng số test case: ${box.results.length}`);
  const passCount = box.results.filter((r) => r.ok).length;
  const failCount = box.results.filter((r) => !r.ok).length;
  console.log(`  - PASS: ${passCount}`);
  console.log(`  - FAIL: ${failCount}`);
}
