import { useMemo, useState } from 'react';
import type { Availability } from '../../lib/orders';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import { formatQuantity } from '../../lib/units';
import { Input, Select } from '../../ui';

const MAX_OPTIONS = 100;

type Props = {
  products: readonly Product[];
  /** Price in cents to show beside each product (the distributor's suggested price). */
  priceOf: (product: Product) => number;
  /** On hand, reserved and available per product. Omit where the stock cannot be read. */
  availability?: ReadonlyMap<string, Availability>;
  onPick: (productId: string) => void;
  invalid?: boolean;
};

function optionLabel(
  product: Product,
  price: number,
  availability: ReadonlyMap<string, Availability> | undefined,
): string {
  const base = `${product.code} · ${product.name} · ${formatLkr(price)}`;
  if (!availability) return base;
  const stock = availability.get(product.id);
  const available = stock?.available ?? 0;
  const onHand = stock?.onHand ?? 0;
  return `${base} · ${t('orders.picker.stock', {
    available: formatQuantity(Math.max(0, available), product.packSize, product.baseUnit),
    onHand: formatQuantity(Math.max(0, onHand), product.packSize, product.baseUnit),
  })}`;
}

/**
 * Searches the products still available to add and lists each with its price
 * and, for company staff, what is available against what is on hand.
 */
export function OrderProductPicker({ products, priceOf, availability, onPick, invalid }: Props) {
  const [search, setSearch] = useState('');
  const options = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return products
      .filter(
        (product) =>
          needle === '' ||
          product.code.toLowerCase().includes(needle) ||
          product.name.toLowerCase().includes(needle) ||
          product.barcode.toLowerCase().includes(needle),
      )
      .slice(0, MAX_OPTIONS)
      .map((product) => ({
        value: product.id,
        label: optionLabel(product, priceOf(product), availability),
      }));
  }, [products, search, priceOf, availability]);

  return (
    <div className="flex flex-col gap-2">
      <Input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={t('stock.product.search')}
        aria-label={t('stock.product.search')}
      />
      <Select
        value=""
        onChange={(event) => {
          if (event.target.value !== '') onPick(event.target.value);
        }}
        placeholder={t('orders.lines.add')}
        options={options}
        invalid={invalid}
        aria-label={t('orders.lines.add')}
      />
    </div>
  );
}
