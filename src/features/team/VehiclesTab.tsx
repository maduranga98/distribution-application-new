import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useCan } from '../../app/useCan';
import { t } from '../../lib/i18n';
import type { Vehicle } from '../../lib/vehicles';
import { Badge, Button, DataTable } from '../../ui';
import { vehicleTypeLabel } from './labels';
import { VehicleFormModal } from './VehicleFormModal';
import { firstError, isLoading, readyRows, type TeamData } from './useTeamData';

type Props = { data: TeamData };

export function VehiclesTab({ data }: Props) {
  const canWrite = useCan('vehicle.write');
  const vehicles = readyRows(data.vehicles);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [creating, setCreating] = useState(false);

  const repNames = useMemo(
    () => new Map(readyRows(data.users).map((user) => [user.uid, user.displayName])),
    [data.users],
  );

  const columns = useMemo<ColumnDef<Vehicle>[]>(
    () => [
      {
        id: 'registration',
        header: t('team.vehicles.col.registration'),
        accessorFn: (row) => row.registrationNo,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{row.original.registrationNo}</span>
        ),
      },
      {
        id: 'type',
        header: t('team.vehicles.col.type'),
        accessorFn: (row) => vehicleTypeLabel(row.type),
      },
      {
        id: 'capacity',
        header: t('team.vehicles.col.capacity'),
        accessorFn: (row) => row.capacityKg,
        cell: ({ row }) => `${row.original.capacityKg.toLocaleString('en-LK')} kg`,
        meta: { align: 'right', exportValue: (row) => row.capacityKg },
      },
      {
        id: 'distributor',
        header: t('team.vehicles.col.distributor'),
        accessorFn: (row) =>
          row.distributorId
            ? (data.distributors.names.get(row.distributorId) ?? row.distributorId)
            : '',
      },
      {
        id: 'rep',
        header: t('team.vehicles.col.rep'),
        accessorFn: (row) => (row.repId ? (repNames.get(row.repId) ?? row.repId) : ''),
        cell: ({ getValue }) => getValue<string>() || '—',
      },
      {
        id: 'location',
        header: t('team.vehicles.col.location'),
        accessorFn: (row) => row.locationId,
        cell: ({ row }) => (
          <span className="font-mono text-xs text-neutral-500" title={row.original.locationId}>
            {row.original.locationId.slice(0, 8)}
          </span>
        ),
      },
      {
        id: 'status',
        header: t('team.users.col.status'),
        accessorFn: (row) => (row.active ? t('team.status.active') : t('team.status.inactive')),
        cell: ({ row }) => (
          <Badge tone={row.original.active ? 'success' : 'neutral'}>
            {row.original.active ? t('team.status.active') : t('team.status.inactive')}
          </Badge>
        ),
      },
    ],
    [data.distributors.names, repNames],
  );

  const newButton = canWrite ? (
    <Button onClick={() => setCreating(true)}>{t('team.vehicles.new')}</Button>
  ) : undefined;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-500">{t('team.vehicles.description')}</p>
        {newButton}
      </div>
      <DataTable
        columns={columns}
        data={vehicles}
        loading={isLoading(data.vehicles)}
        error={firstError(data.vehicles)}
        emptyTitle={t('team.vehicles.empty.title')}
        emptyDescription={t('team.vehicles.empty.body')}
        emptyAction={newButton}
        exportFileName="vehicles"
        getRowId={(row) => row.id}
        onRowClick={canWrite ? (row) => setEditing(row) : undefined}
      />
      <VehicleFormModal
        open={creating || editing !== null}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        vehicle={editing}
        data={data}
      />
    </>
  );
}
