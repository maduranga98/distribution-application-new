import { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { StoreBlockedError, setStoreActive } from '../../data/storesWrite';
import { useStoreList } from '../../data/useStores';
import { t } from '../../lib/i18n';
import { filterStores, sortStores, type Store, type StoreStatusFilter } from '../../lib/stores';
import { Badge, Button, ConfirmDialog, DataTable, PageHeader, Select, useToast } from '../../ui';
import { StoreFormModal } from './StoreFormModal';

type Dialog = { kind: 'form'; store: Store | null } | { kind: 'deactivate'; store: Store } | null;

function StatusBadge({ store }: { store: Store }) {
  return (
    <span className="flex items-center gap-2">
      {store.active ? (
        <Badge tone="success">{t('stores.status.active')}</Badge>
      ) : (
        <Badge>{t('stores.status.inactive')}</Badge>
      )}
      {store.isDefault && <Badge tone="accent">{t('stores.default')}</Badge>}
    </span>
  );
}

export function StoresPage() {
  const session = useReadySession();
  const toast = useToast();
  const canWrite = useCan('masterData.write');
  const state = useStoreList(session.companyId);
  const [status, setStatus] = useState<StoreStatusFilter>('all');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);

  const all = useMemo(() => (state.status === 'ready' ? state.rows : []), [state]);
  const rows = useMemo(() => sortStores(filterStores(all, status)), [all, status]);

  const toggleActive = useCallback(
    async (store: Store, active: boolean) => {
      setBusy(true);
      try {
        await setStoreActive({
          companyId: session.companyId,
          actor: {
            uid: session.user.uid,
            email: session.user.email,
            displayName: session.user.displayName,
            role: session.role,
          },
          mode: session.company.mode,
          store,
          active,
        });
        toast.show(t(active ? 'stores.reactivated' : 'stores.deactivated'), { tone: 'success' });
        setDialog(null);
      } catch (caught) {
        if (caught instanceof StoreBlockedError) {
          toast.show(
            t(caught.blocker === 'default' ? 'stores.blocked.default' : 'stores.blocked.hasStock'),
            { tone: 'error' },
          );
        } else {
          toast.show(t('stores.error.save'), { tone: 'error' });
        }
        setDialog(null);
      } finally {
        setBusy(false);
      }
    },
    [session, toast],
  );

  const columns = useMemo<ColumnDef<Store>[]>(
    () => [
      {
        id: 'name',
        header: t('stores.col.name'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{row.original.name}</span>
        ),
      },
      { id: 'code', header: t('stores.col.code'), accessorFn: (row) => row.code },
      {
        id: 'address',
        header: t('stores.col.address'),
        accessorFn: (row) => row.address,
        cell: ({ row }) => row.original.address || '—',
      },
      {
        id: 'manager',
        header: t('stores.col.manager'),
        accessorFn: (row) => row.managerName,
        cell: ({ row }) => row.original.managerName || '—',
      },
      {
        id: 'status',
        header: t('stores.col.status'),
        accessorFn: (row) => (row.active ? t('stores.status.active') : t('stores.status.inactive')),
        cell: ({ row }) => <StatusBadge store={row.original} />,
      },
      {
        id: 'stock',
        header: t('stores.col.stock'),
        enableSorting: false,
        enableGlobalFilter: false,
        cell: ({ row }) => (
          <Link
            to={`/stock?location=${encodeURIComponent(`store_${row.original.id}`)}`}
            onClick={(event) => event.stopPropagation()}
            className="text-accent-700 hover:underline"
          >
            {t('stores.viewStock')}
          </Link>
        ),
      },
      ...(canWrite
        ? [
            {
              id: 'actions',
              header: '',
              enableSorting: false,
              enableHiding: false,
              enableGlobalFilter: false,
              cell: ({ row }: { row: { original: Store } }) => {
                const store = row.original;
                if (store.isDefault) return null;
                return (
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        if (store.active) setDialog({ kind: 'deactivate', store });
                        else void toggleActive(store, true);
                      }}
                    >
                      {store.active ? t('stores.deactivate') : t('stores.reactivate')}
                    </Button>
                  </div>
                );
              },
            } satisfies ColumnDef<Store>,
          ]
        : []),
    ],
    [canWrite, toggleActive],
  );

  const newButton = canWrite ? (
    <Button onClick={() => setDialog({ kind: 'form', store: null })}>{t('stores.new')}</Button>
  ) : undefined;
  const empty = state.status === 'ready' && all.length === 0;

  return (
    <>
      <PageHeader
        title={t('stores.title')}
        description={t('stores.description')}
        actions={newButton}
      />
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={empty ? t('stores.empty.title') : t('table.noResults')}
        emptyDescription={empty ? t('stores.empty.body') : undefined}
        emptyAction={empty ? newButton : undefined}
        exportFileName="stores"
        getRowId={(row) => row.id}
        onRowClick={canWrite ? (row) => setDialog({ kind: 'form', store: row }) : undefined}
        toolbar={
          <div className="w-36">
            <Select
              aria-label={t('stores.filter.status')}
              value={status}
              onChange={(event) => setStatus(event.target.value as StoreStatusFilter)}
              options={[
                { value: 'all', label: t('stores.filter.all') },
                { value: 'active', label: t('stores.status.active') },
                { value: 'inactive', label: t('stores.status.inactive') },
              ]}
            />
          </div>
        }
      />

      <StoreFormModal
        open={dialog?.kind === 'form'}
        onClose={() => setDialog(null)}
        store={dialog?.kind === 'form' ? dialog.store : null}
      />
      <ConfirmDialog
        open={dialog?.kind === 'deactivate'}
        title={t('stores.deactivateTitle', {
          name: dialog?.kind === 'deactivate' ? dialog.store.name : '',
        })}
        message={t('stores.deactivateBody')}
        confirmLabel={t('stores.deactivate')}
        destructive
        loading={busy}
        onConfirm={() => dialog?.kind === 'deactivate' && void toggleActive(dialog.store, false)}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}
