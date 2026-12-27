import { useState } from 'react';
import { t } from '../../../src/lib/i18n';
import { formatQuantity } from '../../../src/lib/units';
import { EmptyState } from '../../../src/ui/EmptyState';
import { useRep } from '../context';
import { Header, List, Search } from '../ui/kit';

export function Stock() {
  const { data } = useRep();
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const rows = data.products.filter(
    (p) =>
      (data.stock.get(p.id) ?? 0) !== 0 && `${p.name} ${p.code}`.toLowerCase().includes(needle),
  );
  return (
    <div className="flex flex-col gap-3">
      <Header title={t('repApp.stock.title')} back />
      <Search value={search} onChange={setSearch} label={t('repApp.stock.search')} />
      {rows.length === 0 ? (
        <EmptyState title={t('repApp.stock.empty')} />
      ) : (
        <List>
          {rows.map((p) => (
            <li key={p.id} className="flex justify-between gap-3 px-3 py-3 text-sm">
              <span className="font-medium">{p.name}</span>
              <span className="shrink-0 text-neutral-500">
                {formatQuantity(data.stock.get(p.id) ?? 0, p.packSize, p.baseUnit)}
              </span>
            </li>
          ))}
        </List>
      )}
    </div>
  );
}
