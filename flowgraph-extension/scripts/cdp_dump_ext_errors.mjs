function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  let id = 1;
  async function call(method, params = {}, limit = 30_000) {
    const my = id++;
    const p = new Promise((res, rej) => {
      const tm = setTimeout(() => rej(new Error('timeout ' + method)), limit);
      function h(e) {
        const m = JSON.parse(e.data);
        if (m.id !== my) return;
        clearTimeout(tm);
        ws.removeEventListener('message', h);
        if (m.error) rej(new Error(m.error.message));
        else res(m.result);
      }
      ws.addEventListener('message', h);
    });
    ws.send(JSON.stringify({ id: my, method, params }));
    return p;
  }
  return { ws, call };
}

const page = await (
  await fetch(
    'http://127.0.0.1:9222/json/new?' +
      encodeURIComponent('chrome://extensions/?errors=doibgbebcgbecadimjcclbbhpaodijdp'),
    { method: 'PUT' },
  )
).json();
await sleep(4000);
const { ws, call } = await connect(page.webSocketDebuggerUrl);
await call('Runtime.enable', {});
await call('DOM.enable', {});

// Deep walk all open shadow roots recursively via JS.
const result = await call('Runtime.evaluate', {
  expression: `(() => {
    const walk = (node, depth = 0, acc = []) => {
      if (!node || depth > 12) return acc;
      if (node.nodeType === 1) {
        const tag = node.tagName || '';
        const txt = (node.innerText || node.textContent || '').replace(/\\s+/g, ' ').trim();
        if (txt && /error|exception|TypeError|ReferenceError|SyntaxError|Cannot|Failed|service worker|Uncaught/i.test(txt)) {
          acc.push({ tag, depth, txt: txt.slice(0, 2000) });
        }
        if (node.shadowRoot) walk(node.shadowRoot, depth + 1, acc);
        for (const child of node.children || []) walk(child, depth + 1, acc);
      }
      return acc;
    };
    const hits = walk(document.documentElement);
    // Also grab extensions-error-page specifically
    const mgr = document.querySelector('extensions-manager');
    let errorPageText = '';
    const findErrorPage = (root, depth = 0) => {
      if (!root || depth > 10) return null;
      if (root.querySelector) {
        const ep = root.querySelector('extensions-error-page');
        if (ep) return ep;
      }
      if (root.shadowRoot) {
        const nested = findErrorPage(root.shadowRoot, depth + 1);
        if (nested) return nested;
      }
      for (const child of root.children || []) {
        const nested = findErrorPage(child, depth + 1);
        if (nested) return nested;
      }
      return null;
    };
    const ep = findErrorPage(document);
    if (ep) {
      errorPageText = (ep.shadowRoot?.innerText || ep.innerText || '').replace(/\\s+/g, ' ').trim();
      if (ep.shadowRoot) hits.push(...walk(ep.shadowRoot, 0, []));
    }
    return {
      href: location.href,
      hits: hits.slice(0, 15),
      errorPageText: errorPageText.slice(0, 4000),
      bodyText: (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 500),
    };
  })()`,
  returnByValue: true,
});
console.log(JSON.stringify(result.result?.value ?? result, null, 2));
ws.close();
