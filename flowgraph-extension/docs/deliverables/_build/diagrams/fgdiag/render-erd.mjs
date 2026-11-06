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
const CSS_PATH = path.join(__dirname, 'engine.css');
const OUT_DIR = path.resolve(__dirname, '..');

export async function renderErdDiagram(spec, opts = {}) {
  const cssText = fs.readFileSync(CSS_PATH, 'utf8');

  const html = buildErdHtml(spec, cssText);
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
    await page.setViewport({ width: 1800, height: 1200, deviceScaleFactor: scale });
    await page.setContent(html, { waitUntil: 'load' });

    await page.waitForFunction(() => window.__DIAGRAM_READY__ !== undefined, { timeout: 10000 });
    const dims = await page.evaluate(() => window.__DIAGRAM_READY__);

    await page.setViewport({
      width: Math.ceil(dims.width) + 40,
      height: Math.ceil(dims.height) + 40,
      deviceScaleFactor: scale
    });

    const stageHandle = await page.$('#stage');
    const outPng = opts.outPath || path.join(OUT_DIR, `${spec.name}.png`);
    await stageHandle.screenshot({ path: outPng, type: 'png' });
    console.log(`Rendered ERD ${spec.name} -> ${outPng} (${dims.width}x${dims.height} @ ${scale}x)`);
    return { width: dims.width, height: dims.height, path: outPng };
  } finally {
    await browser.close();
  }
}

