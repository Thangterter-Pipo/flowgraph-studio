import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteerPath = 'C:/Users/thang/AppData/Roaming/npm/node_modules/@mermaid-js/mermaid-cli/node_modules/puppeteer';
const puppeteer = require(puppeteerPath);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const filesToCheck = [
  'debug_context.html',
  'debug_bfd.html',
  'debug_usecase.html',
  'debug_process.html',
  'debug_devprocess.html',
  'debug_integ_arch.html',
  'debug_dataflow.html',
  'debug_architecture.html',
  'debug_api_context.html',
  'debug_df_request.html',
  'debug_df_result.html'
];

async function run() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 2400, height: 2000 });

  let totalCollisions = 0;

  for (const f of filesToCheck) {
    const fullPath = path.join(__dirname, f);
    if (!fs.existsSync(fullPath)) continue;

    const fileUrl = 'file:///' + fullPath.replace(/\\/g, '/');
    await page.goto(fileUrl, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__DIAGRAM_READY__ !== undefined, { timeout: 10000 });

    const collisions = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('.node'));
      const labels = Array.from(document.querySelectorAll('.elabel'));

      const nodeRects = nodes.map(n => {
        const r = n.getBoundingClientRect();
        return {
          text: (n.querySelector('.ttl') || n.querySelector('.stt') || n).textContent.trim().slice(0, 30),
          x1: r.left, y1: r.top, x2: r.right, y2: r.bottom,
          w: r.width, h: r.height
        };
      });

      const labelRects = labels.map(l => {
        const r = l.getBoundingClientRect();
        return {
          text: l.textContent.trim().slice(0, 35),
          x1: r.left, y1: r.top, x2: r.right, y2: r.bottom,
          w: r.width, h: r.height
        };
      });

      const hits = [];
      for (const lbl of labelRects) {
        for (const nd of nodeRects) {
          const overlapX = Math.max(0, Math.min(lbl.x2, nd.x2) - Math.max(lbl.x1, nd.x1));
          const overlapY = Math.max(0, Math.min(lbl.y2, nd.y2) - Math.max(lbl.y1, nd.y1));
          if (overlapX > 6 && overlapY > 6) {
            hits.push({
              label: lbl.text,
              node: nd.text,
              overlapX: Math.round(overlapX),
              overlapY: Math.round(overlapY)
            });
          }
        }
      }
      return hits;
    });

    if (collisions.length > 0) {
      console.log(`[COLLISION] ${f}: ${collisions.length} overlaps found!`);
      collisions.forEach(c => {
        console.log(`   Label "${c.label}" overlaps Node "${c.node}" by (${c.overlapX}px, ${c.overlapY}px)`);
      });
      totalCollisions += collisions.length;
    } else {
      console.log(`[OK - 0 COLLISION] ${f}`);
    }
  }

  await browser.close();
  console.log(`\n========================================`);
  console.log(`Total Collisions across structural diagrams: ${totalCollisions}`);
  console.log(`========================================`);
}

run().catch(console.error);
