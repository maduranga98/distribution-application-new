import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Customer } from '../../../src/lib/customers';
import { t } from '../../../src/lib/i18n';
import { formatLkr } from '../../../src/lib/money';
import { Badge } from '../../../src/ui/Badge';
import { EmptyState } from '../../../src/ui/EmptyState';
import { Select } from '../../../src/ui/Select';
import { useRep } from '../context';
import { List, Search } from '../ui/kit';

type Sort = 'route' | 'name' | 'balance';

const PAGE = 100;

export function Shops() {
  const { data } = useRep();
  const [search, setSearch] = useState('');
  const [route, setRoute] = useState(data.myRouteIds.length > 0 ? 'mine' : '');
  const [sort, setSort] = useState<Sort>(data.myRouteIds.length > 0 ? 'route' : 'name');
  const [limit, setLimit] = useState(PAGE);

  const order = (c: Customer) => data.routeOrder.get(c.id) ?? 0;
  const sorts: Record<Sort, (a: Customer, b: Customer) => number> = {
    route: (a, b) => a.routeId.localeCompare(b.routeId) || order(a) - order(b),
    name: (a, b) => a.name.localeCompare(b.name),
    balance: (a, b) => b.balance - a.balance,
  };

  const needle = search.trim().toLowerCase();
  const rows = data.customers
    .filter((c) => {
      // A search looks at every shop, whatever route is chosen.
      if (needle) {
        return `${c.name} ${c.code} ${c.phones.join(' ')} ${c.area}`.toLowerCase().includes(needle);
      }
      if (route === 'mine') return data.myRouteIds.includes(c.routeId);
      return route === '' || c.routeId === route;
    })
    .sort(sorts[sort]);

  return (
    <div className="flex flex-col gap-3">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">{t('repApp.shops.title')}</h1>
        <Link to="/shops/new" className="text-sm font-medium text-accent-600">
          + {t('repApp.shops.add')}
        </Link>
      </header>
      <Search value={search} onChange={setSearch} label={t('repApp.shops.search')} />
      <div className="flex gap-2">
        <Select
          aria-label={t('repApp.newShop.route')}
          value={route}
          onChange={(e) => setRoute(e.target.value)}
          options={[
            { value: 'mine', label: t('repApp.shops.myRoutes') },
            { value: '', label: t('repApp.shops.allRoutes') },
            ...data.routes.map((r) => ({ value: r.id, label: r.name })),
          ]}
        />
        <Select
          aria-label={t('repApp.shops.sortName')}
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          options={[
            { value: 'route', label: t('repApp.shops.sortRoute') },
            { value: 'name', label: t('repApp.shops.sortName') },
            { value: 'balance', label: t('repApp.shops.sortBalance') },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState title={t('repApp.shops.empty')} />
      ) : (
        <List>
          {rows.slice(0, limit).map((c) => (
            <li key={c.id}>
              <Link to={`/shops/${c.id}`} className="flex justify-between gap-3 px-3 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{c.name}</span>
                  <span className="block truncate text-sm text-neutral-500">{c.area}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1 text-sm text-neutral-500">
                  {c.balance > 0 && t('repApp.shops.owes', { amount: formatLkr(c.balance) })}
                  {c.creditHold && <Badge tone="danger">{t('repApp.shops.hold')}</Badge>}
                </span>
              </Link>
            </li>
          ))}
        </List>
      )}
      {rows.length > limit && (
        <button
          type="button"
          className="py-2 text-sm font-medium text-accent-600"
          onClick={() => setLimit(limit + PAGE)}
        >
          +{rows.length - limit}
        </button>
      )}
    </div>
  );
}
