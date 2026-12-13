import { describe, expect, it } from 'vitest';
import type { CashEntry, Expense } from './cashbook';
import { cashSummary, groupExpenses } from './cashReports';

const expense = (over: Partial<Expense>): Expense => ({
  id: 'x',
  distributorId: 'd1',
  date: '2026-12-10',
  category: 'fuel',
  vehicleId: '',
  repId: '',
  amount: 0,
  note: '',
  receiptPath: '',
  reversesId: '',
  createdAt: null,
  ...over,
});
const entry = (over: Partial<CashEntry>): CashEntry => ({
  id: 'e',
  distributorId: 'd1',
  date: '2026-12-10',
  kind: 'collection',
  amount: 0,
  refType: '',
  refId: '',
  note: '',
  createdAt: null,
  ...over,
});
const names = { vehicles: new Map([['v1', 'WP CAB-1234']]), reps: new Map([['r1', 'Ravi']]) };

describe('groupExpenses', () => {
  const list = [
    expense({ id: '1', category: 'fuel', vehicleId: 'v1', repId: 'r1', amount: 20_000 }),
    expense({ id: '2', category: 'fuel', vehicleId: 'v1', amount: 10_000, date: '2026-11-30' }),
    expense({ id: '3', category: 'rep_allowance', repId: 'r1', amount: 15_000 }),
    expense({ id: '4', category: 'rep_allowance', repId: 'r1', amount: -15_000, reversesId: '3' }),
  ];

  it('groups by category, netting a reversal to nothing', () => {
    const rows = groupExpenses(list, 'category', names);
    expect(rows.map((r) => [r.id, r.total, r.count])).toEqual([['fuel', 30_000, 2]]);
  });

  it('groups by vehicle with its registration, and by rep with its name', () => {
    expect(groupExpenses(list, 'vehicle', names).map((r) => [r.name, r.total])).toEqual([
      ['WP CAB-1234', 30_000],
    ]);
    const byRep = groupExpenses(list, 'rep', names);
    expect(byRep.find((r) => r.name === 'Ravi')?.total).toBe(20_000);
  });

  it('puts spending with no vehicle or rep under an unassigned row', () => {
    const rows = groupExpenses([expense({ amount: 5_000 })], 'vehicle', names);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe('-');
  });

  it('groups by month in date order', () => {
    expect(groupExpenses(list, 'month', names).map((r) => [r.id, r.total])).toEqual([
      ['2026-11', 10_000],
      ['2026-12', 20_000],
    ]);
  });
});

describe('cashSummary', () => {
  it('gives one row per day with the net change in cash', () => {
    const rows = cashSummary([
      entry({ kind: 'collection', amount: 150_000 }),
      entry({ kind: 'handover_in', amount: 140_000 }),
      entry({ kind: 'expense', amount: -20_000 }),
      entry({ kind: 'bank_deposit', amount: -200_000 }),
      entry({ kind: 'shortage_recovery', amount: 10_000, date: '2026-12-09' }),
      entry({ kind: 'adjustment', amount: -150_000 }),
    ]);
    expect(rows.map((r) => r.date)).toEqual(['2026-12-09', '2026-12-10']);
    expect(rows[1]).toMatchObject({
      collections: 150_000,
      handovers: 140_000,
      expenses: 20_000,
      deposits: 200_000,
      adjustments: -150_000,
      net: -80_000,
    });
    expect(rows[0]).toMatchObject({ recoveries: 10_000, net: 10_000 });
  });

  it('has no rows when nothing moved', () => {
    expect(cashSummary([])).toEqual([]);
  });
});
