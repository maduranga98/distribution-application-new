import { t } from '../../../lib/i18n';
import { counter } from '../../../lib/stats';
import type { ReportColumn } from '../../../lib/reportTable';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, loadDays, mapEntries, type MapRow } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const pick = (
  id: string,
  header: string,
  kind: 'count' | 'money',
  key: string,
): ReportColumn<MapRow> => ({
  id,
  header,
  kind,
  value: (row) => counter(row.c, key),
  total: 'sum',
});

const columns: ReportColumn<MapRow>[] = [
  { id: 'code', header: t('reports.col.code'), kind: 'text', value: (row) => row.detail },
  { id: 'name', header: t('reports.col.product'), kind: 'text', value: (row) => row.name },
  pick('qty', t('reports.col.qtySold'), 'count', 'qty'),
  pick('sales', t('reports.col.sales'), 'money', 'sales'),
  pick('returnQty', t('reports.col.qtyReturned'), 'count', 'returnQty'),
  pick('returns', t('reports.col.returns'), 'money', 'returns'),
  {
    id: 'net',
    header: t('reports.col.net'),
    kind: 'money',
    value: (row) => counter(row.c, 'sales') - counter(row.c, 'returns'),
    total: 'sum',
  },
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<MapRow>> {
  const days = await loadDays(q);
  const entries = mapEntries(days, 'byProduct', ['sales', 'returns', 'qty', 'returnQty']);
  const products = await q.ctx.names.products(entries.map(([id]) => id));
  const rows = entries
    .map(([id, c]) => ({
      id,
      name: products.get(id)?.name ?? id,
      detail: products.get(id)?.code ?? '',
      c,
    }))
    .sort((a, b) => counter(b.c, 'sales') - counter(a.c, 'sales'));
  return { rows };
}

export default function SalesByProductReport() {
  return (
    <ReportPage
      id="sales-by-product"
      title={t('reports.salesByProduct.title')}
      description={t('reports.salesByProduct.description')}
      period="month"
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
      getRowId={(row) => row.id}
    />
  );
}
