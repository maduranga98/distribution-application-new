import { describe, expect, it } from 'vitest';
import {
  canOverrideCredit,
  checkCredit,
  computeBill,
  dueDateFor,
  isIsoDate,
  percentOfCents,
  type BillInputLine,
} from './billing';

function line(overrides: Partial<BillInputLine> = {}): BillInputLine {
  return {
    productId: 'p1',
    code: 'P1',
    name: 'Product 1',
    qty: 10,
    unitPrice: 10_000,
    lineDiscount: 0,
    vatApplicable: true,
    ...overrides,
  };
}

function totalsOf(lines: BillInputLine[], tradeDiscountPercent = 0, vatRate = 18) {
  const result = computeBill({ lines, tradeDiscountPercent, vatRate });
  if (!result.ok) throw new Error(`expected a bill, got ${result.error}`);
  return result.totals;
}

describe('computeBill: totals', () => {
  it('prices a bill with VAT on VAT-applicable lines only and a trade discount', () => {
    const result = computeBill({
      lines: [
        line({ productId: 'a', code: 'A', qty: 8, unitPrice: 10_000 }),
        line({ productId: 'b', code: 'B', qty: 5, unitPrice: 2_000, vatApplicable: false }),
      ],
      tradeDiscountPercent: 10,
      vatRate: 18,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lines.map((entry) => entry.lineTotal)).toEqual([80_000, 10_000]);
    // 90,000 less 10% = 81,000. The VAT lines carry 80,000/90,000 of the 9,000 discount.
    expect(result.totals).toEqual({
      subtotal: 90_000,
      tradeDiscount: 9_000,
      vatableAmount: 72_000,
      vat: 12_960,
      total: 93_960,
    });
  });

  it('charges VAT on the whole discounted subtotal when every line is VAT-applicable', () => {
    const totals = totalsOf([line({ qty: 3, unitPrice: 3_333 })], 7);
    // 9,999 less 7% (699.93 -> 700) = 9,299; VAT 18% of that is 1,673.82 -> 1,674.
    expect(totals).toEqual({
      subtotal: 9_999,
      tradeDiscount: 700,
      vatableAmount: 9_299,
      vat: 1_674,
      total: 10_973,
    });
    expect(totals.vatableAmount).toBe(totals.subtotal - totals.tradeDiscount);
  });

  it('charges no VAT when no line is VAT-applicable', () => {
    const totals = totalsOf([line({ vatApplicable: false })], 5);
    expect(totals).toEqual({
      subtotal: 100_000,
      tradeDiscount: 5_000,
      vatableAmount: 0,
      vat: 0,
      total: 95_000,
    });
  });

  it('takes a line discount off before the trade discount', () => {
    const result = computeBill({
      lines: [line({ qty: 4, unitPrice: 2_500, lineDiscount: 1_000 })],
      tradeDiscountPercent: 10,
      vatRate: 18,
    });
    expect(result.ok && result.lines[0]?.lineTotal).toBe(9_000);
    expect(result.ok && result.totals).toEqual({
      subtotal: 9_000,
      tradeDiscount: 900,
      vatableAmount: 8_100,
      vat: 1_458,
      total: 9_558,
    });
  });

  it('handles no discount, a full discount and a zero VAT rate', () => {
    expect(totalsOf([line()], 0).total).toBe(118_000);
    expect(totalsOf([line()], 100)).toMatchObject({ tradeDiscount: 100_000, vat: 0, total: 0 });
    expect(totalsOf([line()], 0, 0)).toMatchObject({ vat: 0, total: 100_000 });
  });

  it('copies the line fields and keeps the input order', () => {
    const result = computeBill({
      lines: [line({ productId: 'z', name: 'Zed' }), line({ productId: 'a', name: 'Ay' })],
      tradeDiscountPercent: 0,
      vatRate: 18,
    });
    expect(result.ok && result.lines.map((entry) => entry.productId)).toEqual(['z', 'a']);
  });
});

describe('computeBill: rounding', () => {
  it('rounds the trade discount half up to a cent', () => {
    expect(percentOfCents(25, 10)).toBe(3); // 2.5
    expect(percentOfCents(24, 10)).toBe(2); // 2.4
    expect(percentOfCents(26, 10)).toBe(3); // 2.6
    expect(percentOfCents(5, 10)).toBe(1); // 0.5
    expect(percentOfCents(4, 10)).toBe(0); // 0.4
    expect(percentOfCents(0, 10)).toBe(0);
  });

  it('rounds VAT half up to a cent', () => {
    expect(totalsOf([line({ qty: 1, unitPrice: 25 })]).vat).toBe(5); // 4.5
    expect(totalsOf([line({ qty: 1, unitPrice: 1_005 })]).vat).toBe(181); // 180.9
    expect(totalsOf([line({ qty: 1, unitPrice: 2 })]).vat).toBe(0); // 0.36
    expect(totalsOf([line({ qty: 1, unitPrice: 3 })]).vat).toBe(1); // 0.54
  });

  it('rounds the VAT once over all VAT lines, not line by line', () => {
    // Three lines of 25 cents: 18% of each is 4.5 (5 when rounded alone, 15 in all),
    // but 18% of the 75 together is 13.5, which rounds to 14.
    const lines = ['a', 'b', 'c'].map((productId) => line({ productId, qty: 1, unitPrice: 25 }));
    expect(totalsOf(lines).vat).toBe(14);
  });

  it('shares the discount between VAT and non-VAT lines without losing a cent', () => {
    const totals = totalsOf(
      [
        line({ productId: 'a', qty: 1, unitPrice: 101 }),
        line({ productId: 'b', qty: 1, unitPrice: 202, vatApplicable: false }),
      ],
      10,
    );
    // Subtotal 303, discount 30.3 -> 30; the VAT line carries 30 x 101/303 = 10.
    expect(totals.tradeDiscount).toBe(30);
    expect(totals.vatableAmount).toBe(91);
    expect(totals.vat).toBe(16); // 16.38
    expect(totals.total).toBe(303 - 30 + 16);
  });

  it('stays exact on very large bills', () => {
    const totals = totalsOf(
      [line({ qty: 1_000, unitPrice: 999_999_999, vatApplicable: true })],
      33,
      18,
    );
    expect(Number.isSafeInteger(totals.total)).toBe(true);
    expect(totals.subtotal).toBe(999_999_999_000);
    expect(totals.tradeDiscount).toBe(329_999_999_670);
  });
});

describe('computeBill: refusals', () => {
  const refuse = (
    lines: BillInputLine[],
    tradeDiscountPercent = 0,
    vatRate = 18,
  ): string | null => {
    const result = computeBill({ lines, tradeDiscountPercent, vatRate });
    return result.ok ? null : result.error;
  };

  it('needs at least one line, and not too many', () => {
    expect(refuse([])).toBe('no_lines');
    const many = Array.from({ length: 51 }, (_, index) => line({ productId: `p${index}` }));
    expect(refuse(many)).toBe('too_many_lines');
  });

  it('refuses a bad line', () => {
    expect(refuse([line({ qty: 0 })])).toBe('invalid_line');
    expect(refuse([line({ qty: 1.5 })])).toBe('invalid_line');
    expect(refuse([line({ unitPrice: -1 })])).toBe('invalid_line');
    expect(refuse([line({ unitPrice: 10.5 })])).toBe('invalid_line');
    expect(refuse([line({ productId: '' })])).toBe('invalid_line');
    expect(refuse([line({ lineDiscount: -1 })])).toBe('invalid_line');
    expect(refuse([line({ qty: 1, unitPrice: 100, lineDiscount: 101 })])).toBe('invalid_line');
    expect(refuse([line(), line()])).toBe('invalid_line');
  });

  it('refuses percentages that are not whole numbers from 0 to 100', () => {
    expect(refuse([line()], 101)).toBe('invalid_percent');
    expect(refuse([line()], -1)).toBe('invalid_percent');
    expect(refuse([line()], 2.5)).toBe('invalid_percent');
    expect(refuse([line()], 0, 18.5)).toBe('invalid_vat_rate');
    expect(refuse([line()], 0, -1)).toBe('invalid_vat_rate');
  });

  it('refuses a bill too large to stay exact', () => {
    const big = (productId: string) =>
      line({ productId, qty: 1_000_000, unitPrice: 1_000_000_000 - 1 });
    expect(refuse([big('a'), big('b')])).toBe('too_large');
  });
});

describe('dueDateFor', () => {
  it('adds the payment terms to the issue date', () => {
    expect(dueDateFor('2026-12-11', 30)).toBe('2027-01-10');
    expect(dueDateFor('2026-12-11', 0)).toBe('2026-12-11');
    expect(dueDateFor('2026-06-01', 45)).toBe('2026-07-16');
  });

  it('carries across the end of a month', () => {
    expect(dueDateFor('2026-01-31', 1)).toBe('2026-02-01');
    expect(dueDateFor('2026-01-31', 28)).toBe('2026-02-28');
    expect(dueDateFor('2026-01-31', 30)).toBe('2026-03-02');
    expect(dueDateFor('2026-04-30', 30)).toBe('2026-05-30');
    expect(dueDateFor('2026-05-31', 30)).toBe('2026-06-30');
  });

  it('carries across the end of a year', () => {
    expect(dueDateFor('2026-12-31', 1)).toBe('2027-01-01');
    expect(dueDateFor('2026-12-31', 365)).toBe('2027-12-31');
  });

  it('knows leap years', () => {
    expect(dueDateFor('2028-02-28', 1)).toBe('2028-02-29');
    expect(dueDateFor('2028-02-29', 1)).toBe('2028-03-01');
    expect(dueDateFor('2024-01-31', 29)).toBe('2024-02-29');
    expect(dueDateFor('2026-02-28', 1)).toBe('2026-03-01');
    expect(dueDateFor('2028-02-29', 365)).toBe('2029-02-28');
  });

  it('refuses an impossible date or term', () => {
    expect(() => dueDateFor('2026-02-30', 30)).toThrow(RangeError);
    expect(() => dueDateFor('26-02-01', 30)).toThrow(RangeError);
    expect(() => dueDateFor('2026-02-01', -1)).toThrow(RangeError);
    expect(() => dueDateFor('2026-02-01', 366)).toThrow(RangeError);
    expect(() => dueDateFor('2026-02-01', 1.5)).toThrow(RangeError);
  });

  it('recognises calendar dates', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('2026-1-01')).toBe(false);
  });
});

