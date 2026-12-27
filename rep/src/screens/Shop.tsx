import { Link } from 'react-router-dom';
import { formatDate } from '../../../src/lib/dates';
import { t, type MessageKey } from '../../../src/lib/i18n';
import { formatLkr } from '../../../src/lib/money';
import { EmptyState } from '../../../src/ui/EmptyState';
import { StatCard } from '../../../src/ui/StatCard';
import { useRep } from '../context';
import { Header, List } from '../ui/kit';
import { useShop } from '../useShop';

const ACTIONS: { path: string; label: MessageKey; primary?: boolean }[] = [
  { path: 'bill', label: 'repApp.shop.bill', primary: true },
  { path: 'collect', label: 'repApp.shop.collect' },
  { path: 'return', label: 'repApp.shop.return' },
  { path: 'market-return', label: 'repApp.shop.marketReturn' },
];

export function Shop() {
  const { data } = useRep();
  const shop = useShop();
  if (!shop) return <EmptyState title={t('repApp.shops.missing')} />;
  const open = data.openInvoices(shop.id).sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="flex flex-col gap-4">
      <Header title={shop.name} back />
      <div className="text-sm text-neutral-500">
        {shop.address && <p>{shop.address}</p>}
        {shop.phones[0] && (
          <a href={`tel:${shop.phones[0]}`} className="font-medium text-accent-600">
            {t('repApp.shop.call')} {shop.phones[0]}
          </a>
        )}
      </div>
      {shop.creditHold && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {t('repApp.shop.holdNote', { reason: shop.creditHoldReason })}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <StatCard label={t('repApp.shop.balance')} value={formatLkr(shop.balance)} />
        <StatCard
          label={t('repApp.shop.limit')}
          value={shop.creditLimit > 0 ? formatLkr(shop.creditLimit) : t('repApp.shop.noLimit')}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {ACTIONS.map((action) => (
          <Link
            key={action.path}
            to={action.path}
            className={`flex h-14 items-center justify-center rounded-xl px-3 text-center text-sm font-medium ${
              action.primary
                ? 'bg-accent-600 text-white'
                : 'border border-neutral-300 bg-white text-neutral-900'
            }`}
          >
            {t(action.label)}
          </Link>
        ))}
      </div>
      <section>
        <h2 className="mb-2 text-sm font-semibold">{t('repApp.shop.open')}</h2>
        {open.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('repApp.shop.noOpen')}</p>
        ) : (
          <List>
            {open.map((invoice) => (
              <li key={invoice.id}>
                <Link
                  to={`/bills/${invoice.id}`}
                  className="flex justify-between gap-3 px-3 py-3 text-sm"
                >
                  <span>
                    {invoice.number}
                    {invoice.date && (
                      <span className="block text-neutral-500">{formatDate(invoice.date)}</span>
                    )}
                  </span>
                  <span className="font-medium">{formatLkr(invoice.due)}</span>
                </Link>
              </li>
            ))}
          </List>
        )}
      </section>
    </div>
  );
}
