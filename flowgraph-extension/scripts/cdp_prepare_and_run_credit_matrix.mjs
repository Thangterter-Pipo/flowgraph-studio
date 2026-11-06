/**
 * 1) Ensure Flow tab is on a project URL
 * 2) Seed Studio localStorage gate from live Flow/session
 * 3) Inject + run live_credit_nodes_matrix.e2e.ts
 */
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const evidenceDir = resolve(root, '../evidence');
mkdirSync(evidenceDir, { recursive: true });
const EXT_ID = 'doibgbebcgbecadimjcclbbhpaodijdp';
const skipT2v = process.argv.includes('--skip-t2v');
// Must match an existing extension host_permission (see manifest).
const RESULT_PORT = 3081;

function startResultServer() {
  /** @type {{ done: boolean, payload: any }} */
  const box = { done: false, payload: null };
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', `chrome-extension://${EXT_ID}`);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'POST' && req.url === '/credit-matrix-result') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        try {
          box.payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          box.done = true;
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end('{"ok":true}');
          console.log('RESULT_SERVER_GOT', JSON.stringify({ ok: box.payload?.ok }));
        } catch (error) {
          res.writeHead(400);
          res.end(String(error));
        }
      });
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  return new Promise((resolvePromise) => {
    server.listen(RESULT_PORT, '127.0.0.1', () => resolvePromise({ server, box }));
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function listTabs() {
  return await (await fetch('http://127.0.0.1:9222/json/list')).json();
}

async function openUrl(url) {
  const res = await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url), { method: 'PUT' });
  return await res.json();
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolvePromise, reject) => {
    ws.addEventListener('open', resolvePromise, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let id = 1;
  async function call(method, params = {}, limit = 120_000) {
    const my = id++;
    const p = new Promise((resolvePromise, reject) => {
      const tm = setTimeout(() => reject(new Error('CDP timeout ' + method)), limit);
      function handle(e) {
        const m = JSON.parse(e.data);
        if (m.id !== my) return;
        clearTimeout(tm);
        ws.removeEventListener('message', handle);
        if (m.error) reject(new Error(m.error.message));
        else resolvePromise(m.result);
      }
      ws.addEventListener('message', handle);
    });
    ws.send(JSON.stringify({ id: my, method, params }));
    return p;
  }
  return { ws, call };
}

async function evalOn(tab, expression, awaitPromise = false, limit = 120_000) {
  const { ws, call } = await connect(tab.webSocketDebuggerUrl);
  try {
    await call('Runtime.enable', {});
    const result = await call(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise },
      limit,
    );
    return result.result?.value ?? result.exceptionDetails;
  } finally {
    ws.close();
  }
}

