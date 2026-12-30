import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { usePlanCustomers, useShopContacts } from '../../data/useVisitDay';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { basisPoints } from '../../lib/stats';
import { planDay, routesOn, type RepDay } from '../../lib/visits';
import { DataTable, Input } from '../../ui';
import { ProgressBar } from '../reports/ProgressBar';
import { firstError, isLoading, readyRows, type TeamData } from '../team/useTeamData';
import { StopsDrawer } from './StopsDrawer';

type Row = RepDay & { name: string };

/** Each rep's route of one day, with what was visited and what was not. */
export function VisitsTab({ data }: { data: TeamData }) {
  const today = todayColombo();
  const [date, setDate] = useState(today);
  const [openRep, setOpenRep] = useState<string | null>(null);
  const routes = readyRows(data.routes);
  const routeIds = useMemo(() => routesOn(routes, date).map((route) => route.id), [routes, date]);
  const customers = usePlanCustomers(data.companyId, data.scope, routeIds);
  const contacts = useShopContacts(data.companyId, data.scope, date);
  const past = date < today;

  const rows = useMemo<Row[]>(() => {
    if (customers.status !== 'ready' || contacts.status !== 'ready') return [];
    const names = new Map(readyRows(data.users).map((user) => [user.uid, user.displayName]));
    return planDay(date, readyRows(data.routes), customers.value, contacts.rows).map((day) => ({
      ...day,
      name: names.get(day.repId) ?? day.repId,
    }));
  }, [customers, contacts, data.users, data.routes, date]);

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        id: 'rep',
        header: t('routes.visits.col.rep'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{row.original.name}</span>
        ),
      },
      {
        id: 'routes',
        header: t('routes.visits.col.routes'),
        accessorFn: (row) => row.routeNames.join(', '),
      },
      {
        id: 'progress',
        header: t('routes.visits.col.progress'),
        accessorFn: (row) => row.visited,
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <span className="w-16 tabular-nums">
              {t('routes.visits.progress', {
                done: row.original.visited,
                total: row.original.stops.length,
              })}
            </span>
            {row.original.stops.length > 0 && (
              <ProgressBar
                bp={basisPoints(row.original.visited, row.original.stops.length)}
                label={t('routes.visits.col.progress')}
              />
            )}
          </div>
        ),
      },
      {
        id: 'left',
        header: past ? t('routes.visits.col.missed') : t('routes.visits.col.toVisit'),
        accessorFn: (row) => row.stops.length - row.visited,
      },
      {
        id: 'unproven',
        header: t('routes.visits.col.unproven'),
        accessorFn: (row) => row.unproven,
      },
    ],
    [past],
  );

  const error =
    firstError(data.routes, data.users, contacts) ??
    (customers.status === 'error' ? customers.message : undefined);
  const open = rows.find((row) => row.repId === openRep) ?? null;

  return (
    <>
      <DataTable
        columns={columns}
        data={rows}
        loading={isLoading(data.routes, data.users, contacts) || customers.status === 'loading'}
        error={error}
        emptyTitle={t('routes.visits.empty.title')}
        emptyDescription={t('routes.visits.empty.body')}
        getRowId={(row) => row.repId}
        onRowClick={(row) => setOpenRep(row.repId)}
        toolbar={
          <Input
            type="date"
            aria-label={t('routes.visits.date')}
            className="w-auto"
            value={date}
            max={today}
            onChange={(event) => setDate(event.target.value || today)}
          />
        }
      />
      <p className="mt-3 text-xs text-neutral-500">{t('routes.visits.basis')}</p>
      <StopsDrawer
        day={open}
        title={open?.name ?? ''}
        past={past}
        onClose={() => setOpenRep(null)}
      />
    </>
  );
}
