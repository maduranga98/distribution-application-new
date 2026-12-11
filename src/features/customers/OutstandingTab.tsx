import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import type { LedgerState } from '../../data/useCustomerLedger';
import { outstandingBills, type OutstandingBill } from '../../lib/customerLedger';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { DataTable } from '../../ui';

/** Bills with an unpaid amount, oldest first. */
export function OutstandingTab({ ledger }: { ledger: LedgerState }) {
  const rows = useMemo(
    () => (ledger.status === 'ready' ? outstandingBills(ledger.sources) : []),
    [ledger],
  );

  const columns = useMemo<ColumnDef<OutstandingBill>[]>(
    () => [
      { id: 'number', header: t('customers.ledger.number'), accessorFn: (row) => row.number },
      {
        id: 'date',
        header: t('customers.ledger.date'),
        accessorFn: (row) => row.date?.getTime() ?? 0,
        cell: ({ row }) => (row.original.date ? formatDate(row.original.date) : '—'),
        meta: { exportValue: (row) => (row.date ? row.date.toISOString().slice(0, 10) : '') },
      },
      {
        id: 'dueDate',
        header: t('customers.outstanding.dueDate'),
        accessorFn: (row) => row.dueDate,
        cell: ({ row }) => (row.original.dueDate ? formatDate(row.original.dueDate) : '—'),
      },
      {
        id: 'age',
        header: t('customers.outstanding.age'),
        accessorFn: (row) => row.ageDays ?? -1,
        cell: ({ row }) =>
          row.original.ageDays === null
            ? '—'
            : t('customers.outstanding.days', { count: row.original.ageDays }),
        meta: { align: 'right', exportValue: (row) => row.ageDays ?? '' },
      },
      {
        id: 'total',
        header: t('customers.outstanding.total'),
        accessorFn: (row) => row.total,
        cell: ({ row }) => formatLkr(row.original.total),
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.total) },
      },
      {
        id: 'due',
        header: t('customers.outstanding.due'),
        accessorFn: (row) => row.due,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{formatLkr(row.original.due)}</span>
        ),
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.due) },
      },
    ],
    [],
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      loading={ledger.status === 'loading'}
      error={ledger.status === 'error' ? ledger.message : undefined}
      emptyTitle={t('customers.outstanding.empty.title')}
      emptyDescription={t('customers.outstanding.empty.body')}
      exportFileName="outstanding-bills"
      getRowId={(row) => row.id}
    />
  );
}
