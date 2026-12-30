import { isShort, SHORTAGE_ACTION_KEYS, sentTotals, receivedTotals, type Grn } from '../../lib/grn';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { formatQuantity } from '../../lib/units';

const th = 'px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-neutral-500';
const td = 'px-4 py-3 align-top';

/**
 * The product lines of a GRN, read-only. Once the distributor has counted the
 * goods it adds the received quantity and the difference, and a line that
 * arrived short is highlighted with its reason and what happened to the goods.
 */
export function GrnItemsTable({ grn }: { grn: Grn }) {
  const counted = grn.status === 'approved';
  const sent = sentTotals(grn.items);
  const received = receivedTotals(grn.items);

  return (
    <div className="overflow-x-auto">
      <table className="w-full sm:min-w-[40rem] text-left text-sm">
        <thead className="border-b border-neutral-100">
          <tr>
            <th className={th}>{t('grn.col.product')}</th>
            <th className={`${th} text-right`}>
              {t(counted ? 'grn.col.sent' : 'grn.col.quantity')}
            </th>
            {counted && <th className={`${th} text-right`}>{t('grn.col.received')}</th>}
            {counted && <th className={`${th} text-right`}>{t('grn.col.difference')}</th>}
            <th className={`${th} text-right`}>{t('grn.col.unitPrice')}</th>
            <th className={`${th} text-right`}>{t('grn.col.value')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {grn.items.map((item) => {
            const short = counted && isShort(item);
            const got = item.qtyReceived ?? item.qtySent;
            return (
              <tr key={item.productId} className={short ? 'bg-amber-50' : undefined}>
                <td className={td}>
                  <div className="font-medium text-neutral-900">{item.name}</div>
                  <div className="text-neutral-500">{item.code}</div>
                  {short && (
                    <div className="mt-1 text-amber-800">
                      {item.reason}
                      {item.shortageAction && (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium">
                          {t(SHORTAGE_ACTION_KEYS[item.shortageAction])}
                        </span>
                      )}
                    </div>
                  )}
                </td>
                <td className={`${td} text-right tabular-nums`}>
                  {formatQuantity(item.qtySent, item.packSize, item.baseUnit)}
                </td>
                {counted && (
                  <td className={`${td} text-right tabular-nums`}>
                    {formatQuantity(got, item.packSize, item.baseUnit)}
                  </td>
                )}
                {counted && (
                  <td
                    className={`${td} text-right tabular-nums ${short ? 'font-medium text-red-600' : 'text-neutral-400'}`}
                  >
                    {short
                      ? `-${formatQuantity(item.qtySent - got, item.packSize, item.baseUnit)}`
                      : '—'}
                  </td>
                )}
                <td className={`${td} text-right tabular-nums`}>{formatLkr(item.unitPrice)}</td>
                <td className={`${td} text-right tabular-nums`}>
                  {formatLkr((counted ? got : item.qtySent) * item.unitPrice)}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-neutral-200">
          <tr>
            <td className={`${td} font-medium`} colSpan={counted ? 4 : 2}>
              {t('grn.totals', { count: grn.items.length })}
            </td>
            <td className={`${td} text-right`} />
            <td className={`${td} text-right font-semibold tabular-nums`}>
              {formatLkr(counted ? received.value : sent.value)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
