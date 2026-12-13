import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link } from 'react-router-dom';
import { useCheques } from '../../data/usePayments';
import { bounceChargeTotal, bounceHistory } from '../../lib/cheques';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import type { Payment } from '../../lib/payments';
import type { Scope } from '../../lib/scope';
import { Card, DataTable } from '../../ui';

type Props = { companyId: string; scope: Scope | null; customerId: string };

/** A shop's bounced cheques and the fees charged for them, from the cheques hook the register uses. */
export function BouncesTab({ companyId, scope, customerId }: Props) {
  const cheques = useCheques(companyId, scope);
  const rows = useMemo(
    () => (cheques.status === 'ready' ? bounceHistory(cheques.rows, customerId) : []),
    [cheques, customerId],
  );
  const fees = bounceChargeTotal(rows);

  const columns = useMemo<ColumnDef<Payment>[]>(
    () => [
      {
        id: 'bouncedAt',
        header: t('customers.bounces.col.date'),
        accessorFn: (row) => row.bouncedAt || row.chequeDate,
        cell: ({ row }) => {
          const date = row.original.bouncedAt || row.original.chequeDate;
          return date ? formatDate(date) : '—';
        },
        enableGlobalFilter: false,
      },
      {
        id: 'chequeNo',
        header: t('cheques.col.number'),
        accessorFn: (row) => row.chequeNo,
        cell: ({ row }) => (
          <Link
            to={`/payments/${row.original.id}`}
            className="font-medium text-neutral-900 hover:underline"
          >
            {row.original.chequeNo || '—'}
          </Link>
        ),
      },
      { id: 'bank', header: t('cheques.col.bank'), accessorFn: (row) => row.bank },
      { id: 'reason', header: t('payments.detail.reason'), accessorFn: (row) => row.statusReason },
      {
        id: 'amount',
        header: t('cheques.col.amount'),
        accessorFn: (row) => row.amount,
        cell: ({ row }) => formatLkr(row.original.amount),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.amount) },
      },
      {
        id: 'charge',
        header: t('customers.bounces.col.charge'),
        accessorFn: (row) => row.bounceCharge,
        cell: ({ row }) =>
          row.original.bounceCharge > 0 ? formatLkr(row.original.bounceCharge) : '—',
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.bounceCharge) },
      },
    ],
    [],
  );

  return (
    <div className="flex flex-col gap-3">
      {cheques.status === 'ready' && rows.length > 0 && (
        <p className="text-sm text-neutral-500" role="status">
          {t('customers.bounces.summary', { count: rows.length, fees: formatLkr(fees) })}
        </p>
      )}
      <Card flush>
        <DataTable
          columns={columns}
          data={rows}
          loading={cheques.status === 'loading'}
          error={cheques.status === 'error' ? cheques.message : undefined}
          getRowId={(row) => row.id}
          exportFileName="bounced-cheques"
          emptyTitle={t('customers.bounces.empty.title')}
          emptyDescription={t('customers.bounces.empty.body')}
        />
      </Card>
    </div>
  );
}
