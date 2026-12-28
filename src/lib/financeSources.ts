/**
 * The invoices and balance adjustments the finance screens read, parsed
 * tolerantly (the documents are written by reps and Cloud Functions, so
 * nothing is trusted to be present). Money is integer LKR cents.
 */

import { toColomboDate } from './dates';
import { isRecord, readDate, readInt, readText } from './readers';

export type PartyType = 'customer' | 'distributor';

export function isPartyType(value: unknown): value is PartyType {
  return value === 'customer' || value === 'distributor';
}

/** 'sale' and 'return' are rep invoices to shops; 'bill' is a company bill to a distributor. */
export type InvoiceKind = 'sale' | 'return' | 'bill';

export type InvoiceSource = {
  id: string;
  kind: InvoiceKind;
  number: string;
  /** The customer for a sale or return, the distributor for a bill. */
  partyId: string;
  distributorId: string;
  /** YYYY-MM-DD issued. */
  date: string;
  /** YYYY-MM-DD, or '' when none is known. */
  dueDate: string;
  total: number;
  paid: number;
  /** What is still owed: 0 for a return and for a cancelled or void invoice. */
  due: number;
  cancelled: boolean;
  /** A return paid back in cash: it leaves the balance alone. */
  cashRefund?: boolean;
  /** YYYY-MM-DD a bill was cancelled, or ''. */
  cancelledDate: string;
  createdAt: Date | null;
};

const VOID_STATUSES = ['void', 'voided', 'cancelled', 'canceled', 'rejected'];

function dateText(source: Record<string, unknown>, key: string): string {
  const value = readText(source, key);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
}

function dateOf(source: Record<string, unknown>, key: string): string {
  const instant = readDate(source, key);
  return instant ? toColomboDate(instant) : '';
}

/** An invoice document as a source, or null when it is not a sale, return or bill. */
export function parseInvoiceSource(id: string, raw: unknown): InvoiceSource | null {
  const data = isRecord(raw) ? raw : {};
  const type = readText(data, 'type');
  if (type !== 'sale' && type !== 'return' && type !== 'distributor_sale') return null;
  const kind: InvoiceKind = type === 'distributor_sale' ? 'bill' : type;

  const totals = isRecord(data.totals) ? data.totals : {};
  const total = Math.max(
    0,
    kind === 'bill' ? readInt(totals, 'total') : readInt(data, 'total', readInt(totals, 'total')),
  );
  const paid = Math.min(total, Math.max(0, readInt(data, 'paidAmount')));
  const status = readText(data, 'status').toLowerCase();
  const cancelled = VOID_STATUSES.includes(status);
  const hasDue = typeof data.balanceDue === 'number' && Number.isSafeInteger(data.balanceDue);
  const due = cancelled || kind === 'return' ? 0 : hasDue ? Math.max(0, readInt(data, 'balanceDue')) : total - paid;
  const createdAt = readDate(data, 'createdAt');

  return {
    id,
    kind,
    number: readText(data, 'billNo') || readText(data, 'number') || id,
    partyId: kind === 'bill' ? readText(data, 'distributorId') : readText(data, 'customerId'),
    distributorId: readText(data, 'distributorId'),
    date: dateText(data, 'issueDate') || dateText(data, 'date') || (createdAt ? toColomboDate(createdAt) : ''),
    dueDate: dateText(data, 'dueDate'),
    total,
    paid,
    due,
    cancelled,
    cashRefund: kind === 'return' && data.cashRefund === true,
    cancelledDate: cancelled ? dateOf(data, 'cancelledAt') : '',
    createdAt,
  };
}

/** credit_note is written only by functions (a market return's shop credit), never by a client. */
export const ADJUSTMENT_TYPES = ['opening', 'correction', 'write_off', 'credit_note'] as const;
export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

export function isAdjustmentType(value: unknown): value is AdjustmentType {
  return typeof value === 'string' && (ADJUSTMENT_TYPES as readonly string[]).includes(value);
}

export type AdjustmentSource = {
  id: string;
  type: AdjustmentType;
  partyType: PartyType;
  partyId: string;
  distributorId: string;
  /** Signed cents: positive makes the party owe more. */
  amount: number;
  /** YYYY-MM-DD the adjustment is as at. */
  date: string;
  reason: string;
  createdBy: string;
  createdAt: Date | null;
};

/**
 * A balanceAdjustments document. Opening balances written by the customers
 * module carry only customerId, so they are customer adjustments.
 */
export function parseAdjustmentSource(id: string, raw: unknown): AdjustmentSource | null {
  const data = isRecord(raw) ? raw : {};
  const type = data.type;
  if (!isAdjustmentType(type)) return null;
  const explicit = data.partyType;
  const partyType: PartyType | null = isPartyType(explicit)
    ? explicit
    : readText(data, 'customerId') !== ''
      ? 'customer'
      : null;
  if (partyType === null) return null;
  const partyId =
    partyType === 'customer'
      ? readText(data, 'customerId') || readText(data, 'partyId')
      : readText(data, 'partyId') || readText(data, 'distributorId');
  const amount = readInt(data, 'amount');
  if (partyId === '' || amount === 0) return null;
  const createdAt = readDate(data, 'createdAt');
  return {
    id,
    type,
    partyType,
    partyId,
    distributorId: readText(data, 'distributorId'),
    amount,
    date: dateText(data, 'date') || (createdAt ? toColomboDate(createdAt) : ''),
    reason: readText(data, 'reason') || readText(data, 'note'),
    createdBy: readText(data, 'createdBy'),
    createdAt,
  };
}
