import { t } from '../../../lib/i18n';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, loadDays, mapEntries, salesColumns, type MapRow } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const columns = salesColumns({ header: t('reports.col.route') });

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<MapRow>> {
  const [days, routes] = await Promise.all([loadDays(q), q.ctx.names.routes()]);
  const rows = mapEntries(days, 'byRoute', ['sales', 'returns']).map(([id, c]) => ({
    id,
    name: id === '' || id === 'none' ? t('reports.noRoute') : (routes.get(id) ?? id),
    detail: '',
    c,
  }));
  return { rows };
}

export default function SalesByRouteReport() {
  return (
    <ReportPage
      id="sales-by-route"
      title={t('reports.salesByRoute.title')}
      description={t('reports.salesByRoute.description')}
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
