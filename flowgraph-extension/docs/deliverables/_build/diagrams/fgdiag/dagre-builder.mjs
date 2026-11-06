/**
 * Graph layout wrapper using the vendored dagre.iife.js bundle.
 * Designed to run in-page (via page.evaluate) or in Node with simulated document.
 */

export function buildDagreHtml({
  title,
  subtitle,
  nodes,
  edges,
  clusters = [],
  layoutOptions = {},
  icons = {},
  cssText = '',
  dagreScriptText = ''
}) {
  const payload = JSON.stringify({
    title,
    subtitle,
    nodes,
    edges,
    clusters,
    layoutOptions,
    icons
  });

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
${cssText}
</style>
<script>
${dagreScriptText}
</script>
</head>
<body>
<div id="measure"></div>
<div id="stage">
  <svg id="svg-layer" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2;">
    <defs>
      <!-- markers dynamically populated -->
    </defs>
    <g id="clusters-svg"></g>
    <g id="edges-svg"></g>
  </svg>
  <div id="clusters-dom" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 1;"></div>
  <div id="nodes-dom" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 3;"></div>
  <div id="labels-dom" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 4;"></div>
</div>

<script>
const DATA = ${payload};

function escapeHtml(s) {
  if (!s) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const PALETTES = {
  purple:  { fill: '#f3e8ff', fillSoft: 'rgba(243, 232, 255, 0.45)', bd: '#9333ea', bdSoft: '#d8b4fe', tile: '#7e22ce', ac: '#6b21a8' },
  blue:    { fill: '#e0f2fe', fillSoft: 'rgba(224, 242, 254, 0.45)', bd: '#0284c7', bdSoft: '#bae6fd', tile: '#0369a1', ac: '#075985' },
  navy:    { fill: '#e0e7ff', fillSoft: 'rgba(224, 231, 255, 0.45)', bd: '#4338ca', bdSoft: '#c7d2fe', tile: '#3730a3', ac: '#312e81' },
  emerald: { fill: '#dcfce7', fillSoft: 'rgba(220, 252, 231, 0.45)', bd: '#16a34a', bdSoft: '#bbf7d0', tile: '#15803d', ac: '#14532d' },
  teal:    { fill: '#ccfbf1', fillSoft: 'rgba(204, 251, 241, 0.45)', bd: '#0d9488', bdSoft: '#99f6e4', tile: '#0f766e', ac: '#115e59' },
  amber:   { fill: '#fef3c7', fillSoft: 'rgba(254, 243, 199, 0.50)', bd: '#d97706', bdSoft: '#fde68a', tile: '#b45309', ac: '#92400e' },
  rose:    { fill: '#ffe4e6', fillSoft: 'rgba(255, 228, 230, 0.50)', bd: '#e11d48', bdSoft: '#fecdd3', tile: '#be123c', ac: '#9f1239' },
  slate:   { fill: '#f1f5f9', fillSoft: 'rgba(241, 245, 249, 0.55)', bd: '#475569', bdSoft: '#cbd5e1', tile: '#334155', ac: '#1e293b' }
};

const EDGE_COLORS = {
  call: '#1e3a8a',
  data: '#0369a1',
  auth: '#b45309',
  media: '#7e22ce',
  return: '#15803d',
  error: '#b91c1c',
  neutral: '#334155'
};

function styleVars(p) {
  const pal = PALETTES[p] || PALETTES.slate;
  return '--fill:' + pal.fill + ';--fill-soft:' + pal.fillSoft + ';--bd:' + pal.bd +
         ';--bd-soft:' + pal.bdSoft + ';--tile:' + pal.tile + ';--ac:' + pal.ac;
}

function renderNodeContent(n) {
  const kind = n.kind || 'card';
  const iconSvg = n.icon && DATA.icons[n.icon] ? DATA.icons[n.icon] : '';
  const palAttr = 'style=\"' + styleVars(n.color || 'slate') + '\"';

  if (kind === 'card') {
    let bullets = '';
    if (n.items && n.items.length) {
      const isGrid = n.items.length >= 4 && (n.itemLayout === 'grid' || n.items.every(it => (typeof it === 'string' ? it.length < 28 : (it.text||'').length < 28)));
      bullets = '<ul class=\"items' + (isGrid ? ' grid' : '') + '\">' + n.items.map(it => {
        const text = typeof it === 'string' ? it : it.text;
        const biconName = typeof it === 'object' && it.icon ? it.icon : 'check';
        const bicon = DATA.icons[biconName] || DATA.icons['check'] || '';
        return '<li><span class=\"bi\">' + bicon + '</span><span>' + escapeHtml(text) + '</span></li>';
      }).join('') + '</ul>';
    }
    return '<div class=\"card\" ' + palAttr + '>' +
      '<div class=\"hd\">' +
        (iconSvg ? '<div class=\"tile\">' + iconSvg + '</div>' : '') +
        '<div style=\"flex:1;min-width:0;\">' +
          '<div class=\"ttl\">' + escapeHtml(n.title) + '</div>' +
          (n.subtitle ? '<div class=\"sub\">' + escapeHtml(n.subtitle) + '</div>' : '') +
        '</div>' +
      '</div>' +
      bullets +
    '</div>';
  }

  if (kind === 'step') {
    return '<div class=\"step\" ' + palAttr + '>' +
      (n.badge ? '<div class=\"badge\">' + escapeHtml(n.badge) + '</div>' : (iconSvg ? '<div class=\"tile\">' + iconSvg + '</div>' : '')) +
      '<div class=\"txt\">' + escapeHtml(n.title) +
        (n.subtitle ? '<small>' + escapeHtml(n.subtitle) + '</small>' : '') +
      '</div>' +
    '</div>';
  }

  if (kind === 'decision') {
    return '<div class=\"decision\" ' + palAttr + ' style=\"width:' + (n.w || 160) + 'px;height:' + (n.h || 100) + 'px;\">' +
      '<svg class=\"shape\" width=\"100%\" height=\"100%\">' +
        '<polygon points=\"' + ((n.w||160)/2) + ',2 ' + ((n.w||160)-2) + ',' + ((n.h||100)/2) + ' ' + ((n.w||160)/2) + ',' + ((n.h||100)-2) + ' 2,' + ((n.h||100)/2) + '\" ' +
          'fill=\"var(--fill)\" stroke=\"var(--bd)\" stroke-width=\"2.5\" stroke-linejoin=\"round\"/>' +
      '</svg>' +
      '<div class=\"txt\" style=\"max-width:' + ((n.w||160) - 24) + 'px;\">' + escapeHtml(n.title) + '</div>' +
    '</div>';
  }

  if (kind === 'start' || kind === 'end') {
    const isEnd = kind === 'end';
    const pal = PALETTES[n.color || (isEnd ? 'rose' : 'emerald')];
    return '<div class=\"term\" style=\"width:44px;height:44px;\">' +
      '<svg width=\"44\" height=\"44\" viewBox=\"0 0 44 44\">' +
        '<circle cx=\"22\" cy=\"22\" r=\"19\" fill=\"' + pal.fill + '\" stroke=\"' + pal.bd + '\" stroke-width=\"2.5\"/>' +
        (isEnd
          ? '<circle cx=\"22\" cy=\"22\" r=\"10\" fill=\"' + pal.tile + '\"/>'
          : '<circle cx=\"22\" cy=\"22\" r=\"11\" fill=\"' + pal.tile + '\"/>' +
            '<polygon points=\"18,15 29,22 18,29\" fill=\"#ffffff\"/>') +
      '</svg>' +
    '</div>';
  }

  return '<div class=\"card\" ' + palAttr + '><div class=\"ttl\">' + escapeHtml(n.title) + '</div></div>';
}

function layoutAndRender() {
  const g = new window.dagre.Graph({ compound: true, multigraph: true });
  const opt = DATA.layoutOptions || {};
  g.setGraph({
    rankdir: opt.rankdir || 'TB',
    nodesep: opt.nodesep || 36,
    ranksep: opt.ranksep || 46,
    marginx: 0,
    marginy: 0
  });
  g.setDefaultEdgeLabel(() => ({}));

  // add clusters (groups)
  (DATA.clusters || []).forEach(c => {
    g.setNode(c.id, { label: c.title, cluster: true });
  });

  // measure each node in DOM
  const measure = document.getElementById('measure');
  DATA.nodes.forEach(n => {
    const wrapper = document.createElement('div');
    wrapper.style.display = 'inline-block';
    if (n.width) wrapper.style.width = n.width + 'px';
    wrapper.innerHTML = renderNodeContent(n);
    measure.appendChild(wrapper);
    const rect = wrapper.getBoundingClientRect();
    n.measuredW = Math.ceil(rect.width) + 8;
    n.measuredH = Math.ceil(rect.height) + 6;
    measure.removeChild(wrapper);

    g.setNode(n.id, {
      width: n.measuredW,
      height: n.measuredH,
      data: n
    });
    if (n.cluster) {
      g.setParent(n.id, n.cluster);
    }
  });

  // measure edge labels
  const labelMaxWidth = opt.rankdir === 'LR' ? 220 : 250;
  DATA.edges.forEach((e, idx) => {
    let lw = 0, lh = 0;
    if (e.label) {
      const lbl = document.createElement('div');
      lbl.className = 'elabel' + (e.class ? ' ' + e.class : '');
      lbl.style.display = 'inline-block';
      lbl.style.maxWidth = (e.maxWidth || labelMaxWidth) + 'px';
      lbl.style.whiteSpace = 'normal';
      lbl.textContent = e.label;
      measure.appendChild(lbl);
      const r = lbl.getBoundingClientRect();
      lw = Math.ceil(r.width) + 16;
      lh = Math.ceil(r.height) + 10;
      measure.removeChild(lbl);
    }
    g.setEdge(e.from, e.to, {
      width: lw,
      height: lh,
      labelpos: 'c',
      data: e,
      name: 'e' + idx
    }, 'e' + idx);
  });

  window.dagre.layout(g);

  // Determine stage offset and dimensions
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  g.nodes().forEach(v => {
    const node = g.node(v);
    if (!node) return;
    const x1 = node.x - node.width / 2;
    const y1 = node.y - node.height / 2;
    const x2 = node.x + node.width / 2;
    const y2 = node.y + node.height / 2;
    if (x1 < minX) minX = x1;
    if (y1 < minY) minY = y1;
    if (x2 > maxX) maxX = x2;
    if (y2 > maxY) maxY = y2;
  });

  const padX = opt.padX || 36;
  const padTop = opt.padTop || 28;
  const padBottom = opt.padBottom || 28;

  const graphW = (maxX - minX);
  const graphH = (maxY - minY);
  const totalW = Math.max(graphW + padX * 2, opt.minWidth || 900);
  const totalH = graphH + padTop + padBottom;

  const offsetX = padX - minX + (totalW - (graphW + padX * 2)) / 2;
  const offsetY = padTop - minY;

  const stage = document.getElementById('stage');
  stage.style.width = totalW + 'px';
  stage.style.height = totalH + 'px';

  // Draw clusters
  const clustersDom = document.getElementById('clusters-dom');
  (DATA.clusters || []).forEach(c => {
    const node = g.node(c.id);
    if (!node) return;
    const pal = PALETTES[c.color || 'slate'];
    const div = document.createElement('div');
    div.className = 'cluster';
    div.style.left = (node.x - node.width / 2 + offsetX - 8) + 'px';
    div.style.top = (node.y - node.height / 2 + offsetY - 8) + 'px';
    div.style.width = (node.width + 16) + 'px';
    div.style.height = (node.height + 16) + 'px';
    div.style.setProperty('--bd', pal.bd);
    div.style.setProperty('--fill-soft', pal.fillSoft);
    div.style.setProperty('--ac', pal.ac);

    const iconSvg = c.icon && DATA.icons[c.icon] ? DATA.icons[c.icon] : '';
    div.innerHTML = '<div class=\"ct\">' + iconSvg + '<span>' + escapeHtml(c.title) + '</span></div>';
    clustersDom.appendChild(div);
  });

  // Position nodes
  const nodesDom = document.getElementById('nodes-dom');
  const placedNodes = [];
  DATA.nodes.forEach(n => {
    const node = g.node(n.id);
    if (!node) return;
    const nx = node.x - node.width / 2 + offsetX;
    const ny = node.y - node.height / 2 + offsetY;
    const div = document.createElement('div');
    div.className = 'node';
    div.style.left = nx + 'px';
    div.style.top = ny + 'px';
    div.style.width = node.width + 'px';
    div.innerHTML = renderNodeContent(n);
    nodesDom.appendChild(div);

    placedNodes.push({
      id: n.id,
      x1: nx,
      y1: ny,
      x2: nx + node.width,
      y2: ny + (node.height || 100)
    });
  });

  // Prepare marker defs in SVG
  const svg = document.getElementById('svg-layer');
  const defs = svg.querySelector('defs');
  const edgesSvg = document.getElementById('edges-svg');
  const labelsDom = document.getElementById('labels-dom');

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

  // Draw edges
  g.edges().forEach(eObj => {
    const edge = g.edge(eObj);
    if (!edge || !edge.points || edge.points.length < 2) return;
    const edgeData = edge.data || {};
    const color = edgeData.color || EDGE_COLORS[edgeData.kind || 'call'] || '#1e3a8a';
    const markerId = getMarker(color);

    // build smooth or polyline path
    const pts = edge.points.map(p => ({ x: p.x + offsetX, y: p.y + offsetY }));
    let d = '';
    if (pts.length === 2) {
      d = 'M ' + pts[0].x + ' ' + pts[0].y + ' L ' + pts[1].x + ' ' + pts[1].y;
    } else if (pts.length === 3) {
      d = 'M ' + pts[0].x + ' ' + pts[0].y + ' Q ' + pts[1].x + ' ' + pts[1].y + ' ' + pts[2].x + ' ' + pts[2].y;
    } else {
      // smooth cubic bezier through points
      d = 'M ' + pts[0].x + ' ' + pts[0].y;
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        d += ' Q ' + pts[i].x + ' ' + pts[i].y + ' ' + mx + ' ' + my;
      }
      d += ' L ' + pts[pts.length - 1].x + ' ' + pts[pts.length - 1].y;
    }

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', edgeData.width || '2.6');
    if (edgeData.dashed) path.setAttribute('stroke-dasharray', '6,4');
    if (!edgeData.noArrow) path.setAttribute('marker-end', 'url(#' + markerId + ')');
    edgesSvg.appendChild(path);

    // edge label
    if (edgeData.label && edge.x !== undefined && edge.y !== undefined) {
      const lbl = document.createElement('div');
      lbl.className = 'elabel' + (edgeData.class ? ' ' + edgeData.class : '');
      lbl.style.setProperty('--ec', color);
      if (edgeData.maxWidth) lbl.style.maxWidth = edgeData.maxWidth + 'px';
      lbl.textContent = edgeData.label;
      lbl.style.position = 'absolute';
      lbl.style.visibility = 'hidden';
      labelsDom.appendChild(lbl);
      const lr = lbl.getBoundingClientRect();
      const realW = Math.max(lr.width, edge.width || 120);
      const realH = Math.max(lr.height, edge.height || 36);

      // Test potential positions along edge points to avoid overlapping any placed node
      const candidates = [];
      // 1. Dagre default position
      candidates.push({ x: edge.x + offsetX, y: edge.y + offsetY });
      // 2. Midpoint of pts
      if (pts.length >= 2) {
        const midIdx = Math.floor(pts.length / 2);
        candidates.push({ x: pts[midIdx].x, y: pts[midIdx].y });
        // Segment midpoints and thirds
        for (let i = 0; i < pts.length - 1; i++) {
          candidates.push({ x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 });
          candidates.push({ x: pts[i].x * 0.75 + pts[i + 1].x * 0.25, y: pts[i].y * 0.75 + pts[i + 1].y * 0.25 });
          candidates.push({ x: pts[i].x * 0.25 + pts[i + 1].x * 0.75, y: pts[i].y * 0.25 + pts[i + 1].y * 0.75 });
          candidates.push({ x: pts[i].x * 0.60 + pts[i + 1].x * 0.40, y: pts[i].y * 0.60 + pts[i + 1].y * 0.40 });
          candidates.push({ x: pts[i].x * 0.40 + pts[i + 1].x * 0.60, y: pts[i].y * 0.40 + pts[i + 1].y * 0.60 });
        }
      }

      function testCollision(cx, cy) {
        const hw = realW / 2 + 10;
        const hh = realH / 2 + 10;
        for (const pn of placedNodes) {
          const overlapX = Math.max(0, Math.min(cx + hw, pn.x2) - Math.max(cx - hw, pn.x1));
          const overlapY = Math.max(0, Math.min(cy + hh, pn.y2) - Math.max(cy - hh, pn.y1));
          if (overlapX > 0 && overlapY > 0) return true;
        }
        return false;
      }

      let chosen = null;
      for (const cand of candidates) {
        if (!testCollision(cand.x, cand.y)) {
          chosen = cand;
          break;
        }
      }
      // If all candidates along path collide, try offsets
      if (!chosen) {
        for (const cand of candidates) {
          for (const off of [50, -50, 90, -90, 130, -130]) {
            if (!testCollision(cand.x + off, cand.y)) {
              chosen = { x: cand.x + off, y: cand.y };
              break;
            }
            if (!testCollision(cand.x, cand.y + off)) {
              chosen = { x: cand.x, y: cand.y + off };
              break;
            }
          }
          if (chosen) break;
        }
      }
      if (!chosen) chosen = candidates[0];

      lbl.style.left = chosen.x + 'px';
      lbl.style.top = chosen.y + 'px';
      lbl.style.transform = 'translate(-50%, -50%)';
      lbl.style.visibility = 'visible';
    }
  });

  window.__DIAGRAM_READY__ = { width: totalW, height: totalH };
}

window.addEventListener('DOMContentLoaded', layoutAndRender);
</script>
</body>
</html>`;
}

function escapeHtml(s) {
  if (!s) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
