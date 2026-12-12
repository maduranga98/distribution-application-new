import { formatDate } from '../../../lib/dates';
import { t } from '../../../lib/i18n';
import { counter, type Counters } from '../../../lib/stats';
import type { ReportColumn } from '../../../lib/reportTable';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, loadDays } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

type Row = { date: string; c: Counters };

const money = (id: string, header: string, key: string): ReportColumn<Row> => ({
  id,
  header,
  kind: 'money',
  value: (row) => counter(row.c, key),
  total: 'sum',
});

const columns: ReportColumn<Row>[] = [
  { id: 'date', header: t('reports.col.date'), kind: 'text', value: (row) => formatDate(row.date) },
  {
    id: 'count',
    header: t('reports.col.payments'),
    kind: 'count',
    value: (row) => counter(row.c, 'collectionsCount'),
    total: 'sum',
  },
  money('cash', t('reports.col.cashMethod'), 'collectionsCash'),
  money('cheque', t('reports.col.cheque'), 'collectionsCheque'),
  money('bank', t('reports.col.bank'), 'collectionsBank'),
  money('total', t('reports.col.collections'), 'collections'),
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<Row>> {
  const days = await loadDays(q);
  const rows = days
    .filter(
      (day) =>
        counter(day.totals, 'collections') !== 0 || counter(day.totals, 'collectionsCount') !== 0,
    )
    .map((day) => ({ date: day.date, c: day.totals }));
  return { rows };
}

export default function CollectionsReport() {
  return (
    <ReportPage
      id="collections"
      title={t('reports.collections.title')}
      description={t('reports.collections.description')}
      defaultFilters={DEFAULT_FILTERS}
      filterFields={({ ctx, filters, setFilter }) => (
        <DistributorFilter
          ctx={ctx}
          value={filters.distributorId ?? ''}
          onChange={(v) => setFilter('distributorId', v)}
        />
      )}
      query={query}
      columns={columns}
      getRowId={(row) => row.date}
    />
  );
}
