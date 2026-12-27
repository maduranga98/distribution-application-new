import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../../src/lib/i18n';
import { formatLkr } from '../../../src/lib/money';
import { METHOD_KEYS } from '../../../src/lib/payments';
import { Badge } from '../../../src/ui/Badge';
import { Select } from '../../../src/ui/Select';
import { useRep } from '../context';
import { List, Search } from '../ui/kit';

const TONES = { pending: 'warning', sent: 'success', failed: 'danger' } as const;

export function Activity() {
  const { data, outbox } = useRep();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const needle = search.trim().toLowerCase();
  const bills = data.sales
    .filter((s) => s.date === data.today)
    .filter((s) => `${s.number} ${s.customerName}`.toLowerCase().includes(needle))
    .sort((a, b) => (sort === 'largest' ? b.total - a.total : b.number.localeCompare(a.number)));
  const shopName = (id: string) => data.customers.find((c) => c.id === id)?.name ?? '';
  const entries = outbox.filter((e) => e.label.toLowerCase().includes(needle));

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-lg font-semibold">{t('repApp.activity.title')}</h1>
      <div className="flex gap-2">
        <Search value={search} onChange={setSearch} label={t('repApp.activity.search')} />
        <Select
          aria-label={t('repApp.activity.newest')}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          options={[
            { value: 'newest', label: t('repApp.activity.newest') },
            { value: 'largest', label: t('repApp.activity.largest') },
          ]}
        />
      </div>
      {bills.length === 0 ? (
        <p className="text-sm text-neutral-500">{t('repApp.activity.empty')}</p>
      ) : (
        <List>
          {bills.map((s) => (
            <li key={s.id}>
              <Link to={`/bills/${s.id}`} className="flex justify-between gap-3 px-3 py-3 text-sm">
                <span>
                  {s.customerName}
                  <span className="block text-neutral-500">{s.number}</span>
                </span>
                <span className="shrink-0 font-medium">
                  {s.type === 'return' && '−'}
                  {formatLkr(s.total)}
                </span>
              </Link>
            </li>
          ))}
        </List>
      )}

      <h2 className="mt-2 text-sm font-semibold">{t('repApp.activity.payments')}</h2>
      {data.payments.length === 0 ? (
        <p className="text-sm text-neutral-500">{t('repApp.activity.noPayments')}</p>
      ) : (
        <List>
          {data.payments.map((p) => (
            <li key={p.id} className="flex justify-between gap-3 px-3 py-3 text-sm">
              <span>
                {shopName(p.partyId)}
                <span className="block text-neutral-500">
                  {t(METHOD_KEYS[p.method])} {p.receiptNo}
                </span>
              </span>
              <span className="shrink-0 font-medium">{formatLkr(p.amount)}</span>
            </li>
          ))}
        </List>
      )}

      <h2 className="mt-2 text-sm font-semibold">{t('repApp.activity.outbox')}</h2>
      {entries.length === 0 ? (
        <p className="text-sm text-neutral-500">{t('repApp.activity.noOutbox')}</p>
      ) : (
        <List>
          {entries.slice(0, 50).map((e) => (
            <li key={e.path} className="flex items-center justify-between gap-3 px-3 py-3 text-sm">
              <span className="min-w-0 truncate">{e.label}</span>
              <Badge tone={TONES[e.status]}>{t(`repApp.status.${e.status}`)}</Badge>
            </li>
          ))}
        </List>
      )}
    </div>
  );
}