function escapeHtml(s) {
  if (!s) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildErdHtml(spec, cssText) {
  const payload = JSON.stringify(spec);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
${cssText}
.erd-card { position: absolute; background: #ffffff; border: 2.8px solid var(--bd); border-radius: 14px;
  overflow: hidden; box-shadow: 0 3px 6px rgba(15, 23, 42, .08); z-index: 3; }
.erd-head { background: var(--tile); color: #ffffff; padding: 10px 14px; display: flex; align-items: center;
  justify-content: space-between; }
.erd-head .ttl { font-size: 21px; font-weight: 850; letter-spacing: .2px; color: #ffffff; }
.erd-head .sub { font-size: 16px; font-weight: 650; opacity: .92; color: #ffffff; }
.erd-table { width: 100%; border-collapse: collapse; }
.erd-table td { padding: 6px 14px; font-size: 18px; line-height: 1.3; border-top: 1.6px solid var(--bd-soft);
  color: #0b1220; }
.erd-table tr:first-child td { border-top: none; }
.erd-table td.tag { width: 1%; white-space: nowrap; font-weight: 850; font-size: 15.5px; }
.erd-table td.tag .pk { background: #fef08a; color: #713f12; padding: 2px 7px; border-radius: 5px; border: 1.2px solid #eab308; }
.erd-table td.tag .fk { background: #dbeafe; color: #1e3a8a; padding: 2px 7px; border-radius: 5px; border: 1.2px solid #60a5fa; }
.erd-table td.name { font-weight: 700; }
.erd-table td.type { text-align: right; color: #1e293b; font-family: Consolas, "Cascadia Mono", monospace; font-size: 16px; font-weight: 650; }
.erd-rel { position: absolute; background: #ffffff; border: 2px solid var(--ec); border-radius: 12px;
  padding: 3px 10px; font-size: 16px; font-weight: 750; color: #0b1220; white-space: nowrap; z-index: 4;
  box-shadow: 0 2px 4px rgba(15, 23, 42, .1); transform: translate(-50%, -50%); }
</style>
</head>
<body>
<div id="stage">
  <svg id="svg-layer" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2;">
    <defs></defs>
    <g id="edges-g"></g>
  </svg>
  <div id="dom-layer" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%;"></div>
</div>

<script>
const DATA = ${payload};

const PALETTES = {
  purple:  { fill: '#f3e8ff', bd: '#9333ea', bdSoft: '#d8b4fe', tile: '#7e22ce', ac: '#6b21a8' },
  blue:    { fill: '#e0f2fe', bd: '#0284c7', bdSoft: '#bae6fd', tile: '#0369a1', ac: '#075985' },
  navy:    { fill: '#e0e7ff', bd: '#4338ca', bdSoft: '#c7d2fe', tile: '#3730a3', ac: '#312e81' },
  emerald: { fill: '#dcfce7', bd: '#16a34a', bdSoft: '#bbf7d0', tile: '#15803d', ac: '#14532d' },
  teal:    { fill: '#ccfbf1', bd: '#0d9488', bdSoft: '#99f6e4', tile: '#0f766e', ac: '#115e59' },
  amber:   { fill: '#fef3c7', bd: '#d97706', bdSoft: '#fde68a', tile: '#b45309', ac: '#92400e' },
  rose:    { fill: '#ffe4e6', bd: '#e11d48', bdSoft: '#fecdd3', tile: '#be123c', ac: '#9f1239' },
  slate:   { fill: '#f1f5f9', bd: '#475569', bdSoft: '#cbd5e1', tile: '#334155', ac: '#1e293b' }
};

function styleVars(p) {
  const pal = PALETTES[p] || PALETTES.slate;
  return '--fill:' + pal.fill + ';--bd:' + pal.bd + ';--bd-soft:' + pal.bdSoft + ';--tile:' + pal.tile + ';--ac:' + pal.ac;
}

function layoutErd() {
  const dom = document.getElementById('dom-layer');
  const svg = document.getElementById('svg-layer');
  const edgesG = document.getElementById('edges-g');
  const defs = svg.querySelector('defs');

  // Place entities
  const rects = {};
  DATA.entities.forEach(ent => {
    const palAttr = 'style=\"' + styleVars(ent.color || 'blue') + ';left:' + ent.x + 'px;top:' + ent.y + 'px;width:' + (ent.w || 260) + 'px;\"';
    const div = document.createElement('div');
    div.className = 'erd-card';
    div.setAttribute('style', styleVars(ent.color || 'blue') + ';left:' + ent.x + 'px;top:' + ent.y + 'px;width:' + (ent.w || 260) + 'px;');

    let rows = '';
    (ent.fields || []).forEach(f => {
      let tagHtml = '';
      if (f.pk) tagHtml = '<span class=\"pk\">PK</span>';
      else if (f.fk) tagHtml = '<span class=\"fk\">FK</span>';
      rows += '<tr><td class=\"tag\">' + tagHtml + '</td><td class=\"name\">' + f.name + '</td><td class=\"type\">' + f.type + '</td></tr>';
    });

    div.innerHTML = '<div class=\"erd-head\"><span class=\"ttl\">' + ent.name + '</span>' +
      (ent.sub ? '<span class=\"sub\">' + ent.sub + '</span>' : '') + '</div>' +
      '<table class=\"erd-table\">' + rows + '</table>';
    dom.appendChild(div);

    // measure height
    const rect = div.getBoundingClientRect();
    rects[ent.id] = {
      x: ent.x,
      y: ent.y,
      w: ent.w || 260,
      h: rect.height,
      cx: ent.x + (ent.w || 260) / 2,
      cy: ent.y + rect.height / 2
    };
  });

  // Calculate canvas bounds
  let maxX = 0, maxY = 0;
  Object.values(rects).forEach(r => {
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  });
  const totalW = Math.max(maxX + 40, DATA.width || 1200);
  const totalH = Math.max(maxY + 40, DATA.height || 800);

  const stage = document.getElementById('stage');
  stage.style.width = totalW + 'px';
  stage.style.height = totalH + 'px';

  const hdr = document.getElementById('header-box');
  if (hdr) {
    hdr.style.top = '14px';
    hdr.style.width = totalW + 'px';
  }

  // Draw relationship lines
  (DATA.relationships || []).forEach(rel => {
    const r1 = rects[rel.from];
    const r2 = rects[rel.to];
    if (!r1 || !r2) return;

    // determine best side connection: left-to-right, top-to-bottom, etc.
    let p1, p2;
    if (rel.fromSide && rel.toSide) {
      p1 = getSidePoint(r1, rel.fromSide);
      p2 = getSidePoint(r2, rel.toSide);
    } else {
      // auto pick sides
      const dx = r2.cx - r1.cx;
      const dy = r2.cy - r1.cy;
      if (Math.abs(dx) > Math.abs(dy)) {
        p1 = dx > 0 ? getSidePoint(r1, 'right') : getSidePoint(r1, 'left');
        p2 = dx > 0 ? getSidePoint(r2, 'left') : getSidePoint(r2, 'right');
      } else {
        p1 = dy > 0 ? getSidePoint(r1, 'bottom') : getSidePoint(r1, 'top');
        p2 = dy > 0 ? getSidePoint(r2, 'top') : getSidePoint(r2, 'bottom');
      }
    }

    const color = rel.color || '#1e3a8a';
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    // orthogonal routing through midpoint
    let d;
    if (rel.route === 'direct') {
      d = 'M ' + p1.x + ' ' + p1.y + ' L ' + p2.x + ' ' + p2.y;
    } else {
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      if (p1.side === 'right' && p2.side === 'left') {
        d = 'M ' + p1.x + ' ' + p1.y + ' C ' + (p1.x + 40) + ' ' + p1.y + ' ' + (p2.x - 40) + ' ' + p2.y + ' ' + p2.x + ' ' + p2.y;
      } else if (p1.side === 'bottom' && p2.side === 'top') {
        d = 'M ' + p1.x + ' ' + p1.y + ' C ' + p1.x + ' ' + (p1.y + 40) + ' ' + p2.x + ' ' + (p2.y - 40) + ' ' + p2.x + ' ' + p2.y;
      } else {
        d = 'M ' + p1.x + ' ' + p1.y + ' L ' + mx + ' ' + p1.y + ' L ' + mx + ' ' + p2.y + ' L ' + p2.x + ' ' + p2.y;
      }
    }

    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', '2.5');
    if (rel.dashed) path.setAttribute('stroke-dasharray', '5,4');
    edgesG.appendChild(path);

    // Label at midpoint
    if (rel.label) {
      const lbl = document.createElement('div');
      lbl.className = 'erd-rel';
      lbl.style.setProperty('--ec', color);
      lbl.style.left = ((p1.x + p2.x) / 2) + 'px';
      lbl.style.top = ((p1.y + p2.y) / 2) + 'px';
      lbl.textContent = rel.label;
      dom.appendChild(lbl);
    }
  });

  window.__DIAGRAM_READY__ = { width: totalW, height: totalH };
}

function getSidePoint(r, side) {
  if (side === 'left') return { x: r.x, y: r.cy, side };
  if (side === 'right') return { x: r.x + r.w, y: r.cy, side };
  if (side === 'top') return { x: r.cx, y: r.y, side };
  if (side === 'bottom') return { x: r.cx, y: r.y + r.h, side };
  return { x: r.cx, y: r.cy, side: 'center' };
}

window.addEventListener('DOMContentLoaded', layoutErd);
</script>
</body>
</html>`;
}

if (process.argv[1] && process.argv[1].endsWith('render-erd.mjs')) {
  import('./specs/erd.spec.mjs').then(async ({ erdSpec }) => {
    try {
      const res = await renderErdDiagram(erdSpec);
      console.log(`✓ ERD successfully rendered (${res.width}x${res.height})`);
    } catch (err) {
      console.error('✗ Failed to render ERD:', err);
      process.exitCode = 1;
    }
  });
}

