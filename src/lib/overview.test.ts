import { describe, expect, it } from 'vitest';
import { CHART_DAYS, ordersInProgress, overviewFrom, summarizeOverview } from './overview';
import { parseStatsDay } from './stats';

const day = (date: string, data: Record<string, unknown>) =>
  parseStatsDay(`${date}_company`, { date, scope: 'company', distributorId: '', ...data });

describe('overviewFrom', () => {
  it('starts at the chart start when it falls in the previous month', () => {
    expect(overviewFrom('2026-12-11')).toBe('2026-11-12');
  });

  it('starts at the month start late in a long month', () => {
    expect(overviewFrom('2026-12-31')).toBe('2026-12-01');
  });
});

describe('summarizeOverview', () => {
  const days = [
    day('2026-11-20', { sales: 700, byProduct: { p1: { sales: 700 } } }),
    day('2026-12-02', {
      sales: 100,
      collections: 40,
      byProduct: { p1: { sales: 100 } },
      byDistributor: { d1: { sales: 100 } },
    }),
    day('2026-12-11', {
      sales: 300,
      collections: 60,
      byProduct: { p1: { sales: 200 }, p2: { sales: 100 } },
      byRep: { r1: { sales: 300 } },
    }),
  ];
  const summary = summarizeOverview(days, '2026-12-11');

  it('splits today from the month to date', () => {
    expect(summary.today).toEqual({ sales: 300, collections: 60 });
    expect(summary.month).toEqual({ sales: 400, collections: 100 });
  });

  it('covers the last 30 dates, with zeros for quiet days', () => {
    expect(summary.dates).toHaveLength(CHART_DAYS);
    expect(summary.dates[0]).toBe('2026-11-12');
    expect(summary.dates.at(-1)).toBe('2026-12-11');
    expect(summary.sales.at(-1)).toBe(300);
    expect(summary.sales[summary.dates.indexOf('2026-11-20')]).toBe(700);
    expect(summary.sales[0]).toBe(0);
  });

  it('ranks only this month, not the whole chart', () => {
    expect(summary.products).toEqual({ p1: { sales: 300 }, p2: { sales: 100 } });
    expect(summary.distributors).toEqual({ d1: { sales: 100 } });
    expect(summary.reps).toEqual({ r1: { sales: 300 } });
  });

  it('is empty without documents', () => {
    const empty = summarizeOverview([], '2026-12-11');
    expect(empty.today).toEqual({});
    expect(empty.sales.every((value) => value === 0)).toBe(true);
  });
});

describe('ordersInProgress', () => {
  it('counts orders between accepted and dispatched', () => {
    expect(
      ordersInProgress({
        placed: 9,
        accepted: 1,
        sent_to_store: 2,
        set: 3,
        billed: 4,
        dispatched: 5,
        grn_approved: 50,
        cancelled: 6,
        rejected: 7,
      }),
    ).toBe(15);
  });
});