describe('credit control', () => {
  it('adds the bill to the outstanding balance and compares it with the limit', () => {
    expect(checkCredit({ balance: 400_000, creditLimit: 500_000, billTotal: 100_000 })).toEqual({
      creditLimit: 500_000,
      balance: 400_000,
      billTotal: 100_000,
      projected: 500_000,
      exceeded: false,
      overBy: 0,
    });
    expect(
      checkCredit({ balance: 400_000, creditLimit: 500_000, billTotal: 100_001 }),
    ).toMatchObject({ exceeded: true, overBy: 1, projected: 500_001 });
  });

  it('treats a limit of 0 as no limit', () => {
    expect(checkCredit({ balance: 9_000_000, creditLimit: 0, billTotal: 1_000_000 }).exceeded).toBe(
      false,
    );
  });

  it('lets the owner always override and a manager only in warn mode', () => {
    expect(canOverrideCredit('owner', 'warn')).toBe(true);
    expect(canOverrideCredit('owner', 'block')).toBe(true);
    expect(canOverrideCredit('manager', 'warn')).toBe(true);
    expect(canOverrideCredit('manager', 'block')).toBe(false);
    expect(canOverrideCredit('store', 'warn')).toBe(false);
    expect(canOverrideCredit('distributor', 'warn')).toBe(false);
  });
});
