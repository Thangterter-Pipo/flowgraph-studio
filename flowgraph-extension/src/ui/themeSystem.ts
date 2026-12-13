import { t, type AppLanguage } from './i18n/i18n';

export type ThemeMode = 'light' | 'dark';
/* The two stable internal IDs preserve the existing CSS selectors.
   Legacy family choices are migrated by mode and no longer offered to users. */
export type ThemeFamilyId = 'modern-minimal';
export type FlowGraphTheme = 'modern-minimal-light' | 'modern-minimal-dark';

export interface ThemeDefinition {
  id: FlowGraphTheme;
  family: ThemeFamilyId;
  familyLabel: string;
  label: string;
  mode: ThemeMode;
  description: string;
  swatch: string;
}

export const THEME_SETTINGS_STORAGE_KEY = 'flowgraph.settings.v1';
export const DEFAULT_THEME: FlowGraphTheme = 'modern-minimal-dark';

export const THEME_DEFINITIONS: readonly ThemeDefinition[] = [
  {
    id: 'modern-minimal-dark',
    family: 'modern-minimal',
    familyLabel: 'FlowGraph',
    label: 'FlowGraph Dark',
    mode: 'dark',
    description: 'Không gian làm việc chuyên nghiệp, tương phản dịu mắt',
    swatch: '#222b38',
  },
  {
    id: 'modern-minimal-light',
    family: 'modern-minimal',
    familyLabel: 'FlowGraph',
    label: 'FlowGraph Light',
    mode: 'light',
    description: 'Giao diện sáng rõ ràng, đồng bộ với Dark',
    swatch: '#f5f7fb',
  },
] as const;

export function normalizeTheme(value: unknown): FlowGraphTheme {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'modern-minimal-light' || normalized === 'modern-minimal-dark') return normalized;
    // Migrate every former family without surprising changes in brightness.
    if (normalized.endsWith('-light') || normalized === 'studio-light' || normalized === 'standard-light' || normalized === 'light') {
      return 'modern-minimal-light';
    }
    if (normalized.endsWith('-dark') || ['cyber-dark', 'midnight-blue', 'oled-black', 'titanium-gray', 'dark'].includes(normalized)) {
      return 'modern-minimal-dark';
    }
  }
  return DEFAULT_THEME;
}

export function isLightTheme(theme: unknown): boolean {
  return normalizeTheme(theme) === 'modern-minimal-light';
}

export function getThemeMode(theme: unknown): ThemeMode {
  return isLightTheme(theme) ? 'light' : 'dark';
}

export function getThemeDefinition(theme: unknown): ThemeDefinition {
  return THEME_DEFINITIONS.find((entry) => entry.id === normalizeTheme(theme)) ?? THEME_DEFINITIONS[0];
}

export function getLocalizedThemeDescription(theme: FlowGraphTheme | ThemeDefinition, lang?: AppLanguage): string {
  const id = typeof theme === 'string' ? normalizeTheme(theme) : theme.id;
  if (id === 'modern-minimal-light') {
    return t(
      'Giao diện sáng rõ ràng, đồng bộ với Dark',
      'Clean light workspace, visually matched with Dark',
      undefined,
      lang,
    );
  }
  return t(
    'Không gian làm việc chuyên nghiệp, tương phản dịu mắt',
    'Professional workspace with balanced, comfortable contrast',
    undefined,
    lang,
  );
}

export function getLocalizedThemeDefinitions(lang?: AppLanguage): ThemeDefinition[] {
  return THEME_DEFINITIONS.map((entry) => ({
    ...entry,
    description: getLocalizedThemeDescription(entry, lang),
  }));
}

export function getPairedTheme(theme: unknown): FlowGraphTheme {
  return isLightTheme(theme) ? 'modern-minimal-dark' : 'modern-minimal-light';
}

let themeApplyEpoch = 0;

export function applyTheme(theme: unknown): FlowGraphTheme {
  const normalized = normalizeTheme(theme);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    const epoch = ++themeApplyEpoch;

    // Theme changes must be atomic. Chrome can pause CSS transitions on extension
    // pages while they are backgrounded (especially the Side Panel), otherwise a
    // surface may keep the previous family's color until the page is foregrounded.
    root.classList.add('flowgraph-theme-switching');
    root.setAttribute('data-theme', normalized);
    const colorScheme = isLightTheme(normalized) ? 'light' : 'dark';
    root.style.colorScheme = colorScheme;
    const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (colorSchemeMeta) {
      colorSchemeMeta.setAttribute('content', colorScheme);
    }

    const finishThemeSwitch = () => {
      if (epoch === themeApplyEpoch) root.classList.remove('flowgraph-theme-switching');
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(finishThemeSwitch));
    } else {
      setTimeout(finishThemeSwitch, 0);
    }
  }
  return normalized;
}

export function readStoredTheme(): FlowGraphTheme {
  if (typeof localStorage === 'undefined') return DEFAULT_THEME;
  try {
    const raw = localStorage.getItem(THEME_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_THEME;
    return normalizeTheme(JSON.parse(raw)?.theme);
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyStoredTheme(): FlowGraphTheme {
  return applyTheme(readStoredTheme());
}
