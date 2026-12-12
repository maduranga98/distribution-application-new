import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useLoadings } from '../../data/useLoadings';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import {
  LOADING_STATUSES,
  NO_LOADING_FILTERS,
  filterLoadings,
  loadingTotals,
  LOADING_STATUS_KEYS,
  type Loading,
  type LoadingFilters,
} from '../../lib/loading';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { Card, DataTable, DateRange, Select, StatCard } from '../../ui';
import { LoadingStatusBadge } from './LoadingStatusBadge';
import { useLoadingNames } from './useLoadingNames';

const linkButton =
  'inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700';

type Props = {
  /** The distributor whose loadings are listed; null for every distributor (owner and manager). */
  distributorId: string | null;
  /** Inside a distributor's profile: the page supplies the title, the list keeps its own controls. */
  embedded?: boolean;
};

/**
 * The loading sheets of one distributor, or of all. Filters for date, vehicle,
 * rep and status, totals of what is shown, search, sort and a CSV download.
 * Used by the Loading page and by the Loadings tab of a distributor's profile.
 */
export function LoadingList({ distributorId, embedded = false }: Props) {
  const session = useReadySession();
  const navigate = useNavigate();
  const canWrite = useCan('loading.write');
  const names = useLoadingNames(distributorId);
  const loadings = useLoadings(session.companyId, distributorId);
  const [filters, setFilters] = useState<LoadingFilters>(NO_LOADING_FILTERS);
  const showDistributor = distributorId === null;

  const rows = useMemo(() => (loadings.status === 'ready' ? loadings.rows : []), [loadings]);
  const visible = useMemo(() => filterLoadings(rows, filters), [rows, filters]);
  const totals = useMemo(() => loadingTotals(visible), [visible]);

  const repOptions = useMemo(
    () =>
      [...names.repNames]
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [names.repNames],
  );
  const vehicleOptions = useMemo(
    () => names.vehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.registrationNo })),
    [names.vehicles],
  );

  const columns = useMemo<ColumnDef<Loading>[]>(() => {
    const cols: ColumnDef<Loading>[] = [
      {
        id: 'number',
        header: t('loading.col.number'),
        accessorFn: (row) => row.loadingNo || t('loading.draftLabel'),
        cell: ({ row }) => (
          <Link
            to={`/loading/${row.original.id}`}
            onClick={(event) => event.stopPropagation()}
            className={
              row.original.loadingNo
                ? 'font-medium text-neutral-900 hover:underline'
                : 'text-neutral-500 hover:underline'
            }
          >
            {row.original.loadingNo || t('loading.draftLabel')}
          </Link>
        ),
      },
      {
        id: 'date',
        header: t('loading.col.date'),
        accessorFn: (row) => row.date,
        cell: ({ row }) => (row.original.date ? formatDate(row.original.date) : '—'),
        meta: { exportValue: (row) => row.date },
      },
    ];
    if (showDistributor) {
      cols.push({
        id: 'distributor',
        header: t('loading.col.distributor'),
        accessorFn: (row) => names.distributors.get(row.distributorId) ?? row.distributorId,
      });
    }
    cols.push(
      {
        id: 'vehicle',
        header: t('loading.col.vehicle'),
        accessorFn: (row) => names.vehicleNames.get(row.vehicleId) ?? row.vehicleId,
      },
      {
        id: 'rep',
        header: t('loading.col.rep'),
        accessorFn: (row) => names.repNames.get(row.repId) ?? '',
        cell: ({ row }) => names.repNames.get(row.original.repId) || '—',
      },
      {
        id: 'lines',
        header: t('loading.col.lines'),
        accessorFn: (row) => row.lines.length,
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'value',
        header: t('loading.col.value'),
        accessorFn: (row) => row.totalValue,
        cell: ({ row }) => formatLkr(row.original.totalValue),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.totalValue) },
      },
      {
        id: 'status',
        header: t('loading.col.status'),
        accessorFn: (row) => t(LOADING_STATUS_KEYS[row.status]),
        cell: ({ row }) => <LoadingStatusBadge status={row.original.status} />,
      },
    );
    return cols;
  }, [showDistributor, names.distributors, names.vehicleNames, names.repNames]);

  const failure =
    loadings.status === 'error' ? loadings.message : (names.error ?? undefined) || undefined;
  const loading = loadings.status === 'loading' || names.loading;
  const filtered =
    filters.from !== '' ||
    filters.to !== '' ||
    filters.vehicleId !== '' ||
    filters.repId !== '' ||
    filters.status !== '';

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label={t('loading.totals.sheets')}
          value={totals.count}
          hint={t('loading.totals.sheetsHint', { drafts: totals.drafts, cancelled: totals.cancelled })}
          loading={loading}
        />
        <StatCard label={t('loading.totals.posted')} value={totals.posted} loading={loading} />
        <StatCard
          label={t('loading.totals.value')}
          value={formatLkr(totals.postedValue)}
          hint={t('loading.totals.valueHint')}
          loading={loading}
        />
      </div>
      <Card flush>
        <DataTable
          columns={columns}
          data={visible}
          loading={loading}
          error={failure}
          getRowId={(row) => row.id}
          onRowClick={(row) => navigate(`/loading/${row.id}`)}
          exportFileName="loadings"
          emptyTitle={t(filtered ? 'loading.empty.filtered' : 'loading.empty.title')}
          emptyDescription={filtered ? undefined : t('loading.empty.body')}
          emptyAction={
            !filtered && canWrite && !embedded ? (
              <Link to="/loading/new" className={linkButton}>
                {t('loading.new')}
              </Link>
            ) : undefined
          }
          toolbar={
            <div className="flex flex-wrap items-end gap-2">
              <DateRange
                value={{ from: filters.from, to: filters.to }}
                onChange={(range) => setFilters({ ...filters, ...range })}
              />
              <Select
                aria-label={t('loading.filter.vehicle')}
                placeholder={t('loading.filter.allVehicles')}
                options={vehicleOptions}
                value={filters.vehicleId}
                onChange={(event) => setFilters({ ...filters, vehicleId: event.target.value })}
                className="w-44"
              />
              <Select
                aria-label={t('loading.filter.rep')}
                placeholder={t('loading.filter.allReps')}
                options={repOptions}
                value={filters.repId}
                onChange={(event) => setFilters({ ...filters, repId: event.target.value })}
                className="w-44"
              />
              <Select
                aria-label={t('loading.filter.status')}
                placeholder={t('loading.filter.allStatuses')}
                options={LOADING_STATUSES.map((status) => ({
                  value: status,
                  label: t(LOADING_STATUS_KEYS[status]),
                }))}
                value={filters.status}
                onChange={(event) =>
                  setFilters({
                    ...filters,
                    status: LOADING_STATUSES.find((status) => status === event.target.value) ?? '',
                  })
                }
                className="w-40"
              />
            </div>
          }
        />
      </Card>
    </div>
  );
}
