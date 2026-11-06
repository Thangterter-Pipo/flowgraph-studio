import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// fgdiag -> diagrams (..) -> _build (..) -> deliverables (..) -> docs (..) -> flowgraph-extension (..)
const LUCIDE_DIR = path.resolve(__dirname, '../../../../../node_modules/lucide-react/dist/esm/icons');

const ALIASES = {
  'user': 'user-round',
  'user-check': 'user-round-check',
  'user-x': 'user-round-x',
  'wand-2': 'wand-sparkles',
  'key': 'key-round',
  'lock': 'lock-keyhole',
  'unlock': 'unlock-keyhole',
  'check-circle-2': 'circle-check-big',
  'check-circle': 'circle-check',
  'x-circle': 'circle-x',
  'alert-triangle': 'triangle-alert',
  'alert-circle': 'circle-alert',
  'help-circle': 'circle-help',
  'sliders': 'sliders-horizontal',
  'play-circle': 'circle-play',
  'stop-circle': 'circle-stop'
};

function parseIconFile(content) {
  const start = content.indexOf('createLucideIcon(');
  if (start < 0) return null;
  const arrStart = content.indexOf('[', start);
  if (arrStart < 0) return null;
  const arrEnd = content.lastIndexOf(']');
  if (arrEnd < arrStart) return null;
  const jsonish = content.slice(arrStart, arrEnd + 1);
  let arr;
  try {
    arr = (new Function(`return ${jsonish}`))();
  } catch (e) {
    return null;
  }
  return arr.map(([tag, attrs]) => {
    const { key, ...rest } = attrs || {};
    const a = Object.entries(rest).map(([k, v]) => `${k}="${v}"`).join(' ');
    return `<${tag} ${a}/>`;
  }).join('');
}

export function getIconSvg(name, extraAttrs = {}) {
  const target = ALIASES[name] || name;
  let file = path.join(LUCIDE_DIR, `${target}.js`);
  if (!fs.existsSync(file)) {
    const fallback = path.join(LUCIDE_DIR, `${name}.js`);
    if (fs.existsSync(fallback)) file = fallback;
    else return null;
  }
  let content = fs.readFileSync(file, 'utf8');
  const re = content.match(/from\s*['"]\.\/([^'"]+)['"]/);
  if (re) {
    file = path.join(LUCIDE_DIR, re[1]);
    if (fs.existsSync(file)) content = fs.readFileSync(file, 'utf8');
  }
  const inner = parseIconFile(content);
  if (!inner) return null;
  const a = Object.entries(extraAttrs).map(([k, v]) => `${k}="${v}"`).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"${a ? ' ' + a : ''}>${inner}</svg>`;
}

export function buildIconCatalog(names) {
  const out = {};
  for (const n of names) {
    const s = getIconSvg(n);
    if (s) out[n] = s;
  }
  return out;
}
