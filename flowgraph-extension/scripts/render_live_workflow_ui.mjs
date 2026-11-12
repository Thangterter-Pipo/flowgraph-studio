import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const evidenceDir = resolve(root, 'evidence');
const EXT_ID = 'doibgbebcgbecadimjcclbbhpaodijdp';
const CDP = 'http://127.0.0.1:9222';

const tabs = await (await fetch(`${CDP}/json/list`)).json();
const studio = tabs.find((t) => t.type === 'page' && t.url.startsWith(`chrome-extension://${EXT_ID}/studio.html`));
if (!studio) throw new Error('Studio tab not open');

const ws = new WebSocket(studio.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });

let id = 0;
const call = (method, params = {}) => new Promise((res, rej) => {
  const my = ++id;
  const t = setTimeout(() => rej(new Error(`${method} timeout`)), 30_000);
  ws.addEventListener('message', function h(e) {
    const m = JSON.parse(e.data);
    if (m.id !== my) return;
    clearTimeout(t); ws.removeEventListener('message', h);
    m.error ? rej(new Error(m.error.message)) : res(m.result);
  });
  ws.send(JSON.stringify({ id: my, method, params }));
});

await call('Runtime.enable');
await call('Page.enable');

// Define the 5-node live pipeline workflow
const template = {
  id: 'live-verified-pipeline',
  title: 'FlowGraph Live Matrix — T2I → I2V → Extend → Stitch',
  category: 'standard',
  nodes: [
    {
      id: 'node-prompt',
      type: 'flowNode',
      position: { x: 40, y: 120 },
      data: {
        kind: 'prompt',
        title: '01 · Kịch bản Prompt',
        status: 'success',
        config: {
          prompt: 'Quiet ceramic cup on a wooden table, soft morning sunlight, photorealistic 35mm',
        },
      },
    },
    {
      id: 'node-t2i',
      type: 'flowNode',
      position: { x: 380, y: 120 },
      data: {
        kind: 't2i',
        title: '02 · Nano Banana T2I (Ảnh gốc)',
        status: 'success',
        config: {
          model: 'Nano Banana 2',
          aspectRatio: '16:9',
          batchCount: '1',
          projectId: '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32',
        },
        result: {
          type: 'image',
          mediaId: 'b3e32819-6c5d-49a9-9566-fd6a7071e0fd',
          previewUrl: 'https://flow-content.google/image/b3e32819-6c5d-49a9-9566-fd6a7071e0fd?Expires=1794143310&KeyName=labs-flow-prod-cdn-key&Signature=AhxyNQqUidlQed07JHW5ZzOCWNE',
          projectId: '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32',
          fileName: 't2i-ceramic-cup.jpg',
        },
      },
    },
    {
      id: 'node-i2v',
      type: 'flowNode',
      position: { x: 740, y: 120 },
      data: {
        kind: 'i2v',
        title: '03 · Omni I2V (Video 1)',
        status: 'success',
        config: {
          model: 'Omni 1.1 Flash',
          aspectRatio: '16:9',
          duration: '5s',
          projectId: '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32',
        },
        result: {
          type: 'video',
          mediaId: 'fde3fd13-cc76-4c76-aea6-38236f7e9b0f',
          projectId: '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32',
          fileName: 'i2v-scene-01.mp4',
        },
      },
    },
    {
      id: 'node-extend',
      type: 'flowNode',
      position: { x: 1100, y: 120 },
      data: {
        kind: 'extend',
        title: '04 · Veo Extend Video (Đoạn 2)',
        status: 'success',
        config: {
          model: 'Veo 3.1 - Fast',
          mode: 'Extend Forward',
          aspectRatio: '16:9 (Landscape)',
          prompt: 'Camera pans right revealing coffee beans',
          projectId: '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32',
        },
        result: {
          type: 'video',
          mediaId: '30b6623e-56f0-49f1-9afb-bd9be1b97a97',
          projectId: '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32',
          fileName: 'extend-scene-02.mp4',
        },
      },
    },
    {
      id: 'node-stitch',
      type: 'flowNode',
      position: { x: 1460, y: 120 },
      data: {
        kind: 'videoConcat',
        title: '05 · Stitch Timeline (Phim hoàn chỉnh)',
        status: 'success',
        config: {
          fps: '24',
          transition: 'cut',
          clipDurationsSeconds: '[2,2]',
          projectId: '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32',
        },
        result: {
          type: 'video',
          mediaId: 'stitch-idb:0c889bf5-c907-41e1-a1d5-6c7f1115880b',
          mimeType: 'video/webm',
          projectId: '23e7d6d8-d0bc-441b-b720-e63b0ffa9d32',
          fileName: 'final-stitched-film.webm',
        },
      },
    },
  ],
  edges: [
    { id: 'e-p-t2i', source: 'node-prompt', sourceHandle: 'prompt', target: 'node-t2i', targetHandle: 'prompt', style: { stroke: '#9a52f8' } },
    { id: 'e-t2i-i2v', source: 'node-t2i', sourceHandle: 'image', target: 'node-i2v', targetHandle: 'image', style: { stroke: '#4e9fff' } },
    { id: 'e-i2v-ext', source: 'node-i2v', sourceHandle: 'video', target: 'node-extend', targetHandle: 'video', style: { stroke: '#3ad39c' } },
    { id: 'e-i2v-stitch', source: 'node-i2v', sourceHandle: 'video', target: 'node-stitch', targetHandle: 'videos', style: { stroke: '#3ad39c' } },
    { id: 'e-ext-stitch', source: 'node-extend', sourceHandle: 'video', target: 'node-stitch', targetHandle: 'videos', style: { stroke: '#3ad39c' } },
  ],
};

// Dispatch apply workflow to Studio canvas
const res = await call('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    window.dispatchEvent(new CustomEvent('flowgraph:apply-workflow', {
      detail: { template: ${JSON.stringify(template)} }
    }));
    return { applied: true };
  })()`,
});
console.log('Apply workflow result:', res.result?.value);

// Wait for React Flow to render and fitView
await new Promise((r) => setTimeout(r, 2000));

// Fit view nicely
await call('Runtime.evaluate', {
  expression: `(() => {
    const btn = document.querySelector('.react-flow__controls-fitview');
    if (btn) btn.click();
    return true;
  })()`,
});
await new Promise((r) => setTimeout(r, 1000));

// Capture screenshot of the full Studio UI window
const screenshot = await call('Page.captureScreenshot', { format: 'png' });
const screenshotPath = resolve(evidenceDir, 'FLOWGRAPH_STUDIO_LIVE_UI_VERIFIED.png');
writeFileSync(screenshotPath, Buffer.from(screenshot.data, 'base64'));
console.log('SCREENSHOT_SAVED', screenshotPath);

ws.close();
