import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Reads src/ui/theme.css and expands local `@import './styles/...';` directives
 * so static CSS regression tests see the full concatenated stylesheet.
 */
export function readThemeCss(themeCssPath: string): string {
  const raw = readFileSync(themeCssPath, 'utf8');
  const baseDir = dirname(themeCssPath);
  return raw.replace(/@import\s+['"](.+?)['"];/g, (_match, relPath: string) => {
    const target = resolve(baseDir, relPath);
    return readFileSync(target, 'utf8');
  });
}
