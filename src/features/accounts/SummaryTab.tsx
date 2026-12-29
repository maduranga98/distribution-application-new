import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { isChequeInHand, CATEGORY_KEYS, type AccountBalance } from '../../lib/companyAccounts';
import {
  attention,
  distributorRows,
  marginBp,
  monthlyTrend,
  payables,
  profitAndLoss,
  type Attention,
  type Books,
  type DistributorParty,
  type DistributorRow,
} from '../../lib/companyReport';
import { startOfMonth, todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { Card, DataTable, DateRange, StatCard } from '../../ui';

type Props = {
  books: Books;
  parties: readonly DistributorParty[];
  balances: readonly AccountBalance[];
};

/** Basis points as "12.3%". */
function percent(bp: number): string {
  return `${(bp / 100).toFixed(1)}%`;
}

function Line({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: number;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex justify-between gap-4 py-1.5 text-sm ${
        strong ? 'border-t border-neutral-200 font-semibold' : 'text-neutral-600'
      }`}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatLkr(value)}</dd>
    </div>
  );
}

function attentionText(item: Attention): string {
  switch (item.type) {
    case 'payablesOverdue':
    case 'payablesDueSoon':
    case 'cashShort':
    case 'monthLoss':
      return t(`accounts.attention.${item.type}`, { amount: formatLkr(item.amount) });
    case 'distributorsOverdue':
      return t('accounts.attention.distributorsOverdue', {
        count: item.count,
        amount: formatLkr(item.amount),
      });
    case 'overLimit':
    case 'uncosted':
      return t(`accounts.attention.${item.type}`, { count: item.count });
  }
}

const ATTENTION_LINKS: Record<Attention['type'], string> = {
  payablesOverdue: '/accounts?tab=expenses',
  payablesDueSoon: '/accounts?tab=expenses',
  cashShort: '/accounts?tab=cash',
  distributorsOverdue: '/balances?tab=distributor',
  overLimit: '/balances?tab=distributor',
  monthLoss: '/accounts?tab=expenses',
  uncosted: '/products',
};

const money = (key: 'sales' | 'grossProfit' | 'received' | 'balance' | 'overdue') =>
  ({
    accessorFn: (row: DistributorRow) => row[key],
    cell: ({ row }: { row: { original: DistributorRow } }) => formatLkr(row.original[key]),
    enableGlobalFilter: false,
    meta: {
      align: 'right' as const,
      exportValue: (row: DistributorRow) => centsToDecimal(row[key]),
    },
  }) as const;

const COLUMNS: ColumnDef<DistributorRow>[] = [
  { id: 'name', header: t('accounts.distributors.name'), accessorFn: (row) => row.name },
  { id: 'sales', header: t('accounts.distributors.sales'), ...money('sales') },
  { id: 'gross', header: t('accounts.distributors.gross'), ...money('grossProfit') },
  {
    id: 'margin',
    header: t('accounts.distributors.margin'),
    accessorFn: (row) => row.marginBp,
    cell: ({ row }) => percent(row.original.marginBp),
    enableGlobalFilter: false,
    meta: { align: 'right', exportValue: (row) => percent(row.marginBp) },
  },
  { id: 'received', header: t('accounts.distributors.received'), ...money('received') },
  { id: 'owes', header: t('accounts.distributors.owes'), ...money('balance') },
  { id: 'overdue', header: t('accounts.distributors.overdue'), ...money('overdue') },
];

/** The decisions view: where the money stands, what needs doing and whether the company makes a profit. */
export function SummaryTab({ books, parties, balances }: Props) {
  const today = todayColombo();
  const [range, setRange] = useState({ from: startOfMonth(today), to: today });

  const owed = useMemo(() => payables(books.entries, today), [books, today]);
  const period = useMemo(() => profitAndLoss(books, range), [books, range]);
  const rows = useMemo(
    () => distributorRows(books, parties, range, today),
    [books, parties, range, today],
  );
  const trend = useMemo(() => monthlyTrend(books, today), [books, today]);

  const cash = balances.length ? balances.reduce((sum, account) => sum + account.balance, 0) : null;
  const cheques = books.receipts
    .filter(isChequeInHand)
    .reduce((sum, receipt) => sum + receipt.amount, 0);
  const receivable = parties.reduce((sum, party) => sum + Math.max(0, party.balance), 0);
  const overdue = rows.reduce((sum, row) => sum + row.overdue, 0);
  const todo = attention({
    payables: owed,
    cash,
    distributors: rows,
    month: profitAndLoss(books, { from: startOfMonth(today), to: today }),
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('accounts.stat.cash')}
          value={cash === null ? '—' : formatLkr(cash)}
          hint={
            cash === null
              ? t('accounts.stat.noAccounts')
              : t('accounts.stat.cheques', { amount: formatLkr(cheques) })
          }
        />
        <StatCard
          label={t('accounts.stat.receivable')}
          value={formatLkr(receivable)}
          hint={t('accounts.stat.receivableHint', { amount: formatLkr(overdue) })}
        />
        <StatCard
          label={t('accounts.stat.payable')}
          value={formatLkr(owed.total)}
          hint={t('accounts.stat.payableHint', { amount: formatLkr(owed.overdue) })}
        />
        <StatCard
          label={t('accounts.stat.net')}
          value={formatLkr(period.netProfit)}
          hint={t('accounts.stat.netHint', {
            percent: percent(marginBp(period.grossProfit, period.sales - period.credits)),
          })}
        />
      </div>

      <Card title={t('accounts.attention.title')}>
        {todo.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('accounts.attention.none')}</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {todo.map((item) => (
              <li key={item.type} className="flex items-center justify-between gap-4 py-2 text-sm">
                <span>{attentionText(item)}</span>
                <Link
                  to={ATTENTION_LINKS[item.type]}
                  className="shrink-0 font-medium text-accent-700 hover:underline"
                >
                  {t('accounts.attention.open')}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <DateRange value={range} onChange={setRange} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title={t('accounts.profit.title')}>
          <dl>
            <Line label={t('accounts.profit.sales')} value={period.sales} />
            <Line label={t('accounts.profit.credits')} value={period.credits} />
            <Line label={t('accounts.profit.cost')} value={period.costOfGoods} />
            <Line label={t('accounts.profit.gross')} value={period.grossProfit} strong />
            <Line label={t('accounts.profit.expenses')} value={period.expenses} />
            <Line label={t('accounts.profit.writtenOff')} value={period.writtenOff} />
            <Line label={t('accounts.profit.otherIncome')} value={period.otherIncome} />
            <Line label={t('accounts.profit.net')} value={period.netProfit} strong />
          </dl>
          <p className="mt-3 text-xs text-neutral-500">{t('accounts.profit.note')}</p>
        </Card>
        <div className="flex flex-col gap-4">
          <Card title={t('accounts.spending.title')}>
            {period.byCategory.length === 0 ? (
              <p className="text-sm text-neutral-500">{t('accounts.spending.empty')}</p>
            ) : (
              <dl>
                {period.byCategory.map((row) => (
                  <Line
                    key={row.category}
                    label={t(CATEGORY_KEYS[row.category])}
                    value={row.total}
                  />
                ))}
              </dl>
            )}
          </Card>
          <Card title={t('accounts.vat.title')}>
            <dl>
              <Line label={t('accounts.vat.out')} value={period.vatOut} />
              <Line label={t('accounts.vat.in')} value={period.vatIn} />
              <Line label={t('accounts.vat.due')} value={period.vatDue} strong />
            </dl>
          </Card>
        </div>
      </div>

      <Card title={t('accounts.trend.title')} flush>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">
                  {t('accounts.trend.month')}
                </th>
                {(['sales', 'gross', 'expenses', 'net', 'in', 'out'] as const).map((key) => (
                  <th key={key} scope="col" className="px-4 py-2.5 text-right font-medium">
                    {t(`accounts.trend.${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {trend.map((row) => (
                <tr key={row.month}>
                  <th scope="row" className="px-4 py-3 text-left font-normal">
                    {row.month}
                  </th>
                  {[
                    row.sales,
                    row.grossProfit,
                    row.expenses,
                    row.netProfit,
                    row.moneyIn,
                    row.moneyOut,
                  ].map((value, index) => (
                    <td key={index} className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatLkr(value)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <h2 className="mt-2 text-sm font-semibold">{t('accounts.distributors.title')}</h2>
      <DataTable
        columns={COLUMNS}
        data={rows}
        getRowId={(row) => row.id}
        exportFileName="distributor-profit"
        emptyTitle={t('accounts.distributors.empty')}
      />
    </div>
  );
}
