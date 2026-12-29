import { useMemo } from 'react';
import { useReadySession } from '../../../app/session-context';
import type { Loaded } from '../../../data/useLoad';
import {
  useBrokenPromises,
  useCashToday,
  useChequesDue,
  useClosingsPending,
  useReturnsSummary,
  useStockValue,
} from '../../../data/useDistributorOverview';
import { useLoadingsOn } from '../../../data/useClosings';
import { useVehicles } from '../../../data/useVehicles';
import { useTargets } from '../../../data/useTargets';
import { loadingBoard, monthProgress } from '../../../lib/distributorHome';
import { t } from '../../../lib/i18n';
import { formatLkr } from '../../../lib/money';
import { counter } from '../../../lib/stats';
import type { OverviewSummary } from '../../../lib/overview';
import { scopeFor } from '../../../lib/scope';
import { ProgressBar } from '../../reports/ProgressBar';
import { listState } from '../viewState';
import { MetricsCard } from './MetricsCard';

type SummaryProps = { summary: Loaded<OverviewSummary> };

/** Today's sales, collections and bills, from the day totals. */
export function TodayCard({ summary }: SummaryProps) {
  return (
    <MetricsCard
      title={t('home.today')}
      to="/reports/monthly-sales"
      linkLabel={t('home.monthlyReport')}
      state={summary}
      metrics={(s) => [
        { label: t('overview.sales'), value: formatLkr(counter(s.today, 'sales')) },
        { label: t('overview.collections'), value: formatLkr(counter(s.today, 'collections')) },
        { label: t('home.bills'), value: counter(s.today, 'salesCount') },
      ]}
    />
  );
}

/** The month's sales and collections against the sum of the reps' targets. */
export function MonthTargetCard({ summary, month }: SummaryProps & { month: string }) {
  const { companyId, distributorId } = useReadySession();
  const targets = useTargets(companyId, distributorId, month);
  const state = useMemo<Loaded<ReturnType<typeof monthProgress>>>(() => {
    if (summary.status !== 'ready') return summary;
    if (targets.status === 'error') return { status: 'error', message: targets.message };
    if (targets.status === 'loading') return { status: 'loading' };
    return {
      status: 'ready',
      value: monthProgress(
        counter(summary.value.month, 'sales'),
        counter(summary.value.month, 'collections'),
        targets.rows,
      ),
    };
  }, [summary, targets]);
  return (
    <MetricsCard
      title={t('home.monthVsTarget')}
      to="/team?tab=targets"
      linkLabel={t('home.setTargets')}
      state={state}
      metrics={(p) => [
        {
          label: t('overview.sales'),
          value: formatLkr(p.sales),
          hint:
            p.salesTarget > 0
              ? t('home.ofTarget', { value: formatLkr(p.salesTarget) })
              : t('home.noTarget'),
        },
        {
          label: t('overview.collections'),
          value: formatLkr(p.collections),
          hint:
            p.collectionTarget > 0
              ? t('home.ofTarget', { value: formatLkr(p.collectionTarget) })
              : t('home.noTarget'),
        },
      ]}
      footer={(p) =>
        p.salesTarget > 0 || p.collectionTarget > 0 ? (
          <div className="mt-4 flex flex-col gap-2">
            <ProgressBar bp={p.salesBp} label={t('reports.col.salesProgress')} />
            <ProgressBar bp={p.collectionBp} label={t('reports.col.collectionProgress')} />
          </div>
        ) : null
      }
    />
  );
}

/** Stock at cost. The low-stock list beside it is the existing LowStockCard. */
export function StockValueCard({
  companyId,
  distributorId,
}: {
  companyId: string;
  distributorId: string;
}) {
  const stock = useStockValue(companyId, distributorId);
  return (
    <MetricsCard
      title={t('home.stockValue')}
      to="/stock"
      linkLabel={t('overview.viewStock')}
      state={stock.state}
      onRetry={stock.reload}
      metrics={(v) => [
        {
          label: t('home.atCost'),
          value: formatLkr(v.value),
          hint: v.truncated ? t('home.stockCapped') : t('home.stockLines', { count: v.lines }),
        },
      ]}
    />
  );
}

