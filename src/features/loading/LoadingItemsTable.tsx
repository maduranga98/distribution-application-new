import { t } from '../../lib/i18n';
import { linesValue, type Loading } from '../../lib/loading';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import { formatQuantity } from '../../lib/units';

type Props = {
  loading: Loading;
  products: ReadonlyMap<string, Product>;
};

/** The lines of a loading: product, quantity in cases and loose units, price and value. */
export function LoadingItemsTable({ loading, products }: Props) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-neutral-100 text-left text-neutral-500">
            <th className="px-5 py-3 font-medium">{t('loading.col.product')}</th>
            <th className="px-5 py-3 text-right font-medium">{t('loading.col.quantity')}</th>
            <th className="px-5 py-3 text-right font-medium">{t('loading.col.unitPrice')}</th>
            <th className="px-5 py-3 text-right font-medium">{t('loading.col.value')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {loading.lines.map((line) => {
            const product = products.get(line.productId);
            return (
              <tr key={line.productId}>
                <td className="px-5 py-3">
                  <p className="font-medium text-neutral-900">{line.name}</p>
                  {product && <p className="text-neutral-500">{product.code}</p>}
                </td>
                <td className="px-5 py-3 text-right tabular-nums">
                  {formatQuantity(line.qty, product?.packSize ?? 1, product?.baseUnit ?? 'pcs')}
                </td>
                <td className="px-5 py-3 text-right tabular-nums">{formatLkr(line.unitPrice)}</td>
                <td className="px-5 py-3 text-right tabular-nums">
                  {formatLkr(line.qty * line.unitPrice)}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-neutral-200">
            <td className="px-5 py-3 font-medium" colSpan={3}>
              {t('loading.print.total')}
            </td>
            <td className="px-5 py-3 text-right font-semibold tabular-nums">
              {formatLkr(linesValue(loading.lines))}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
