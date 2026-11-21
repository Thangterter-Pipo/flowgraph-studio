import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readThemeCss } from '../helpers/readThemeCss';

const css = readThemeCss(resolve(__dirname, '../../src/ui/theme.css'));

describe('collapsed Copilot responsive sizing contract', () => {
  it('keeps the Studio surface within smaller or zoomed viewports', () => {
    const body = css.match(/\.studio-body\s*\{([^}]+)\}/)?.[1] ?? '';
    expect(body).toMatch(/min-width:\s*0\s*;/);
    expect(body).toMatch(/min-height:\s*0\s*;/);
  });
  it.each(['max-width: 1180px', 'max-height: 720px'])('does not apply expanded dimensions at %s to the collapsed launcher', (query) => {
    const start = css.indexOf(`@media (${query})`);
    expect(start).toBeGreaterThanOrEqual(0);
    const end = css.indexOf('\n@media', start + 1);
    const block = css.slice(start, end < 0 ? undefined : end);
    const selectors = [...block.matchAll(/([^{}]+)\{([^{}]*\b(?:width|height):[^{}]*)\}/g)]
      .flatMap((match) => match[1].split(','))
      .map((selector) => selector.trim())
      .filter((selector) => selector.includes('.copilot-dock-panel'));
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      expect(selector).toContain(':not(.copilot-dock-collapsed)');
    }
  });
});
