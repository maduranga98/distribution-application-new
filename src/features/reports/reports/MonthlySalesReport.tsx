import { useCallback, useMemo, useState } from 'react';
import { loadStatsDays, statsTarget } from '../../../data/stats';
import { useCachedLoad } from '../../../data/useCachedLoad';
import { formatCompactLkr } from '../../../lib/chart';
import { downloadCsv } from '../../../lib/csv';
import { formatDateTime, formatShortDate, todayColombo } from '../../../lib/dates';
import { t } from '../../../lib/i18n';
import { formatLkr } from '../../../lib/money';
import {
  compareMonths,
  dailySales,
  entityRows,
  figuresOf,
  monthBounds,
  previousMonth,
  readRange,
  sameMonthLastYear,
  summarizeMonth,
  type MonthComparison,
  type MonthFigures,
} from '../../../lib/monthlySales';
import { monthlySalesCsv } from '../../../lib/monthlySalesCsv';
import { sumTotals } from '../../../lib/stats';
import { BarChart, Button, Card, EmptyState, MonthPicker, PageHeader, Skeleton } from '../../../ui';
import { DistributorFilter } from '../DistributorFilter';
import { useReportContext } from '../useReportContext';
import type { ReportContext } from '../types';
import { MonthlyEntityTable, type NamedEntityRow } from './MonthlyEntityTable';
import { MonthlyFigures } from './MonthlyFigures';
import { FIGURE_LABELS } from './monthlyFormat';

type MonthlyData = {
  figures: MonthFigures;
  comparison: MonthComparison;
  daily: { dates: string[]; values: number[] };
  reps: NamedEntityRow[];
  routes: NamedEntityRow[];
};

/** Reads dailyStats only: two ranges (this and the previous month, and the same month last year). */
async function loadMonthly(
  ctx: ReportContext,
  distributorId: string,
  month: string,
): Promise<MonthlyData> {
  const target = statsTarget(ctx.scope, distributorId);
  const current = readRange(month);
  const lastYear = monthBounds(sameMonthLastYear(month));
  const [days, yearDays, reps, routes] = await Promise.all([
    loadStatsDays(ctx.companyId, target, current.from, current.to),
    loadStatsDays(ctx.companyId, target, lastYear.from, lastYear.to),
    ctx.names.reps(),
    ctx.names.routes(),
  ]);
  const previous = previousMonth(month);
  const figures = summarizeMonth(days, month);
  const comparison = compareMonths(
    figures,
    summarizeMonth(days, previous),
    figuresOf(sumTotals(yearDays)),
  );
  const repNames = new Map(reps.map((rep) => [rep.id, rep.name]));
  const name = (map: ReadonlyMap<string, string>, id: string) =>
    id === '' || id === 'none' ? t('reports.noRoute') : (map.get(id) ?? id);
  return {
    figures,
    comparison,
    daily: dailySales(days, month),
    reps: entityRows(days, month, previous, 'byRep').map((row) => ({
      ...row,
      name: repNames.get(row.id) ?? row.id,
    })),
    routes: entityRows(days, month, previous, 'byRoute').map((row) => ({
      ...row,
      name: name(routes, row.id),
    })),
  };
}

export default function MonthlySalesReport() {
  const ctx = useReportContext();
  if (!ctx) {
    return (
      <EmptyState title={t('overview.noScope.title')} description={t('overview.noScope.body')} />
    );
  }
  return <MonthlyBody ctx={ctx} />;
}

