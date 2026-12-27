import { distributorNames } from '../../../data/names';
import { t } from '../../../lib/i18n';
import { basisPoints, counter, workingDays } from '../../../lib/stats';
import type { ReportColumn } from '../../../lib/reportTable';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, distributorLabel, distributorOf, loadDays, mapEntries } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

type Row = { id: string; name: string; distributor: string; present: number; possible: number };

const columns: ReportColumn<Row>[] = [
  { id: 'rep', header: t('reports.col.rep'), kind: 'text', value: (row) => row.name },
  {
    id: 'distributor',
    header: t('reports.col.distributor'),
    kind: 'text',
    value: (row) => row.distributor,
  },
  {
    id: 'present',
    header: t('reports.col.daysPresent'),
    kind: 'count',
    value: (row) => row.present,
    total: 'sum',
  },
  {
    id: 'possible',
    header: t('reports.col.workingDays'),
    kind: 'count',
    value: (row) => row.possible,
    total: 'sum',
  },
  {
    id: 'rate',
    header: t('reports.col.attendanceRate'),
    kind: 'percent',
    value: (row) => basisPoints(row.present, row.possible),
    total: (rows) =>
      basisPoints(
        rows.reduce((sum, row) => sum + row.present, 0),
        rows.reduce((sum, row) => sum + row.possible, 0),
      ),
  },
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<Row>> {
  const [days, reps, distributors] = await Promise.all([
    loadDays(q),
    q.ctx.names.reps(),
    distributorNames(q.ctx.companyId, q.ctx.scope),
  ]);
  const present = new Map(
    mapEntries(days, 'byRep', ['attendance']).map(([id, c]) => [id, counter(c, 'attendance')]),
  );
  const only = distributorOf(q);
  const possible = workingDays(q.from, q.to);
  const rows: Row[] = reps
    .filter(
      (rep) => (only === null || rep.distributorId === only) && (rep.active || present.has(rep.id)),
    )
    .map((rep) => ({
      id: rep.id,
      name: rep.name,
      distributor: distributorLabel(distributors, rep.distributorId, q.ctx.companyName),
      present: present.get(rep.id) ?? 0,
      possible,
    }));
  return { rows };
}

export default function AttendanceReport() {
  return (
    <ReportPage
      id="attendance"
      title={t('reports.attendance.title')}
      description={t('reports.attendance.description')}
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
