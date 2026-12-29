import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link } from 'react-router-dom';
import { useCan } from '../../app/useCan';
import type { Role } from '../../lib/access';
import { resetUserPassword, setUserActive } from '../../data/teamApi';
import { useUserSignIns } from '../../data/useUserSignIns';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import {
  canManageUser,
  filterUsers,
  loginLabel,
  type TeamUser,
  type UserFilter,
} from '../../lib/teamUsers';
import { Badge, Button, ConfirmDialog, DataTable, Popover, Select, useToast } from '../../ui';
import { teamErrorMessage } from './errors';
import { roleLabel } from './labels';
import { TemporaryPasswordModal, type Credentials } from './TemporaryPasswordModal';
import { UserFormModal } from './UserFormModal';
import { firstError, isLoading, readyRows, type TeamData } from './useTeamData';
import { useTeamContext } from './useTeamContext';

type Pending =
  | { kind: 'reset'; user: TeamUser }
  | { kind: 'deactivate'; user: TeamUser }
  | { kind: 'reactivate'; user: TeamUser };

type Props = {
  data: TeamData;
  /** The roles this list shows and can create. */
  roles?: readonly Role[];
};

const ALL_ROLES: readonly Role[] = ['owner', 'manager', 'store', 'distributor', 'rep'];

