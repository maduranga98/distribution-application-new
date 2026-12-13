import { describe, expect, it } from 'vitest';
import { applyCreditFilters, hasActiveFilter, isOverLimit, NO_FILTERS } from './creditFilters';
import { NO_EXTRAS, ageFacts, buildBalanceRows, lastPaymentDates } from './balances';
import type { BalanceRow } from './balances';
import type { Movement } from './statement';

const parties = [
  { id: 'a', code: 'A', name: 'A', distributorId: 'd1', balance: 500, creditLimit: 400 },
  {
    id: 'b',
    code: 'B',
    name: 'B',
    distributorId: 'd1',
    balance: 300,
    creditLimit: 400,
    creditHold: true,
  },
  { id: 'c', code: 'C', name: 'C', distributorId: 'd1', balance: 900, creditLimit: 0 },
  { id: 'd', code: 'D', name: 'D', distributorId: 'd1', balance: 400, creditLimit: 400 },
];

function rows(): BalanceRow[] {
  const extras = new Map([
    ['a', { overdueDays: 45, oldestDays: 60 }],
    ['b', { overdueDays: 5, oldestDays: 20, hasOpenPromise: true }],
    ['c', { overdueDays: 120, oldestDays: 150 }],
  ]);
  return buildBalanceRows(
    'customer',
    parties,
    new Map(),
    new Map(),
    '2026-12-01',
    '2026-12-13',
    extras,
  );
}

const ids = (list: BalanceRow[]) => list.map((row) => row.partyId);

describe('applyCreditFilters', () => {
  it('shows every row with no filter', () => {
    expect(ids(applyCreditFilters(rows(), NO_FILTERS))).toEqual(['a', 'b', 'c', 'd']);
    expect(hasActiveFilter(NO_FILTERS)).toBe(false);
  });

  it('over limit means above a limit that is set', () => {
    expect(ids(applyCreditFilters(rows(), { ...NO_FILTERS, overLimit: true }))).toEqual(['a']);
    expect(isOverLimit({ balance: 400, creditLimit: 400 })).toBe(false);
    expect(isOverLimit({ balance: 10, creditLimit: 0 })).toBe(false);
  });

  it('overdue by N days keeps rows at least N days past due', () => {
    expect(ids(applyCreditFilters(rows(), { ...NO_FILTERS, overdueDays: 30 }))).toEqual(['a', 'c']);
    expect(ids(applyCreditFilters(rows(), { ...NO_FILTERS, overdueDays: 5 }))).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(ids(applyCreditFilters(rows(), { ...NO_FILTERS, overdueDays: 0 }))).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('on hold and open promise', () => {
    expect(ids(applyCreditFilters(rows(), { ...NO_FILTERS, onHold: true }))).toEqual(['b']);
    expect(ids(applyCreditFilters(rows(), { ...NO_FILTERS, openPromise: true }))).toEqual(['b']);
  });

  it('combines filters with and', () => {
    expect(
      ids(applyCreditFilters(rows(), { ...NO_FILTERS, overLimit: true, overdueDays: 30 })),
    ).toEqual(['a']);
    expect(
      ids(applyCreditFilters(rows(), { ...NO_FILTERS, overLimit: true, onHold: true })),
    ).toEqual([]);
  });
});

describe('row facts', () => {
  it('ageFacts reports the oldest unpaid invoice and the worst overdue', () => {
    const facts = ageFacts(
      [
        { partyId: 'a', date: '2026-10-01', dueDate: '2026-10-15', due: 100 },
        { partyId: 'a', date: '2026-12-01', dueDate: '2026-12-31', due: 100 },
        { partyId: 'a', date: '2026-01-01', dueDate: '2026-01-05', due: 0 },
        { partyId: 'b', date: '2026-12-10', dueDate: '', due: 50 },
      ],
      '2026-12-13',
    );
    expect(facts.get('a')).toEqual({ oldestDays: 73, overdueDays: 59 });
    expect(facts.get('b')).toEqual({ oldestDays: 3, overdueDays: 3 });
    expect(facts.has('zz')).toBe(false);
  });

  it('lastPaymentDates takes the latest payment of each party', () => {
    const move = (kind: Movement['kind'], date: string): Movement => ({
      id: date,
      kind,
      date,
      number: '',
      text: '',
      amount: -1,
      order: 0,
    });
    const dates = lastPaymentDates(
      new Map([
        [
          'a',
          [
            move('payment', '2026-11-01'),
            move('payment', '2026-12-02'),
            move('sale', '2026-12-10'),
          ],
        ],
        ['b', [move('sale', '2026-12-10')]],
      ]),
    );
    expect(dates.get('a')).toBe('2026-12-02');
    expect(dates.has('b')).toBe(false);
  });

  it('defaults for a row with no extras', () => {
    const [row] = buildBalanceRows(
      'customer',
      parties.slice(0, 1),
      new Map(),
      new Map(),
      '2026-12-01',
      '2026-12-13',
    );
    expect(row).toMatchObject(NO_EXTRAS);
  });
});
