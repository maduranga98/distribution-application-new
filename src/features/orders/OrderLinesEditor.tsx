import { Badge, IconButton, QuantityInput } from '../../ui';
import { CloseIcon } from '../../ui/icons';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { Availability, DraftLine } from '../../lib/orders';
import type { Product } from '../../lib/products';
import { formatQuantity } from '../../lib/units';

export type PricedLine = {
  line: DraftLine;
  product: Product | undefined;
  /** The suggested unit price in cents per base unit. */
  unitPrice: number;
  /** The price came from the distributor's price list rather than the product. */
  fromList: boolean;
};

type Props = {
  lines: readonly PricedLine[];
  availability?: ReadonlyMap<string, Availability>;
  onQty: (productId: string, qty: number) => void;
  onRemove: (productId: string) => void;
};

/** The product lines of an order: quantity in cases plus loose units, with the suggested price beside each. */
export function OrderLinesEditor({ lines, availability, onQty, onRemove }: Props) {
  if (lines.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500">
        {t('orders.lines.empty')}
      </p>
    );
  }
  return (
    <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
      {lines.map(({ line, product, unitPrice, fromList }) => {
        const unit = product?.baseUnit ?? 'pcs';
        const packSize = product?.packSize ?? 1;
        const stock = availability?.get(line.productId);
        const short = stock !== undefined && line.qty > stock.available;
        return (
          <li
            key={line.productId}
            className="grid items-start gap-3 p-4 md:grid-cols-[minmax(0,1fr)_17rem_10rem_2.5rem]"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-neutral-900">
                {product?.name ?? t('orders.lines.unknownProduct')}
              </p>
              <p className="text-sm text-neutral-500">
                {product?.code} · {formatLkr(unitPrice)}
                {packSize > 1 && ` · ${t('orders.lines.packOf', { count: packSize })}`}
              </p>
              {fromList && (
                <Badge tone="accent" className="mt-1">
                  {t('orders.lines.listPrice')}
                </Badge>
              )}
            </div>

            <QuantityInput
              value={line.qty}
              onChange={(qty) => onQty(line.productId, qty)}
              packSize={packSize}
              unit={unit}
            />

            <div className="text-sm">
              <p className="font-medium tabular-nums text-neutral-900">
                {formatLkr(line.qty * unitPrice)}
              </p>
              {stock && (
                <p className={`mt-1 tabular-nums ${short ? 'text-amber-700' : 'text-neutral-500'}`}>
                  {t('orders.lines.available', {
                    qty: formatQuantity(Math.max(0, stock.available), packSize, unit),
                  })}
                </p>
              )}
            </div>

            <IconButton
              label={t('orders.lines.remove', { name: product?.name ?? '' })}
              icon={<CloseIcon />}
              onClick={() => onRemove(line.productId)}
            />
          </li>
        );
      })}
    </ul>
  );
}
