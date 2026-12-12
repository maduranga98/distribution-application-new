import { loadStatsDays, statsTarget } from '../../data/stats';
import type { ReportFilters, ReportQuery } from './types';
import {
  counter,
  netSales,
  sumMap,
  sumTotals,
  type Counters,
  type StatsDay,
} from '../../lib/stats';
import type { ReportColumn } from '../../lib/reportTable';
import { t } from '../../lib/i18n';
import type { ReportContext } from './types';

/** The day totals of the range, for the distributor chosen in the filters (staff) or the user's own. */
export function loadDays(q: ReportQuery<ReportFilters>): Promise<StatsDay[]> {
  return loadStatsDays(
    q.ctx.companyId,
    statsTarget(q.ctx.scope, q.filters.distributorId ?? ''),
    q.from,
    q.to,
  );
}

/** The distributor id to filter a query by: the user's own, else the one chosen, else none. */
export function distributorOf(q: ReportQuery<ReportFilters>): string | null {
  if (q.ctx.scope.kind === 'distributor') return q.ctx.scope.distributorId;
  const chosen = q.filters.distributorId ?? '';
  return chosen === '' ? null : chosen;
}

/** The name of a distributor id; 'self' (direct mode) is the company itself. */
export function distributorLabel(
  names: ReadonlyMap<string, string>,
  id: string,
  companyName: string,
): string {
  return names.get(id) ?? (id === 'self' ? companyName : id);
}

export const DEFAULT_FILTERS: ReportFilters = { distributorId: '' };

/** A row of a report that groups one counter map of the day totals. */
export type MapRow = { id: string; name: string; detail: string; c: Counters };

/** Entries of `name` summed over the days, optionally limited to those with any of `keys`. */
export function mapEntries(
  days: readonly StatsDay[],
  name: 'byDistributor' | 'byProduct' | 'byRep' | 'byRoute' | 'byMovement',
  keys: readonly string[],
): [string, Counters][] {
  return Object.entries(sumMap(days, name)).filter(([, c]) =>
    keys.some((key) => counter(c, key) !== 0),
  );
}

/** The one-line description of the filters in force, for the PDF. */
export function describeDistributor(
  filters: ReportFilters,
  ctx: ReportContext,
  names?: ReadonlyMap<string, string>,
): string[] {
  const id = filters.distributorId ?? '';
  if (id === '' || !ctx.isStaff) return [];
  return [`${t('reports.filter.distributor')}: ${names?.get(id) ?? id}`];
}

/** Sales columns shared by the by-distributor, by-rep and by-route reports. */
export function salesColumns(first: { header: string; detail?: string }): ReportColumn<MapRow>[] {
  const money = (id: string, header: string, key: string): ReportColumn<MapRow> => ({
    id,
    header,
    kind: 'money',
    value: (row) => counter(row.c, key),
    total: 'sum',
  });
  return [
    { id: 'name', header: first.header, kind: 'text', value: (row) => row.name },
    ...(first.detail
      ? [
          {
            id: 'detail',
            header: first.detail,
            kind: 'text' as const,
            value: (row: MapRow) => row.detail,
          },
        ]
      : []),
    {
      id: 'bills',
      header: t('reports.col.bills'),
      kind: 'count',
      value: (row) => counter(row.c, 'salesCount'),
      total: 'sum',
    },
    money('sales', t('reports.col.sales'), 'sales'),
    money('returns', t('reports.col.returns'), 'returns'),
    {
      id: 'net',
      header: t('reports.col.net'),
      kind: 'money',
      value: (row) => netSales(row.c),
      total: 'sum',
    },
    money('cash', t('reports.col.cash'), 'cashSales'),
    money('credit', t('reports.col.credit'), 'creditSales'),
    money('collections', t('reports.col.collections'), 'collections'),
  ];
}

export { sumTotals };
