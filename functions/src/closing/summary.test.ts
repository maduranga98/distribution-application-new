import { describe, expect, it } from 'vitest';
import { summariseDay } from './summary';

const line = (qty: number, lineTotal: number) => ({ productId: 'p1', qty, lineTotal });
const paid = (method: string, amount: number, invoiceId?: string) => ({
  type: 'customer',
  method,
  status: 'received',
  amount,
  allocations: invoiceId ? [{ invoiceId, amount }] : [],
});

describe('summariseDay', () => {
  const summary = summariseDay(
    [
      { id: 'a', type: 'sale', total: 10_000, lines: [line(2, 10_000)] },
      { id: 'b', type: 'sale', total: 6_000, lines: [line(1, 6_000)] },
      { id: 'c', type: 'sale', total: 4_000, lines: [line(1, 4_000)] },
      { id: 'x', type: 'sale', total: 9_000, status: 'cancelled', lines: [line(9, 9_000)] },
      { id: 'r1', type: 'return', total: 1_000, cashRefund: true, lines: [] },
      { id: 'r2', type: 'return', total: 500, lines: [] },
    ],
    [paid('cash', 10_000, 'a'), paid('cheque', 4_000, 'c'), paid('cash', 2_500, 'old')],
  );

  it('adds up what was sold, leaving cancelled bills out', () => {
    expect(summary.sold).toEqual([{ productId: 'p1', qty: 4, amount: 20_000 }]);
    expect(summary.bills).toBe(3);
  });

  it('balances sales, credit, cheques, collections and cash returns to the cash', () => {
    expect(summary).toMatchObject({
      sales: 20_000,
      creditGiven: 6_000,
      cheques: 4_000,
      creditCollected: 2_500,
      returns: 1_500,
      cashReturns: 1_000,
      cash: 11_500,
    });
    const { sales, creditGiven, cheques, bank, creditCollected, cashReturns, cash } = summary;
    expect(sales - creditGiven - cheques - bank + creditCollected - cashReturns).toBe(cash);
  });
});

describe('returns taken off a bill', () => {
  const summary = summariseDay(
    [
      {
        id: 'a',
        type: 'sale',
        total: 7_000,
        lines: [line(2, 10_000)],
        returnLines: [line(1, 2_000)],
        returnTotal: 2_000,
        marketLines: [{ productId: 'p2', qty: 1, lineTotal: 1_000 }],
        marketTotal: 1_000,
      },
    ],
    [paid('cash', 7_000, 'a')],
  );

  it('lists sales and market returns apart and takes each off once', () => {
    expect(summary).toMatchObject({
      gross: 10_000,
      salesReturned: [{ productId: 'p1', qty: 1, amount: 2_000 }],
      salesReturnAmount: 2_000,
      marketReturned: [{ productId: 'p2', qty: 1, amount: 1_000 }],
      marketReturnAmount: 1_000,
      sales: 7_000,
      creditGiven: 0,
      cash: 7_000,
    });
  });
});
