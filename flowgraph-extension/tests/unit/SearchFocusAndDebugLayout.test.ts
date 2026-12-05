import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { readThemeCss } from '../helpers/readThemeCss';

const read = (file: string) =>
  file === 'theme.css'
    ? readThemeCss(resolve(__dirname, '../../src/ui', file))
    : readFileSync(resolve(__dirname, '../../src/ui', file), 'utf8');
describe('Focus ring ownership and debug copy whitespace regressions', () => {
  it('keeps keyboard focus on the rounded node-search wrapper, not its sharp inner input', () => {
    const css = read('theme.css');
    expect(css).toMatch(/\.studio-app \.sidebar-modern-search:focus-within\s*\{[^}]*outline:\s*2px[^}]*\}/);
    expect(css).toMatch(/\.studio-app \.sidebar-modern-search input:focus-visible\s*\{[^}]*outline:\s*none\s*!important;[^}]*box-shadow:\s*none\s*!important;/);
  });
  it('keeps a single keyboard focus ring for sidepanel search', () => {
    const css = read('sidepanel/workspace-polish.css');
    expect(css).toMatch(/\.sp-app \.sp-search:focus-within\s*\{[^}]*outline:\s*2px[^}]*\}/);
    expect(css).toMatch(/\.sp-app \.sp-search input:focus-visible\s*\{[^}]*outline:\s*none\s*!important;[^}]*box-shadow:\s*none\s*!important;/);
  });
  it('keeps canvas icon controls large enough and labelled for keyboard and pointer users', () => {
    const css = read('theme.css');
    const section = css.match(/\.copilot-canvas-actions \.fg-btn\s*\{([^}]*)\}/)?.[1] ?? '';
    const summary = css.match(/\.copilot-canvas-actions summary\s*\{([^}]*)\}/)?.[1] ?? '';
    const menu = css.match(/\.copilot-canvas-actions details > button\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(section).toMatch(/height:\s*36px/);
    expect(section).toMatch(/width:\s*36px/);
    expect(summary).toMatch(/height:\s*36px/);
    expect(summary).toMatch(/width:\s*36px/);
    expect(menu).toMatch(/min-width:\s*160px/);
    const studio = read('studio/main.tsx');
    for (const label of ['Hoàn tác', 'Làm lại', 'Sắp xếp node', 'Vừa khung canvas']) {
      expect(studio).toContain(`aria-label="${label}"`);
    }
  });
  it('groups debug empty-state copy into one flex item so whitespace does not collapse', () => {
    const tsx = read('studio/DebugLogDrawer.tsx');
    expect(tsx).toContain('<div className="debug-empty-detail">');
    expect(tsx).toContain('<p className="debug-empty-desc">');
    expect(tsx).toContain('Bấm <strong>Chạy workflow</strong> để theo dõi log thời gian thực theo từng mili-giây');
  });
});
