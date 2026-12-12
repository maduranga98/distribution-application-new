import { Link } from 'react-router-dom';
import type { OrderCounts } from '../../data/useOverview';
import type { Loaded } from '../../data/useLoad';
import { t } from '../../lib/i18n';
import { ORDER_STATUS_KEYS } from '../../lib/orders';
import { STATUS_ORDER } from '../../lib/overview';
import { BarList } from '../../ui';
import { AsyncCard } from './AsyncCard';

/** How many orders are in each status. */
export function OrdersByStatusCard({
  counts,
  onRetry,
}: {
  counts: Loaded<OrderCounts>;
  onRetry: () => void;
}) {
  return (
    <AsyncCard
      title={t('overview.ordersByStatus')}
      state={counts}
      onRetry={onRetry}
      lines={6}
      actions={
        <Link to="/orders" className="text-sm font-medium text-accent-700 hover:underline">
          {t('overview.viewAll')}
        </Link>
      }
    >
      {(value) => (
        <BarList
          label={t('overview.ordersByStatus')}
          empty={t('overview.noOrders')}
          items={STATUS_ORDER.filter((status) => value[status] > 0).map((status) => ({
            id: status,
            label: t(ORDER_STATUS_KEYS[status]),
            value: value[status],
            valueLabel: String(value[status]),
          }))}
        />
      )}
    </AsyncCard>
  );
}
