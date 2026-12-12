/**
 * Precomputed day totals as the dashboard reads them. The Cloud Functions keep
 * companies/{companyId}/dailyStats/{date}_{scope}; the browser only sums a
 * date range of those documents. Money is integer LKR cents.
 *
 *   scope 'company', 'd_{distributorId}' or 'r_{repId}'
 *   flat counters (sales, returns, collections, ...) and maps by distributor,
 *   product, rep, route and stock movement type, every value a counter.
 */

import { addDays } from './dates';
import { isRecord, readText } from './readers';

export const MAP_NAMES = ['byDistributor', 'byProduct', 'byRep', 'byRoute', 'byMovement'] as const;
export type MapName = (typeof MAP_NAMES)[number];

export type Counters = Record<string, number>;
export type CounterMaps = Record<MapName, Record<string, Counters>>;

export type StatsDay = {
  id: string;
  /** YYYY-MM-DD, Colombo. */
  date: string;
  /** 'company', 'd_{id}' or 'r_{id}'. */
  scope: string;
  distributorId: string;
  totals: Counters;
  maps: CounterMaps;
};

export function emptyMaps(): CounterMaps {
  return { byDistributor: {}, byProduct: {}, byRep: {}, byRoute: {}, byMovement: {} };
}

function readCounters(value: unknown): Counters {
  const counters: Counters = {};
  if (!isRecord(value)) return counters;
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'number' && Number.isSafeInteger(item)) counters[key] = item;
  }
  return counters;
}

const META_KEYS = new Set(['date', 'scope', 'scopeType', 'scopeId', 'distributorId', 'updatedAt']);

/** Reads a dailyStats document tolerantly. */
export function parseStatsDay(id: string, raw: unknown): StatsDay {
  const data = isRecord(raw) ? raw : {};
  const totals: Counters = {};
  for (const [key, value] of Object.entries(data)) {
    if (META_KEYS.has(key) || !(typeof value === 'number' && Number.isSafeInteger(value))) continue;
    totals[key] = value;
  }
  const maps = emptyMaps();
  for (const name of MAP_NAMES) {
    const source = data[name];
    if (!isRecord(source)) continue;
    for (const [entryId, counters] of Object.entries(source)) {
      maps[name][entryId] = readCounters(counters);
    }
  }
  return {
    id,
    date: readText(data, 'date') || id.slice(0, 10),
    scope: readText(data, 'scope'),
    distributorId: readText(data, 'distributorId'),
    totals,
    maps,
  };
}

/** The value of one counter, 0 when it was never written. */
export function counter(counters: Counters | undefined, key: string): number {
  return counters?.[key] ?? 0;
}

/** Every flat counter summed over the days. */
export function sumTotals(days: readonly StatsDay[]): Counters {
  const sum: Counters = {};
  for (const day of days) {
    for (const [key, value] of Object.entries(day.totals)) sum[key] = (sum[key] ?? 0) + value;
  }
  return sum;
}

/** One map summed over the days: entry id to its summed counters. */
export function sumMap(days: readonly StatsDay[], name: MapName): Record<string, Counters> {
  const sum: Record<string, Counters> = {};
  for (const day of days) {
    for (const [id, counters] of Object.entries(day.maps[name])) {
      const target = sum[id] ?? {};
      sum[id] = target;
      for (const [key, value] of Object.entries(counters)) target[key] = (target[key] ?? 0) + value;
    }
  }
  return sum;
}

/** Sales less returns, in cents. */
export function netSales(counters: Counters | undefined): number {
  return counter(counters, 'sales') - counter(counters, 'returns');
}

/** Every date from `from` to `to`, inclusive. Empty when the range is reversed; capped at 400 days. */
export function datesBetween(from: string, to: string, max = 400): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to && dates.length < max; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** A value per date, 0 for days without a document. */
export function seriesFor(
  days: readonly StatsDay[],
  dates: readonly string[],
  pick: (day: StatsDay) => number,
): number[] {
  const byDate = new Map<string, number>();
  for (const day of days) byDate.set(day.date, (byDate.get(day.date) ?? 0) + pick(day));
  return dates.map((date) => byDate.get(date) ?? 0);
}

export type RankedEntry = { id: string; value: number; counters: Counters };

/** The `limit` entries with the highest `key`, highest first; entries at or below zero are left out. */
export function topEntries(
  map: Record<string, Counters>,
  key: string,
  limit: number,
): RankedEntry[] {
  return Object.entries(map)
    .map(([id, counters]) => ({ id, value: counter(counters, key), counters }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/** Rep days in a range that a rep could be at work: every day but Sunday. */
export function workingDays(from: string, to: string): number {
  return datesBetween(from, to).filter((date) => new Date(`${date}T00:00:00Z`).getUTCDay() !== 0)
    .length;
}

/**
 * `part` of `whole` as basis points (10000 = 100%), rounded half up, with no
 * floats. 0 when there is no whole.
 */
export function basisPoints(part: number, whole: number): number {
  if (whole <= 0 || part <= 0) return 0;
  return Math.floor((part * 20_000 + whole) / (2 * whole));
}

/** Basis points as text, "87.5%". */
export function formatBasisPoints(bp: number): string {
  const tenths = Math.round(bp / 10);
  return `${Math.floor(tenths / 10)}.${tenths % 10}%`;
}

/** An average of whole numbers rounded half up, 0 when there is nothing to average. */
export function averageOf(sum: number, count: number): number {
  return count <= 0 ? 0 : Math.floor((sum * 2 + count) / (2 * count));
}
