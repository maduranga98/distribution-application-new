import { loadTargets } from '../../../data/useTargets';
import { distributorNames } from '../../../data/names';
import { t } from '../../../lib/i18n';
import type { ReportColumn } from '../../../lib/reportTable';
import { counter } from '../../../lib/stats';
import {
  buildRepPerformance,
  type RepPerformanceInput,
  type RepPerformanceRow,
} from '../../../lib/targets';
import { DistributorFilter } from '../DistributorFilter';
import { ProgressBar } from '../ProgressBar';
import { ReportPage } from '../ReportPage';
import { sumMap } from '../../../lib/stats';
import { DEFAULT_FILTERS, distributorLabel, distributorOf, loadDays } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const money = (
  id: string,
  header: string,
  value: (row: RepPerformanceRow) => number,
): ReportColumn<RepPerformanceRow> => ({ id, header, kind: 'money', value, total: 'sum' });

const count = (
  id: string,
  header: string,
  value: (row: RepPerformanceRow) => number,
): ReportColumn<RepPerformanceRow> => ({ id, header, kind: 'count', value, total: 'sum' });

/** Progress as basis points, or '' (no target) so the CSV and PDF cell is empty. */
const progress = (bp: number | null): string | number => (bp === null ? '' : bp);

const columns: ReportColumn<RepPerformanceRow>[] = [
  { id: 'rank', header: t('reports.col.rank'), kind: 'count', value: (row) => row.rank },
  { id: 'rep', header: t('reports.col.rep'), kind: 'text', value: (row) => row.name },
  {
    id: 'distributor',
    header: t('reports.col.distributor'),
    kind: 'text',
    value: (row) => row.distributorName,
  },
  money('sales', t('reports.col.sales'), (row) => row.sales),
  money('salesTarget', t('reports.col.salesTarget'), (row) => row.salesTarget),
  {
    id: 'salesProgress',
    header: t('reports.col.salesProgress'),
    kind: 'percent',
    value: (row) => progress(row.salesProgressBp),
  },
  money('collections', t('reports.col.collections'), (row) => row.collections),
  money('collectionTarget', t('reports.col.collectionTarget'), (row) => row.collectionTarget),
  {
    id: 'collectionProgress',
    header: t('reports.col.collectionProgress'),
    kind: 'percent',
    value: (row) => progress(row.collectionProgressBp),
  },
  count('attendance', t('reports.col.daysPresent'), (row) => row.attendanceDays),
  count('bills', t('reports.col.bills'), (row) => row.billsCount),
  count('shops', t('reports.col.shopsVisited'), (row) => row.shopsVisited),
  {
    id: 'averageBill',
    header: t('reports.col.averageBill'),
    kind: 'money',
    value: (row) => row.averageBill,
  },
  money('returns', t('reports.col.returnsValue'), (row) => row.returns + row.marketReturns),
];

const renderers = {
  salesProgress: (row: RepPerformanceRow) => (
    <ProgressBar bp={row.salesProgressBp} label={t('reports.col.salesProgress')} />
  ),
  collectionProgress: (row: RepPerformanceRow) => (
    <ProgressBar bp={row.collectionProgressBp} label={t('reports.col.collectionProgress')} />
  ),
};

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<RepPerformanceRow>> {
  const only = distributorOf(q);
  const [days, reps, distributors, targets] = await Promise.all([
    loadDays(q),
    q.ctx.names.reps(),
    distributorNames(q.ctx.companyId, q.ctx.scope),
    loadTargets(q.ctx.companyId, only, q.from.slice(0, 7)),
  ]);
  const byRep = sumMap(days, 'byRep');
  const inputs: RepPerformanceInput[] = [];
  for (const rep of reps) {
    if (only !== null && rep.distributorId !== only) continue;
    const c = byRep[rep.id];
    if (!rep.active && c === undefined) continue;
    inputs.push({
      repId: rep.id,
      name: rep.name,
      distributorId: rep.distributorId,
      distributorName: distributorLabel(distributors, rep.distributorId, q.ctx.companyName),
      sales: counter(c, 'sales'),
      collections: counter(c, 'collections'),
      billsCount: counter(c, 'salesCount'),
      returns: counter(c, 'returns'),
      marketReturns: counter(c, 'marketReturnValue'),
      attendanceDays: counter(c, 'attendance'),
      shopsVisited: counter(c, 'shopVisits'),
    });
  }
  const ids = new Set(inputs.map((input) => input.repId));
  return {
    rows: buildRepPerformance(inputs, targets).filter((row) => ids.has(row.repId)),
  };
}

export default function RepPerformanceReport() {
  return (
    <ReportPage
      id="rep-performance"
      title={t('reports.repPerformance.title')}
      description={t('reports.repPerformance.description')}
      period="month"
      defaultFilters={DEFAULT_FILTERS}
      cellRenderers={renderers}
      filterFields={({ ctx, filters, setFilter }) => (
        <DistributorFilter
          ctx={ctx}
          value={filters.distributorId ?? ''}
          onChange={(v) => setFilter('distributorId', v)}
        />
      )}
      query={query}
      columns={columns}
      getRowId={(row) => row.repId}
    />
  );
}
