import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useGrnCounts, useLowStock, useOrdersToSet } from '../../data/useOverview';
import { t } from '../../lib/i18n';
import { Badge, StatCard } from '../../ui';
import { AsyncCard } from './AsyncCard';
import { LowStockCard } from './LowStockCard';

/** The store's overview: stock to watch, orders to set and GRNs. Nothing about money. */
export function StoreOverview() {
  const { companyId, company } = useReadySession();
  const settings = useCompanySettings(companyId);
  const threshold = settings.status === 'ready' ? settings.doc.settings.lowStockThreshold : 10;
  const principal = company.mode === 'principal';
  const toSet = useOrdersToSet(companyId, principal);
  const grns = useGrnCounts(companyId, true);
  const lowStock = useLowStock(companyId, null, threshold, settings.status === 'ready', principal);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {principal && (
          <StatCard
            label={t('overview.store.toSet')}
            value={toSet.state.status === 'ready' ? toSet.state.value.length : ''}
            loading={toSet.state.status === 'loading'}
          />
        )}
        <StatCard
          label={t('overview.store.grnDrafts')}
          value={grns.state.status === 'ready' ? grns.state.value.draft : ''}
          loading={grns.state.status === 'loading'}
        />
        <StatCard
          label={t('overview.store.grnSent')}
          value={grns.state.status === 'ready' ? grns.state.value.sent : ''}
          hint={t('overview.store.grnSentHint')}
          loading={grns.state.status === 'loading'}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {principal && (
          <AsyncCard
            title={t('overview.store.ordersToSet')}
            state={toSet.state}
            onRetry={toSet.reload}
            actions={
              <Link to="/orders" className="text-sm font-medium text-accent-700 hover:underline">
                {t('overview.viewAll')}
              </Link>
            }
          >
            {(orders) =>
              orders.length === 0 ? (
                <p className="py-4 text-center text-sm text-neutral-500">
                  {t('overview.store.nothingToSet')}
                </p>
              ) : (
                <ul className="divide-y divide-neutral-100">
                  {orders.map((order) => (
                    <li key={order.id}>
                      <Link
                        to={`/orders/${order.id}`}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-accent-700"
                      >
                        <span className="min-w-0 truncate">
                          <span className="font-medium">{order.orderNo}</span>
                          <span className="ml-2 text-neutral-500">{order.distributorName}</span>
                        </span>
                        <Badge tone="accent">
                          {t('overview.store.lines', { count: order.items.length })}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )
            }
          </AsyncCard>
        )}
        <LowStockCard rows={lowStock.state} threshold={threshold} onRetry={lowStock.reload} />
      </div>
    </div>
  );
}
