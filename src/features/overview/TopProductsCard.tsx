import { useCallback, useMemo } from 'react';
import { productNames } from '../../data/names';
import { useCachedLoad } from '../../data/useCachedLoad';
import type { Loaded } from '../../data/useLoad';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { OverviewSummary } from '../../lib/overview';
import { topEntries } from '../../lib/stats';
import { BarList } from '../../ui';
import { AsyncCard } from './AsyncCard';
import { bothLoaded } from './viewState';

const TOP = 10;

/** The ten products that sold most this month. */
export function TopProductsCard({
  companyId,
  summary,
}: {
  companyId: string;
  summary: Loaded<OverviewSummary>;
}) {
  const ranked = useMemo(
    () => (summary.status === 'ready' ? topEntries(summary.value.products, 'sales', TOP) : []),
    [summary],
  );
  const load = useCallback(
    () =>
      productNames(
        companyId,
        ranked.map((entry) => entry.id),
      ),
    [companyId, ranked],
  );
  const names = useCachedLoad(
    summary.status === 'ready'
      ? `overview/${companyId}/productNames/${ranked.map((entry) => entry.id).join(',')}`
      : null,
    load,
    300_000,
  );
  const state = bothLoaded(
    summary.status === 'ready' ? { status: 'ready', value: ranked } : summary,
    names.state,
  );

  return (
    <AsyncCard title={t('overview.topProducts')} state={state} onRetry={names.reload} lines={5}>
      {([rows, lookup]) => (
        <BarList
          label={t('overview.topProducts')}
          empty={t('overview.noSales')}
          items={rows.map((row) => ({
            id: row.id,
            label: lookup.get(row.id)?.name ?? row.id,
            hint: lookup.get(row.id)?.code,
            value: row.value,
            valueLabel: formatLkr(row.value),
          }))}
        />
      )}
    </AsyncCard>
  );
}
