import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { useDistributorUsers, type DistributorUser } from '../../data/useDistributorUsers';
import { isRole } from '../../lib/access';
import { t } from '../../lib/i18n';
import { signInName } from '../../lib/signInName';
import { Badge, Button, DataTable } from '../../ui';

type Props = {
  distributorId: string;
  /** Whether this distributor can take a new login (it must be active). */
  canCreate: boolean;
  /** Whether the signed-in user's role may create logins. */
  allowed: boolean;
  onCreate: () => void;
};

export function UsersTab({ distributorId, canCreate, allowed, onCreate }: Props) {
  const { companyId } = useReadySession();
  const state = useDistributorUsers(companyId, distributorId);
  const columns = useMemo<ColumnDef<DistributorUser>[]>(
    () => [
      {
        id: 'name',
        header: t('distributors.users.name'),
        accessorFn: (row) => row.displayName,
        cell: ({ row }) => <span className="font-medium">{row.original.displayName}</span>,
      },
      {
        id: 'email',
        header: t('distributors.users.email'),
        accessorFn: (row) => signInName(row.email),
      },
      {
        id: 'role',
        header: t('distributors.users.role'),
        accessorFn: (row) => (isRole(row.role) ? t(`role.${row.role}`) : row.role),
      },
      {
        id: 'status',
        header: t('distributors.users.status'),
        accessorFn: (row) =>
          row.active ? t('distributors.users.active') : t('distributors.users.disabled'),
        cell: ({ row }) => (
          <Badge tone={row.original.active ? 'success' : 'neutral'}>
            {row.original.active
              ? t('distributors.users.active')
              : t('distributors.users.disabled')}
          </Badge>
        ),
      },
    ],
    [],
  );

  const createButton = allowed ? (
    <Button onClick={onCreate} disabled={!canCreate}>
      {t('distributors.users.create')}
    </Button>
  ) : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-neutral-900">
            {t('distributors.users.title')}
          </h2>
          <p className="text-sm text-neutral-500">
            {canCreate
              ? t('distributors.users.description')
              : t('distributors.users.inactiveDistributor')}
          </p>
        </div>
        {createButton}
      </div>
      <DataTable
        columns={columns}
        data={state.status === 'ready' ? state.users : []}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('distributors.users.empty')}
        emptyDescription={t('distributors.users.emptyBody')}
        exportFileName="distributor-users"
        getRowId={(row) => row.uid}
      />
    </div>
  );
}
