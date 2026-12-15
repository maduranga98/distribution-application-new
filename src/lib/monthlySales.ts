/**
 * The monthly sales report as pure arithmetic over dailyStats documents: no
 * Firestore, no floats. Money is integer LKR cents; changes are basis points.
 *
 *   net sales = sales − rep returns (`returns`) − market returns (`marketReturnValue`)
 *
 * Both kinds of return are at price, kept apart in the report and subtracted
 * once. A day without a document simply adds nothing.
 */

import {
  counter,
  datesBetween,
  seriesFor,
  sumMap,
  sumTotals,
  type Counters,
  type MapName,
  type StatsDay,
} from './stats';

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isMonth(value: string): boolean {
  return MONTH.test(value);
}

/** The month of a YYYY-MM-DD date. */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

function parts(month: string): { year: number; month: number } {
  const match = MONTH.exec(month);
  if (!match) throw new RangeError(`Invalid month: ${month}`);
  return { year: Number(match[1]), month: Number(match[2]) };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(month: string): number {
  const { year, month: m } = parts(month);
  if (m === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** First and last day of a month, YYYY-MM-DD. */
export function monthBounds(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${month}-${pad(daysInMonth(month))}` };
}

export function previousMonth(month: string): string {
  const { year, month: m } = parts(month);
  return m === 1 ? `${year - 1}-12` : `${year}-${pad(m - 1)}`;
}

export function nextMonth(month: string): string {
  const { year, month: m } = parts(month);
  return m === 12 ? `${year + 1}-01` : `${year}-${pad(m + 1)}`;
}

/** The same month a year earlier (a leap February compares with a 28-day one). */
export function sameMonthLastYear(month: string): string {
  const { year, month: m } = parts(month);
  return `${year - 1}-${pad(m)}`;
}

/** Every date of the month. */
export function datesOfMonth(month: string): string[] {
  const { from, to } = monthBounds(month);
  return datesBetween(from, to, 31);
}

/** The days that belong to `month`, whatever else was loaded. */
export function daysInSelectedMonth(days: readonly StatsDay[], month: string): StatsDay[] {
  return days.filter((day) => monthOf(day.date) === month);
}

export type MonthFigures = {
  sales: number;
  billsCount: number;
  /** Sales divided by bills, rounded half up; 0 with no bills. */
  averageBill: number;
  collections: number;
  /** Rep returns on invoices, at price. */
  salesReturns: number;
  /** Goods collected from shops as market returns, at price. */
  marketReturns: number;
  netSales: number;
};

function roundedDivide(sum: number, count: number): number {
  return count <= 0 ? 0 : Math.floor((sum * 2 + count) / (2 * count));
}

export function figuresOf(counters: Counters): MonthFigures {
  const sales = counter(counters, 'sales');
  const billsCount = counter(counters, 'salesCount');
  const salesReturns = counter(counters, 'returns');
  const marketReturns = counter(counters, 'marketReturnValue');
  return {
    sales,
    billsCount,
    averageBill: roundedDivide(sales, billsCount),
    collections: counter(counters, 'collections'),
    salesReturns,
    marketReturns,
    netSales: sales - salesReturns - marketReturns,
  };
}

/** The month's figures from its day documents. */
export function summarizeMonth(days: readonly StatsDay[], month: string): MonthFigures {
  return figuresOf(sumTotals(daysInSelectedMonth(days, month)));
}

/**
 * Change from `previous` to `current` in basis points (+1250 = up 12.5%), rounded
 * half away from zero. Null when there is nothing to compare with.
 */
export function changeInBasisPoints(current: number, previous: number): number | null {
  if (previous === 0) return null;
  const base = Math.abs(previous);
  const diff = current - previous;
  const magnitude = Math.floor((Math.abs(diff) * 20_000 + base) / (2 * base));
  return diff < 0 ? -magnitude : magnitude;
}

export type FigureKey = keyof MonthFigures;
export const FIGURE_KEYS: readonly FigureKey[] = [
  'sales',
  'billsCount',
  'averageBill',
  'collections',
  'salesReturns',
  'marketReturns',
  'netSales',
];

export type Comparison = {
  current: number;
  previous: number;
  /** current − previous. */
  change: number;
  /** Basis points, null when `previous` is 0. */
  changeBp: number | null;
};

export function compare(current: number, previous: number): Comparison {
  return {
    current,
    previous,
    change: current - previous,
    changeBp: changeInBasisPoints(current, previous),
  };
}

export type MonthComparison = Record<FigureKey, { month: Comparison; lastYear: Comparison }>;

/** Each figure of the month against the previous month and the same month last year. */
export function compareMonths(
  current: MonthFigures,
  previous: MonthFigures,
  lastYear: MonthFigures,
): MonthComparison {
  const out = {} as MonthComparison;
  for (const key of FIGURE_KEYS) {
    out[key] = {
      month: compare(current[key], previous[key]),
      lastYear: compare(current[key], lastYear[key]),
    };
  }
  return out;
}

/** Sales for each date of the month, 0 for days without a document. */
export function dailySales(days: readonly StatsDay[], month: string): { dates: string[]; values: number[] } {
  const dates = datesOfMonth(month);
  return { dates, values: seriesFor(daysInSelectedMonth(days, month), dates, (d) => counter(d.totals, 'sales')) };
}

export type EntityRow = { id: string; figures: MonthFigures; previous: MonthFigures };

/**
 * One row per rep or route: its figures this month and last month, ordered by
 * net sales, highest first. An entry with no activity in either month is left out.
 */
export function entityRows(
  days: readonly StatsDay[],
  month: string,
  previous: string,
  map: Extract<MapName, 'byRep' | 'byRoute'>,
): EntityRow[] {
  const now = sumMap(daysInSelectedMonth(days, month), map);
  const before = sumMap(daysInSelectedMonth(days, previous), map);
  const ids = new Set([...Object.keys(now), ...Object.keys(before)]);
  const rows: EntityRow[] = [];
  for (const id of ids) {
    const figures = figuresOf(now[id] ?? {});
    const prior = figuresOf(before[id] ?? {});
    const active = [figures, prior].some(
      (f) => f.sales !== 0 || f.collections !== 0 || f.salesReturns !== 0 || f.marketReturns !== 0,
    );
    if (active) rows.push({ id, figures, previous: prior });
  }
  return rows.sort((a, b) => b.figures.netSales - a.figures.netSales || a.id.localeCompare(b.id));
}

/** The date range that covers the month and the month before it (one read serves both). */
export function readRange(month: string): { from: string; to: string } {
  return { from: monthBounds(previousMonth(month)).from, to: monthBounds(month).to };
}
