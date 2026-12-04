export const MAX_DIRECTOR_TEXT_BYTES = 4 * 1024 * 1024;
export const MAX_DIRECTOR_TEXT_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_DIRECTOR_DOCS = 10;

export const directorTextBytes = (text: string): number => new TextEncoder().encode(text).byteLength;
export const formatMiB = (bytes: number): string => `${Math.round(bytes / 1024 / 1024)} MiB`;
