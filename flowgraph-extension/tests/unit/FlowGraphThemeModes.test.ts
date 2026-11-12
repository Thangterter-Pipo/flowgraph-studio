import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME,
  THEME_DEFINITIONS,
  getPairedTheme,
  getThemeDefinition,
  isLightTheme,
  normalizeTheme,
} from '../../src/ui/themeSystem';

describe('FlowGraph two-mode theme migration', () => {
  it('exposes exactly FlowGraph Dark and FlowGraph Light', () => {
    expect(THEME_DEFINITIONS.map((theme) => theme.label)).toEqual([
      'FlowGraph Dark',
      'FlowGraph Light',
    ]);
    expect(THEME_DEFINITIONS).toHaveLength(2);
    expect(DEFAULT_THEME).toBe('modern-minimal-dark');
  });

  it.each(['modern-minimal', 'futuristic-ai', 'developer-pro', 'premium-warm'])(
    'migrates both legacy modes for %s', (family) => {
      expect(normalizeTheme(`${family}-light`)).toBe('modern-minimal-light');
      expect(normalizeTheme(`${family}-dark`)).toBe('modern-minimal-dark');
    },
  );

  it('migrates previous standalone theme names', () => {
    expect(normalizeTheme('studio-light')).toBe('modern-minimal-light');
    expect(normalizeTheme('standard-light')).toBe('modern-minimal-light');
    expect(normalizeTheme('midnight-blue')).toBe('modern-minimal-dark');
    expect(normalizeTheme('oled-black')).toBe('modern-minimal-dark');
    expect(normalizeTheme('titanium-gray')).toBe('modern-minimal-dark');
  });

  it('switches both directions and reports a single family name', () => {
    expect(getPairedTheme('modern-minimal-dark')).toBe('modern-minimal-light');
    expect(getPairedTheme('modern-minimal-light')).toBe('modern-minimal-dark');
    expect(isLightTheme('futuristic-ai-light')).toBe(true);
    expect(getThemeDefinition('developer-pro-dark').familyLabel).toBe('FlowGraph');
  });
});