/** Vehicles that have not been loaded yet today. */
export function LoadingBoardCard({ today }: { today: string }) {
  const { companyId, role, distributorId } = useReadySession();
  const scope = useMemo(() => scopeFor(role, distributorId), [role, distributorId]);
  const vehicles = useVehicles(companyId, scope);
  const loadings = useLoadingsOn(companyId, scope, today);
  const state = useMemo<Loaded<ReturnType<typeof loadingBoard>>>(() => {
    const v = listState(vehicles);
    const l = listState(loadings);
    if (v.status === 'error') return v;
    if (l.status === 'error') return l;
    if (v.status !== 'ready' || l.status !== 'ready') return { status: 'loading' };
    return { status: 'ready', value: loadingBoard(v.value, l.value) };
  }, [vehicles, loadings]);
  return (
    <MetricsCard
      title={t('home.loadingBoard')}
      to="/loading"
      state={state}
      empty={t('home.noVehicles')}
      metrics={(b) =>
        b.loaded.length + b.notLoaded.length === 0
          ? []
          : [
              {
                label: t('home.notLoaded'),
                value: b.notLoaded.length,
                warn: b.notLoaded.length > 0,
                hint: b.drafts > 0 ? t('home.draftsStarted', { count: b.drafts }) : undefined,
              },
              { label: t('home.loaded'), value: b.loaded.length },
            ]
      }
    />
  );
}

export function ClosingsPendingCard() {
  const { companyId, distributorId } = useReadySession();
  const pending = useClosingsPending(companyId, distributorId ?? '');
  return (
    <MetricsCard
      title={t('home.closingsPending')}
      to="/closings"
      state={pending.state}
      onRetry={pending.reload}
      metrics={(count) => [{ label: t('home.waitingApproval'), value: count, warn: count > 0 }]}
    />
  );
}

export function ChequesDueCard({ today }: { today: string }) {
  const { companyId, distributorId } = useReadySession();
  const due = useChequesDue(companyId, distributorId ?? '', today);
  return (
    <MetricsCard
      title={t('home.chequesDue')}
      to="/payments/cheques"
      state={due.state}
      onRetry={due.reload}
      metrics={(d) => [
        {
          label: t('home.dueToday'),
          value: d.today.count,
          hint: d.today.count > 0 ? formatLkr(d.today.amount) : undefined,
          warn: d.today.count > 0,
        },
        {
          label: t('home.dueTomorrow'),
          value: d.tomorrow.count,
          hint: d.tomorrow.count > 0 ? formatLkr(d.tomorrow.amount) : undefined,
        },
      ]}
    />
  );
}

/** Broken promises to pay; the overdue bills figure beside it is the existing OverdueBillsCard. */
export function BrokenPromisesCard() {
  const { companyId, distributorId } = useReadySession();
  const broken = useBrokenPromises(companyId, distributorId ?? '');
  return (
    <MetricsCard
      title={t('home.brokenPromises')}
      to="/balances"
      state={broken.state}
      onRetry={broken.reload}
      metrics={(count) => [{ label: t('home.promisesBroken'), value: count, warn: count > 0 }]}
    />
  );
}

export function ReturnsCard() {
  const { companyId, distributorId } = useReadySession();
  const summary = useReturnsSummary(companyId, distributorId ?? '');
  return (
    <MetricsCard
      title={t('home.returnsAndClaims')}
      to="/market-returns"
      state={summary.state}
      onRetry={summary.reload}
      metrics={(s) => [
        {
          label: t('home.openClaims'),
          value: s.openClaims,
          hint: s.openClaims > 0 ? formatLkr(s.openClaimsValue) : undefined,
        },
        {
          label: t('home.stuckInReturns'),
          value: formatLkr(s.stuckValue),
          hint: s.waiting > 0 ? t('home.returnsWaiting', { count: s.waiting }) : undefined,
        },
      ]}
    />
  );
}

export function CashTodayCard({ today }: { today: string }) {
  const { companyId, distributorId } = useReadySession();
  const cash = useCashToday(companyId, distributorId ?? '', today);
  return (
    <MetricsCard
      title={t('home.cashToday')}
      to="/cashbook"
      state={cash.state}
      onRetry={cash.reload}
      metrics={(c) => [
        { label: t('home.cashIn'), value: formatLkr(c.cashIn) },
        { label: t('home.cashOut'), value: formatLkr(c.cashOut) },
        {
          label: t('home.cashInHand'),
          value: formatLkr(c.closing),
          hint: t('home.opening', { value: formatLkr(c.opening) }),
        },
      ]}
    />
  );
}
