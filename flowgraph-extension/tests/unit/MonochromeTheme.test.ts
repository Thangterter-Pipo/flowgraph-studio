import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse, type Root } from 'postcss';
import { describe, expect, it } from 'vitest';

const theme = parse(readFileSync(resolve(__dirname, '../../src/ui/theme.css'), 'utf8'));
const sidepanel = parse(readFileSync(resolve(__dirname, '../../src/ui/sidepanel/sidepanel.css'), 'utf8'));
const scope = 'html[data-theme^="modern-minimal-"]';
function declarations(root: Root, selector: string) {
  const values: Record<string, string> = {};
  root.walkRules(selector, (rule) => {
    rule.walkDecls((decl) => { values[decl.prop] = decl.value; });
  });
  return values;
}
function neutral(value: string) {
  expect(value).toMatch(/^#[\da-f]{6}$/i);
  expect(value.slice(1, 3)).toBe(value.slice(3, 5));
  expect(value.slice(3, 5)).toBe(value.slice(5, 7));
}

describe('Modern Minimal monochrome CSS contract', () => {
  it.each(['light', 'dark'])('uses neutral chrome tokens in %s', (mode) => {
    const tokens = declarations(theme, `html[data-theme="modern-minimal-${mode}"]`);
    for (const key of ['bg', 'panel', 'panel-2', 'panel-3', 'line', 'muted', 'text', 'accent', 'accent-strong', 'accent-soft', 'accent-soft-strong', 'canvas-dot', 'surface-raised', 'surface-hover', 'surface-input']) {
      neutral(tokens[`--${key}`]);
    }
    expect(new Set(tokens['--accent-rgb'].split(',').map((part) => part.trim())).size).toBe(1);
    expect(tokens['--shadow']).toBe('none');
  });
  it('removes decorative glow without a grayscale media filter', () => {
    expect(declarations(theme, `${scope} body *`)['box-shadow']).toBe('none');
    expect(declarations(theme, `${scope} body *`)['text-shadow']).toBe('none');
    for (const root of [theme, sidepanel]) {
      root.walkDecls('filter', (decl) => { expect(decl.value).not.toContain('grayscale'); });
    }
  });
  it('neutralizes palette icons, card headers, edges and active navigation', () => {
    for (const selector of ['.palette-icon', '.card-icon-wrap', '.flow-card-header', '.dock-tab-btn.active']) {
      expect(declarations(theme, `${scope} body ${selector}`).color).toBe('var(--text)');
    }
    expect(declarations(theme, `${scope} body .react-flow__edge-path`).stroke).toBe('var(--accent-strong)');
    expect(declarations(theme, `${scope} body :focus-visible`).outline).toBe('2px solid var(--accent-strong)');
  });
  it('keeps sidepanel chrome neutral and flat while retaining status colors', () => {
    const tokens = declarations(sidepanel, ':root');
    for (const value of Object.values(tokens)) neutral(value);
    expect(declarations(sidepanel, '.sp-app *')['box-shadow']).toBe('none');
    expect(declarations(sidepanel, '.sp-thumbnail:not(.has-image)').background).toBe('var(--sp-border)');
    expect(declarations(sidepanel, '.sp-logo').background).toBe('var(--sp-primary)');
    expect(declarations(sidepanel, '.sp-dot').background).toBe('#22c55e');
    expect(declarations(sidepanel, '.sp-app :is(button, input, summary, [tabindex]):focus-visible').outline).toBe('2px solid var(--sp-primary)');
  });
});