export function UsersTab({ data, roles = ALL_ROLES }: Props) {
  const { actor } = useTeamContext();
  const canCreate = useCan('user.create');
  const toast = useToast();
  const users = readyRows(data.users);
  const vehicles = readyRows(data.vehicles);
  const [filter, setFilter] = useState<UserFilter>({ role: 'all', status: 'all' });
  const [editing, setEditing] = useState<TeamUser | null>(null);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [credentials, setCredentials] = useState<{ value: Credentials; title: string } | null>(
    null,
  );

  const signIns = useUserSignIns(data.users.status === 'ready', String(users.length));
  const vehicleNames = useMemo(
    () => new Map(vehicles.map((vehicle) => [vehicle.id, vehicle.registrationNo])),
    [vehicles],
  );
  const listed = useMemo(() => users.filter((user) => roles.includes(user.role)), [users, roles]);
  const filtered = useMemo(() => filterUsers(listed, filter), [listed, filter]);
  const hasReps = roles.includes('rep');
  const hasDistributorRoles = hasReps || roles.includes('distributor');

  const columns = useMemo<ColumnDef<TeamUser>[]>(
    () => [
      {
        id: 'name',
        header: t('team.users.col.name'),
        accessorFn: (row) => row.displayName,
        cell: ({ row }) =>
          row.original.role === 'rep' ? (
            <Link
              to={`/team/reps/${row.original.uid}?tab=shortages`}
              onClick={(event) => event.stopPropagation()}
              aria-label={`${row.original.displayName}: ${t('shortages.rep.openLink')}`}
              className="font-medium text-neutral-900 hover:underline"
            >
              {row.original.displayName}
            </Link>
          ) : (
            <span className="font-medium text-neutral-900">{row.original.displayName}</span>
          ),
      },
      {
        id: 'role',
        header: t('team.users.col.role'),
        accessorFn: (row) => roleLabel(row.role),
        cell: ({ row }) => <Badge tone="neutral">{roleLabel(row.original.role)}</Badge>,
      },
      {
        id: 'login',
        header: t('team.users.col.login'),
        accessorFn: (row) => loginLabel(row),
        cell: ({ row }) => (
          <span className={row.original.role === 'rep' ? 'font-mono' : undefined}>
            {loginLabel(row.original)}
          </span>
        ),
      },
      // Someone who can only see one distributor does not need it repeated on every row.
      ...(data.distributors.fixedId || !hasDistributorRoles
        ? []
        : [
            {
              id: 'distributor',
              header: t('team.users.col.distributor'),
              accessorFn: (row) =>
                row.distributorId
                  ? (data.distributors.names.get(row.distributorId) ?? row.distributorId)
                  : '',
              cell: ({ row }) =>
                (row.original.distributorId &&
                  (data.distributors.names.get(row.original.distributorId) ??
                    row.original.distributorId)) ||
                '—',
            } satisfies ColumnDef<TeamUser>,
          ]),
      ...(hasReps
        ? [
            {
              id: 'vehicle',
              header: t('team.users.col.vehicle'),
              accessorFn: (row) => (row.vehicleId ? (vehicleNames.get(row.vehicleId) ?? '') : ''),
              cell: ({ getValue }) => (getValue() as string) || '—',
            } satisfies ColumnDef<TeamUser>,
          ]
        : []),
      {
        id: 'lastSignIn',
        header: t('team.users.col.lastSignIn'),
        accessorFn: (row) => {
          if (signIns.status !== 'ready') return '';
          const at = signIns.signIns.get(row.uid);
          return at ? at.toISOString() : '';
        },
        cell: ({ row }) => {
          if (signIns.status === 'loading') return <span className="text-neutral-400">…</span>;
          if (signIns.status === 'error') return '—';
          const at = signIns.signIns.get(row.original.uid);
          return at ? formatDateTime(at) : t('team.users.never');
        },
        meta: {
          exportValue: (row) =>
            signIns.status === 'ready' ? (signIns.signIns.get(row.uid)?.toISOString() ?? '') : '',
        },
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
        id: 'actions',
        header: '',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => {
          const target = row.original;
          if (!canManageUser(actor, target)) return null;
          return (
            <div className="flex justify-end" onClick={(event) => event.stopPropagation()}>
              <Popover
                trigger={(props) => (
                  <Button variant="ghost" size="sm" aria-label={t('team.users.actions')} {...props}>
                    {t('team.users.actions')}
                  </Button>
                )}
              >
                {(close) => (
                  <div className="flex flex-col">
                    {[
                      { label: t('team.users.edit'), run: () => setEditing(target) },
                      {
                        label: t('team.users.resetPassword'),
                        run: () => setPending({ kind: 'reset', user: target }),
                      },
                      target.active
                        ? {
                            label: t('team.users.deactivate'),
                            run: () => setPending({ kind: 'deactivate', user: target }),
                          }
                        : {
                            label: t('team.users.reactivate'),
                            run: () => setPending({ kind: 'reactivate', user: target }),
                          },
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          close();
                          item.run();
                        }}
                        className="rounded-lg px-3 py-2 text-left text-sm text-neutral-800 hover:bg-neutral-100"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </Popover>
            </div>
          );
        },
      },
    ],
    [
      actor,
      data.distributors.names,
      data.distributors.fixedId,
      vehicleNames,
      signIns,
      hasReps,
      hasDistributorRoles,
    ],
  );

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const { user } = pending;
      if (pending.kind === 'reset') {
        const result = await resetUserPassword(user.uid);
        setPending(null);
        setCredentials({
          title: t('team.password.resetTitle'),
          value: {
            login: loginLabel(user),
            name: user.displayName,
            temporaryPassword: result.temporaryPassword,
          },
        });
      } else {
        const active = pending.kind === 'reactivate';
        await setUserActive(user.uid, active);
        setPending(null);
        toast.show(active ? t('team.users.reactivated') : t('team.users.deactivated'), {
          tone: 'success',
        });
      }
    } catch (caught) {
      toast.show(teamErrorMessage(caught, t('team.error.action')), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const confirmCopy = (() => {
    if (!pending) return { title: '', message: '', label: '' };
    const name = pending.user.displayName;
    switch (pending.kind) {
      case 'reset':
        return {
          title: t('team.users.resetTitle', { name }),
          message: t('team.users.resetBody'),
          label: t('team.users.resetConfirm'),
        };
      case 'deactivate':
        return {
          title: t('team.users.deactivateTitle', { name }),
          message: t('team.users.deactivateBody'),
          label: t('team.users.deactivate'),
        };
      case 'reactivate':
        return {
          title: t('team.users.reactivateTitle', { name }),
          message: t('team.users.reactivateBody'),
          label: t('team.users.reactivate'),
        };
    }
  })();

  const newButton = canCreate ? (
    <Button onClick={() => setCreating(true)}>{t('team.users.new')}</Button>
  ) : undefined;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-500">{t('team.users.description')}</p>
        {newButton}
      </div>
      <DataTable
        columns={columns}
        data={filtered}
        loading={isLoading(data.users)}
        error={firstError(data.users)}
        emptyTitle={listed.length === 0 ? t('team.users.empty.title') : t('table.noResults')}
        emptyDescription={listed.length === 0 ? t('team.users.empty.body') : undefined}
        emptyAction={listed.length === 0 ? newButton : undefined}
        exportFileName="team-users"
        getRowId={(row) => row.uid}
        toolbar={
          <>
            <div className={roles.length > 1 ? 'w-40' : 'hidden'}>
              <Select
                aria-label={t('team.users.filter.role')}
                value={filter.role}
                onChange={(event) =>
                  setFilter({ ...filter, role: event.target.value as UserFilter['role'] })
                }
                options={[
                  { value: 'all', label: t('team.users.filter.allRoles') },
                  ...roles.map((role) => ({
                    value: role,
                    label: roleLabel(role),
                  })),
                ]}
              />
            </div>
            <div className="w-40">
              <Select
                aria-label={t('team.users.filter.status')}
                value={filter.status}
                onChange={(event) =>
                  setFilter({ ...filter, status: event.target.value as UserFilter['status'] })
                }
                options={[
                  { value: 'all', label: t('team.users.filter.allStatuses') },
                  { value: 'active', label: t('team.status.active') },
                  { value: 'inactive', label: t('team.status.inactive') },
                ]}
              />
            </div>
          </>
        }
      />
      <UserFormModal
        open={creating || editing !== null}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        user={editing}
        data={data}
        roles={roles}
        onCreated={(value) => setCredentials({ title: t('team.password.createdTitle'), value })}
      />
      <ConfirmDialog
        open={pending !== null}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.label}
        destructive={pending?.kind === 'deactivate'}
        loading={busy}
        onConfirm={() => void confirm()}
        onCancel={() => setPending(null)}
      />
      <TemporaryPasswordModal
        credentials={credentials?.value ?? null}
        title={credentials?.title ?? ''}
        onClose={() => setCredentials(null)}
      />
    </>
  );
}
