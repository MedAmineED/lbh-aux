/**
 * Parse durations displayed in Diabolocom tables into seconds.
 * Supports "01:02:03", "1:02", "125:10:00", "1h 02m 03s", "1h02", "2 j 01:00:00", "45s", plain seconds, "-".
 */
export function parseDuration(input: string | number | null | undefined): number {
  if (input === null || input === undefined) return 0;
  if (typeof input === 'number') return Number.isFinite(input) ? Math.max(0, Math.round(input)) : 0;

  const raw = input.trim().toLowerCase().replace(/ /g, ' ');
  if (!raw || raw === '-' || raw === '—' || raw === 'n/a') return 0;

  let total = 0;
  let rest = raw;
  const dayMatch = rest.match(/^(\d+)\s*(?:d|j|days?|jours?)\b\s*/);
  if (dayMatch) {
    total += Number(dayMatch[1]) * 86400;
    rest = rest.slice(dayMatch[0].length);
  }

  const clock = rest.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (clock) {
    const [, a, b, c] = clock;
    return total + (c !== undefined ? Number(a) * 3600 + Number(b) * 60 + Number(c) : Number(a) * 60 + Number(b));
  }

  const unitRegex = /(\d+(?:[.,]\d+)?)\s*(h|hr|hrs|heures?|hours?|m|min|mins|minutes?|s|sec|secs|secondes?|seconds?)?/g;
  let matched = false;
  let lastUnit: 'h' | 'm' | 's' | null = null;
  for (const m of rest.matchAll(unitRegex)) {
    if (!m[0].trim()) continue;
    matched = true;
    const value = Number(m[1].replace(',', '.'));
    const unit = m[2] ?? '';
    if (unit.startsWith('h')) [total, lastUnit] = [total + value * 3600, 'h'];
    else if (unit.startsWith('m')) [total, lastUnit] = [total + value * 60, 'm'];
    else if (unit.startsWith('s')) [total, lastUnit] = [total + value, 's'];
    else [total, lastUnit] = [total + (lastUnit === 'h' ? value * 60 : value), lastUnit === 'h' ? 'm' : 's'];
  }
  return matched ? Math.round(total) : 0;
}

/** True if a cell looks like a duration (used to auto-detect break columns). */
export const looksLikeDuration = (value: string) => /^\s*(\d+\s*(j|d)\s*)?\d+:\d{2}(:\d{2})?\s*$|^\s*\d+\s*h(\s*\d+\s*m(in)?)?/i.test(value);
