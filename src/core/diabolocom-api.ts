import { Page } from 'puppeteer';
import { IngestAgentRow } from '../contracts';

/**
 * Diabolocom's internal report API — the same data the "Statistics reports" pages and their CSV export use.
 * Calls run inside the signed-in page so the session cookies are used as-is.
 */

export async function apiRequest<T>(page: Page, method: string, apiPath: string, body?: unknown): Promise<T> {
  const { status, text } = await page.evaluate(
    async (m: string, p: string, b: string | null) => {
      const res = await fetch(p, {
        method: m,
        credentials: 'include',
        headers: b ? { 'Content-Type': 'application/json' } : {},
        body: b ?? undefined,
      });
      return { status: res.status, text: await res.text() };
    },
    method,
    apiPath,
    body === undefined ? null : JSON.stringify(body),
  );
  if (status < 200 || status >= 300) throw new Error(`${method} ${apiPath} -> HTTP ${status}: ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}

export interface DiabolocomGroup {
  id: number;
  name: string;
}

export function resolveGroupIds(groups: DiabolocomGroup[], names: string[]): number[] {
  const byName = new Map(groups.map((g) => [g.name.trim().toLowerCase(), g.id]));
  const missing = names.filter((n) => !byName.has(n.trim().toLowerCase()));
  if (missing.length) {
    throw new Error(`Unknown Diabolocom group(s): ${missing.join(', ')}. Available: ${groups.map((g) => g.name).sort().join(', ')}`);
  }
  return names.map((n) => byName.get(n.trim().toLowerCase())!);
}

// ─── Period: local times with explicit offset, e.g. 2026-12-08T00:00:00.000+0100 ───

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

function offsetOf(instant: Date, timeZone: string): string {
  const name =
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(instant).find((p) => p.type === 'timeZoneName')
      ?.value ?? 'GMT';
  const m = name.match(/GMT([+-])(\d{2}):(\d{2})/);
  return m ? `${m[1]}${m[2]}${m[3]}` : '+0000';
}

function partsIn(instant: Date, timeZone: string) {
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
}

/** Today from midnight to now, in the report timezone. */
export function todayPeriod(timeZone: string, now = new Date()) {
  const p = partsIn(now, timeZone);
  const offset = offsetOf(now, timeZone);
  return {
    startDate: `${p.year}-${p.month}-${p.day}T00:00:00.000${offset}`,
    endDate: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.${pad(now.getUTCMilliseconds(), 3)}${offset}`,
  };
}

// ─── Reports ───

interface Paged<T> {
  data: T[];
  total?: number;
}

interface BreakRow {
  agentId: number;
  agentName: string;
  breakName: string;
  timeMs: number;
}

interface OccupationRow {
  agentId: number;
  agentName: string;
  connectedTime: number;
}

export async function fetchReport<T>(page: Page, apiPath: string, period: { startDate: string; endDate: string }, groupIds: number[]) {
  const onlyActive = true;
  const res = await apiRequest<Paged<T> | T[]>(page, 'POST', `${apiPath}?onlyActive=${onlyActive}`, {
    startDate: period.startDate,
    endDate: period.endDate,
    groups: groupIds,
    onlyActive,
  });
  return Array.isArray(res) ? res : (res.data ?? []);
}

/** Occupation gives the connected time, breaks give one row per (agent, break status). Agents are keyed by Diabolocom id. */
export function mergeReports(occupation: OccupationRow[], breaks: BreakRow[]): IngestAgentRow[] {
  const byId = new Map<number, IngestAgentRow>();
  const get = (id: number, name: string) => {
    let row = byId.get(id);
    if (!row) {
      row = { name: name.trim(), login: name.trim(), connectedSeconds: 0, breaks: [] };
      byId.set(id, row);
    }
    return row;
  };
  for (const o of occupation) get(o.agentId, o.agentName).connectedSeconds += Math.round((o.connectedTime ?? 0) / 1000);
  for (const b of breaks) {
    const seconds = Math.round((b.timeMs ?? 0) / 1000);
    if (!b.breakName || seconds <= 0) continue;
    const row = get(b.agentId, b.agentName);
    const same = row.breaks.find((x) => x.label === b.breakName.trim());
    if (same) same.seconds += seconds;
    else row.breaks.push({ label: b.breakName.trim(), seconds });
  }
  return [...byId.values()];
}

export type { BreakRow, OccupationRow };
