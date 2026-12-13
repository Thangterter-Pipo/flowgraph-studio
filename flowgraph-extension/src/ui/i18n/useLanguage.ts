import { useCallback, useSyncExternalStore } from 'react';
import {
  getLanguage,
  getLocale,
  setLanguage,
  subscribeLanguage,
  t as translate,
  type AppLanguage,
} from './i18n';

export interface UseLanguageResult {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  locale: 'vi-VN' | 'en-US';
  t: (
    vi: string,
    en: string,
    params?: Record<string, string | number>,
    langOverride?: AppLanguage,
  ) => string;
  isEnglish: boolean;
}

export function useLanguage(): UseLanguageResult {
  const lang = useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
  const locale = getLocale(lang);
  const isEnglish = lang === 'en';
  const t = useCallback(
    (
      vi: string,
      en: string,
      params?: Record<string, string | number>,
      langOverride?: AppLanguage,
    ) => translate(vi, en, params, langOverride ?? lang),
    [lang],
  );

  return {
    lang,
    setLang: setLanguage,
    locale,
    t,
    isEnglish,
  };
}
