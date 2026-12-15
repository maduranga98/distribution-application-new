import { describe, expect, it } from 'vitest';
import {
  changeInBasisPoints,
  compareMonths,
  dailySales,
  datesOfMonth,
  daysInMonth,
  entityRows,
  figuresOf,
  monthBounds,
  previousMonth,
  readRange,
  sameMonthLastYear,
  summarizeMonth,
} from './monthlySales';
import { emptyMaps, parseStatsDay, type StatsDay } from './stats';

function day(date: string, totals: Record<string, number>, maps: Partial<ReturnType<typeof emptyMaps>> = {}): StatsDay {
  return { ...parseStatsDay(`${date}_company`, { date, scope: 'company', ...totals }), maps: { ...emptyMaps(), ...maps } };
}

describe('month arithmetic', () => {
  it('knows month lengths, including a leap February', () => {
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2027-02')).toBe(28);
    expect(daysInMonth('2100-02')).toBe(28);
    expect(daysInMonth('2000-02')).toBe(29);
    expect(daysInMonth('2026-12')).toBe(31);
    expect(daysInMonth('2026-11')).toBe(30);
  });

  it('gives bounds, neighbours and every date', () => {
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(previousMonth('2027-01')).toBe('2026-12');
    expect(sameMonthLastYear('2028-02')).toBe('2027-02');
    expect(datesOfMonth('2028-02')).toHaveLength(29);
    expect(readRange('2026-03')).toEqual({ from: '2026-02-01', to: '2026-03-31' });
  });
});

describe('summarizeMonth', () => {
  const days = [
    day('2026-11-30', { sales: 999_999, salesCount: 9 }),
    day('2026-12-01', { sales: 100_000, salesCount: 2, collections: 60_000, returns: 10_000 }),
    day('2026-12-03', { sales: 50_000, salesCount: 1, collections: 20_000, marketReturnValue: 5_000 }),
    day('2026-12-31', { sales: 25_001, salesCount: 2, marketReturnValue: 1_000 }),
  ];

  it('sums only the chosen month and keeps both kinds of return apart', () => {
    expect(summarizeMonth(days, '2026-12')).toEqual({
      sales: 175_001,
      billsCount: 5,
      averageBill: 35_000,
      collections: 80_000,
      salesReturns: 10_000,
      marketReturns: 6_000,
      netSales: 159_001,
    });
  });

  it('is all zero for a month with no days', () => {
    expect(summarizeMonth(days, '2026-10')).toEqual(figuresOf({}));
    expect(figuresOf({}).averageBill).toBe(0);
  });
});

describe('dailySales', () => {
  it('gives one value per date with zeros for empty days, and the leap day', () => {
    const days = [
      day('2028-02-01', { sales: 10 }),
      day('2028-02-29', { sales: 77 }),
      day('2028-03-01', { sales: 500 }),
    ];
    const { dates, values } = dailySales(days, '2028-02');
    expect(dates).toHaveLength(29);
    expect(values[0]).toBe(10);
    expect(values[27]).toBe(0);
    expect(values[28]).toBe(77);
    expect(values.reduce((a, b) => a + b, 0)).toBe(87);
  });
});

describe('changeInBasisPoints', () => {
  it('rounds half away from zero and has no answer without a base', () => {
    expect(changeInBasisPoints(112_500, 100_000)).toBe(1250);
    expect(changeInBasisPoints(80_000, 100_000)).toBe(-2000);
    expect(changeInBasisPoints(1, 3)).toBe(-6667);
    expect(changeInBasisPoints(5, 0)).toBeNull();
    expect(changeInBasisPoints(0, 100)).toBe(-10_000);
  });
});

describe('compareMonths', () => {
  it('compares each figure with the previous month and last year', () => {
    const now = figuresOf({ sales: 120_000, salesCount: 4 });
    const prev = figuresOf({ sales: 100_000, salesCount: 5 });
    const last = figuresOf({});
    const result = compareMonths(now, prev, last);
    expect(result.sales.month).toEqual({ current: 120_000, previous: 100_000, change: 20_000, changeBp: 2000 });
    expect(result.sales.lastYear.changeBp).toBeNull();
    expect(result.billsCount.month.change).toBe(-1);
  });
});

describe('entityRows', () => {
  it('ranks reps by net sales and drops entries with no activity', () => {
    const days = [
      day('2026-11-10', {}, { byRep: { a: { sales: 40_000 }, z: { sales: 0 } } }),
      day(
        '2026-12-02',
        {},
        { byRep: { a: { sales: 10_000, salesCount: 1 }, b: { sales: 30_000, returns: 5_000 } } },
      ),
    ];
    const rows = entityRows(days, '2026-12', '2026-11', 'byRep');
    expect(rows.map((r) => r.id)).toEqual(['b', 'a']);
    expect(rows[0]?.figures.netSales).toBe(25_000);
    expect(rows[1]?.previous.sales).toBe(40_000);
  });
});
