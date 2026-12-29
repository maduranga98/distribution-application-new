import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { closeAccount, reverseEntry } from '../../data/companyAccountsWrite';
import {
  ENTRY_KIND_KEYS,
  receivingAccounts,
  reversedIds,
  type AccountBalance,
  type CompanyEntry,
} from '../../lib/companyAccounts';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { Badge, Button, Card, ConfirmDialog, DataTable, useToast } from '../../ui';
import { AccountModal } from './AccountModal';

type Props = {
  companyId: string;
  uid: string;
  entries: readonly CompanyEntry[];
  accounts: readonly AccountBalance[];
};

/** The cash and bank accounts, and the money moved other than through expenses. */
export function CashTab({ companyId, uid, entries, accounts }: Props) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<AccountBalance | null>(null);
  const [reversing, setReversing] = useState<CompanyEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const receiving = receivingAccounts(accounts);

  // Expenses are reversed from their own tab, where their payment goes with them.
  const moved = useMemo(() => {
    const reversed = reversedIds(entries);
    return entries.filter(
      (entry) =>
        entry.kind !== 'expense' &&
        entry.kind !== 'payment' &&
        entry.reversesId === '' &&
        !reversed.has(entry.id),
    );
  }, [entries]);

  const columns = useMemo<ColumnDef<CompanyEntry>[]>(() => {
    const names = new Map(accounts.map((account) => [account.id, account.name]));
    return [
      {
        id: 'date',
        header: t('accounts.expenses.date'),
        accessorFn: (row) => row.date,
        cell: ({ row }) => formatDate(row.original.date),
      },
      {
        id: 'kind',
        header: t('accounts.cash.historyKind'),
        accessorFn: (row) => t(ENTRY_KIND_KEYS[row.kind]),
      },
      {
        id: 'account',
        header: t('accounts.cash.historyAccount'),
        accessorFn: (row) =>
          [row.accountId, row.toAccountId]
            .filter((id) => id !== '')
            .map((id) => names.get(id) ?? id)
            .join(' → '),
      },
      { id: 'note', header: t('accounts.expenses.note'), accessorFn: (row) => row.note },
      {
        id: 'amount',
        header: t('accounts.expenses.amount'),
        accessorFn: (row) => row.amount,
        cell: ({ row }) => formatLkr(row.original.amount),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.amount) },
      },
      {
        id: 'actions',
        header: t('accounts.expenses.actions'),
        enableSorting: false,
        cell: ({ row }) => (
          <Button size="sm" variant="ghost" onClick={() => setReversing(row.original)}>
            {t('accounts.reverse')}
          </Button>
        ),
      },
    ];
  }, [accounts]);

  const run = async (action: () => Promise<void>, done: () => void) => {
    setBusy(true);
    try {
      await action();
      done();
    } catch {
      toast.show(t('accounts.error.save'), { tone: 'error' });
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-4">
      <Card
        title={t('accounts.tab.cash')}
        actions={
          <Button size="sm" onClick={() => setAdding(true)}>
            {t('accounts.cash.add')}
          </Button>
        }
      >
        {accounts.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('accounts.cash.emptyBody')}</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {accounts.map((account) => {
              const receives =
                account.id === receiving.cash?.id || account.id === receiving.bank?.id;
              return (
                <li key={account.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{account.name}</p>
                    <p className="text-neutral-500">
                      {t(`accounts.type.${account.type}`)} · {t('accounts.cash.since')}{' '}
                      {formatDate(account.openingDate)}
                    </p>
                  </div>
                  {receives && <Badge tone="accent">{t('accounts.cash.receives')}</Badge>}
                  {!account.active && <Badge>{t('accounts.cash.inactive')}</Badge>}
                  <span className="text-base font-semibold tabular-nums">
                    {formatLkr(account.balance)}
                  </span>
                  {account.active && !receives && account.balance === 0 && (
                    <Button size="sm" variant="ghost" onClick={() => setClosing(account)}>
                      {t('accounts.cash.close')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <h2 className="mt-2 text-sm font-semibold">{t('accounts.cash.history')}</h2>
      <DataTable
        columns={columns}
        data={moved}
        getRowId={(row) => row.id}
        exportFileName="company-money"
        emptyTitle={t('accounts.cash.historyEmpty')}
      />

      {adding && <AccountModal companyId={companyId} uid={uid} onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={closing !== null}
        title={t('accounts.cash.closeTitle')}
        message={t('accounts.cash.closeBody')}
        confirmLabel={t('accounts.cash.close')}
        destructive
        loading={busy}
        onConfirm={() =>
          void run(
            () => closeAccount(companyId, uid, closing?.id ?? ''),
            () => setClosing(null),
          )
        }
        onCancel={() => setClosing(null)}
      />
      <ConfirmDialog
        open={reversing !== null}
        title={t('accounts.reverse.title')}
        message={t('accounts.reverse.body', { amount: formatLkr(reversing?.amount ?? 0) })}
        confirmLabel={t('accounts.reverse')}
        destructive
        loading={busy}
        onConfirm={() =>
          void run(
            async () => {
              if (reversing) await reverseEntry(companyId, uid, reversing);
            },
            () => setReversing(null),
          )
        }
        onCancel={() => setReversing(null)}
      />
    </div>
  );
}
