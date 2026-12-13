import { MAX_QUANTITY } from '../stock/limits';

/**
 * Market returns: goods collected from a shop that cannot be resold at once.
 * The rep app creates marketReturns/{returnNo} (status 'collected') and posts the
 * stock from the shop to the distributor's returns area ret_{distributorId}. The
 * functions here move it on: receive, inspect, claim. Money is integer LKR
 * cents; quantities are whole base units.
 */

export const RETURN_REASONS = [
  'expired',
  'near_expiry',
  'damaged',
  'recalled',
  'unsold',
  'other',
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export const RETURN_STATUSES = [
  'collected',
  'received',
  'inspected',
  'claimed',
  'settled',
  'rejected',
] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

/** What the distributor decides for each line at inspection. back_to_supplier is a claim too. */
export const OUTCOMES = ['resell', 'claim', 'destroy', 'back_to_supplier'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const CLAIM_STATUSES = [
  'submitted',
  'approved',
  'partially_approved',
  'rejected',
  'settled',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/** Most lines on one return; keeps every transaction well under 500 writes. */
export const MAX_RETURN_LINES = 100;
/** Most returns one claim can carry. */
export const MAX_CLAIM_RETURNS = 50;
export const MAX_CENTS = 100_000_000_000;
export const MAX_NOTE_LENGTH = 300;

export function isReturnStatus(value: unknown): value is ReturnStatus {
  return typeof value === 'string' && (RETURN_STATUSES as readonly string[]).includes(value);
}
export function isReason(value: unknown): value is ReturnReason {
  return typeof value === 'string' && (RETURN_REASONS as readonly string[]).includes(value);
}
export function isOutcome(value: unknown): value is Outcome {
  return typeof value === 'string' && (OUTCOMES as readonly string[]).includes(value);
}
/** Whether an outcome sends the line into a claim to the company. */
export function isClaimOutcome(outcome: Outcome | null): boolean {
  return outcome === 'claim' || outcome === 'back_to_supplier';
}

export type ReturnLine = {
  productId: string;
  name: string;
  /** Quantity the rep collected. */
  qty: number;
  reason: ReturnReason;
  batchNo: string;
  expiryDate: string;
  /** Cents per base unit. */
  unitCost: number;
  unitPrice: number;
  /** Quantity the distributor received at the warehouse; null until received. */
  receivedQty: number | null;
  /** Set at inspection. */
  outcome: Outcome | null;
  /** Credit given to the shop for this line, in cents; set at inspection. */
  creditAmount: number;
  /** Evidence stored with a destroyed line. */
  photoPath: string;
};

function text(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function cents(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_CENTS
    ? value
    : null;
}

/** Reads the stored lines; null when any is malformed (so nothing is moved on a bad document). */
export function readLines(raw: unknown): ReturnLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_RETURN_LINES) return null;
  const lines: ReturnLine[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null) return null;
    const line = item as Record<string, unknown>;
    const qty = line.qty;
    const unitCost = cents(line.unitCost);
    const unitPrice = cents(line.unitPrice);
    const received = line.receivedQty;
    if (
      typeof line.productId !== 'string' ||
      line.productId === '' ||
      typeof qty !== 'number' ||
      !Number.isSafeInteger(qty) ||
      qty < 1 ||
      qty > MAX_QUANTITY ||
      !isReason(line.reason) ||
      unitCost === null ||
      unitPrice === null
    ) {
      return null;
    }
    const credit = cents(line.creditAmount);
    lines.push({
      productId: line.productId,
      name: text(line.name, 120),
      qty,
      reason: line.reason,
      batchNo: text(line.batchNo, 60),
      expiryDate: text(line.expiryDate, 10),
      unitCost,
      unitPrice,
      receivedQty:
        typeof received === 'number' && Number.isSafeInteger(received) && received >= 0
          ? received
          : null,
      outcome: isOutcome(line.outcome) ? line.outcome : null,
      creditAmount: credit ?? 0,
      photoPath: text(line.photoPath, 300),
    });
  }
  return lines;
}
