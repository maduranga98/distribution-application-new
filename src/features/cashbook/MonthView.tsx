import { useState } from 'react';
import { isReversible, monthFigures, type CashEntry, type Expense } from '../../lib/cashbook';
import { formatDate } from '../../lib/dates';
import { EXPENSE_CATEGORY_KEYS } from '../../lib/expenseCategories';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Button, Card, EmptyState, StatCard } from '../../ui';
import { ReverseExpenseModal } from './ReverseExpenseModal';

const HEAD = 'px-5 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500';
const NUM = 'px-5 py-2.5 text-right tabular-nums';

type Props = {
  companyId: string;
  uid: string;
  today: string;
  entries: readonly CashEntry[];
  expenses: readonly Expense[];
  loading: boolean;
  /** May record reversing entries (a distributor on its own book). */
  canWrite: boolean;
};

/** One month: collections, expenses by category (net of reversals) and the net, with the expense list. */
export function MonthView({ companyId, uid, today, entries, expenses, loading, canWrite }: Props) {
  const figures = monthFigures(entries, expenses);
  const [reversing, setReversing] = useState<Expense | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label={t('cashbook.month.collections')}
          value={formatLkr(figures.collections)}
          loading={loading}
        />
        <StatCard
          label={t('cashbook.month.expenses')}
          value={formatLkr(figures.expenses)}
          loading={loading}
        />
        <StatCard
          label={t('cashbook.month.net')}
          value={formatLkr(figures.net)}
          loading={loading}
        />
      </div>

      <Card flush title={t('cashbook.month.byCategory')}>
        {figures.byCategory.length === 0 ? (
          <p className="px-5 py-4 text-sm text-neutral-500">{t('cashbook.month.noExpenses')}</p>
        ) : (
          <table className="w-full text-sm">
            <tbody className="divide-y divide-neutral-100">
              {figures.byCategory.map((row) => (
                <tr key={row.category}>
                  <td className="px-5 py-2.5">{t(EXPENSE_CATEGORY_KEYS[row.category])}</td>
                  <td className={NUM}>{formatLkr(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card flush title={t('cashbook.month.list')}>
        {expenses.length === 0 ? (
          <EmptyState title={t('cashbook.month.noExpenses')} className="py-8" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-neutral-100">
                <tr>
                  <th className={HEAD}>{t('cashbook.expense.date')}</th>
                  <th className={HEAD}>{t('cashbook.expense.category')}</th>
                  <th className={HEAD}>{t('cashbook.expense.note')}</th>
                  <th className={`${HEAD} text-right`}>{t('cashbook.col.amount')}</th>
                  <th className={HEAD} />
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {expenses.map((expense) => (
                  <tr key={expense.id}>
                    <td className="px-5 py-2.5">{formatDate(expense.date)}</td>
                    <td className="px-5 py-2.5">{t(EXPENSE_CATEGORY_KEYS[expense.category])}</td>
                    <td className="px-5 py-2.5 text-neutral-600">
                      {expense.reversesId ? `${t('cashbook.reverse.tag')} · ` : ''}
                      {expense.note || '—'}
                    </td>
                    <td className={NUM}>{formatLkr(expense.amount)}</td>
                    <td className="px-5 py-2.5 text-right">
                      {canWrite && isReversible(expense, expenses) && (
                        <Button variant="ghost" size="sm" onClick={() => setReversing(expense)}>
                          {t('cashbook.reverse.action')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ReverseExpenseModal
        expense={reversing}
        companyId={companyId}
        uid={uid}
        today={today}
        onClose={() => setReversing(null)}
      />
    </div>
  );
}
