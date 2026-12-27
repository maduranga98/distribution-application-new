import { describe, expect, it } from 'vitest';
import {
  allocateOldestFirst,
  cartTotal,
  checkSale,
  priceLine,
  type SaleCheckInput,
} from './repBilling';

const line = {
  productId: 'p1',
  code: 'A',
  name: 'A',
  qty: 3,
  unitPrice: 1005,
  discountPercent: 10,
};

const base: SaleCheckInput = {
  lines: [line],
  available: new Map([['p1', 3]]),
  allowNegativeStock: false,
  maxDiscountPercent: 10,
  payMode: 'credit',
  paidNow: 0,
  chequeNo: '',
  customer: { balance: 0, creditLimit: 0, creditHold: false },
  creditMode: 'warn',
  holdReason: '',
};

describe('rep billing', () => {
  it('discounts a line in whole cents, rounding half up', () => {
    expect(priceLine(line)).toMatchObject({ lineDiscount: 302, lineTotal: 2713 });
    expect(cartTotal([line, line])).toBe(5426);
  });

  it('accepts a sale within stock and discount', () => {
    expect(checkSale(base)).toEqual({ total: 2713, errors: [], warnings: [] });
  });

  it('adds repeated lines of a product before checking stock', () => {
    expect(checkSale({ ...base, lines: [line, line] }).errors).toContain('not_enough_stock');
    expect(checkSale({ ...base, lines: [line, line], allowNegativeStock: true }).errors).toEqual(
      [],
    );
  });

  it('refuses a discount above the company limit', () => {
    expect(checkSale({ ...base, maxDiscountPercent: 5 }).errors).toContain('discount_too_high');
  });

  it('asks for a reason on a held shop in warn mode and refuses in block mode', () => {
    const held = { ...base, customer: { balance: 0, creditLimit: 0, creditHold: true } };
    expect(checkSale(held).errors).toEqual(['hold_reason']);
    expect(checkSale({ ...held, holdReason: 'owner agreed' }).errors).toEqual([]);
    expect(checkSale({ ...held, creditMode: 'block' }).errors).toEqual(['credit_hold']);
    expect(checkSale({ ...held, payMode: 'cash' }).errors).toEqual([]);
  });

  it('warns or blocks past the credit limit', () => {
    const over = { ...base, customer: { balance: 9000, creditLimit: 10000, creditHold: false } };
    expect(checkSale(over).warnings).toEqual(['over_limit']);
    expect(checkSale({ ...over, creditMode: 'block' }).errors).toEqual(['over_limit']);
  });

  it('needs a cheque number and never takes more than the total', () => {
    expect(checkSale({ ...base, payMode: 'cheque', paidNow: 100 }).errors).toContain(
      'cheque_number',
    );
    expect(checkSale({ ...base, paidNow: 9999 }).errors).toContain('paid_too_much');
  });

  it('pays the oldest invoices first and leaves the rest on account', () => {
    const open = [
      { id: 'b', number: 'B', date: '2026-12-02', due: 500 },
      { id: 'a', number: 'A', date: '2026-12-01', due: 300 },
    ];
    expect(allocateOldestFirst(600, open)).toEqual([
      { invoiceId: 'a', amount: 300 },
      { invoiceId: 'b', amount: 300 },
    ]);
    expect(allocateOldestFirst(1000, open)).toHaveLength(2);
  });
});
