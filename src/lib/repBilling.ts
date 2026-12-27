/**
 * What the rep app computes for a sale or a return, as pure functions.
 * Money is integer LKR cents, quantities are whole base units, discounts are
 * whole percentages (at most settings.maxRepDiscountPercent).
 *
 * The listed shop price is final: no VAT is added on a rep invoice.
 */

import { isCreditSale, type CreditMode } from './repCredit';
import { percentOf } from './money';
import { effectivePrices, type PriceList, type PriceListItem } from './priceLists';
import type { Product } from './products';

export type PriceBook = {
  list: PriceList | null;
  overrides: ReadonlyMap<string, PriceListItem>;
};

export const NO_PRICE_BOOK: PriceBook = { list: null, overrides: new Map() };

/** The price a shop pays per base unit: its price list (or the distributor's), else the product's. */
export function shopPrice(product: Product, book: PriceBook, today: string): number {
  return effectivePrices(product, book.list, book.overrides, product.id, today).distributorPrice;
}

export type CartLine = {
  productId: string;
  code: string;
  name: string;
  qty: number;
  unitPrice: number;
  /** Whole percent off this line. */
  discountPercent: number;
};

export type InvoiceLine = {
  productId: string;
  code: string;
  name: string;
  qty: number;
  unitPrice: number;
  lineDiscount: number;
  lineTotal: number;
};

export function priceLine(line: CartLine): InvoiceLine {
  const gross = line.qty * line.unitPrice;
  const lineDiscount = percentOf(gross, line.discountPercent * 100);
  return {
    productId: line.productId,
    code: line.code,
    name: line.name,
    qty: line.qty,
    unitPrice: line.unitPrice,
    lineDiscount,
    lineTotal: gross - lineDiscount,
  };
}

export function cartTotal(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + priceLine(line).lineTotal, 0);
}

export const PAY_MODES = ['cash', 'credit', 'cheque', 'bank_transfer'] as const;
export type PayMode = (typeof PAY_MODES)[number];

export type SaleIssue =
  | 'no_lines'
  | 'bad_quantity'
  | 'discount_too_high'
  | 'not_enough_stock'
  | 'credit_hold'
  | 'hold_reason'
  | 'over_limit'
  | 'paid_too_much'
  | 'cheque_number';

export type SaleCheckInput = {
  lines: readonly CartLine[];
  /** Base units on the vehicle that are not already sold. */
  available: ReadonlyMap<string, number>;
  allowNegativeStock: boolean;
  maxDiscountPercent: number;
  payMode: PayMode;
  /** What is collected now; for a cash sale always the total. */
  paidNow: number;
  chequeNo: string;
  customer: { balance: number; creditLimit: number; creditHold: boolean };
  creditMode: CreditMode;
  holdReason: string;
};

export type SaleCheck = {
  total: number;
  /** Stop the sale. */
  errors: SaleIssue[];
  /** Shown, but the rep may go on. */
  warnings: SaleIssue[];
};

export function checkSale(input: SaleCheckInput): SaleCheck {
  const errors = new Set<SaleIssue>();
  const warnings = new Set<SaleIssue>();
  const total = cartTotal(input.lines);
  if (input.lines.length === 0) errors.add('no_lines');

  const wanted = new Map<string, number>();
  for (const line of input.lines) {
    if (!Number.isSafeInteger(line.qty) || line.qty < 1) errors.add('bad_quantity');
    if (
      !Number.isInteger(line.discountPercent) ||
      line.discountPercent < 0 ||
      line.discountPercent > input.maxDiscountPercent
    ) {
      errors.add('discount_too_high');
    }
    wanted.set(line.productId, (wanted.get(line.productId) ?? 0) + line.qty);
  }
  if (!input.allowNegativeStock) {
    for (const [productId, qty] of wanted) {
      if (qty > (input.available.get(productId) ?? 0)) errors.add('not_enough_stock');
    }
  }

  const paid = input.payMode === 'cash' ? total : input.paidNow;
  if (paid > total) errors.add('paid_too_much');
  if (input.payMode === 'cheque' && paid > 0 && input.chequeNo.trim() === '') {
    errors.add('cheque_number');
  }

  const onCredit = isCreditSale(input.payMode === 'cash');
  if (onCredit) {
    const { creditHold, creditLimit, balance } = input.customer;
    if (creditHold) {
      if (input.creditMode === 'block') errors.add('credit_hold');
      else if (input.holdReason.trim() === '') errors.add('hold_reason');
    }
    if (creditLimit > 0 && balance + total - paid > creditLimit) {
      (input.creditMode === 'block' ? errors : warnings).add('over_limit');
    }
  }
  return { total, errors: [...errors], warnings: [...warnings] };
}

/** An unpaid or partly paid invoice a collection can be set against. */
export type OpenInvoice = { id: string; number: string; date: string; due: number };

/** Shares an amount over open invoices, oldest first; what is left stays on account. */
export function allocateOldestFirst(
  amount: number,
  invoices: readonly OpenInvoice[],
): { invoiceId: string; amount: number }[] {
  const sorted = [...invoices].sort(
    (a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number),
  );
  const out: { invoiceId: string; amount: number }[] = [];
  let left = amount;
  for (const invoice of sorted) {
    if (left <= 0 || out.length >= 50) break;
    const part = Math.min(left, invoice.due);
    if (part <= 0) continue;
    out.push({ invoiceId: invoice.id, amount: part });
    left -= part;
  }
  return out;
}
