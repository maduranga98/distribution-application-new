import { t, type MessageKey } from '../../../lib/i18n';
import { counter } from '../../../lib/stats';
import type { ReportColumn } from '../../../lib/reportTable';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, loadDays, mapEntries, type MapRow } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const columns: ReportColumn<MapRow>[] = [
  { id: 'type', header: t('reports.col.movementType'), kind: 'text', value: (row) => row.name },
  {
    id: 'moves',
    header: t('reports.col.movements'),
    kind: 'count',
    value: (row) => counter(row.c, 'moves'),
    total: 'sum',
  },
  {
    id: 'qty',
    header: t('reports.col.units'),
    kind: 'count',
    value: (row) => counter(row.c, 'qty'),
    total: 'sum',
  },
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<MapRow>> {
  const days = await loadDays(q);
  const rows = mapEntries(days, 'byMovement', ['moves', 'qty']).map(([id, c]) => ({
    id,
    name: t(`stock.type.${id}` as MessageKey),
    detail: '',
    c,
  }));
  return { rows };
}

export default function StockMovementsReport() {
  return (
    <ReportPage
      id="stock-movements"
      title={t('reports.stockMovements.title')}
      description={t('reports.stockMovements.description')}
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
