import { describe, expect, it } from 'vitest';
import {
  cashDifference,
  dayFigures,
  isReversible,
  monthFigures,
  monthRange,
  openingFor,
  parseCashEntry,
  parseExpense,
  type CashEntry,
  type Expense,
} from './cashbook';

const at = (minute: number) => new Date(2026, 11, 10, 9, minute);
const entry = (over: Partial<CashEntry>): CashEntry => ({
  id: 'e',
  distributorId: 'd1',
  date: '2026-12-10',
  kind: 'collection',
  amount: 0,
  refType: '',
  refId: '',
  note: '',
  createdAt: at(0),
  ...over,
});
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

describe('a day', () => {
  // opening 1,000.00; collection 1,500.00; handover 1,400.00; expense 200.00; deposit 2,000.00
  const entries = [
    entry({ id: 'a', kind: 'collection', amount: 150_000, createdAt: at(1) }),
    entry({ id: 'b', kind: 'handover_in', amount: 140_000, createdAt: at(2) }),
    entry({ id: 'c', kind: 'expense', amount: -20_000, createdAt: at(3) }),
    entry({ id: 'd', kind: 'bank_deposit', amount: -200_000, createdAt: at(4) }),
  ];

  it('closes at opening plus collections and handovers minus expenses and deposits', () => {
    const figures = dayFigures(100_000, entries);
    expect(figures.closing).toBe(170_000);
    expect(figures.cashIn).toBe(290_000);
    expect(figures.cashOut).toBe(220_000);
  });

  it('groups by kind and keeps the running total in time order', () => {
    const figures = dayFigures(100_000, entries);
    expect(figures.groups.map((g) => g.kind)).toEqual([
      'collection',
      'handover_in',
      'expense',
      'bank_deposit',
    ]);
    expect(figures.groups.flatMap((g) => g.entries.map((e) => e.running))).toEqual([
      250_000, 390_000, 370_000, 170_000,
    ]);
    expect(figures.groups.find((g) => g.kind === 'expense')?.total).toBe(-20_000);
  });

  it('is just the opening on a quiet day', () => {
    const figures = dayFigures(5_000, []);
    expect(figures).toMatchObject({
      opening: 5_000,
      closing: 5_000,
      cashIn: 0,
      cashOut: 0,
      groups: [],
    });
  });

  it('takes the opening of a day inside a month from earlier days', () => {
    const month = [
      entry({ id: '1', date: '2026-12-01', amount: 10_000 }),
      entry({ id: '2', date: '2026-12-05', amount: -4_000 }),
      entry({ id: '3', date: '2026-12-10', amount: 99 }),
    ];
    expect(openingFor(50_000, month, '2026-12-10')).toBe(56_000);
    expect(openingFor(50_000, month, '2026-12-01')).toBe(50_000);
  });
});

describe('a month', () => {
  it('totals collections, expenses by category net of reversals, and the net', () => {
    const entries = [
      entry({ kind: 'collection', amount: 100_000 }),
      entry({ kind: 'handover_in', amount: 50_000 }),
      entry({ kind: 'shortage_recovery', amount: 5_000 }),
      entry({ kind: 'bank_deposit', amount: -80_000 }),
      entry({ kind: 'expense', amount: -30_000 }),
    ];
    const expenses = [
      expense({ id: '1', category: 'fuel', amount: 20_000 }),
      expense({ id: '2', category: 'fuel', amount: 10_000 }),
      expense({ id: '3', category: 'rep_allowance', amount: 15_000 }),
      expense({ id: '4', category: 'rep_allowance', amount: -15_000, reversesId: '3' }),
    ];
    const figures = monthFigures(entries, expenses);
    expect(figures.collections).toBe(155_000);
    expect(figures.expenses).toBe(30_000);
    expect(figures.net).toBe(125_000);
    expect(figures.byCategory).toEqual([{ category: 'fuel', total: 30_000 }]);
  });

  it('finds a leap month’s last day', () => {
    expect(monthRange('2028-02-10')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(monthRange('2026-12-31')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });
});

describe('reversals', () => {
  const list = [
    expense({ id: '1', amount: 100 }),
    expense({ id: '2', amount: -100, reversesId: '1' }),
    expense({ id: '3', amount: 50 }),
  ];
  it('offers a reversal only for spending not yet reversed', () => {
    expect(isReversible(list[0] as Expense, list)).toBe(false);
    expect(isReversible(list[1] as Expense, list)).toBe(false);
    expect(isReversible(list[2] as Expense, list)).toBe(true);
  });
});

describe('parsing', () => {
  it('reads tolerant documents', () => {
    expect(parseCashEntry('a', { kind: 'bogus', amount: -5 }).kind).toBe('adjustment');
    expect(parseExpense('b', { category: 'nope', amount: 7 }).category).toBe('other');
  });
});

describe('the count', () => {
  it('is short when below the book and over when above', () => {
    expect(cashDifference(170_000, 169_000)).toBe(-1_000);
    expect(cashDifference(170_000, 171_500)).toBe(1_500);
    expect(cashDifference(170_000, 170_000)).toBe(0);
  });
});
