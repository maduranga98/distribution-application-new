/**
 * The credit-hold check of a sale to a shop, as a pure function. The same rule
 * is enforced for clients by the invoices create rule in firestore.rules (the
 * rep app writes its invoices straight to Firestore) and mirrored in
 * src/lib/creditHold.ts for the dashboard and the rep app contract.
 *
 * A held shop may still be sold to for cash. A credit sale is refused in
 * creditLimitMode 'block'. In 'warn' it goes ahead only when the invoice
 * carries an override with a reason, which is stored on the invoice.
 */

export type CreditMode = 'warn' | 'block';
export type PaymentType = 'cash' | 'credit';

export type ShopSale = {
  /** What the invoice says; missing means the amounts decide. */
  paymentType: PaymentType | '';
  total: number;
  paidAmount: number;
};

/** A sale is on credit when it says so, or when it says nothing and is not paid in full. */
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
  mode: CreditMode;
  /** The reason the caller gave for going ahead, or '' when none. */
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
