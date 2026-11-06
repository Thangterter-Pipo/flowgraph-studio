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
  async function call(method, params = {}) {
    const my = id++;
    const p = new Promise((res, rej) => {
      const tm = setTimeout(() => rej(new Error('timeout ' + method)), 20_000);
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

const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const flow = tabs.find((t) => t.type === 'page' && /flow\.google\.com\/project\//.test(t.url || ''));
if (!flow) {
  console.log('NO_FLOW');
  process.exit(1);
}
const { ws, call } = await connect(flow.webSocketDebuggerUrl);
try {
  await call('Runtime.enable', {});
  const r = await call('Runtime.evaluate', {
    expression: `(() => {
      const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
      const settings = document.querySelector('button.settings-trigger-button');
      const buttons = [...document.querySelectorAll('button')].map((b) => clean(b.innerText)).filter((t) => t && t.length < 80).slice(0, 50);
      const modelish = buttons.filter((t) => /banana|veo|omni|imagen|nano/i.test(t));
      return {
        url: location.href,
        settingsChip: settings ? clean(settings.innerText) : null,
        modelish,
        hasEditor: !!(document.querySelector('[data-slate-editor="true"][contenteditable="true"], .ProseMirror[contenteditable="true"], [role="textbox"][contenteditable="true"]')),
      };
    })()`,
    returnByValue: true,
  });
  console.log(JSON.stringify(r.result?.value ?? r, null, 2));
} finally {
  ws.close();
}
await sleep(300);
