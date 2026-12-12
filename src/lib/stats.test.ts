import { describe, expect, it } from 'vitest';
import {
  averageOf,
  basisPoints,
  datesBetween,
  formatBasisPoints,
  netSales,
  parseStatsDay,
  seriesFor,
  sumMap,
  sumTotals,
  topEntries,
  workingDays,
} from './stats';

const day = (date: string, data: Record<string, unknown>) =>
  parseStatsDay(`${date}_company`, { date, scope: 'company', distributorId: '', ...data });

describe('parseStatsDay', () => {
  it('splits flat counters from identity fields and maps', () => {
    const parsed = day('2026-12-10', {
      sales: 500,
      salesCount: 2,
      scopeType: 'company',
      byProduct: { p1: { qty: 3, sales: 500, bad: 'x' } },
      byRep: 'junk',
    });
    expect(parsed.totals).toEqual({ sales: 500, salesCount: 2 });
    expect(parsed.maps.byProduct.p1).toEqual({ qty: 3, sales: 500 });
    expect(parsed.maps.byRep).toEqual({});
    expect(parsed.date).toBe('2026-12-10');
  });

  it('survives a document of the wrong shape', () => {
    const parsed = parseStatsDay('2026-12-01_company', null);
    expect(parsed.totals).toEqual({});
    expect(parsed.date).toBe('2026-12-01');
  });
});

describe('sums', () => {
  const days = [
    day('2026-12-09', { sales: 100, returns: 10, byDistributor: { d1: { sales: 100 } } }),
    day('2026-12-10', { sales: 50, byDistributor: { d1: { sales: 20 }, d2: { sales: 30 } } }),
  ];

  it('sums totals and maps over days', () => {
    expect(sumTotals(days)).toEqual({ sales: 150, returns: 10 });
    expect(sumMap(days, 'byDistributor')).toEqual({ d1: { sales: 120 }, d2: { sales: 30 } });
    expect(netSales(sumTotals(days))).toBe(140);
    expect(netSales(undefined)).toBe(0);
  });

  it('builds a series with zeros for quiet days', () => {
    const dates = datesBetween('2026-12-08', '2026-12-11');
    expect(dates).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
    expect(seriesFor(days, dates, (d) => d.totals.sales ?? 0)).toEqual([0, 100, 50, 0]);
  });

  it('ranks the top entries and drops zeros', () => {
    const ranked = topEntries(
      { a: { sales: 5 }, b: { sales: 50 }, c: { sales: 0 }, d: { sales: 50 } },
      'sales',
      2,
    );
    expect(ranked.map((entry) => entry.id)).toEqual(['b', 'd']);
  });
});

describe('dates and ratios', () => {
  it('handles reversed and long ranges', () => {
    expect(datesBetween('2026-12-10', '2026-12-09')).toEqual([]);
    expect(datesBetween('2020-01-01', '2026-12-31')).toHaveLength(400);
  });

  it('counts working days without Sundays', () => {
    // 2026-12-07 is a Monday, 2026-12-13 a Sunday.
    expect(workingDays('2026-12-07', '2026-12-13')).toBe(6);
    expect(workingDays('2026-12-13', '2026-12-13')).toBe(0);
  });

  it('works out basis points with no floats', () => {
    expect(basisPoints(1, 3)).toBe(3333);
    expect(basisPoints(2, 3)).toBe(6667);
    expect(basisPoints(5, 5)).toBe(10_000);
    expect(basisPoints(0, 5)).toBe(0);
    expect(basisPoints(5, 0)).toBe(0);
    expect(formatBasisPoints(8750)).toBe('87.5%');
    expect(formatBasisPoints(10_000)).toBe('100.0%');
  });

  it('averages with half-up rounding', () => {
    expect(averageOf(10, 4)).toBe(3);
    expect(averageOf(9, 4)).toBe(2);
    expect(averageOf(5, 0)).toBe(0);
  });
});
