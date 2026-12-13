import { formatDate, getLocale, type AppLanguage } from './i18n/i18n';

/**
 * Presentation-only normalization for auto-generated Google Flow project titles.
 * Does not change persisted names or invent a missing year/timezone.
 * User-provided titles remain available in the original title attribute.
 */
export function formatProjectDisplayName(name: string, lang?: AppLanguage): string {
  const isEnglishLocale = getLocale(lang) === 'en-US';
  return name.replace(/Tháng\s+(\d{1,2})\s+(\d{1,2})\s*-\s*(\d{1,2}):(\d{2})(?!\d)/g,
    (match, monthString: string, dayString: string, hourString: string, minuteString: string) => {
      const month = Number(monthString), day = Number(dayString),
        hour = Number(hourString), minute = Number(minuteString);
      if (month < 1 || month > 12 || day < 1 || day > 31 ||
          hour < 0 || hour > 23 || minute < 0 || minute > 59) return match;
      const pad = (n: number) => String(n).padStart(2, '0');
      const datePart = isEnglishLocale ? `${pad(month)}/${pad(day)}` : `${pad(day)}/${pad(month)}`;
      return `${datePart} · ${pad(hour)}:${pad(minute)}`;
    });
}

export function formatProjectCreationDate(date: Date, lang?: AppLanguage): string {
  return formatDate(date, { day: '2-digit', month: '2-digit', year: 'numeric' }, lang);
}
