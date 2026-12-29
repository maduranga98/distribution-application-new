import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link } from 'react-router-dom';
import { reverseExpense } from '../../data/companyAccountsWrite';
import {
  CATEGORY_KEYS,
  expenseRows,
  type AccountBalance,
  type CompanyEntry,
  type ExpenseRow,
  type ExpenseStatus,
} from '../../lib/companyAccounts';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { isPurchaseBill } from '../../lib/purchasing';
import { Badge, Button, ConfirmDialog, DataTable, useToast } from '../../ui';
import { PayModal } from './PayModal';

type Props = {
  companyId: string;
  uid: string;
  entries: readonly CompanyEntry[];
  accounts: readonly AccountBalance[];
};

const TONES = { paid: 'success', unpaid: 'warning', reversed: 'neutral' } as const satisfies Record<
  ExpenseStatus,
  string
>;

/** Every expense, with what is still to be paid. */
export function ExpensesTab({ companyId, uid, entries, accounts }: Props) {
  const toast = useToast();
  const [paying, setPaying] = useState<ExpenseRow | null>(null);
  const [reversing, setReversing] = useState<ExpenseRow | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => expenseRows(entries), [entries]);

  const columns = useMemo<ColumnDef<ExpenseRow>[]>(
    () => [
      {
        id: 'date',
        header: t('accounts.expenses.date'),
        accessorFn: (row) => row.date,
        cell: ({ row }) => formatDate(row.original.date),
      },
      {
        id: 'category',
        header: t('accounts.expenses.category'),
        accessorFn: (row) => t(CATEGORY_KEYS[row.category || 'other']),
      },
      { id: 'payee', header: t('accounts.expenses.payee'), accessorFn: (row) => row.payee },
      { id: 'note', header: t('accounts.expenses.note'), accessorFn: (row) => row.note },
      {
        id: 'due',
        header: t('accounts.expenses.due'),
        accessorFn: (row) => row.dueDate,
        cell: ({ row }) => (row.original.dueDate ? formatDate(row.original.dueDate) : ''),
      },
      {
        id: 'amount',
        header: t('accounts.expenses.amount'),
        accessorFn: (row) => row.amount,
        cell: ({ row }) => formatLkr(row.original.amount),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.amount) },
      },
      {
        id: 'status',
        header: t('accounts.expenses.status'),
        accessorFn: (row) => t(`accounts.status.${row.status}`),
        cell: ({ row }) => (
          <Badge tone={TONES[row.original.status]}>
            {t(`accounts.status.${row.original.status}`)}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: t('accounts.expenses.actions'),
        enableSorting: false,
        cell: ({ row }) =>
          row.original.status === 'reversed' ? null : (
            <div className="flex justify-end gap-2">
              {row.original.status === 'unpaid' && (
                <Button size="sm" onClick={() => setPaying(row.original)}>
                  {t('accounts.pay')}
                </Button>
              )}
              {isPurchaseBill(row.original.id) ? (
                <Link
                  to="/purchasing?tab=bills"
                  className="self-center text-sm font-medium text-accent-700 hover:underline"
                >
                  {t('accounts.expenses.fromPurchasing')}
                </Link>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setReversing(row.original)}>
                  {t('accounts.reverse')}
                </Button>
              )}
            </div>
          ),
      },
    ],
    [],
  );

  const reverse = async () => {
    if (!reversing) return;
    setBusy(true);
    try {
      await reverseExpense(companyId, uid, reversing);
      setReversing(null);
    } catch {
      toast.show(t('accounts.error.save'), { tone: 'error' });
    }
    setBusy(false);
  };

  return (
    <>
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        exportFileName="company-expenses"
        emptyTitle={t('accounts.expenses.empty')}
        emptyDescription={t('accounts.expenses.emptyBody')}
      />
      {paying && (
        <PayModal
          companyId={companyId}
          uid={uid}
          expense={paying}
          accounts={accounts}
          onClose={() => setPaying(null)}
        />
      )}
      <ConfirmDialog
        open={reversing !== null}
        title={t('accounts.reverse.title')}
        message={t('accounts.reverse.body', { amount: formatLkr(reversing?.amount ?? 0) })}
        confirmLabel={t('accounts.reverse')}
        destructive
        loading={busy}
        onConfirm={() => void reverse()}
        onCancel={() => setReversing(null)}
      />
    </>
  );
}
