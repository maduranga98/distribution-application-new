import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { formatDate } from '../../lib/dates';
import {
  ALL_CLOSINGS,
  CLOSING_STATUSES,
  CLOSING_STATUS_KEYS,
  filterClosings,
  isFiltering,
  type Closing,
  type ClosingFilter,
  type ClosingStatus,
} from '../../lib/closings';
import { t } from '../../lib/i18n';
import { Button, DataTable, Input, Select } from '../../ui';
import { ClosingStatusBadge, DifferenceBadge } from './ClosingStatusBadge';
import type { ClosingNames } from './useClosingNames';

type Props = {
  rows: readonly Closing[];
  names: ClosingNames;
  loading: boolean;
  error?: string;
  /** Names of distributors, shown as a column for company staff. Omit for a single distributor. */
  distributorNames?: ReadonlyMap<string, string>;
};

/**
 * The closings of one scope as a table with date, vehicle, rep and status
 * filters. The same table serves the closings page and a distributor's profile tab.
 */
export function ClosingsTable({ rows, names, loading, error, distributorNames }: Props) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<ClosingFilter>(ALL_CLOSINGS);
  const visible = useMemo(() => filterClosings(rows, filter), [rows, filter]);
  const filtered = isFiltering(filter);

  const vehicleOptions = useMemo(
    () =>
      [...new Set(rows.map((row) => row.vehicleId))]
        .map((id) => ({ value: id, label: names.vehicles.get(id) ?? id }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows, names.vehicles],
  );
  const repOptions = useMemo(
    () =>
      [...new Set(rows.map((row) => row.repId))]
        .map((id) => ({ value: id, label: names.reps.get(id) ?? id }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows, names.reps],
  );
  const statusOptions = CLOSING_STATUSES.map((status) => ({
    value: status,
    label: t(CLOSING_STATUS_KEYS[status]),
  }));

  const columns = useMemo<ColumnDef<Closing>[]>(() => {
    const cols: ColumnDef<Closing>[] = [
      {
        id: 'date',
        header: t('closings.col.date'),
        accessorFn: (row) => row.date,
        cell: ({ row }) => (
          <Link
            to={`/closings/${row.original.id}`}
            onClick={(event) => event.stopPropagation()}
            className="font-medium text-neutral-900 hover:underline"
          >
            {row.original.date ? formatDate(row.original.date) : '—'}
          </Link>
        ),
        meta: { exportValue: (row) => row.date },
      },
      {
        id: 'vehicle',
        header: t('closings.col.vehicle'),
        accessorFn: (row) => names.vehicles.get(row.vehicleId) ?? row.vehicleId,
      },
      {
        id: 'rep',
        header: t('closings.col.rep'),
        accessorFn: (row) => names.reps.get(row.repId) ?? row.repId,
      },
    ];
    if (distributorNames) {
      cols.push({
        id: 'distributor',
        header: t('closings.col.distributor'),
        accessorFn: (row) => distributorNames.get(row.distributorId) ?? row.distributorId,
      });
    }
    cols.push(
      {
        id: 'differences',
        header: t('closings.col.differences'),
        accessorFn: (row) => row.differences?.stock.length ?? -1,
        cell: ({ row }) => <DifferenceBadge closing={row.original} />,
        enableGlobalFilter: false,
        meta: { exportValue: () => '' },
      },
      {
        id: 'status',
        header: t('closings.col.status'),
        accessorFn: (row) => t(CLOSING_STATUS_KEYS[row.status]),
        cell: ({ row }) => <ClosingStatusBadge status={row.original.status} />,
      },
    );
    return cols;
  }, [names.vehicles, names.reps, distributorNames]);

  return (
    <DataTable
      columns={columns}
      data={visible}
      loading={loading}
      error={error}
      getRowId={(row) => row.id}
      onRowClick={(row) => navigate(`/closings/${row.id}`)}
      exportFileName="closings"
      emptyTitle={t(filtered ? 'closings.empty.filtered' : 'closings.empty.title')}
      emptyDescription={filtered ? undefined : t('closings.empty.body')}
      toolbar={
        <div
          role="group"
          aria-label={t('closings.filter.label')}
          className="flex flex-wrap items-center gap-2"
        >
          <Input
            type="date"
            aria-label={t('closings.filter.date')}
            value={filter.date}
            onChange={(event) => setFilter({ ...filter, date: event.target.value })}
            className="w-40"
          />
          <Select
            aria-label={t('closings.filter.vehicle')}
            placeholder={t('closings.filter.anyVehicle')}
            options={vehicleOptions}
            value={filter.vehicleId}
            onChange={(event) => setFilter({ ...filter, vehicleId: event.target.value })}
            className="w-44"
          />
          <Select
            aria-label={t('closings.filter.rep')}
            placeholder={t('closings.filter.anyRep')}
            options={repOptions}
            value={filter.repId}
            onChange={(event) => setFilter({ ...filter, repId: event.target.value })}
            className="w-44"
          />
          <Select
            aria-label={t('closings.filter.status')}
            placeholder={t('closings.filter.anyStatus')}
            options={statusOptions}
            value={filter.status === 'all' ? '' : filter.status}
            onChange={(event) =>
              setFilter({
                ...filter,
                status: (event.target.value || 'all') as ClosingStatus | 'all',
              })
            }
            className="w-44"
          />
          {filtered && (
            <Button variant="ghost" size="sm" onClick={() => setFilter(ALL_CLOSINGS)}>
              {t('closings.filter.clear')}
            </Button>
          )}
        </div>
      }
    />
  );
}
