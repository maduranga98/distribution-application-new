import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useCan } from '../../app/useCan';
import { t } from '../../lib/i18n';
import type { Route } from '../../lib/routes';
import { Badge, Button, DataTable } from '../../ui';
import { weekdayLabel } from './labels';
import { RouteCustomersModal } from './RouteCustomersModal';
import { RouteFormModal } from './RouteFormModal';
import { firstError, isLoading, readyRows, type TeamData } from './useTeamData';

type Props = { data: TeamData };

export function RoutesTab({ data }: Props) {
  const canWrite = useCan('route.write');
  const routes = readyRows(data.routes);
  const [editing, setEditing] = useState<Route | null>(null);
  const [creating, setCreating] = useState(false);
  const [ordering, setOrdering] = useState<Route | null>(null);

  const repNames = useMemo(
    () => new Map(readyRows(data.users).map((user) => [user.uid, user.displayName])),
    [data.users],
  );

  const routeNames = useMemo(
    () => new Map(routes.map((route) => [route.id, route.name])),
    [routes],
  );

  const columns = useMemo<ColumnDef<Route>[]>(
    () => [
      {
        id: 'name',
        header: t('team.routes.col.name'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{row.original.name}</span>
        ),
      },
      {
        id: 'code',
        header: t('team.routes.col.code'),
        accessorFn: (row) => row.code,
        cell: ({ row }) => <span className="font-mono">{row.original.code}</span>,
      },
      {
        id: 'distributor',
        header: t('team.routes.col.distributor'),
        accessorFn: (row) =>
          row.distributorId
            ? (data.distributors.names.get(row.distributorId) ?? row.distributorId)
            : '',
      },
      { id: 'area', header: t('team.routes.col.area'), accessorFn: (row) => row.area },
      {
        id: 'reps',
        header: t('team.routes.col.reps'),
        accessorFn: (row) => row.repIds.map((id) => repNames.get(id) ?? id).join(', '),
        cell: ({ getValue }) => getValue<string>() || '—',
      },
      {
        id: 'days',
        header: t('team.routes.col.days'),
        accessorFn: (row) => row.visitDays.map(weekdayLabel).join(', '),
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
      {
        id: 'order',
        header: '',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => (
          <div className="flex justify-end" onClick={(event) => event.stopPropagation()}>
            <Button variant="secondary" size="sm" onClick={() => setOrdering(row.original)}>
              {t('team.routes.customers.open')}
            </Button>
          </div>
        ),
      },
    ],
    [data.distributors.names, repNames],
  );

  const newButton = canWrite ? (
    <Button onClick={() => setCreating(true)}>{t('team.routes.new')}</Button>
  ) : undefined;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-500">{t('team.routes.description')}</p>
        {newButton}
      </div>
      <DataTable
        columns={columns}
        data={routes}
        loading={isLoading(data.routes)}
        error={firstError(data.routes)}
        emptyTitle={t('team.routes.empty.title')}
        emptyDescription={t('team.routes.empty.body')}
        emptyAction={newButton}
        exportFileName="routes"
        getRowId={(row) => row.id}
        onRowClick={canWrite ? (row) => setEditing(row) : undefined}
      />
      <RouteFormModal
        open={creating || editing !== null}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        route={editing}
        data={data}
      />
      <RouteCustomersModal
        route={ordering}
        routeNames={routeNames}
        onClose={() => setOrdering(null)}
      />
    </>
  );
}
