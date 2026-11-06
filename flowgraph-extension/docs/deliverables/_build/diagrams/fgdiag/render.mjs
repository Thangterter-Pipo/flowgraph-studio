import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteerPath = 'C:/Users/thang/AppData/Roaming/npm/node_modules/@mermaid-js/mermaid-cli/node_modules/puppeteer';
const puppeteer = require(puppeteerPath);

import { buildDagreHtml } from './dagre-builder.mjs';
import { buildIconCatalog } from './icons.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const CSS_PATH = path.join(__dirname, 'engine.css');
const DAGRE_PATH = path.join(__dirname, 'vendor/dagre.iife.js');
const OUT_DIR = path.resolve(__dirname, '..'); // _build/diagrams/

export async function renderDagreDiagram(spec, opts = {}) {
  const cssText = fs.readFileSync(CSS_PATH, 'utf8');
  const dagreScriptText = fs.readFileSync(DAGRE_PATH, 'utf8');

  const iconNames = new Set();
  (spec.nodes || []).forEach(n => {
    if (n.icon) iconNames.add(n.icon);
    (n.items || []).forEach(it => {
      if (typeof it === 'object' && it.icon) iconNames.add(it.icon);
      else iconNames.add('check');
    });
  });
  (spec.clusters || []).forEach(c => { if (c.icon) iconNames.add(c.icon); });

  const icons = buildIconCatalog([...iconNames]);

  const html = buildDagreHtml({
    title: spec.title,
    subtitle: spec.subtitle,
    nodes: spec.nodes,
    edges: spec.edges,
    clusters: spec.clusters,
    layoutOptions: spec.layoutOptions,
    icons,
    cssText,
    dagreScriptText
  });

  const debugHtmlPath = path.join(__dirname, `debug_${spec.name}.html`);
  fs.writeFileSync(debugHtmlPath, html, 'utf8');

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--font-render-hinting=medium']
  });

  try {
    const page = await browser.newPage();
    const scale = opts.scale || 2.5;
    await page.setViewport({ width: 2000, height: 1400, deviceScaleFactor: scale });
    await page.setContent(html, { waitUntil: 'load' });

    await page.waitForFunction(() => window.__DIAGRAM_READY__ !== undefined, { timeout: 10000 });
    const dims = await page.evaluate(() => window.__DIAGRAM_READY__);

    // Resize viewport so entire stage fits screenshot
    await page.setViewport({
      width: Math.ceil(dims.width) + 40,
      height: Math.ceil(dims.height) + 40,
      deviceScaleFactor: scale
    });

    const stageHandle = await page.$('#stage');
    const outPng = opts.outPath || path.join(OUT_DIR, `${spec.name}.png`);
    await stageHandle.screenshot({ path: outPng, type: 'png' });
    console.log(`Rendered ${spec.name} -> ${outPng} (${dims.width}x${dims.height} @ ${scale}x)`);
    return { width: dims.width, height: dims.height, path: outPng };
  } finally {
    await browser.close();
  }
}

// CLI runner if invoked directly: node render.mjs [spec_name]
if (process.argv[1] === __filename) {
  const specName = process.argv[2] || 'context';
  const specModule = await import(`./specs/${specName}.spec.mjs`);
  const spec = specModule[`${specName}Spec`] || specModule.default || specModule.spec;
  await renderDagreDiagram(spec);
}
