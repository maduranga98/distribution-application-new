import { describe, expect, it } from 'vitest';
import { parseBill } from './bills';
import { parseCompanyEntry } from './companyAccounts';
import {
  attention,
  cashFlow,
  distributorRows,
  marginBp,
  monthlyTrend,
  payables,
  profitAndLoss,
  type Books,
} from './companyReport';

const TODAY = '2026-12-20';
const PERIOD = { from: '2026-12-01', to: '2026-12-31' };

const bill = (id: string, extra: Record<string, unknown> = {}) =>
  parseBill(id, {
    distributorId: 'd1',
    issueDate: '2026-12-02',
    dueDate: '2026-12-10',
    status: 'issued',
    totals: { total: 118_000, vat: 18_000 },
    items: [{ productId: 'p1', qty: 10 }],
    ...extra,
  });

const entry = (id: string, data: Record<string, unknown>) =>
  parseCompanyEntry(id, { kind: 'expense', date: '2026-12-05', category: 'rent', ...data });

const books: Books = {
  bills: [bill('a'), bill('b', { status: 'cancelled' }), bill('old', { issueDate: '2026-10-01' })],
  credits: [{ distributorId: 'd1', type: 'credit_note', amount: 5_000, date: '2026-12-03' }],
  receipts: [
    {
      distributorId: 'd1',
      amount: 50_000,
      method: 'cash',
      status: 'received',
      date: '2026-12-04',
      bankedDate: '',
    },
  ],
  costs: new Map([['p1', 6_000]]),
  entries: [
    entry('rent', { amount: 11_800, vat: 1_800, accountId: 'boc' }),
    entry('stock', { amount: 70_000, category: 'stock_purchase' }),
    entry('wrong', { amount: 900, accountId: 'boc' }),
    entry('rev_wrong', { amount: -900, accountId: 'boc', reversesId: 'wrong' }),
  ],
};

describe('profit and loss', () => {
  it('leaves out VAT, cancelled bills, stock purchases and reversed entries', () => {
    const result = profitAndLoss(books, PERIOD);
    expect(result).toMatchObject({
      sales: 100_000,
      credits: 5_000,
      costOfGoods: 60_000,
      grossProfit: 35_000,
      expenses: 10_000,
      netProfit: 25_000,
      vatOut: 18_000,
      vatIn: 1_800,
      vatDue: 16_200,
      uncostedLines: 0,
    });
    expect(result.byCategory).toEqual([{ category: 'rent', total: 10_000 }]);
  });

  it('counts lines with no cost price', () => {
    expect(profitAndLoss({ ...books, costs: new Map() }, PERIOD).uncostedLines).toBe(1);
  });

  it('gives a margin in basis points', () => {
    expect(marginBp(35_000, 95_000)).toBe(3_684);
    expect(marginBp(1, 0)).toBe(0);
  });
});

describe('money in and out', () => {
  it('counts receipts and paid entries only', () => {
    expect(cashFlow(books, PERIOD)).toEqual({ moneyIn: 50_000, moneyOut: 11_800 });
  });

  it('lists six months, oldest first', () => {
    const rows = monthlyTrend(books, TODAY);
    expect(rows.map((row) => row.month)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    expect(rows[3]?.sales).toBe(100_000);
  });
});

describe('what needs attention', () => {
  const owed = payables(
    [
      entry('late', { amount: 500, dueDate: '2026-12-19' }),
      entry('soon', { amount: 700, dueDate: '2026-12-25' }),
      entry('far', { amount: 900, dueDate: '2027-03-01' }),
    ],
    TODAY,
  );

  it('splits what is owed by due date', () => {
    expect(owed).toMatchObject({ total: 2_100, overdue: 500, dueSoon: 700, due30: 1_200 });
  });

  it('lists the urgent things first', () => {
    const distributors = distributorRows(
      books,
      [{ id: 'd1', name: 'One', balance: 200_000, creditLimit: 100_000 }],
      PERIOD,
      TODAY,
    );
    expect(distributors[0]).toMatchObject({ sales: 100_000, received: 50_000, overdue: 236_000 });
    const items = attention({
      payables: owed,
      cash: 1_000,
      distributors,
      month: profitAndLoss(books, PERIOD),
    });
    expect(items.map((item) => item.type)).toEqual([
      'payablesOverdue',
      'cashShort',
      'distributorsOverdue',
      'overLimit',
      'payablesDueSoon',
    ]);
  });
});
