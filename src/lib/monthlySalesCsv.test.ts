import { describe, expect, it } from 'vitest';
import { compareMonths, figuresOf } from './monthlySales';
import { monthlySalesCsv, percentCell, type MonthlyCsvInput } from './monthlySalesCsv';

describe('percentCell', () => {
  it('writes basis points as a decimal percent', () => {
    expect(percentCell(1250)).toBe('12.50');
    expect(percentCell(-2000)).toBe(-20);
    expect(percentCell(-5)).toBe(-0.05);
    expect(percentCell(null)).toBe('');
  });
});

describe('monthlySalesCsv', () => {
  const now = figuresOf({ sales: 120_000, salesCount: 4, collections: 50_000, returns: 10_000 });
  const prev = figuresOf({ sales: 100_000, salesCount: 5 });
  const input: MonthlyCsvInput = {
    month: '2026-12',
    figures: now,
    comparison: compareMonths(now, prev, figuresOf({})),
    previous: '2026-11',
    lastYear: '2025-12',
    daily: { dates: ['2026-12-01', '2026-12-02'], values: [70_000, 50_000] },
    reps: [{ id: 'r1', name: 'Nimal', figures: now, previous: prev }],
    routes: [],
    labels: {
      figure: {
        sales: 'Sales',
        billsCount: 'Bills',
        averageBill: 'Average bill',
        collections: 'Collections',
        salesReturns: 'Sales returns',
        marketReturns: 'Market returns',
        netSales: 'Net sales',
      },
      thisMonth: 'This month',
      previousMonth: 'Previous month',
      changePercent: 'Change %',
      lastYear: 'Same month last year',
      day: 'Day',
      sales: 'Sales',
      rep: 'Rep',
      route: 'Route',
      netSales: 'Net sales',
      previousNetSales: 'Previous net sales',
      bills: 'Bills',
      collections: 'Collections',
    },
  };

  it('has the figures with both comparisons, as plain decimals', () => {
    const lines = monthlySalesCsv(input).split(/\r?\n/);
    expect(lines[0]).toContain('Previous month (2026-11)');
    expect(lines[1]).toBe('Sales,1200.00,1000.00,20.00,0.00,');
    expect(lines[2]).toBe('Bills,4,5,-20,0,');
    expect(lines[7]).toBe('Net sales,1100.00,1000.00,10.00,0.00,');
  });

  it('lists each day and each rep with its net sales change', () => {
    const csv = monthlySalesCsv(input);
    expect(csv).toContain('2026-12-01,700.00');
    expect(csv).toContain('Nimal,4,1200.00,500.00,1100.00,1000.00,10.00');
  });
});
