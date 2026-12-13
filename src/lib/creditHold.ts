/**
 * The credit-hold check of a sale to a shop. Mirrors
 * functions/src/finance/creditCheck.ts, and the invoices create rule in
 * firestore.rules enforces the same decision for every client, including the
 * rep app, which writes its invoices straight to Firestore.
 *
 * A held shop may still be sold to for cash. A credit sale is refused when
 * creditLimitMode is 'block'. In 'warn' it goes ahead only when the invoice
 * carries creditOverride.reason.
 */

import type { CreditLimitMode } from './settings';

export type PaymentType = 'cash' | 'credit';

export type ShopSale = {
  paymentType: PaymentType | '';
  total: number;
  paidAmount: number;
};

export function isCreditSale(sale: ShopSale): boolean {
  if (sale.paymentType === 'credit') return true;
  if (sale.paymentType === 'cash') return false;
  return sale.paidAmount < sale.total;
}

export type CreditHoldCode =
  'ok' | 'cash_sale' | 'credit_hold' | 'credit_hold_override_needed' | 'credit_hold_overridden';

export type CreditHoldDecision = { allowed: boolean; code: CreditHoldCode };

export function checkCreditHold(input: {
  sale: ShopSale;
  creditHold: boolean;
  mode: CreditLimitMode;
  overrideReason: string;
}): CreditHoldDecision {
  if (!input.creditHold) return { allowed: true, code: 'ok' };
  if (!isCreditSale(input.sale)) return { allowed: true, code: 'cash_sale' };
  if (input.mode === 'block') return { allowed: false, code: 'credit_hold' };
  if (input.overrideReason.trim() === '') {
    return { allowed: false, code: 'credit_hold_override_needed' };
  }
  return { allowed: true, code: 'credit_hold_overridden' };
}
