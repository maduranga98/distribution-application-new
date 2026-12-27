import { distributorNames } from '../../../data/names';
import { t } from '../../../lib/i18n';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import {
  DEFAULT_FILTERS,
  loadDays,
  mapEntries,
  salesColumns,
  distributorLabel,
  type MapRow,
} from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const columns = salesColumns({
  header: t('reports.col.rep'),
  detail: t('reports.col.distributor'),
});

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<MapRow>> {
  const [days, reps, distributors] = await Promise.all([
    loadDays(q),
    q.ctx.names.reps(),
    distributorNames(q.ctx.companyId, q.ctx.scope),
  ]);
  const byId = new Map(reps.map((rep) => [rep.id, rep]));
  const rows = mapEntries(days, 'byRep', ['sales', 'returns', 'collections']).map(([id, c]) => {
    const rep = byId.get(id);
    return {
      id,
      name: rep?.name ?? id,
      detail: rep ? distributorLabel(distributors, rep.distributorId, q.ctx.companyName) : '',
      c,
    };
  });
  return { rows };
}

export default function SalesByRepReport() {
  return (
    <ReportPage
      id="sales-by-rep"
      title={t('reports.salesByRep.title')}
      description={t('reports.salesByRep.description')}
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
