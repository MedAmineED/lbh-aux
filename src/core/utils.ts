import { hostname } from 'os';
import { randomUUID } from 'crypto';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function retry<T>(label: string, attempts: number, fn: (attempt: number) => Promise<T>, onError?: (e: unknown, attempt: number) => void): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= Math.max(1, attempts); attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      last = e;
      onError?.(e, attempt);
      if (attempt < attempts) await sleep(2000 * attempt);
    }
  }
  throw new Error(`${label} failed after ${attempts} attempt(s): ${errorMessage(last)}`);
}

/** Message of an error, with the low-level cause Node hides behind "fetch failed" (DNS, refused, TLS, timeout…). */
export const errorMessage = (e: unknown): string => {
  if (!(e instanceof Error)) return String(e);
  const cause = (e as Error & { cause?: unknown }).cause as { code?: string; message?: string } | undefined;
  if (!cause) return e.message;
  const detail = [cause.code, cause.message].filter((v, i, all) => v && all.indexOf(v) === i).join(' ');
  return detail ? `${e.message} (${detail})` : e.message;
};

export function toDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export const newRunId = () => `${hostname()}-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
export const robotHost = () => hostname();
