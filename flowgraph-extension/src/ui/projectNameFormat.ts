/**
 * Presentation-only normalization for auto-generated Google Flow project titles.
 * Does not change persisted names or invent a missing year/timezone.
 * User-provided titles remain available in the original title attribute.
 */
export function formatProjectDisplayName(name: string): string {
  return name.replace(/Tháng\s+(\d{1,2})\s+(\d{1,2})\s*-\s*(\d{1,2}):(\d{2})(?!\d)/g,
    (match, monthString: string, dayString: string, hourString: string, minuteString: string) => {
      const month=Number(monthString), day=Number(dayString),
        hour=Number(hourString), minute=Number(minuteString);
      if (month < 1 || month > 12 || day < 1 || day > 31 ||
          hour < 0 || hour > 23 || minute < 0 || minute > 59) return match;
      const pad=(n: number) => String(n).padStart(2, '0');
      return `${pad(day)}/${pad(month)} · ${pad(hour)}:${pad(minute)}`;
    });
}

export function formatProjectCreationDate(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {day:'2-digit',month:'2-digit',year:'numeric'}).format(date);
}
