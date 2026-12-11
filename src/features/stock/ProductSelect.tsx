import { useMemo, useState } from 'react';
import { t } from '../../lib/i18n';
import type { Product } from '../../lib/products';
import { Input, Select } from '../../ui';

const MAX_OPTIONS = 100;

type Props = {
  products: readonly Product[];
  value: string;
  onChange: (productId: string) => void;
  /** Adds an empty first option ("All products") instead of "Choose a product". */
  placeholder?: string;
  /** Hide the search box (for short lists). */
  noSearch?: boolean;
  invalid?: boolean;
};

/** A product select with a search box above it. Shows the first 100 matches. */
export function ProductSelect({
  products,
  value,
  onChange,
  placeholder,
  noSearch,
  invalid,
}: Props) {
  const [search, setSearch] = useState('');
  const options = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matches = products.filter(
      (product) =>
        needle === '' ||
        product.code.toLowerCase().includes(needle) ||
        product.name.toLowerCase().includes(needle) ||
        product.barcode.toLowerCase().includes(needle),
    );
    const shown = matches.slice(0, MAX_OPTIONS);
    // The chosen product stays selectable however the search changes.
    const chosen = products.find((product) => product.id === value);
    if (chosen && !shown.some((product) => product.id === chosen.id)) shown.unshift(chosen);
    return shown.map((product) => ({
      value: product.id,
      label: `${product.code} · ${product.name}`,
    }));
  }, [products, search, value]);

  return (
    <div className="flex flex-col gap-2">
      {!noSearch && (
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('stock.product.search')}
          aria-label={t('stock.product.search')}
        />
      )}
      <Select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder ?? t('stock.product.choose')}
        options={options}
        invalid={invalid}
      />
    </div>
  );
}
