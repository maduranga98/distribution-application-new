import type { Loaded } from '../../data/useLoad';
import type { StatsTotals } from '../../data/stats';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { counter } from '../../lib/stats';
import { ordersInProgress, type OverviewSummary } from '../../lib/overview';
import type { OrderCounts } from '../../data/useOverview';
import { StatCard } from '../../ui';

type OverviewStatCardsProps = {
  summary: Loaded<OverviewSummary>;
  totals: Loaded<StatsTotals>;
  /** Null when orders are not shown (direct mode). */
  orders: Loaded<OrderCounts> | null;
  /** Company staff in principal mode see what distributors owe first; everyone else what shops owe. */
  showDistributorDebt: boolean;
  /** Direct mode shows how many reps are in today where orders would be. */
  showAttendance: boolean;
};

/** Today's figures, with the month to date underneath each. */
export function OverviewStatCards({
  summary,
  totals,
  orders,
  showDistributorDebt,
  showAttendance,
}: OverviewStatCardsProps) {
  const month = (key: string) =>
    summary.status === 'ready' ? formatLkr(counter(summary.value.month, key)) : '';
  const salesToday = summary.status === 'ready' ? counter(summary.value.today, 'sales') : 0;
  const collectionsToday =
    summary.status === 'ready' ? counter(summary.value.today, 'collections') : 0;
  const loading = summary.status === 'loading';

  const outstanding =
    totals.status === 'ready'
      ? showDistributorDebt
        ? {
            value: totals.value.distributorReceivable,
            hint: t('overview.outstanding.shopsHint', {
              value: formatLkr(totals.value.shopReceivable),
            }),
          }
        : {
            value: totals.value.shopReceivable,
            hint:
              totals.value.distributorReceivable > 0
                ? t('overview.outstanding.youOweHint', {
                    value: formatLkr(totals.value.distributorReceivable),
                  })
                : t('overview.outstanding.shopsOnly'),
          }
      : null;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        label={t('overview.sales')}
        value={formatLkr(salesToday)}
        hint={loading ? undefined : t('overview.mtd', { value: month('sales') })}
        loading={loading}
      />
      <StatCard
        label={t('overview.collections')}
        value={formatLkr(collectionsToday)}
        hint={loading ? undefined : t('overview.mtd', { value: month('collections') })}
        loading={loading}
      />
      <StatCard
        label={
          showDistributorDebt ? t('overview.outstandingDistributors') : t('overview.outstanding')
        }
        value={outstanding ? formatLkr(outstanding.value) : ''}
        hint={outstanding?.hint}
        loading={totals.status === 'loading'}
      />
      {showAttendance ? (
        <StatCard
          label={t('overview.repsPresent')}
          value={summary.status === 'ready' ? counter(summary.value.today, 'attendance') : ''}
          hint={
            summary.status === 'ready'
              ? t('overview.repDaysMtd', { count: counter(summary.value.month, 'attendance') })
              : undefined
          }
          loading={loading}
        />
      ) : (
        orders && (
          <StatCard
            label={t('overview.ordersWaiting')}
            value={orders.status === 'ready' ? orders.value.placed : ''}
            hint={
              orders.status === 'ready'
                ? t('overview.ordersInProgress', { count: ordersInProgress(orders.value) })
                : undefined
            }
            loading={orders.status === 'loading'}
          />
        )
      )}
    </div>
  );
}
