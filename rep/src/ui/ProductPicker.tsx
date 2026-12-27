import { useState } from 'react';
import { t } from '../../../src/lib/i18n';
import type { Product } from '../../../src/lib/products';
import { EmptyState } from '../../../src/ui/EmptyState';
import { Modal } from '../../../src/ui/Modal';
import { List, Search } from './kit';

type Props = {
  open: boolean;
  products: readonly Product[];
  detail: (product: Product) => string;
  onPick: (product: Product) => void;
  onClose: () => void;
};

export function ProductPicker({ open, products, detail, onPick, onClose }: Props) {
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const rows = products.filter((p) =>
    `${p.name} ${p.nameSi} ${p.code} ${p.barcode}`.toLowerCase().includes(needle),
  );
  return (
    <Modal open={open} onClose={onClose} title={t('repApp.bill.add')}>
      <div className="flex flex-col gap-3">
        <Search value={search} onChange={setSearch} label={t('repApp.stock.search')} />
        {rows.length === 0 ? (
          <EmptyState title={t('repApp.stock.empty')} />
        ) : (
          <List>
            {rows.map((product) => (
              <li key={product.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left"
                  onClick={() => onPick(product)}
                >
                  <span className="text-sm font-medium">{product.name}</span>
                  <span className="shrink-0 text-sm text-neutral-500">{detail(product)}</span>
                </button>
              </li>
            ))}
          </List>
        )}
      </div>
    </Modal>
  );
}
