import { formatShortDate } from '../../lib/dates';
import type { Loaded } from '../../data/useLoad';
import { formatCompactLkr } from '../../lib/chart';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { OverviewSummary } from '../../lib/overview';
import { LineChart } from '../../ui';
import { AsyncCard } from './AsyncCard';

/** Sales for each of the last 30 days. */
export function SalesChartCard({
  summary,
  className = '',
}: {
  summary: Loaded<OverviewSummary>;
  className?: string;
}) {
  return (
    <AsyncCard title={t('overview.salesChart')} state={summary} lines={6} className={className}>
      {(value) => (
        <LineChart
          values={value.sales}
          labels={value.dates.map(formatShortDate)}
          formatValue={formatLkr}
          formatTick={formatCompactLkr}
          ariaLabel={t('overview.salesChartLabel')}
        />
      )}
    </AsyncCard>
  );
}
