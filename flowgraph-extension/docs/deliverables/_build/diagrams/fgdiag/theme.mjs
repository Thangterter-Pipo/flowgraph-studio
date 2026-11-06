/* Color palettes for diagram elements.
   All palettes have high-contrast text, 2.5px borders, pastel backgrounds
   and saturated accent colors that survive poor projectors. */

export const PALETTES = {
  purple: {
    fill: '#f3e8ff',
    fillSoft: 'rgba(243, 232, 255, 0.45)',
    bd: '#9333ea',
    bdSoft: '#d8b4fe',
    tile: '#7e22ce',
    ac: '#6b21a8'
  },
  blue: {
    fill: '#e0f2fe',
    fillSoft: 'rgba(224, 242, 254, 0.45)',
    bd: '#0284c7',
    bdSoft: '#bae6fd',
    tile: '#0369a1',
    ac: '#075985'
  },
  navy: {
    fill: '#e0e7ff',
    fillSoft: 'rgba(224, 231, 255, 0.45)',
    bd: '#4338ca',
    bdSoft: '#c7d2fe',
    tile: '#3730a3',
    ac: '#312e81'
  },
  emerald: {
    fill: '#dcfce7',
    fillSoft: 'rgba(220, 252, 231, 0.45)',
    bd: '#16a34a',
    bdSoft: '#bbf7d0',
    tile: '#15803d',
    ac: '#14532d'
  },
  teal: {
    fill: '#ccfbf1',
    fillSoft: 'rgba(204, 251, 241, 0.45)',
    bd: '#0d9488',
    bdSoft: '#99f6e4',
    tile: '#0f766e',
    ac: '#115e59'
  },
  amber: {
    fill: '#fef3c7',
    fillSoft: 'rgba(254, 243, 199, 0.50)',
    bd: '#d97706',
    bdSoft: '#fde68a',
    tile: '#b45309',
    ac: '#92400e'
  },
  rose: {
    fill: '#ffe4e6',
    fillSoft: 'rgba(255, 228, 230, 0.50)',
    bd: '#e11d48',
    bdSoft: '#fecdd3',
    tile: '#be123c',
    ac: '#9f1239'
  },
  slate: {
    fill: '#f1f5f9',
    fillSoft: 'rgba(241, 245, 249, 0.55)',
    bd: '#475569',
    bdSoft: '#cbd5e1',
    tile: '#334155',
    ac: '#1e293b'
  }
};

/* Edge color by functional relationship:
   - trigger / call / command: strong navy
   - session / auth / security: amber / gold
   - provider / media / stream: purple / violet
   - return / success: emerald
   - failure / error: rose
   - info / data: slate / blue */
export const EDGE_COLORS = {
  call: '#1e3a8a',       // dark blue
  data: '#0369a1',       // sky / blue
  auth: '#b45309',       // amber
  media: '#7e22ce',      // purple
  return: '#15803d',     // emerald
  error: '#b91c1c',      // red
  neutral: '#334155'     // slate
};

export function getPalette(name) {
  return PALETTES[name] || PALETTES.slate;
}

export function cssVarsForPalette(p) {
  return [
    `--fill: ${p.fill}`,
    `--fill-soft: ${p.fillSoft}`,
    `--bd: ${p.bd}`,
    `--bd-soft: ${p.bdSoft}`,
    `--tile: ${p.tile}`,
    `--ac: ${p.ac}`
  ].join('; ');
}
