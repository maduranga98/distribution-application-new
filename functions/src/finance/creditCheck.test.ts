import { describe, expect, it } from 'vitest';
import { checkCreditHold, isCreditSale, type CreditMode, type ShopSale } from './creditCheck';

const credit: ShopSale = { paymentType: 'credit', total: 100000, paidAmount: 0 };
const cash: ShopSale = { paymentType: 'cash', total: 100000, paidAmount: 100000 };

function decide(sale: ShopSale, creditHold: boolean, mode: CreditMode, overrideReason = '') {
  return checkCreditHold({ sale, creditHold, mode, overrideReason });
}

describe('isCreditSale', () => {
  it('trusts an explicit payment type', () => {
    expect(isCreditSale(credit)).toBe(true);
    expect(isCreditSale(cash)).toBe(false);
    expect(isCreditSale({ paymentType: 'cash', total: 100, paidAmount: 0 })).toBe(false);
  });

  it('reads an untyped sale from its amounts', () => {
    expect(isCreditSale({ paymentType: '', total: 100, paidAmount: 40 })).toBe(true);
    expect(isCreditSale({ paymentType: '', total: 100, paidAmount: 100 })).toBe(false);
  });
});

describe('checkCreditHold without a hold', () => {
  it.each<CreditMode>(['warn', 'block'])('allows credit and cash in %s mode', (mode) => {
    expect(decide(credit, false, mode)).toEqual({ allowed: true, code: 'ok' });
    expect(decide(cash, false, mode)).toEqual({ allowed: true, code: 'ok' });
  });
});

describe('checkCreditHold with a hold', () => {
  it('allows a cash sale in both modes', () => {
    expect(decide(cash, true, 'block')).toEqual({ allowed: true, code: 'cash_sale' });
    expect(decide(cash, true, 'warn')).toEqual({ allowed: true, code: 'cash_sale' });
  });

  it('blocks a credit sale in block mode, whatever the override says', () => {
    expect(decide(credit, true, 'block')).toEqual({ allowed: false, code: 'credit_hold' });
    expect(decide(credit, true, 'block', 'owner agreed')).toEqual({
      allowed: false,
      code: 'credit_hold',
    });
  });

  it('asks for an override reason in warn mode', () => {
    expect(decide(credit, true, 'warn')).toEqual({
      allowed: false,
      code: 'credit_hold_override_needed',
    });
    expect(decide(credit, true, 'warn', '   ')).toEqual({
      allowed: false,
      code: 'credit_hold_override_needed',
    });
  });

  it('lets a credit sale through in warn mode with a reason', () => {
    expect(decide(credit, true, 'warn', 'paid cash on the next visit')).toEqual({
      allowed: true,
      code: 'credit_hold_overridden',
    });
  });

  it('treats an untyped, part-paid sale as credit', () => {
    const untyped: ShopSale = { paymentType: '', total: 100, paidAmount: 10 };
    expect(decide(untyped, true, 'block').allowed).toBe(false);
  });
});
