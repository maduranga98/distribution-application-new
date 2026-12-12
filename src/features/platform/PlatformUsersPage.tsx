import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useAuth } from '../../app/auth-context';
import { setPlatformUserActive } from '../../data/platformApi';
import { usePlatformUsers } from '../../data/usePlatformUsers';
import { t } from '../../lib/i18n';
import type { PlatformUser } from '../../lib/platform';
import { Badge, Button, ConfirmDialog, DataTable, PageHeader, useToast } from '../../ui';
import { platformErrorMessage } from './errors';
import { dateText } from './format';
import { PlatformUserModal } from './PlatformUserModal';

function buildColumns(
  selfUid: string | null,
  onToggle: (user: PlatformUser) => void,
): ColumnDef<PlatformUser>[] {
  return [
    {
      id: 'name',
      header: t('platform.users.col.name'),
      accessorFn: (row) => row.displayName,
      cell: ({ row }) => (
        <span className="font-medium text-neutral-900">
          {row.original.displayName}
          {row.original.uid === selfUid && (
            <Badge tone="accent" className="ml-2">
              {t('platform.users.you')}
            </Badge>
          )}
        </span>
      ),
    },
    { id: 'email', header: t('platform.users.col.email'), accessorFn: (row) => row.email },
    {
      id: 'status',
      header: t('platform.users.col.status'),
      accessorFn: (row) =>
        row.active ? t('platform.users.status.active') : t('platform.users.status.disabled'),
      cell: ({ row }) => (
        <Badge tone={row.original.active ? 'success' : 'neutral'}>
          {row.original.active
            ? t('platform.users.status.active')
            : t('platform.users.status.disabled')}
        </Badge>
      ),
    },
    {
      id: 'added',
      header: t('platform.users.col.added'),
      accessorFn: (row) => row.createdAt?.getTime() ?? 0,
      cell: ({ row }) => dateText(row.original.createdAt),
      meta: { exportValue: (row) => dateText(row.createdAt) },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) =>
        row.original.uid === selfUid ? null : (
          <Button variant="ghost" size="sm" onClick={() => onToggle(row.original)}>
            {row.original.active ? t('platform.users.disable') : t('platform.users.enable')}
          </Button>
        ),
    },
  ];
}

/** The people who can sign in to the console. Platform admins are created here, never by signing up. */
export function PlatformUsersPage() {
  const { user } = useAuth();
  const toast = useToast();
  const state = usePlatformUsers();
  const [adding, setAdding] = useState(false);
  const [target, setTarget] = useState<PlatformUser | null>(null);
  const [busy, setBusy] = useState(false);

  const columns = useMemo(() => buildColumns(user?.uid ?? null, setTarget), [user?.uid]);
  const users = state.status === 'ready' ? state.value : [];

  const confirm = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await setPlatformUserActive(target.uid, !target.active);
      toast.show(t('platform.users.changed'), { tone: 'success' });
      setTarget(null);
    } catch (error) {
      toast.show(platformErrorMessage(error, 'error.generic'), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const addButton = <Button onClick={() => setAdding(true)}>{t('platform.users.add')}</Button>;

  return (
    <>
      <PageHeader
        title={t('platform.users.title')}
        description={t('platform.users.description')}
        actions={addButton}
      />
      <DataTable
        columns={columns}
        data={users}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('platform.users.empty.title')}
        emptyDescription={t('platform.users.empty.body')}
        emptyAction={addButton}
        getRowId={(row) => row.uid}
        exportFileName="platform-users"
      />
      <PlatformUserModal open={adding} onClose={() => setAdding(false)} />
      <ConfirmDialog
        open={target !== null}
        title={
          target?.active
            ? t('platform.users.disableTitle', { name: target.displayName || target.email })
            : t('platform.users.enableTitle', { name: target?.displayName || target?.email || '' })
        }
        message={target?.active ? t('platform.users.disableBody') : t('platform.users.enableBody')}
        confirmLabel={target?.active ? t('platform.users.disable') : t('platform.users.enable')}
        destructive={target?.active ?? false}
        loading={busy}
        onConfirm={() => void confirm()}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
