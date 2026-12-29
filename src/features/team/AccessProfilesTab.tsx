import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { deleteAccessProfile } from '../../data/accessApi';
import { apiErrorCode } from '../../data/teamApi';
import { useAccessProfiles, type AccessProfile } from '../../data/useAccessProfiles';
import type { LiveList } from '../../data/useLive';
import { AREAS } from '../../lib/accessAreas';
import { t } from '../../lib/i18n';
import type { TeamUser } from '../../lib/teamUsers';
import { Button, ConfirmDialog, DataTable, useToast } from '../../ui';
import { AccessProfileModal } from './AccessProfileModal';
import { readyRows } from './useTeamData';

type Row = AccessProfile & { people: number; areas: string };

export function AccessProfilesTab({ users }: { users: LiveList<TeamUser> }) {
  const { companyId, role } = useReadySession();
  const state = useAccessProfiles(companyId);
  const toast = useToast();
  const owner = role === 'owner';
  const [editing, setEditing] = useState<AccessProfile | 'new' | null>(null);
  const [removing, setRemoving] = useState<AccessProfile | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo<Row[]>(
    () =>
      readyRows(state).map((profile) => ({
        ...profile,
        people: readyRows(users).filter((user) => user.accessProfileId === profile.id).length,
        areas:
          AREAS.filter((area) => !profile.off.includes(area))
            .map((area) => t(`access.area.${area}`))
            .join(', ') || t('access.none'),
      })),
    [state, users],
  );

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        id: 'name',
        header: t('access.name'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      },
      { id: 'areas', header: t('access.col.areas'), accessorFn: (row) => row.areas },
      { id: 'people', header: t('access.col.people'), accessorFn: (row) => row.people },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          owner ? (
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setEditing(row.original)}>
                {t('access.edit')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setRemoving(row.original)}>
                {t('access.delete')}
              </Button>
            </div>
          ) : null,
      },
    ],
    [owner],
  );

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await deleteAccessProfile(removing.id);
      toast.show(t('access.deleted'), { tone: 'success' });
      setRemoving(null);
    } catch (error) {
      toast.show(
        t(apiErrorCode(error) === 'failed-precondition' ? 'access.inUse' : 'access.error'),
        { tone: 'error' },
      );
    } finally {
      setBusy(false);
    }
  };

  const newButton = owner ? (
    <Button onClick={() => setEditing('new')}>{t('access.new')}</Button>
  ) : undefined;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-500">
          {owner ? t('access.description') : t('access.ownerOnly')}
        </p>
        {newButton}
      </div>
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('access.empty')}
        emptyDescription={t('access.emptyBody')}
        exportFileName="access-profiles"
        getRowId={(row) => row.id}
      />
      {editing !== null && (
        <AccessProfileModal
          profile={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('access.deleteTitle', { name: removing?.name ?? '' })}
        message={t('access.deleteBody')}
        confirmLabel={t('access.delete')}
        destructive
        loading={busy}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}
