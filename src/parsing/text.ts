export function normalizeKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Index of the first header matching one of the aliases (normalised), or -1. */
export function findColumn(headers: string[], aliases: string[]): number {
  const normalized = headers.map(normalizeKey);
  for (const alias of aliases.map(normalizeKey)) {
    const i = normalized.indexOf(alias);
    if (i >= 0) return i;
  }
  return -1;
}
