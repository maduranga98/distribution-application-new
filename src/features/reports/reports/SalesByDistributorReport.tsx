import { distributorNames } from '../../../data/names';
import { t } from '../../../lib/i18n';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, loadDays, mapEntries, salesColumns, type MapRow } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const columns = salesColumns({ header: t('reports.col.distributor') });

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<MapRow>> {
  const [days, names] = await Promise.all([loadDays(q), distributorNames(q.ctx.companyId, q.ctx.scope)]);
  const rows = mapEntries(days, 'byDistributor', ['sales', 'returns', 'collections']).map(
    ([id, c]) => ({
      id,
      name: names.get(id) ?? id,
      detail: '',
      c,
    }),
  );
  return { rows };
}

export default function SalesByDistributorReport() {
  return (
    <ReportPage
      id="sales-by-distributor"
      title={t('reports.salesByDistributor.title')}
      description={t('reports.salesByDistributor.description')}
      defaultFilters={DEFAULT_FILTERS}
      query={query}
      columns={columns}
      getRowId={(row) => row.id}
    />
  );
}
