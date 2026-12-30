import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { currentQty, orderTotal, type Order } from '../../lib/orders';
import { formatQuantity } from '../../lib/units';

/** The lines of an order: what was ordered, what the company accepted, what the store set. */
export function OrderLinesTable({ order }: { order: Order }) {
  const showAccepted = order.items.some((item) => item.qtyAccepted !== null);
  const showSet = order.items.some((item) => item.qtySet !== null);
  const head = 'px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500';
  const num = `${head} text-right`;

  return (
    <div className="overflow-x-auto">
      <table className="w-full sm:min-w-[40rem] text-sm">
        <caption className="sr-only">{t('orders.lines.caption')}</caption>
        <thead className="border-b border-neutral-100">
          <tr>
            <th scope="col" className={head}>
              {t('orders.col.product')}
            </th>
            <th scope="col" className={num}>
              {t('orders.col.ordered')}
            </th>
            {showAccepted && (
              <th scope="col" className={num}>
                {t('orders.col.accepted')}
              </th>
            )}
            {showSet && (
              <th scope="col" className={num}>
                {t('orders.col.set')}
              </th>
            )}
            <th scope="col" className={num}>
              {t('orders.col.unitPrice')}
            </th>
            <th scope="col" className={num}>
              {t('orders.col.value')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {order.items.map((item) => {
            const qty = (value: number) => formatQuantity(value, item.packSize, item.baseUnit);
            const reducedAccepted = item.qtyAccepted !== null && item.qtyAccepted < item.qtyOrdered;
            const reducedSet =
              item.qtySet !== null && item.qtySet < (item.qtyAccepted ?? item.qtyOrdered);
            return (
              <tr key={item.productId}>
                <td className="px-4 py-3">
                  <p className="font-medium text-neutral-900">{item.name}</p>
                  <p className="text-neutral-500">{item.code}</p>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{qty(item.qtyOrdered)}</td>
                {showAccepted && (
                  <td
                    className={`px-4 py-3 text-right tabular-nums ${reducedAccepted ? 'text-amber-700' : ''}`}
                  >
                    {item.qtyAccepted === null ? '—' : qty(item.qtyAccepted)}
                  </td>
                )}
                {showSet && (
                  <td
                    className={`px-4 py-3 text-right tabular-nums ${reducedSet ? 'text-amber-700' : ''}`}
                  >
                    {item.qtySet === null ? '—' : qty(item.qtySet)}
                  </td>
                )}
                <td className="px-4 py-3 text-right tabular-nums">{formatLkr(item.unitPrice)}</td>
                <td className="px-4 py-3 text-right font-medium tabular-nums">
                  {formatLkr(currentQty(item) * item.unitPrice)}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-neutral-200">
          <tr>
            <th
              scope="row"
              colSpan={2 + (showAccepted ? 1 : 0) + (showSet ? 1 : 0) + 1}
              className="px-4 py-3 text-right font-medium text-neutral-700"
            >
              {t('orders.lines.subtotal')}
            </th>
            <td className="px-4 py-3 text-right font-semibold tabular-nums">
              {formatLkr(orderTotal(order.items))}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