async function main() {
  const { server, box } = await startResultServer();
  console.log('RESULT_SERVER', `http://127.0.0.1:${RESULT_PORT}/credit-matrix-result`);

  let tabs = await listTabs();
  let flow = tabs.find((t) => t.type === 'page' && /flow\.google\.com/.test(t.url || ''));
  let studio = tabs.find((t) => t.type === 'page' && (t.url || '').includes('/studio.html'));

  if (!flow) {
    flow = await openUrl('https://flow.google.com/');
    await sleep(3000);
    tabs = await listTabs();
    flow = tabs.find((t) => t.type === 'page' && /flow\.google\.com/.test(t.url || ''));
  }
  if (!flow?.webSocketDebuggerUrl) throw new Error('Flow tab missing');

  // Discover project id from the tab URL only — do NOT Runtime.evaluate on the
  // Flow tab. An active CDP session there blocks chrome.debugger.attach inside
  // the extension (FLOW_UI path), which surfaces as "Debugger is not attached".
  let projectId = (flow.url || '').match(/\/project\/([0-9a-f-]{36})/i)?.[1];
  console.log('FLOW_PROBE', JSON.stringify({ ok: Boolean(projectId), projectId, href: flow.url, source: 'tab-url' }));

  // If Flow is stuck on /edit/<mediaId>, bounce to project root then release CDP.
  if (projectId && /\/edit\//i.test(flow.url || '')) {
    const { ws, call } = await connect(flow.webSocketDebuggerUrl);
    try {
      await call('Page.navigate', { url: `https://flow.google.com/project/${projectId}` });
      await sleep(4000);
    } finally {
      ws.close();
    }
    await sleep(1500);
    tabs = await listTabs();
    flow = tabs.find((t) => t.type === 'page' && /flow\.google\.com/.test(t.url || '')) || flow;
  }

  console.log('FLOW_LIVE', JSON.stringify({ href: flow?.url, projectId }));
  if (!projectId) {
    throw new Error('No Flow project open. Open a project in the Flow tab then re-run.');
  }

  // Always open a fresh Studio tab after Flow is known — avoids opaque/error
  // documents that deny localStorage after extension reload.
  studio = await openUrl(`chrome-extension://${EXT_ID}/studio.html`);
  await sleep(4000);
  tabs = await listTabs();
  studio = tabs.find((t) => t.type === 'page' && (t.url || '').includes(`chrome-extension://${EXT_ID}/studio.html`)) || studio;
  if (!studio?.webSocketDebuggerUrl) throw new Error('Studio tab missing');

  // Wait until Studio document is a real extension page with storage + bridge.
  let seed = null;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    tabs = await listTabs();
    studio = tabs.find((t) => t.type === 'page' && (t.url || '').includes(`chrome-extension://${EXT_ID}/studio.html`)) || studio;
    seed = await evalOn(
      studio,
      `(() => {
        const href = location.href;
        const ready = href.includes('studio.html') && typeof chrome !== 'undefined' && !!chrome?.runtime?.id;
        if (!ready) return { ready: false, href, title: document.title };
        const projectId = ${JSON.stringify(projectId)};
        const account = { state: 'CONNECTED', email: 'cdp-live', checkedAt: new Date().toISOString() };
        const flowStatus = {
          state: 'READY',
          url: ${JSON.stringify(`https://flow.google.com/project/${projectId}`)},
          projectId,
          title: 'Flow project',
        };
        const active = { projectId, projectName: 'Live Credit Matrix', selectedAt: new Date().toISOString() };
        localStorage.setItem('flowgraph.accountStatus', JSON.stringify(account));
        localStorage.setItem('flowgraph.flowStatus', JSON.stringify(flowStatus));
        localStorage.setItem('flowgraph.activeProject', JSON.stringify(active));
        return {
          ready: true,
          href,
          extensionId: chrome.runtime.id,
          account: JSON.parse(localStorage.getItem('flowgraph.accountStatus')),
          flow: JSON.parse(localStorage.getItem('flowgraph.flowStatus')),
          active: JSON.parse(localStorage.getItem('flowgraph.activeProject')),
          hasRuntimeBridge: !!chrome.runtime.sendMessage,
        };
      })()`,
    );
    console.log('STUDIO_SEED_ATTEMPT', attempt, JSON.stringify(seed));
    if (seed?.ready && seed?.hasRuntimeBridge) break;
    await sleep(1500);
    if (attempt === 4) {
      studio = await openUrl(`chrome-extension://${EXT_ID}/studio.html`);
      await sleep(3000);
    }
  }
  if (!seed?.ready || !seed?.hasRuntimeBridge) {
    throw new Error('Studio page missing chrome.runtime bridge / localStorage: ' + JSON.stringify(seed));
  }

  // Ping SW / account via bridge once.
  const bridgePing = await evalOn(
    studio,
    `(async () => {
      const ping = (type, payload) => new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage({ type, requestId: 'cdp-' + Date.now(), payload }, (reply) => {
            resolve({ reply, lastError: chrome.runtime.lastError && chrome.runtime.lastError.message });
          });
        } catch (e) {
          resolve({ error: String(e) });
        }
      });
      const account = await ping('FLOWGRAPH_ACCOUNT_STATUS');
      const flow = await ping('FLOWGRAPH_FLOW_STATUS');
      return { account, flow };
    })()`,
    true,
    60_000,
  );
  console.log('BRIDGE_PING', JSON.stringify(bridgePing));

  // Build + inject harness. CRITICAL: do not hold a CDP WebSocket on Studio (or
  // Flow) for the duration of FLOW_UI generation — an open remote-debugging
  // session causes chrome.debugger in the extension to detach mid-command.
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

  {
    const { ws, call } = await connect(studio.webSocketDebuggerUrl);
    try {
      await call('Page.bringToFront', {});
      await call('Runtime.enable', {});
      const init = await call('Runtime.evaluate', {
        expression: code + ';Boolean(window.__liveCreditMatrix)',
        returnByValue: true,
      }, 60_000);
      if (!init.result?.value) throw new Error('Harness inject failed');

      // Kick off without awaitPromise so we can release the debugger immediately.
      // Results are POSTed to the local result server — no CDP poll needed.
      const kick = await call('Runtime.evaluate', {
        expression: `(() => {
          const report = (payload) => {
            window.__liveCreditMatrixState = { running: false, done: true, payload };
            fetch(${JSON.stringify(`http://127.0.0.1:${RESULT_PORT}/credit-matrix-result`)}, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(payload),
            }).catch(() => {});
          };
          window.__liveCreditMatrixState = { running: true, done: false, payload: null };
          window.__liveCreditMatrix.run({ skipExpensiveVideo: ${skipT2v ? 'true' : 'false'} })
            .then(value => report({ ok: true, value }))
            .catch(e => report({
              ok: false,
              error: String(e?.message || e).slice(0, 1000),
              stack: String(e?.stack || '').slice(0, 1500),
            }));
          return true;
        })()`,
        returnByValue: true,
      }, 30_000);
      if (!kick.result?.value) throw new Error('Harness kick failed');
    } finally {
      ws.close();
    }
  }

  console.log('HARNESS_RUNNING (waiting on result server; no CDP)');
  const deadline = Date.now() + 900_000;
  while (!box.done && Date.now() < deadline) {
    await sleep(3000);
  }
  server.close();
  if (!box.done) throw new Error('Harness timed out without a result');
  const payload = box.payload;

  const outPath = resolve(
    evidenceDir,
    `LIVE_CREDIT_NODES_MATRIX_${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  );
  writeFileSync(outPath, JSON.stringify({ at: new Date().toISOString(), projectId, bridgePing, result: payload }, null, 2));
  console.log(JSON.stringify({ evidence: outPath, result: payload }, null, 2));
  if (!payload?.ok) process.exitCode = 1;
  else {
    const failed = (payload.value?.results || []).filter((r) => !r.ok);
    if (failed.length) {
      console.error('FAILED_CASES', failed.map((f) => `${f.kind}:${f.code || ''}:${(f.error || '').slice(0, 160)}`).join('\n'));
      process.exitCode = 2;
    }
  }
}

main().catch((error) => {
  console.error('FATAL', error);
  process.exit(1);
});
