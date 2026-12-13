export type AppLanguage = 'vi' | 'en';

export const LANGUAGE_STORAGE_KEY = 'flowgraph.language.v1';
export const DEFAULT_LANGUAGE: AppLanguage = 'vi';
export const LANGUAGE_UPDATED_EVENT = 'flowgraph:language-updated';

let memoryFallbackLanguage: AppLanguage = DEFAULT_LANGUAGE;
let suppressSelfWindowEvent = false;
const localListeners = new Set<() => void>();

export function normalizeLanguage(value: unknown): AppLanguage {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'en' || normalized.startsWith('en-') || normalized.startsWith('en_')) {
      return 'en';
    }
    if (normalized === 'vi' || normalized.startsWith('vi-') || normalized.startsWith('vi_')) {
      return 'vi';
    }
  }
  return DEFAULT_LANGUAGE;
}

export function readStoredLanguageRaw(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getLanguage(): AppLanguage {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (raw !== null) {
        return normalizeLanguage(raw);
      }
      return DEFAULT_LANGUAGE;
    } catch {
      return memoryFallbackLanguage;
    }
  }
  return memoryFallbackLanguage;
}

export function applyDocumentLanguage(lang?: AppLanguage): AppLanguage {
  const active = lang ? normalizeLanguage(lang) : getLanguage();
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = active;
  }
  return active;
}

function notifyLocalListeners(): void {
  for (const listener of [...localListeners]) {
    try {
      listener();
    } catch {
      // Isolate listener errors so other subscribers still update.
    }
  }
}

export function setLanguage(lang: AppLanguage): void {
  const normalized = normalizeLanguage(lang);
  memoryFallbackLanguage = normalized;

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota or restricted-mode errors.
    }
  }

  try {
    if (typeof chrome !== 'undefined' && chrome?.storage?.local?.set) {
      const result = chrome.storage.local.set({ [LANGUAGE_STORAGE_KEY]: normalized }) as unknown;
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        (result as Promise<unknown>).catch(() => {});
      }
    }
  } catch {
    // Best-effort extension storage sync only.
  }

  applyDocumentLanguage(normalized);
  notifyLocalListeners();

  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    suppressSelfWindowEvent = true;
    try {
      window.dispatchEvent(
        new CustomEvent<{ language: AppLanguage }>(LANGUAGE_UPDATED_EVENT, {
          detail: { language: normalized },
        }),
      );
    } finally {
      suppressSelfWindowEvent = false;
    }
  }
}

export function subscribeLanguage(listener: () => void): () => void {
  localListeners.add(listener);

  let cleanupWindow: (() => void) | undefined;
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== LANGUAGE_STORAGE_KEY) return;
      applyDocumentLanguage();
      listener();
    };
    const onLanguageUpdated = () => {
      if (suppressSelfWindowEvent) return;
      applyDocumentLanguage();
      listener();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(LANGUAGE_UPDATED_EVENT, onLanguageUpdated);
    cleanupWindow = () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(LANGUAGE_UPDATED_EVENT, onLanguageUpdated);
    };
  }

  let cleanupChromeStorage: (() => void) | undefined;
  try {
    if (typeof chrome !== 'undefined' && chrome?.storage?.onChanged?.addListener) {
      const onChromeStorageChanged = (
        changes: Record<string, { newValue?: unknown }>,
        areaName: string,
      ) => {
        if (areaName !== 'local' || !(LANGUAGE_STORAGE_KEY in changes)) return;
        const next = normalizeLanguage(changes[LANGUAGE_STORAGE_KEY]?.newValue);
        memoryFallbackLanguage = next;
        if (typeof localStorage !== 'undefined') {
          try {
            if (localStorage.getItem(LANGUAGE_STORAGE_KEY) !== next) {
              localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
            }
          } catch {
            // Ignore storage errors.
          }
        }
        applyDocumentLanguage(next);
        listener();
      };
      chrome.storage.onChanged.addListener(onChromeStorageChanged);
      cleanupChromeStorage = () => {
        try {
          chrome.storage.onChanged.removeListener(onChromeStorageChanged);
        } catch {
          // Ignore teardown errors.
        }
      };
    }
  } catch {
    // Ignore when chrome.storage.onChanged is unavailable.
  }

  return () => {
    localListeners.delete(listener);
    cleanupWindow?.();
    cleanupChromeStorage?.();
  };
}

export function getLocale(lang?: AppLanguage): 'vi-VN' | 'en-US' {
  const resolved = lang ? normalizeLanguage(lang) : getLanguage();
  return resolved === 'en' ? 'en-US' : 'vi-VN';
}

export function t(
  vi: string,
  en: string,
  params?: Record<string, string | number>,
  lang?: AppLanguage,
): string {
  const resolved = lang ? normalizeLanguage(lang) : getLanguage();
  const template = resolved === 'en' ? en : vi;
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match,
  );
}

export function formatNumber(value: number, lang?: AppLanguage): string {
  const locale = getLocale(lang);
  try {
    return new Intl.NumberFormat(locale).format(value);
  } catch {
    return String(value);
  }
}

export function formatTime(
  value: Date | number,
  options?: Intl.DateTimeFormatOptions,
  lang?: AppLanguage,
): string {
  const locale = getLocale(lang);
  const resolvedOptions = options ?? {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  };
  try {
    return new Intl.DateTimeFormat(locale, resolvedOptions).format(value);
  } catch {
    return new Date(value).toLocaleTimeString(locale, resolvedOptions);
  }
}

export function formatDate(
  value: Date | number,
  options?: Intl.DateTimeFormatOptions,
  lang?: AppLanguage,
): string {
  const locale = getLocale(lang);
  const resolvedOptions = options ?? {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  };
  try {
    return new Intl.DateTimeFormat(locale, resolvedOptions).format(value);
  } catch {
    return new Date(value).toLocaleDateString(locale, resolvedOptions);
  }
}
