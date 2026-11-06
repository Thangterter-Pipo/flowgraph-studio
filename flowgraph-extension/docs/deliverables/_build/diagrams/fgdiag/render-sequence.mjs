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

export async function renderSequenceDiagram(spec, opts = {}) {
  const cssText = fs.readFileSync(CSS_PATH, 'utf8');

  const html = buildSequenceHtml(spec, cssText);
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
    console.log(`Rendered sequence ${spec.name} -> ${outPng} (${dims.width}x${dims.height} @ ${scale}x)`);
    return { width: dims.width, height: dims.height, path: outPng };
  } finally {
    await browser.close();
  }
}

function escapeHtml(s) {
  if (!s) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildSequenceHtml(spec, cssText) {
  const payload = JSON.stringify(spec);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
${cssText}
.lane-head .card { padding: 12px 14px; text-align: center; border-radius: 14px; }
.lane-head .ttl { font-size: 21px; font-weight: 800; line-height: 1.25; }
.lane-head .sub { font-size: 17.5px; font-weight: 600; margin-top: 3px; line-height: 1.25; }
.seq-note { position: absolute; background: #fffbeb; border: 2.2px solid #d97706; border-radius: 11px;
  padding: 8px 16px; font-size: 18px; font-weight: 700; color: #78350f; text-align: center; z-index: 4; }
.seq-label { position: absolute; background: #ffffff; border: 2.2px solid var(--ec); border-radius: 14px;
  padding: 4px 13px 5px; font-size: 18px; font-weight: 700; color: #0b1220; line-height: 1.25;
  white-space: nowrap; transform: translate(-50%, -100%); margin-top: -7px; z-index: 4;
  box-shadow: 0 2px 4px rgba(15, 23, 42, .08); }
.seq-num { display: inline-flex; align-items: center; justify-content: center; min-width: 26px; height: 26px;
  border-radius: 13px; background: var(--ec); color: #fff; font-size: 16.5px; font-weight: 850; margin-right: 7px;
  padding: 0 6px; vertical-align: 1px; }
.seq-frame { position: absolute; border: 2.8px solid #475569; border-radius: 12px; background: rgba(241, 245, 249, .24); z-index: 1; }
.seq-tab { position: absolute; left: -2.8px; top: -2.8px; background: #334155; color: #fff; font-size: 17.5px;
  font-weight: 850; padding: 4px 14px 5px; border-radius: 10px 0 10px 0; }
.seq-cond { position: absolute; left: 96px; top: 4px; font-size: 17px; font-weight: 800; color: #0f172a; background: #ffffff;
  padding: 2px 10px; border-radius: 6px; border: 1.6px solid #64748b; }
.seq-split { position: absolute; left: 0; right: 0; border-top: 2.8px dashed #64748b; }
.seq-split-cond { position: absolute; left: 16px; top: 8px; font-size: 17px; font-weight: 800; color: #0f172a;
  background: #ffffff; padding: 2px 10px; border-radius: 6px; border: 1.6px solid #64748b; }
</style>
</head>
<body>
<div id="stage">
  <svg id="svg-layer" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2;">
    <defs></defs>
    <g id="lifelines"></g>
    <g id="messages"></g>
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

function layoutSequence() {
  const parts = DATA.participants;
  const numP = parts.length;
  const colW = DATA.colWidth || 270;
  const padX = 40;
  const headTop = 24;
  const headH = 88; // taller header to prevent overflow
  const bodyTop = headTop + headH + 28;

  const totalW = padX * 2 + numP * colW;

  const centers = {};
  parts.forEach((p, idx) => {
    centers[p.id] = padX + idx * colW + colW / 2;
  });

  const dom = document.getElementById('dom-layer');
  const svg = document.getElementById('svg-layer');
  const defs = svg.querySelector('defs');
  const lifelinesG = document.getElementById('lifelines');
  const messagesG = document.getElementById('messages');

  const createdMarkers = new Set();
  function getMarker(color) {
    const id = 'arr-' + color.replace('#', '');
    if (!createdMarkers.has(id)) {
      createdMarkers.add(id);
      const m = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
      m.setAttribute('id', id);
      m.setAttribute('viewBox', '0 0 10 10');
      m.setAttribute('refX', '8');
      m.setAttribute('refY', '5');
      m.setAttribute('markerWidth', '6.5');
      m.setAttribute('markerHeight', '6.5');
      m.setAttribute('orient', 'auto-start-reverse');
      m.innerHTML = '<path d=\"M 0 1.5 L 8 5 L 0 8.5 z\" fill=\"' + color + '\"/>';
      defs.appendChild(m);
    }
    return id;
  }

  // Draw participant top cards
  parts.forEach(p => {
    const cx = centers[p.id];
    const w = colW - 24;
    const palAttr = 'style=\"' + styleVars(p.color || 'blue') + '\"';
    const div = document.createElement('div');
    div.className = 'lane-head';
    div.style.left = (cx - w / 2) + 'px';
    div.style.top = headTop + 'px';
    div.style.width = w + 'px';
    div.innerHTML = '<div class=\"card\" ' + palAttr + '>' +
      '<div class=\"ttl\">' + p.name + '</div>' +
      (p.sub ? '<div class=\"sub\">' + p.sub + '</div>' : '') +
    '</div>';
    dom.appendChild(div);
  });

  const rowH = DATA.rowHeight || 64;
  let curY = bodyTop + 14;

  const items = DATA.items || [];
  const activeFrames = [];

  items.forEach((it) => {
    if (it.kind === 'frame_start') {
      it.startY = curY - 14;
      activeFrames.push(it);
      curY += 34; // more breathing room for the tab + condition tag
      return;
    }
    if (it.kind === 'frame_split') {
      const fr = activeFrames[activeFrames.length - 1];
      if (fr) {
        if (!fr.splits) fr.splits = [];
        fr.splits.push({ y: curY, cond: it.cond });
      }
      curY += 40; // breathing room around the dashed split line and condition tag
      return;
    }
    if (it.kind === 'frame_end') {
      const fr = activeFrames.pop();
      if (fr) {
        fr.endY = curY + 10;
        const fromX = centers[fr.from || parts[0].id] - colW / 2 + 10;
        const toX = centers[fr.to || parts[parts.length - 1].id] + colW / 2 - 10;
        const fDiv = document.createElement('div');
        fDiv.className = 'seq-frame';
        fDiv.style.left = fromX + 'px';
        fDiv.style.top = fr.startY + 'px';
        fDiv.style.width = (toX - fromX) + 'px';
        fDiv.style.height = (fr.endY - fr.startY) + 'px';
        fDiv.innerHTML = '<div class=\"seq-tab\">' + (fr.type || 'alt') + '</div>' +
          (fr.cond ? '<div class=\"seq-cond\">[' + fr.cond + ']</div>' : '');

        (fr.splits || []).forEach(sp => {
          const sDiv = document.createElement('div');
          sDiv.className = 'seq-split';
          sDiv.style.top = (sp.y - fr.startY) + 'px';
          if (sp.cond) {
            sDiv.innerHTML = '<div class=\"seq-split-cond\">[' + sp.cond + ']</div>';
          }
          fDiv.appendChild(sDiv);
        });
        dom.appendChild(fDiv);
      }
      curY += 16;
      return;
    }
    if (it.kind === 'note') {
      const fromX = centers[it.from || it.over[0]];
      const toX = centers[it.to || it.over[it.over.length - 1]];
      const minX = Math.min(fromX, toX) - 40;
      const maxX = Math.max(fromX, toX) + 40;
      const nDiv = document.createElement('div');
      nDiv.className = 'seq-note';
      nDiv.style.left = minX + 'px';
      nDiv.style.top = curY + 'px';
      nDiv.style.width = (maxX - minX) + 'px';
      nDiv.textContent = it.text;
      dom.appendChild(nDiv);
      curY += 46;
      return;
    }

    const isSelf = it.from === it.to;
    const x1 = centers[it.from];
    const x2 = centers[it.to];
    const isReturn = it.type === 'return' || it.dashed;
    const color = it.color || (isReturn ? '#15803d' : '#1e3a8a');
    const markerId = getMarker(color);

    if (isSelf) {
      const loopW = 44;
      const loopH = 26;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M ' + x1 + ' ' + curY + ' L ' + (x1 + loopW) + ' ' + curY +
                            ' L ' + (x1 + loopW) + ' ' + (curY + loopH) + ' L ' + x1 + ' ' + (curY + loopH));
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', '2.5');
      path.setAttribute('marker-end', 'url(#' + markerId + ')');
      messagesG.appendChild(path);

      const lbl = document.createElement('div');
      lbl.className = 'seq-label';
      lbl.style.setProperty('--ec', color);
      lbl.style.left = (x1 + loopW + 12) + 'px';
      lbl.style.top = (curY + loopH / 2 + 10) + 'px';
      lbl.style.transform = 'translate(0, -50%)';
      lbl.innerHTML = (it.num ? '<span class=\"seq-num\">' + it.num + '</span>' : '') +
                      '<span>' + it.text + '</span>';
      dom.appendChild(lbl);

      curY += rowH + 12;
    } else {
      const lineY = curY;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      path.setAttribute('x1', x1);
      path.setAttribute('y1', lineY);
      path.setAttribute('x2', x2);
      path.setAttribute('y2', lineY);
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', '2.5');
      if (isReturn) path.setAttribute('stroke-dasharray', '6,4');
      path.setAttribute('marker-end', 'url(#' + markerId + ')');
      messagesG.appendChild(path);

      const lbl = document.createElement('div');
      lbl.className = 'seq-label';
      lbl.style.setProperty('--ec', color);
      lbl.style.left = ((x1 + x2) / 2) + 'px';
      lbl.style.top = lineY + 'px';
      lbl.innerHTML = (it.num ? '<span class=\"seq-num\">' + it.num + '</span>' : '') +
                      '<span>' + it.text + '</span>';
      dom.appendChild(lbl);

      curY += rowH;
    }
  });

  const totalH = curY + 40;

  // Lifelines
  parts.forEach(p => {
    const cx = centers[p.id];
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', cx);
    line.setAttribute('y1', headTop + headH);
    line.setAttribute('x2', cx);
    line.setAttribute('y2', totalH - 24);
    line.setAttribute('stroke', '#94a3b8');
    line.setAttribute('stroke-width', '2');
    line.setAttribute('stroke-dasharray', '6,5');
    lifelinesG.appendChild(line);

    const palAttr = 'style=\"' + styleVars(p.color || 'blue') + '\"';
    const div = document.createElement('div');
    div.className = 'lane-head';
    div.style.left = (cx - (colW - 20) / 2) + 'px';
    div.style.top = (totalH - 36) + 'px';
    div.style.width = (colW - 20) + 'px';
    div.innerHTML = '<div class=\"card\" ' + palAttr + ' style=\"padding:4px 8px;\"><div class=\"ttl\" style=\"font-size:16px;\">' + p.name + '</div></div>';
    dom.appendChild(div);
  });

  const stage = document.getElementById('stage');
  stage.style.width = totalW + 'px';
  stage.style.height = (totalH + 20) + 'px';

  const hdr = document.getElementById('header-box');
  if (hdr) {
    hdr.style.top = '14px';
    hdr.style.width = totalW + 'px';
  }

  window.__DIAGRAM_READY__ = { width: totalW, height: totalH + 20 };
}

window.addEventListener('DOMContentLoaded', layoutSequence);
</script>
</body>
</html>`;
}
