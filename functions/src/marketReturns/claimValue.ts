/**
 * What a claimed line is worth when the company decides it, shared by the Cloud
 * Functions and the dashboard.
 *
 * This file exists twice, identical apart from the import: functions/src/marketReturns/claimValue.ts
 * and src/lib/claimValue.ts. Change one, change the other.
 *
 * The default credit is what the distributor paid the company for the goods: the
 * company price, less the trade discount, plus VAT. Money is integer LKR cents.
 */

import { percentOfCents } from '../billing/calc';

export type ClaimPricing = {
  /** Cents per base unit on the company's price list. */
  companyPrice: number;
  vatApplicable: boolean;
  /** Whole percent. */
  tradeDiscountPercent: number;
  /** Whole percent. */
  vatRate: number;
};

/** What `qty` units cost the distributor; 0 when the product has no company price. */
export function paidValue(qty: number, pricing: ClaimPricing): number {
  const gross = qty * pricing.companyPrice;
  const net = gross - percentOfCents(gross, pricing.tradeDiscountPercent);
  return net + (pricing.vatApplicable ? percentOfCents(net, pricing.vatRate) : 0);
}

/** The credit offered for an approved quantity: what was paid, else the claimed cost. */
export function defaultClaimCredit(qty: number, unitCost: number, pricing: ClaimPricing): number {
  const paid = paidValue(qty, pricing);
  return paid > 0 ? paid : qty * unitCost;
}

/** The most the company may credit for an approved quantity. */
export function maxClaimCredit(qty: number, unitCost: number, pricing: ClaimPricing): number {
  return Math.max(paidValue(qty, pricing), qty * unitCost);
}

export type DecidedLine = { qty: number; approvedQty: number; credit: number; fullCredit: number };

export type Decision = 'approved' | 'partially_approved' | 'rejected';

/**
 * Approved: every unit at no less than the default credit. Rejected: no unit.
 * Anything between is partly approved.
 */
export function decisionOf(lines: readonly DecidedLine[]): Decision {
  if (lines.every((line) => line.approvedQty === 0)) return 'rejected';
  const full = lines.every(
    (line) => line.approvedQty === line.qty && line.credit >= line.fullCredit,
  );
  return full ? 'approved' : 'partially_approved';
}
