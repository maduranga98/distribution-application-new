import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { statsTarget, useStatsDays, useStatsTotals } from '../../data/stats';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useLowStock, useOrderCounts, useOverdueBills } from '../../data/useOverview';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { overviewFrom, summarizeOverview, type OverviewSummary } from '../../lib/overview';
import { scopeFor } from '../../lib/scope';
import { EmptyState } from '../../ui';
import type { Loaded } from '../../data/useLoad';
import { LowStockCard } from './LowStockCard';
import { OrdersByStatusCard } from './OrdersByStatusCard';
import { OverdueBillsCard } from './OverdueBillsCard';
import { OverviewStatCards } from './OverviewStatCards';
import { SalesChartCard } from './SalesChartCard';
import { SetupChecklistCard } from './SetupChecklistCard';
import { SmsUsageCard } from './SmsUsageCard';
import { TopPartiesCard } from './TopPartiesCard';
import { TopProductsCard } from './TopProductsCard';
import { docState, listState } from './viewState';

/**
 * The overview for owners, managers and distributors. Every number comes from
 * the precomputed day totals, the running totals, or an indexed count or
 * limited query; a distributor sees only its own.
 */
export function BusinessOverview() {
  const { companyId, role, distributorId, company } = useReadySession();
  const isStaff = role === 'owner' || role === 'manager';
  const principal = company.mode === 'principal';
  const scope = useMemo(() => scopeFor(role, distributorId), [role, distributorId]);
  const target = useMemo(() => (scope ? statsTarget(scope) : null), [scope]);
  const today = todayColombo();
  const from = overviewFrom(today);
  const ownDistributor = scope?.kind === 'distributor' ? scope.distributorId : null;

  const days = useStatsDays(companyId, target, from, today);
  const totals = useStatsTotals(companyId, target);
  const settings = useCompanySettings(companyId);
  const threshold = settings.status === 'ready' ? settings.doc.settings.lowStockThreshold : 10;
  const orders = useOrderCounts(companyId, ownDistributor, principal);
  const lowStock = useLowStock(
    companyId,
    ownDistributor,
    threshold,
    settings.status === 'ready',
    isStaff && principal,
  );
  const overdue = useOverdueBills(companyId, ownDistributor, today, principal);

  const daysState = listState(days);
  const summary = useMemo<Loaded<OverviewSummary>>(
    () =>
      daysState.status === 'ready'
        ? { status: 'ready', value: summarizeOverview(daysState.value, today) }
        : daysState,
    [daysState, today],
  );

  if (!scope) {
    return (
      <EmptyState title={t('overview.noScope.title')} description={t('overview.noScope.body')} />
    );
  }

  const partiesKind = isStaff && principal ? 'distributors' : 'reps';
  return (
    <div className="flex flex-col gap-4">
      {isStaff && <SetupChecklistCard />}
      <OverviewStatCards
        summary={summary}
        totals={docState(totals, t('error.generic'))}
        orders={principal ? orders.state : null}
        showDistributorDebt={isStaff && principal}
        showAttendance={!principal}
      />
      <div className={`grid grid-cols-1 gap-4 ${principal ? 'xl:grid-cols-3' : ''}`}>
        <SalesChartCard summary={summary} className={principal ? 'xl:col-span-2' : ''} />
        {principal && <OrdersByStatusCard counts={orders.state} onRetry={orders.reload} />}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TopProductsCard companyId={companyId} summary={summary} />
        <TopPartiesCard
          companyId={companyId}
          scope={scope}
          kind={partiesKind}
          summary={summary}
          selfName={company.name}
        />
      </div>
      <div className={`grid grid-cols-1 gap-4 ${principal ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
        <LowStockCard
          rows={lowStock.state}
          threshold={threshold}
          onRetry={lowStock.reload}
          className={principal ? '' : ''}
        />
        {principal && <OverdueBillsCard overdue={overdue.state} onRetry={overdue.reload} />}
        {isStaff && <SmsUsageCard summary={summary} />}
      </div>
    </div>
  );
}
