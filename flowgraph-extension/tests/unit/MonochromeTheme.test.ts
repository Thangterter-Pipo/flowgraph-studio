import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse, type Root } from 'postcss';
import { describe, expect, it } from 'vitest';
import { THEME_DEFINITIONS } from '../../src/ui/themeSystem';

const themeText = readFileSync(resolve(__dirname, '../../src/ui/theme.css'), 'utf8');
const tokens = parse(readFileSync(resolve(__dirname, '../../src/ui/styles/01-tokens.css'), 'utf8'));
const sidepanel = parse(readFileSync(resolve(__dirname, '../../src/ui/sidepanel/sidepanel.css'), 'utf8'));
const workspace = parse(readFileSync(resolve(__dirname, '../../src/ui/studio/professional-workspace.css'), 'utf8'));

function declarations(root: Root, selector: string) {
  const values: Record<string, string> = {};
  root.walkRules(selector, (rule) => {
    rule.walkDecls((decl) => { values[decl.prop] = decl.value; });
  });
  return values;
}

describe('FlowGraph two-mode color contract', () => {
  it('keeps primary actions readable and consistent across Studio and Side Panel', () => {
    const panel = parse(readFileSync(resolve(__dirname, '../../src/ui/sidepanel/workspace-polish.css'), 'utf8'));
    const panelAction = declarations(panel, '.sp-app .sp-primary,.sp-app .sp-studio');
    const studioActionColors: string[] = [];
    workspace.walkRules(rule => {
      if (rule.selector.includes('body .studio-app .fg-btn-primary') && !rule.selector.includes(':hover')) {
        rule.walkDecls('background', decl => { studioActionColors.push(decl.value); });
      }
    });
    expect(panelAction.background).toBe('#315fc3');
    expect(studioActionColors).toContain('#315fc3');

    function luminance(hex: string) {
      const rgb = hex.slice(1).match(/../g)!.map(v => parseInt(v, 16) / 255)
        .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    }
    const whiteOnPrimary = (1.05) / (luminance(panelAction.background) + 0.05);
    expect(whiteOnPrimary).toBeGreaterThanOrEqual(4.5);
    const count = declarations(panel, 'html[data-theme="modern-minimal-dark"] .sp-count');
    expect((luminance(count.color) + 0.05) / (luminance('#293548') + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  it('offers only the Dark and Light workspace with chromatic accents', () => {
    expect(THEME_DEFINITIONS).toHaveLength(2);
    const darkTokens = declarations(tokens, ':root,\n  html[data-theme="modern-minimal-dark"]');
    const lightTokens = declarations(tokens, 'html[data-theme="modern-minimal-light"]');
    expect(darkTokens['--accent']).toBe('#598dff');
    expect(lightTokens['--accent']).toBe('#356be6');
    expect(lightTokens['--text-muted']).toBe('#52627A');
  });

  it('does not force the entire theme into monochrome or remove every shadow', () => {
    expect(themeText).not.toContain('html[data-theme^="modern-minimal-"] body * {');
    expect(themeText).not.toContain('html[data-theme^="modern-minimal-"] body .palette-icon');
    expect(themeText).not.toContain('--accent: #d4d4d4;');
  });

  it('preserves the Studio logo mark and semantic states in Side Panel', () => {
    const styles = readFileSync(resolve(__dirname, '../../src/ui/sidepanel/workspace-polish.css'), 'utf8');
    expect(sidepanel.toString()).not.toContain('.sp-app * { box-shadow: none !important');
    expect(styles).toContain('.sp-logo .fg-symbol');
    expect(styles).toContain('.sp-header .sp-logo .fg-symbol .point');
    expect(styles).toContain('.sp-project-card.is-selected');
    expect(declarations(sidepanel, '.sp-dot').background).toBe('#22c55e');
  });

  it('uses the Studio Dark/Light palette contract for the Side Panel', () => {
    const sideCss = parse(readFileSync(resolve(__dirname, '../../src/ui/sidepanel/workspace-polish.css'), 'utf8'));
    const dark = declarations(sideCss, 'html[data-theme="modern-minimal-dark"]');
    const lightSide = declarations(sideCss, ':root,\n  html[data-theme="modern-minimal-light"]');
    const darkStudio = declarations(tokens, ':root,\n  html[data-theme="modern-minimal-dark"]');
    const lightStudio = declarations(tokens, 'html[data-theme="modern-minimal-light"]');
    expect(dark['--sp-bg']).toBe(darkStudio['--bg']);
    // Light Studio uses a deeper Level-0 canvas (#e8edf4) so #ffffff node cards pop,
    // while Side Panel stays on the crisp bright companion surface (#f5f7fb).
    expect(lightStudio['--bg']).toBe('#e8edf4');
    expect(lightSide['--sp-bg']).toBe('#f5f7fb');
    for (const [side, studio] of [[dark, darkStudio], [lightSide, lightStudio]]) {
      expect(side['--sp-text']).toBe(studio['--text']);
      expect(side['--sp-primary']).toBe(studio['--accent']);
      expect(side['--sp-border']).toBe(studio['--line']);
    }
  });
});
