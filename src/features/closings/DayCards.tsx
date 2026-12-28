import type { DaySummary, ProductLine } from '../../lib/closings';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Card, EmptyState } from '../../ui';
import { quantityText } from './format';
import { productName, type ClosingNames } from './useClosingNames';

const HEAD = 'px-5 py-2 text-xs font-medium uppercase tracking-wide text-neutral-500';

type TableProps = {
  title: string;
  quantityHead: string;
  lines: readonly ProductLine[];
  names: ClosingNames;
};

/** Products with their quantity and value. */
function ProductCard({ title, quantityHead, lines, names }: TableProps) {
  const rows = lines
    .map((line) => ({ ...line, name: productName(names, line.productId) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Card title={title} flush>
      {rows.length === 0 ? (
        <EmptyState title={t('closings.sold.empty')} className="py-8" />
      ) : (
        <table className="w-full text-sm">
          <thead className="border-b border-neutral-100">
            <tr>
              <th className={`${HEAD} text-left`}>{t('closings.col.product')}</th>
              <th className={`${HEAD} text-right`}>{quantityHead}</th>
              <th className={`${HEAD} text-right`}>{t('closings.col.value')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {rows.map((line) => (
              <tr key={line.productId}>
                <td className="px-5 py-2.5 font-medium text-neutral-900">{line.name}</td>
                <td className="px-5 py-2.5 text-right tabular-nums">
                  {quantityText(names, line.productId, line.qty)}
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums">{formatLkr(line.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/** What the rep sold and took back, and how the day's cash is arrived at. */
export function DayCards({ summary, names }: { summary: DaySummary; names: ClosingNames }) {
  const rows = [
    { label: t('closings.day.sales', { count: summary.bills }), amount: summary.gross },
    { label: t('closings.day.salesReturns'), amount: -summary.salesReturnAmount },
    { label: t('closings.day.marketReturns'), amount: -summary.marketReturnAmount },
    { label: t('closings.day.creditGiven'), amount: -summary.creditGiven },
    { label: t('closings.day.cheques'), amount: -summary.cheques },
    { label: t('closings.day.bank'), amount: -summary.bank },
    { label: t('closings.day.creditCollected'), amount: summary.creditCollected },
    { label: t('closings.day.cashReturns'), amount: -summary.cashReturns },
  ].filter((row, index) => index === 0 || row.amount !== 0);
  const creditReturns = summary.returns - summary.cashReturns;

  return (
    <>
      <ProductCard
        title={t('closings.section.sold')}
        quantityHead={t('closings.col.sold')}
        lines={summary.sold}
        names={names}
      />
      {summary.salesReturned.length > 0 && (
        <ProductCard
          title={t('closings.section.salesReturns')}
          quantityHead={t('closings.col.returned')}
          lines={summary.salesReturned}
          names={names}
        />
      )}
      {summary.marketReturned.length > 0 && (
        <ProductCard
          title={t('closings.section.marketReturns')}
          quantityHead={t('closings.col.returned')}
          lines={summary.marketReturned}
          names={names}
        />
      )}
      <Card title={t('closings.section.day')}>
        <dl className="flex max-w-md flex-col gap-2 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="flex justify-between gap-4">
              <dt className="text-neutral-500">{row.label}</dt>
              <dd className="tabular-nums text-neutral-900">{formatLkr(row.amount)}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-4 border-t border-neutral-100 pt-3 text-base font-semibold text-neutral-900">
            <dt>{t('closings.day.cash')}</dt>
            <dd className="tabular-nums">{formatLkr(summary.cash)}</dd>
          </div>
        </dl>
        {creditReturns > 0 && (
          <p className="mt-3 text-sm text-neutral-500">
            {t('closings.day.creditReturns', { amount: formatLkr(creditReturns) })}
          </p>
        )}
      </Card>
    </>
  );
}
