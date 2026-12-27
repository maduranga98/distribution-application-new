import { useCallback } from 'react';
import { distributorNames, repNames } from '../../data/names';
import { useCachedLoad } from '../../data/useCachedLoad';
import type { Loaded } from '../../data/useLoad';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { OverviewSummary } from '../../lib/overview';
import type { Scope } from '../../lib/scope';
import { netSales, topEntries, type Counters } from '../../lib/stats';
import { BarList } from '../../ui';
import { AsyncCard } from './AsyncCard';
import { bothLoaded } from './viewState';

const TOP = 10;

type TopPartiesCardProps = {
  companyId: string;
  scope: Scope;
  /** Distributors for company staff in principal mode; reps for everyone else. */
  kind: 'distributors' | 'reps';
  summary: Loaded<OverviewSummary>;
  /** What the distributor 'self' is called: the company, in direct mode. */
  selfName: string;
};

function withNet(map: Record<string, Counters>): Record<string, Counters> {
  return Object.fromEntries(Object.entries(map).map(([id, c]) => [id, { net: netSales(c) }]));
}

/** The ten distributors (or reps) with the most net sales this month. */
export function TopPartiesCard({ companyId, scope, kind, summary, selfName }: TopPartiesCardProps) {
  const load = useCallback(
    () => (kind === 'distributors' ? distributorNames(companyId, scope) : repNames(companyId, scope)),
    [companyId, scope, kind],
  );
  const names = useCachedLoad(`overview/${companyId}/${kind}Names/${scope.kind}`, load, 300_000);
  const title = kind === 'distributors' ? t('overview.topDistributors') : t('overview.topReps');

  return (
    <AsyncCard
      title={title}
      state={bothLoaded(summary, names.state)}
      onRetry={names.reload}
      lines={5}
    >
      {([value, lookup]) => {
        const map = kind === 'distributors' ? value.distributors : value.reps;
        return (
          <BarList
            label={title}
            empty={t('overview.noSales')}
            items={topEntries(withNet(map), 'net', TOP).map((row) => ({
              id: row.id,
              label: lookup.get(row.id) ?? (row.id === 'self' ? selfName : row.id),
              value: row.value,
              valueLabel: formatLkr(row.value),
            }))}
          />
        );
      }}
    </AsyncCard>
  );
}
