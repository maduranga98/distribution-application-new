import { type Bill } from '../../lib/bills';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';

const head = 'px-5 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-neutral-500';
const num = 'px-5 py-3 text-right tabular-nums';

/** The product lines of a bill: quantity, price, line discount and line total. */
export function BillLinesTable({ bill }: { bill: Bill }) {
  if (bill.items.length === 0) {
    return (
      <p className="px-5 py-8 text-center text-sm text-neutral-500">{t('bills.lines.empty')}</p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-neutral-200 bg-neutral-50">
          <tr>
            <th className={head}>{t('bills.lines.product')}</th>
            <th className={`${head} text-right`}>{t('bills.lines.qty')}</th>
            <th className={`${head} text-right`}>{t('bills.lines.unitPrice')}</th>
            <th className={`${head} text-right`}>{t('bills.lines.discount')}</th>
            <th className={`${head} text-right`}>{t('bills.lines.total')}</th>
            <th className={head}>{t('bills.lines.vat')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {bill.items.map((item) => (
            <tr key={item.productId}>
              <td className="px-5 py-3">
                <p className="font-medium text-neutral-900">{item.name}</p>
                {item.code !== '' && <p className="text-xs text-neutral-500">{item.code}</p>}
              </td>
              <td className={num}>{item.qty}</td>
              <td className={num}>{formatLkr(item.unitPrice)}</td>
              <td className={`${num} text-neutral-500`}>
                {item.lineDiscount > 0 ? `-${formatLkr(item.lineDiscount)}` : '—'}
              </td>
              <td className={`${num} font-medium`}>{formatLkr(item.lineTotal)}</td>
              <td className="px-5 py-3 text-neutral-500">
                {item.vatApplicable
                  ? t('bills.lines.vatYes', { rate: bill.vatRate })
                  : t('bills.lines.vatNo')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
