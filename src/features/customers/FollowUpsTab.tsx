import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { setFollowUpStatus } from '../../data/followUpsWrite';
import { useFollowUps } from '../../data/useFollowUps';
import type { Customer } from '../../lib/customers';
import { formatDate } from '../../lib/dates';
import { FOLLOW_UP_STATUS_KEYS, FOLLOW_UP_TYPE_KEYS, type FollowUp } from '../../lib/followUps';
import { t } from '../../lib/i18n';
import { formatLkr, centsToDecimal } from '../../lib/money';
import { scopeFor } from '../../lib/scope';
import { Badge, Button, DataTable, useToast } from '../../ui';
import { useReadySession } from '../../app/session-context';
import { FollowUpModal } from './FollowUpModal';

const TONE = { open: 'neutral', done: 'success', broken: 'danger' } as const;

/** The follow-ups of one shop: calls, visits and promises, with the ones still open first. */
export function FollowUpsTab({ customer, canWrite }: { customer: Customer; canWrite: boolean }) {
  const session = useReadySession();
  const toast = useToast();
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const rows = useFollowUps(session.companyId, scope, { customerId: customer.id });
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const markDone = async (row: FollowUp) => {
    setBusyId(row.id);
    try {
      await setFollowUpStatus(session.companyId, session.user.uid, row.id, 'done');
    } catch {
      toast.show(t('followUps.error.save'), { tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const columns = useMemo<ColumnDef<FollowUp>[]>(
    () => [
      {
        id: 'dueDate',
        header: t('followUps.field.dueDate'),
        accessorFn: (row) => row.dueDate,
        cell: ({ row }) => (row.original.dueDate ? formatDate(row.original.dueDate) : '—'),
        meta: { exportValue: (row) => row.dueDate },
      },
      {
        id: 'type',
        header: t('followUps.field.type'),
        accessorFn: (row) => t(FOLLOW_UP_TYPE_KEYS[row.type]),
      },
      {
        id: 'promise',
        header: t('followUps.field.promise'),
        accessorFn: (row) => row.promisedAmount ?? 0,
        cell: ({ row }) =>
          row.original.type !== 'promise'
            ? '—'
            : `${row.original.promisedAmount === null ? '' : `${formatLkr(row.original.promisedAmount)} `}${
                row.original.promisedDate ? `· ${formatDate(row.original.promisedDate)}` : ''
              }`.trim(),
        enableGlobalFilter: false,
        meta: {
          align: 'right',
          exportValue: (row) =>
            row.promisedAmount === null ? '' : centsToDecimal(row.promisedAmount),
        },
      },
      { id: 'note', header: t('followUps.field.note'), accessorFn: (row) => row.note },
      {
        id: 'status',
        header: t('followUps.field.status'),
        accessorFn: (row) => t(FOLLOW_UP_STATUS_KEYS[row.status]),
        cell: ({ row }) => (
          <Badge tone={TONE[row.original.status]}>
            {t(FOLLOW_UP_STATUS_KEYS[row.original.status])}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        enableGlobalFilter: false,
        cell: ({ row }) =>
          canWrite && row.original.status !== 'done' ? (
            <Button
              variant="secondary"
              loading={busyId === row.original.id}
              onClick={() => void markDone(row.original)}
            >
              {t('followUps.markDone')}
            </Button>
          ) : null,
        meta: { align: 'right', exportValue: () => '' },
      },
    ],
    // markDone closes over stable session values; busyId drives the loading state of one row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canWrite, busyId],
  );

  const sorted = useMemo(() => {
    if (rows.status !== 'ready') return [];
    const rank = { open: 0, broken: 1, done: 2 } as const;
    return [...rows.rows].sort(
      (a, b) => rank[a.status] - rank[b.status] || a.dueDate.localeCompare(b.dueDate),
    );
  }, [rows]);

  return (
    <div className="flex flex-col gap-4">
      {canWrite && (
        <div className="flex justify-end">
          <Button onClick={() => setAdding(true)}>{t('followUps.add')}</Button>
        </div>
      )}
      <DataTable
        columns={columns}
        data={sorted}
        loading={rows.status === 'loading'}
        error={rows.status === 'error' ? rows.message : undefined}
        getRowId={(row) => row.id}
        emptyTitle={t('followUps.empty.title')}
        emptyDescription={t('followUps.empty.body')}
        exportFileName="follow-ups"
      />
      <FollowUpModal
        companyId={session.companyId}
        uid={session.user.uid}
        customer={adding ? customer : null}
        onClose={() => setAdding(false)}
      />
    </div>
  );
}
