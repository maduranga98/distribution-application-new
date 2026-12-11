import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import type { LedgerState } from '../../data/useCustomerLedger';
import { buildLedger, type LedgerRow } from '../../lib/customerLedger';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { Badge, DataTable } from '../../ui';

const KIND_TONE = {
  opening: 'neutral',
  invoice: 'accent',
  return: 'warning',
  payment: 'success',
} as const;

/** Bills, returns, payments and the opening balance by date, with a running balance. */
export function LedgerTab({ ledger }: { ledger: LedgerState }) {
  // Newest first for reading; each row's balance was worked out oldest first.
  const rows = useMemo(
    () => (ledger.status === 'ready' ? buildLedger(ledger.sources).reverse() : []),
    [ledger],
  );

  const columns = useMemo<ColumnDef<LedgerRow>[]>(
    () => [
      {
        id: 'date',
        header: t('customers.ledger.date'),
        accessorFn: (row) => row.date?.getTime() ?? 0,
        cell: ({ row }) => (row.original.date ? formatDate(row.original.date) : '—'),
        meta: { exportValue: (row) => (row.date ? row.date.toISOString().slice(0, 10) : '') },
      },
      {
        id: 'type',
        header: t('customers.ledger.type'),
        accessorFn: (row) => t(`customers.ledger.kind.${row.kind}`),
        cell: ({ row }) => (
          <Badge tone={KIND_TONE[row.original.kind]}>
            {t(`customers.ledger.kind.${row.original.kind}`)}
          </Badge>
        ),
      },
      { id: 'number', header: t('customers.ledger.number'), accessorFn: (row) => row.number },
      { id: 'note', header: t('customers.ledger.note'), accessorFn: (row) => row.note },
      {
        id: 'debit',
        header: t('customers.ledger.debit'),
        accessorFn: (row) => row.debit,
        cell: ({ row }) => (row.original.debit === 0 ? '' : formatLkr(row.original.debit)),
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.debit) },
      },
      {
        id: 'credit',
        header: t('customers.ledger.credit'),
        accessorFn: (row) => row.credit,
        cell: ({ row }) => (row.original.credit === 0 ? '' : formatLkr(row.original.credit)),
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.credit) },
      },
      {
        id: 'balance',
        header: t('customers.ledger.balance'),
        accessorFn: (row) => row.balance,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{formatLkr(row.original.balance)}</span>
        ),
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.balance) },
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
      emptyTitle={t('customers.ledger.empty.title')}
      emptyDescription={t('customers.ledger.empty.body')}
      exportFileName="customer-ledger"
      getRowId={(row) => row.key}
      pageSize={50}
    />
  );
}
