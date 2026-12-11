import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { assignPriceList } from '../../data/priceListsWrite';
import { useDistributorAssignments, usePriceLists } from '../../data/usePriceLists';
import { t } from '../../lib/i18n';
import type { DistributorAssignment, PriceList } from '../../lib/priceLists';
import { Badge, Button, ConfirmDialog, DataTable, useToast } from '../../ui';

type Pending = { distributor: DistributorAssignment; assign: boolean } | null;

/** Which distributors use this price list. A distributor has at most one list. */
export function PriceListDistributorsTab({
  list,
  canWrite,
}: {
  list: PriceList;
  canWrite: boolean;
}) {
  const session = useReadySession();
  const toast = useToast();
  const assignments = useDistributorAssignments(session.companyId);
  const lists = usePriceLists(session.companyId);
  const [pending, setPending] = useState<Pending>(null);
  const [saving, setSaving] = useState(false);

  const listNames = useMemo(
    () => new Map(lists.status === 'ready' ? lists.rows.map((item) => [item.id, item.name]) : []),
    [lists],
  );
  const rows = useMemo(
    () =>
      assignments.status === 'ready'
        ? [...assignments.rows].sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [assignments],
  );

  const run = async (distributor: DistributorAssignment, assign: boolean) => {
    setSaving(true);
    try {
      await assignPriceList({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        distributors: [distributor],
        priceListId: assign ? list.id : null,
      });
      toast.show(
        t(assign ? 'products.assign.assigned' : 'products.assign.unassigned', {
          name: distributor.name,
        }),
        { tone: 'success' },
      );
    } catch {
      toast.show(t('products.error.save'), { tone: 'error' });
    } finally {
      setSaving(false);
      setPending(null);
    }
  };

  const columns = useMemo<ColumnDef<DistributorAssignment>[]>(
    () => [
      {
        id: 'name',
        header: t('products.assign.col.name'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">
            {row.original.name}{' '}
            {!row.original.active && <Badge>{t('products.status.inactive')}</Badge>}
          </span>
        ),
      },
      { id: 'code', header: t('products.assign.col.code'), accessorFn: (row) => row.code },
      {
        id: 'current',
        header: t('products.assign.col.current'),
        accessorFn: (row) =>
          row.priceListId === ''
            ? t('products.assign.none')
            : (listNames.get(row.priceListId) ?? t('products.assign.unknown')),
        cell: ({ row }) =>
          row.original.priceListId === list.id ? (
            <Badge tone="accent">{t('products.assign.thisList')}</Badge>
          ) : row.original.priceListId === '' ? (
            <span className="text-neutral-400">{t('products.assign.none')}</span>
          ) : (
            (listNames.get(row.original.priceListId) ?? t('products.assign.unknown'))
          ),
      },
      ...(canWrite
        ? [
            {
              id: 'action',
              header: '',
              enableSorting: false,
              enableHiding: false,
              cell: ({ row }) => {
                const own = row.original.priceListId === list.id;
                const other = !own && row.original.priceListId !== '';
                return (
                  <div className="text-right">
                    {own ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving}
                        onClick={() => setPending({ distributor: row.original, assign: false })}
                      >
                        {t('products.assign.remove')}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={saving || !list.active}
                        onClick={() =>
                          other
                            ? setPending({ distributor: row.original, assign: true })
                            : void run(row.original, true)
                        }
                      >
                        {other ? t('products.assign.move') : t('products.assign.assign')}
                      </Button>
                    )}
                  </div>
                );
              },
            } satisfies ColumnDef<DistributorAssignment>,
          ]
        : []),
    ],
    // `run` only closes over stable values and setState functions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listNames, list.id, list.active, canWrite, saving],
  );

  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-xl text-sm text-neutral-600">{t('products.assign.intro')}</p>
      <DataTable
        columns={columns}
        data={rows}
        loading={assignments.status === 'loading'}
        error={assignments.status === 'error' ? assignments.message : undefined}
        emptyTitle={t('products.assign.empty.title')}
        emptyDescription={t('products.assign.empty.body')}
        exportFileName="price-list-distributors"
        getRowId={(row) => row.id}
      />
      <ConfirmDialog
        open={pending !== null}
        title={
          pending?.assign
            ? t('products.assign.moveTitle', { name: pending.distributor.name })
            : t('products.assign.removeTitle', { name: pending?.distributor.name ?? '' })
        }
        message={
          pending?.assign
            ? t('products.assign.moveBody', {
                from:
                  listNames.get(pending.distributor.priceListId) ?? t('products.assign.unknown'),
                to: list.name,
              })
            : t('products.assign.removeBody')
        }
        confirmLabel={pending?.assign ? t('products.assign.move') : t('products.assign.remove')}
        destructive={!pending?.assign}
        loading={saving}
        onConfirm={() => {
          if (pending) void run(pending.distributor, pending.assign);
        }}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
