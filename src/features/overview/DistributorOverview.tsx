import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { statsTarget, useStatsDays } from '../../data/stats';
import { useCompanySettings } from '../../data/useCompanySettings';
import type { Loaded } from '../../data/useLoad';
import { useLowStock, useOrderCounts, useOverdueBills } from '../../data/useOverview';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { overviewFrom, summarizeOverview, type OverviewSummary } from '../../lib/overview';
import { scopeFor } from '../../lib/scope';
import { EmptyState } from '../../ui';
import { AccountCard } from './distributor/AccountCard';
import {
  BrokenPromisesCard,
  CashTodayCard,
  ChequesDueCard,
  ClosingsPendingCard,
  LoadingBoardCard,
  MonthTargetCard,
  ReturnsCard,
  StockValueCard,
  TodayCard,
} from './distributor/DistributorCards';
import { LowStockCard } from './LowStockCard';
import { OrdersByStatusCard } from './OrdersByStatusCard';
import { OverdueBillsCard } from './OverdueBillsCard';
import { listState } from './viewState';

/**
 * The home page of a distributor in a principal-mode company, top to bottom in the
 * order of a working day: today, the month against target, stock, the loading
 * board, closings, cheques, overdue bills and promises, returns and claims,
 * orders, cash. Every card reads one small document or one scoped query (all
 * filtered to the distributor's own id) and links to its module; each has its
 * own loading, error and retry state, so one failing read never blanks the page.
 */
export function DistributorOverview() {
  const { companyId, role, distributorId } = useReadySession();
  const scope = useMemo(() => scopeFor(role, distributorId), [role, distributorId]);
  const target = useMemo(() => (scope ? statsTarget(scope) : null), [scope]);
  const today = todayColombo();
  const month = today.slice(0, 7);
  const days = useStatsDays(companyId, target, overviewFrom(today), today);
  const settings = useCompanySettings(companyId);
  const threshold = settings.status === 'ready' ? settings.doc.settings.lowStockThreshold : 10;
  const own = distributorId;
  const orders = useOrderCounts(companyId, own, true);
  const lowStock = useLowStock(companyId, own, threshold, settings.status === 'ready');
  const overdue = useOverdueBills(companyId, own, today, true);

  const daysState = listState(days);
  const summary = useMemo<Loaded<OverviewSummary>>(
    () =>
      daysState.status === 'ready'
        ? { status: 'ready', value: summarizeOverview(daysState.value, today) }
        : daysState,
    [daysState, today],
  );

  if (!scope || own === null) {
    return (
      <EmptyState title={t('overview.noScope.title')} description={t('overview.noScope.body')} />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
      <AccountCard className="lg:col-span-2 xl:col-span-3" />
      <TodayCard summary={summary} />
      <MonthTargetCard summary={summary} month={month} />
      <StockValueCard companyId={companyId} distributorId={own} />
      <LowStockCard rows={lowStock.state} threshold={threshold} onRetry={lowStock.reload} />
      <LoadingBoardCard today={today} />
      <ClosingsPendingCard />
      <ChequesDueCard today={today} />
      <OverdueBillsCard overdue={overdue.state} onRetry={overdue.reload} />
      <BrokenPromisesCard />
      <ReturnsCard />
      <OrdersByStatusCard counts={orders.state} onRetry={orders.reload} />
      <CashTodayCard today={today} />
    </div>
  );
}