const monthFormat = new Intl.DateTimeFormat('en-GB', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "Nov 2026" for a YYYY-MM month. */
function monthLabel(month: string): string {
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}

function MonthlyBody({ ctx }: { ctx: ReportContext }) {
  const thisMonth = todayColombo().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [distributorId, setDistributorId] = useState('');
  const load = useCallback(
    () => loadMonthly(ctx, distributorId, month),
    [ctx, distributorId, month],
  );
  const result = useCachedLoad(
    `monthly-sales/${ctx.companyId}/${ctx.role}/${distributorId}/${month}`,
    load,
    60_000,
  );
  const previous = previousMonth(month);
  const lastYear = sameMonthLastYear(month);
  const labels = useMemo(
    () => ({ previous: monthLabel(previous), lastYear: monthLabel(lastYear) }),
    [previous, lastYear],
  );

  const exportCsv = () => {
    if (result.state.status !== 'ready') return;
    const data = result.state.value;
    const figure = Object.fromEntries(
      (Object.keys(FIGURE_LABELS) as (keyof typeof FIGURE_LABELS)[]).map((key) => [
        key,
        FIGURE_LABELS[key](),
      ]),
    ) as Record<keyof typeof FIGURE_LABELS, string>;
    downloadCsv(
      `monthly-sales-${month}.csv`,
      monthlySalesCsv({
        month,
        figures: data.figures,
        comparison: data.comparison,
        previous,
        lastYear,
        daily: data.daily,
        reps: data.reps,
        routes: data.routes,
        labels: {
          figure,
          thisMonth: t('reports.monthly.thisMonth'),
          previousMonth: t('reports.monthly.previousMonth'),
          changePercent: t('reports.monthly.changePercent'),
          lastYear: t('reports.monthly.lastYear'),
          day: t('reports.monthly.day'),
          sales: t('reports.col.sales'),
          rep: t('reports.col.rep'),
          route: t('reports.col.route'),
          netSales: t('reports.col.net'),
          previousNetSales: t('reports.monthly.previousNet'),
          bills: t('reports.col.bills'),
          collections: t('reports.col.collections'),
        },
      }),
    );
  };

  return (
    <>
      <PageHeader
        title={t('reports.monthlySales.title')}
        description={t('reports.monthlySales.description')}
        actions={
          <>
            <Button variant="secondary" onClick={result.reload} loading={result.refreshing}>
              {t('reports.refresh')}
            </Button>
            <Button
              variant="secondary"
              onClick={exportCsv}
              disabled={result.state.status !== 'ready'}
            >
              {t('reports.exportCsv')}
            </Button>
          </>
        }
      />
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          <MonthPicker value={month} onChange={setMonth} max={thisMonth} />
          <DistributorFilter ctx={ctx} value={distributorId} onChange={setDistributorId} />
        </div>
      </Card>
      {result.state.status === 'loading' && (
        <div role="status" aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">{t('common.loading')}</span>
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-16 w-full" />
          ))}
        </div>
      )}
      {result.state.status === 'error' && (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600"
        >
          <p>{t('overview.error')}</p>
          <Button size="sm" variant="secondary" onClick={result.reload}>
            {t('overview.retry')}
          </Button>
        </div>
      )}
      {result.state.status === 'ready' && (
        <div className="flex flex-col gap-4">
          <MonthlyFigures
            figures={result.state.value.figures}
            comparison={result.state.value.comparison}
            previousLabel={labels.previous}
            lastYearLabel={labels.lastYear}
          />
          <Card title={t('reports.monthly.daily')}>
            <BarChart
              values={result.state.value.daily.values}
              labels={result.state.value.daily.dates.map(formatShortDate)}
              formatValue={formatLkr}
              formatTick={formatCompactLkr}
              ariaLabel={t('reports.monthly.dailyLabel')}
            />
          </Card>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <MonthlyEntityTable
              title={t('reports.monthly.byRep')}
              firstHeader={t('reports.col.rep')}
              rows={result.state.value.reps}
              previousLabel={labels.previous}
            />
            <MonthlyEntityTable
              title={t('reports.monthly.byRoute')}
              firstHeader={t('reports.col.route')}
              rows={result.state.value.routes}
              previousLabel={labels.previous}
            />
          </div>
          {result.updatedAt !== null && (
            <p className="text-xs text-neutral-500">
              {t('reports.updated', { when: formatDateTime(new Date(result.updatedAt)) })}
            </p>
          )}
        </div>
      )}
    </>
  );
}
