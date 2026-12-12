import { describe, expect, it } from 'vitest';
import {
  ageingByParty,
  balancesCsv,
  bucketOf,
  buildBalanceRows,
  creditTone,
  creditUsagePercent,
  daysBetween,
  openItemOf,
  summarizePeriod,
  totalBalances,
} from './balances';
import type { InvoiceSource } from './financeSources';
import type { Movement } from './statement';

const move = (id: string, kind: Movement['kind'], date: string, amount: number): Movement => ({
  id,
  kind,
  date,
  number: id,
  text: '',
  amount,
  order: 0,
});

describe('ageing', () => {
  it('counts days between dates', () => {
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30);
    expect(daysBetween('2026-02-01', '2026-01-01')).toBe(-31);
  });

  it('puts days past due into the right bucket', () => {
    expect(bucketOf(-5)).toBe('current');
    expect(bucketOf(0)).toBe('current');
    expect(bucketOf(1)).toBe('d1_30');
    expect(bucketOf(30)).toBe('d1_30');
    expect(bucketOf(31)).toBe('d31_60');
    expect(bucketOf(60)).toBe('d31_60');
    expect(bucketOf(61)).toBe('d61_90');
    expect(bucketOf(90)).toBe('d61_90');
    expect(bucketOf(91)).toBe('over90');
  });

  it('ages open items by due date, falling back to the issue date', () => {
    const map = ageingByParty(
      [
        { partyId: 'c1', date: '2026-01-01', dueDate: '2026-12-31', due: 100 },
        { partyId: 'c1', date: '2026-12-01', dueDate: '', due: 200 },
        { partyId: 'c1', date: '2026-01-01', dueDate: '2026-06-01', due: 300 },
        { partyId: 'c2', date: '2026-01-01', dueDate: '2026-12-10', due: 50 },
      ],
      '2026-12-12',
    );
    expect(map.get('c1')).toEqual({ current: 100, d1_30: 200, d31_60: 0, d61_90: 0, over90: 300 });
    expect(map.get('c2')?.d1_30).toBe(50);
  });

  it('skips returns, cancelled and paid invoices', () => {
    const base: InvoiceSource = {
      id: 'i',
      kind: 'sale',
      number: 'n',
      partyId: 'c',
      distributorId: 'd',
      date: '2026-01-01',
      dueDate: '',
      total: 10,
      paid: 0,
      due: 10,
      cancelled: false,
      cancelledDate: '',
      createdAt: null,
    };
    expect(openItemOf(base)).not.toBeNull();
    expect(openItemOf({ ...base, kind: 'return' })).toBeNull();
    expect(openItemOf({ ...base, cancelled: true })).toBeNull();
    expect(openItemOf({ ...base, due: 0 })).toBeNull();
  });
});

describe('credit usage', () => {
  it('is an integer percent, null without a limit', () => {
    expect(creditUsagePercent(5000, 10000)).toBe(50);
    expect(creditUsagePercent(3333, 10000)).toBe(33);
    expect(creditUsagePercent(15000, 10000)).toBe(150);
    expect(creditUsagePercent(-5, 10000)).toBe(0);
    expect(creditUsagePercent(5000, 0)).toBeNull();
  });

  it('chooses a tone', () => {
    expect(creditTone(50)).toBe('ok');
    expect(creditTone(80)).toBe('warn');
    expect(creditTone(100)).toBe('over');
  });
});

describe('period summary', () => {
  const movements = [
    move('s1', 'sale', '2026-01-05', 1000),
    move('p1', 'payment', '2026-02-05', -400),
    move('a1', 'adjustment', '2026-02-10', 50),
    move('s2', 'sale', '2026-03-05', 300),
    move('r1', 'return', '2026-02-20', -100),
  ];

  it('derives opening and closing from the stored balance', () => {
    // 1000 - 400 + 50 + 300 - 100 = 850
    const summary = summarizePeriod(movements, 850, '2026-02-01', '2026-02-28');
    expect(summary).toEqual({ opening: 1000, billed: -100, paid: 400, adjustments: 50, closing: 550 });
    expect(summary.opening + summary.billed - summary.paid + summary.adjustments).toBe(summary.closing);
  });

  it('builds rows and totals', () => {
    const rows = buildBalanceRows(
      'customer',
      [
        { id: 'c1', code: 'C1', name: 'Shop', distributorId: 'd1', balance: 850, creditLimit: 1000 },
        { id: 'c2', code: 'C2', name: 'Other', distributorId: 'd1', balance: 0, creditLimit: 0 },
      ],
      new Map([['c1', movements]]),
      new Map(),
      '2026-01-01',
      '2026-12-31',
    );
    expect(rows[0]?.usagePercent).toBe(85);
    expect(rows[1]?.usagePercent).toBeNull();
    expect(totalBalances(rows).closing).toBe(850);
    expect(balancesCsv(rows, (key) => key).split('\n')).toHaveLength(3);
  });
});
