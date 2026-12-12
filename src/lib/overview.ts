/**
 * What the overview shows, worked out from a range of precomputed day totals
 * (see lib/stats.ts). Pure, so it is unit tested.
 */

import { addDays, startOfMonth } from './dates';
import {
  counter,
  datesBetween,
  seriesFor,
  sumMap,
  sumTotals,
  type Counters,
  type StatsDay,
} from './stats';
import { ORDER_STATUSES, type OrderStatus } from './orders';

/** How many days the sales chart shows. */
export const CHART_DAYS = 30;

/** The first date the overview needs: the start of the month or of the chart, whichever is earlier. */
export function overviewFrom(today: string): string {
  const chartStart = addDays(today, -(CHART_DAYS - 1));
  const monthStart = startOfMonth(today);
  return monthStart < chartStart ? monthStart : chartStart;
}

export type OverviewSummary = {
  today: Counters;
  month: Counters;
  /** The 30 dates of the chart, oldest first. */
  dates: string[];
  /** Sales per date, in cents. */
  sales: number[];
  products: Record<string, Counters>;
  distributors: Record<string, Counters>;
  reps: Record<string, Counters>;
};

export function summarizeOverview(days: readonly StatsDay[], today: string): OverviewSummary {
  const monthStart = startOfMonth(today);
  const monthDays = days.filter((day) => day.date >= monthStart && day.date <= today);
  const dates = datesBetween(addDays(today, -(CHART_DAYS - 1)), today);
  return {
    today: sumTotals(days.filter((day) => day.date === today)),
    month: sumTotals(monthDays),
    dates,
    sales: seriesFor(days, dates, (day) => counter(day.totals, 'sales')),
    products: sumMap(monthDays, 'byProduct'),
    distributors: sumMap(monthDays, 'byDistributor'),
    reps: sumMap(monthDays, 'byRep'),
  };
}

/** Orders that are past "placed" and not yet received or closed. */
const IN_PROGRESS: readonly OrderStatus[] = [
  'accepted',
  'sent_to_store',
  'set',
  'billed',
  'dispatched',
];

export function ordersInProgress(counts: Record<OrderStatus, number>): number {
  return IN_PROGRESS.reduce((sum, status) => sum + counts[status], 0);
}

/** The statuses of the orders-by-status list, in the order an order passes through them. */
export const STATUS_ORDER: readonly OrderStatus[] = ORDER_STATUSES;
