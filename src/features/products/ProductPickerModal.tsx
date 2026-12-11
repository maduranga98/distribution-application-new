import { useMemo, useState } from 'react';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import { EmptyState, Input, Modal } from '../../ui';

const MAX_SHOWN = 50;

type Props = {
  open: boolean;
  onClose: () => void;
  products: readonly Product[];
  onPick: (product: Product) => void;
};

/** A searchable list of products (by name, code or barcode) to pick one from. */
export function ProductPickerModal({ open, onClose, products, onPick }: Props) {
  const [search, setSearch] = useState('');

  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const found =
      needle === ''
        ? products
        : products.filter(
            (item) =>
              item.name.toLowerCase().includes(needle) ||
              item.code.toLowerCase().includes(needle) ||
              item.barcode.toLowerCase().includes(needle),
          );
    return found;
  }, [products, search]);

  return (
    <Modal open={open} onClose={onClose} size="md" title={t('products.picker.title')}>
      <div className="flex flex-col gap-3 pb-2">
        <Input
          type="search"
          autoFocus
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('products.picker.search')}
          aria-label={t('products.picker.search')}
        />
        {matches.length === 0 ? (
          <EmptyState className="py-8" title={t('products.picker.empty')} />
        ) : (
          <ul className="max-h-80 divide-y divide-neutral-100 overflow-y-auto rounded-lg border border-neutral-200">
            {matches.slice(0, MAX_SHOWN).map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    onPick(item);
                  }}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-neutral-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-neutral-900">{item.name}</span>
                    <span className="block text-xs text-neutral-500">{item.code}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-neutral-600">
                    {formatLkr(item.companyPrice)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {matches.length > MAX_SHOWN && (
          <p className="text-sm text-neutral-500">
            {t('products.picker.more', { count: MAX_SHOWN })}
          </p>
        )}
      </div>
    </Modal>
  );
}
