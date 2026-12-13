import { describe, expect, it } from 'vitest';
import { checkCreditHold, isCreditSale, type ShopSale } from './creditHold';
import type { CreditLimitMode } from './settings';

const credit: ShopSale = { paymentType: 'credit', total: 100000, paidAmount: 0 };
const cash: ShopSale = { paymentType: 'cash', total: 100000, paidAmount: 100000 };

const decide = (sale: ShopSale, creditHold: boolean, mode: CreditLimitMode, overrideReason = '') =>
  checkCreditHold({ sale, creditHold, mode, overrideReason });

describe('credit hold check, with and without a hold, in both modes', () => {
  it.each<CreditLimitMode>(['warn', 'block'])('without a hold allows everything in %s', (mode) => {
    expect(decide(credit, false, mode).allowed).toBe(true);
    expect(decide(cash, false, mode).allowed).toBe(true);
  });

  it.each<CreditLimitMode>(['warn', 'block'])('with a hold allows cash in %s', (mode) => {
    expect(decide(cash, true, mode)).toEqual({ allowed: true, code: 'cash_sale' });
  });

  it('with a hold blocks credit in block mode, override or not', () => {
    expect(decide(credit, true, 'block')).toEqual({ allowed: false, code: 'credit_hold' });
    expect(decide(credit, true, 'block', 'because').allowed).toBe(false);
  });

  it('with a hold needs a reason to sell on credit in warn mode', () => {
    expect(decide(credit, true, 'warn').code).toBe('credit_hold_override_needed');
    expect(decide(credit, true, 'warn', ' ').allowed).toBe(false);
    expect(decide(credit, true, 'warn', 'paid at the counter')).toEqual({
      allowed: true,
      code: 'credit_hold_overridden',
    });
  });

  it('reads an untyped sale from its amounts', () => {
    expect(isCreditSale({ paymentType: '', total: 100, paidAmount: 99 })).toBe(true);
    expect(isCreditSale({ paymentType: '', total: 100, paidAmount: 100 })).toBe(false);
  });
});
