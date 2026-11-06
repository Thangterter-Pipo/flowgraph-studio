/**
 * Launch helper: inject live_credit_nodes_matrix.e2e.ts into Studio via CDP :9222
 * and run the credit-backed node matrix.
 *
 * Prereq:
 *  - Chrome with --remote-debugging-port=9222
 *  - FlowGraph extension loaded
 *  - Studio open (chrome-extension://<id>/studio.html)
 *  - Flow tab on a project page (flow.google.com/project/<id>)
 */
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const evidenceDir = resolve(root, '../evidence');
mkdirSync(evidenceDir, { recursive: true });

const skipExpensive = process.argv.includes('--skip-t2v');

const compiled = await build({
  entryPoints: [resolve(root, 'tests/browser/live_credit_nodes_matrix.e2e.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'chrome110',
  logLevel: 'silent',
});
const code = compiled.outputFiles[0].text;

const tabs = await (await fetch('http://127.0.0.1:9222/json')).json();
let tab = tabs.find((t) => t.type === 'page' && t.url?.includes('/studio.html'));
if (!tab) {
  // Try to open Studio from known extension service worker / manifest targets.
  const ext = tabs.find((t) => String(t.url || '').includes('chrome-extension://') && String(t.url).includes('service-worker'));
  const match = String(ext?.url || '').match(/chrome-extension:\/\/([a-z]{32})\//);
  if (!match) {
    throw new Error('Studio tab missing and extension id not found in CDP targets. Open studio.html first.');
  }
  const studioUrl = `chrome-extension://${match[1]}/studio.html`;
  const created = await (await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent(studioUrl))).json();
  tab = created;
  // Refresh list
  await new Promise((r) => setTimeout(r, 2000));
  const again = await (await fetch('http://127.0.0.1:9222/json')).json();
  tab = again.find((t) => t.type === 'page' && t.url?.includes('/studio.html')) || tab;
}
if (!tab?.webSocketDebuggerUrl) throw new Error('Studio tab unavailable');

const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolvePromise, reject) => {
  ws.addEventListener('open', resolvePromise, { once: true });
  ws.addEventListener('error', reject, { once: true });
});

let id = 700;
async function call(method, params = {}, limit = 300_000) {
  const my = id++;
  const p = new Promise((resolvePromise, reject) => {
    const tm = setTimeout(() => reject(new Error('CDP timeout ' + method)), limit);
    ws.addEventListener('message', function handle(e) {
      const m = JSON.parse(e.data);
      if (m.id !== my) return;
      clearTimeout(tm);
      ws.removeEventListener('message', handle);
      if (m.error) reject(Error(m.error.message));
      else resolvePromise(m.result);
    });
  });
  ws.send(JSON.stringify({ id: my, method, params }));
  return p;
}

try {
  await call('Page.bringToFront', {});
  await call('Runtime.enable', {});
  const init = await call(
    'Runtime.evaluate',
    { expression: code + ';Boolean(window.__liveCreditMatrix)', returnByValue: true },
    30_000,
  );
  if (!init.result?.value) throw new Error('Live credit harness not injected');

  const expression = `window.__liveCreditMatrix.run({ skipExpensiveVideo: ${skipExpensive ? 'true' : 'false'} })
    .then(value => ({ ok: true, value }))
    .catch(e => ({ ok: false, error: String(e?.message || e).slice(0, 800), stack: String(e?.stack || '').slice(0, 1200) }))`;

  const result = await call(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    900_000,
  );
  const payload = result.result?.value ?? result.exceptionDetails;
  const outPath = resolve(evidenceDir, `LIVE_CREDIT_NODES_MATRIX_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(outPath, JSON.stringify({ at: new Date().toISOString(), result: payload }, null, 2));
  console.log(JSON.stringify({ injected: true, evidence: outPath, result: payload }, null, 2));
  if (!payload?.ok) process.exitCode = 1;
  else {
    const failed = (payload.value?.results || []).filter((r) => !r.ok);
    if (failed.length) {
      console.error('FAILED_CASES', failed.map((f) => `${f.kind}:${f.code || ''}:${f.error}`).join(' | '));
      process.exitCode = 2;
    }
  }
} finally {
  ws.close();
}
