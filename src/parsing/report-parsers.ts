import { IngestAgentRow, IngestBreakEntry } from '../contracts';
import { ReportBreaksConfig, ReportOccupationConfig } from '../core/config';
import { looksLikeDuration, parseDuration } from './duration';
import { findColumn, normalizeKey } from './text';

export interface RawTable {
  headers: string[];
  rows: string[][];
}

export interface OccupationRow {
  name: string;
  login: string | null;
  connectedSeconds: number;
}

function requireColumn(headers: string[], aliases: string[], what: string): number {
  const i = findColumn(headers, aliases);
  if (i < 0) throw new Error(`Column "${what}" not found. Headers: [${headers.join(' | ')}] — update robot.config.json`);
  return i;
}

export function parseOccupation(table: RawTable, cfg: ReportOccupationConfig): OccupationRow[] {
  const agentIdx = requireColumn(table.headers, cfg.agentColumn, 'agent');
  const connectedIdx = requireColumn(table.headers, cfg.connectedColumn, 'connected time');
  const loginIdx = findColumn(table.headers, cfg.loginColumn);
  return table.rows
    .filter((r) => r[agentIdx]?.trim())
    .filter((r) => !['total', 'average', 'moyenne'].includes(normalizeKey(r[agentIdx])))
    .map((r) => ({
      name: r[agentIdx].trim(),
      login: loginIdx >= 0 ? r[loginIdx]?.trim() || null : null,
      connectedSeconds: parseDuration(r[connectedIdx]),
    }));
}

/**
 * Breaks report → Map<agentName, breaks>.
 *  - "long" layout: one row per agent & break (Agent | Break | Duration)
 *  - "wide" layout: one row per agent, one column per break
 *  - "auto": long if a break-name column exists, wide otherwise
 */
export function parseBreaks(table: RawTable, cfg: ReportBreaksConfig): Map<string, IngestBreakEntry[]> {
  const agentIdx = requireColumn(table.headers, cfg.agentColumn, 'agent');
  const breakNameIdx = findColumn(table.headers, cfg.breakNameColumn);
  const layout = cfg.layout === 'auto' ? (breakNameIdx >= 0 ? 'long' : 'wide') : cfg.layout;
  const result = new Map<string, Map<string, number>>();

  const add = (agent: string, label: string, seconds: number) => {
    if (!agent || !label || ['total', 'average', 'moyenne'].includes(normalizeKey(agent))) return;
    const m = result.get(agent) ?? new Map<string, number>();
    m.set(label, (m.get(label) ?? 0) + seconds);
    result.set(agent, m);
  };

  if (layout === 'long') {
    const durationIdx = requireColumn(table.headers, cfg.durationColumn, 'duration');
    let currentAgent = '';
    for (const r of table.rows) {
      // Grouped tables often leave the agent cell empty on following rows
      currentAgent = r[agentIdx]?.trim() || currentAgent;
      add(currentAgent, r[breakNameIdx]?.trim() ?? '', parseDuration(r[durationIdx]));
    }
  } else {
    const ignored = new Set(cfg.ignoreColumns.map(normalizeKey));
    const breakColumns = table.headers
      .map((h, i) => ({ h: h.trim(), i }))
      .filter(({ h, i }) => i !== agentIdx && h && !ignored.has(normalizeKey(h)))
      .filter(({ i }) => table.rows.some((r) => r[i] && looksLikeDuration(r[i])) || table.rows.every((r) => !r[i] || r[i] === '-'));
    for (const r of table.rows) {
      for (const { h, i } of breakColumns) add(r[agentIdx]?.trim() ?? '', h, parseDuration(r[i]));
    }
  }

  return new Map([...result.entries()].map(([agent, m]) => [agent, [...m.entries()].map(([label, seconds]) => ({ label, seconds }))]));
}

/** Joins both reports by agent name (agents present in only one report are kept). */
export function mergeAgentRows(occupation: OccupationRow[], breaks: Map<string, IngestBreakEntry[]>): IngestAgentRow[] {
  const byKey = new Map<string, IngestAgentRow>();
  for (const o of occupation) {
    byKey.set(normalizeKey(o.name), { name: o.name, login: o.login, connectedSeconds: o.connectedSeconds, breaks: [] });
  }
  for (const [name, entries] of breaks) {
    const key = normalizeKey(name);
    const row = byKey.get(key) ?? { name, login: null, connectedSeconds: 0, breaks: [] };
    row.breaks = entries;
    byKey.set(key, row);
  }
  return [...byKey.values()];
}
