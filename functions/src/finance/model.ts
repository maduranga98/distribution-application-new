import { Timestamp, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { intOr, textOf } from '../billing/plan';
import { colomboToday } from '../orders/billing';

/**
 * What the finance functions read and write, and the tolerant readers for
 * documents that clients create (payments, adjustments, rep invoices).
 *
 * Money is integer LKR cents. Balances are 'what the party owes': positive
 * means the party owes money, negative means they are in credit.
 *
 *   customers.balance     the shop owes the distributor
 *   distributors.balance  the distributor owes the company
 */

export type PartyType = 'customer' | 'distributor';

export const PAYMENT_METHODS = ['cash', 'cheque', 'bank_transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['received', 'banked', 'bounced', 'cancelled'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * credit_note is written only by functions (a market return's shop credit); the
 * firestore rules never let a client create one.
 */
export const ADJUSTMENT_TYPES = ['opening', 'correction', 'write_off', 'credit_note'] as const;
export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

/** Most invoices one payment can be allocated to (rules enforce the same). */
export const MAX_ALLOCATIONS = 50;

/** Largest single amount accepted, in cents (Rs. 1,000,000,000.00). */
export const MAX_AMOUNT = 100_000_000_000;

/** A document id that is safe to use as a Firestore path segment. */
export const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/;

export function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID.test(value);
}

export function isPartyType(value: unknown): value is PartyType {
  return value === 'customer' || value === 'distributor';
}

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && (PAYMENT_METHODS as readonly string[]).includes(value);
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === 'string' && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

export function isAdjustmentType(value: unknown): value is AdjustmentType {
  return typeof value === 'string' && (ADJUSTMENT_TYPES as readonly string[]).includes(value);
}

/** 'customer:abc' or 'distributor:d1', the key markers and drift reports use. */
export function partyKey(type: PartyType, id: string): string {
  return `${type}:${id}`;
}

export function partyCollection(type: PartyType): 'customers' | 'distributors' {
  return type === 'customer' ? 'customers' : 'distributors';
}

// ----------------------------------------------------------------- markers

export type MarkerKind = 'payment' | 'invoice' | 'adjustment';
export type MarkerSubtype = 'payment' | 'sale' | 'return' | 'bill' | 'adjustment';
export type MarkerStatus = 'applied' | 'ignored' | 'rejected';

const MARKER_PREFIX: Record<MarkerKind, string> = {
  payment: 'pay',
  invoice: 'inv',
  adjustment: 'adj',
};

/** The processed marker id of one source document: pay_{id}, inv_{id} or adj_{id}. */
export function markerId(kind: MarkerKind, sourceId: string): string {
  return `${MARKER_PREFIX[kind]}_${sourceId}`;
}

/** The id of the allocation of one payment to one invoice. */
export function allocationId(paymentId: string, invoiceId: string): string {
  return `${paymentId}_${invoiceId}`;
}

export type AllocationStatus = 'applied' | 'pending' | 'reversed' | 'void';

/** The documents of one company the finance functions touch. */
export type FinanceRefs = {
  company: DocumentReference;
  marker: (kind: MarkerKind, sourceId: string) => DocumentReference;
  payment: (id: string) => DocumentReference;
  invoice: (id: string) => DocumentReference;
  adjustment: (id: string) => DocumentReference;
  party: (type: PartyType, id: string) => DocumentReference;
  allocation: (id: string) => DocumentReference;
  audit: (id?: string) => DocumentReference;
};

export function financeRefs(companyId: string, db: Firestore): FinanceRefs {
  if (!isSafeId(companyId)) throw new Error('companyId is invalid');
  const company = db.doc(`companies/${companyId}`);
  return {
    company,
    marker: (kind, sourceId) => company.collection('financeProcessed').doc(markerId(kind, sourceId)),
    payment: (id) => company.collection('payments').doc(id),
    invoice: (id) => company.collection('invoices').doc(id),
    adjustment: (id) => company.collection('balanceAdjustments').doc(id),
    party: (type, id) => company.collection(partyCollection(type)).doc(id),
    allocation: (id) => company.collection('paymentAllocations').doc(id),
    audit: (id) =>
      id ? company.collection('auditLog').doc(id) : company.collection('auditLog').doc(),
  };
}

// ---------------------------------------------------------------- payments

export type AllocationInput = { invoiceId: string; amount: number };

export type PaymentFacts = {
  type: PartyType;
  partyId: string;
  distributorId: string;
  amount: number;
  method: PaymentMethod;
  status: PaymentStatus;
  reference: string;
  chequeNo: string;
  allocations: AllocationInput[];
};

export type Rejected = { ok: false; reason: string; partyType: PartyType | ''; partyId: string };
export type Parsed<T> = { ok: true; facts: T } | Rejected;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Merges repeated invoices, drops malformed rows and keeps at most MAX_ALLOCATIONS. */
export function readAllocations(value: unknown): AllocationInput[] {
  const merged = new Map<string, number>();
  if (Array.isArray(value)) {
    for (const row of value as unknown[]) {
      if (!isRecord(row)) continue;
      const invoiceId = row.invoiceId;
      const amount = row.amount;
      if (!isSafeId(invoiceId)) continue;
      if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) continue;
      merged.set(invoiceId, (merged.get(invoiceId) ?? 0) + amount);
    }
  }
  return [...merged.entries()]
    .slice(0, MAX_ALLOCATIONS)
    .map(([invoiceId, amount]) => ({ invoiceId, amount: Math.min(amount, MAX_AMOUNT) }));
}

/** Reads a payment document. A payment that cannot be used is rejected with a reason. */
export function readPayment(data: Record<string, unknown> | undefined): Parsed<PaymentFacts> {
  const source = data ?? {};
  const type = source.type;
  const partyId = source.partyId;
  if (!isPartyType(type)) return { ok: false, reason: 'invalid_type', partyType: '', partyId: '' };
  if (!isSafeId(partyId)) return { ok: false, reason: 'invalid_party', partyType: type, partyId: '' };
  const reject = (reason: string): Rejected => ({ ok: false, reason, partyType: type, partyId });

  const amount = source.amount;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1 || amount > MAX_AMOUNT) {
    return reject('invalid_amount');
  }
  if (!isPaymentMethod(source.method)) return reject('invalid_method');
  const status = source.status === undefined ? 'received' : source.status;
  if (!isPaymentStatus(status)) return reject('invalid_status');

  const distributorId = textOf(source.distributorId);
  if (type === 'distributor' && distributorId !== partyId) return reject('distributor_mismatch');
  if (type === 'customer' && !isSafeId(distributorId)) return reject('invalid_distributor');

  return {
    ok: true,
    facts: {
      type,
      partyId,
      distributorId,
      amount,
      method: source.method,
      status,
      reference: textOf(source.reference).slice(0, 100),
      chequeNo: textOf(source.chequeNo).slice(0, 40),
      allocations: readAllocations(source.allocations),
    },
  };
}

// ---------------------------------------------------------------- invoices

/** 'sale' and 'return' are rep invoices to shops; 'bill' is a distributor_sale bill. */
export type InvoiceKind = 'sale' | 'return' | 'bill';

export type InvoiceFacts = {
  kind: InvoiceKind;
  partyType: PartyType;
  partyId: string;
  distributorId: string;
  total: number;
  paid: number;
  /** Cancelled or void: carries no balance and takes no payment. */
  cancelled: boolean;
  /** A return the rep paid back in cash, so it leaves the shop's balance alone. */
  cashRefund: boolean;
  /** YYYY-MM-DD the invoice was issued, when known. */
  issueDate: string;
  dueDate: string;
};

const VOID_STATUSES = ['void', 'voided', 'cancelled', 'canceled', 'rejected'];

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** The Colombo calendar date of a Timestamp or Date, or '' when it is neither. */
export function colomboDateOf(value: unknown): string {
  if (value instanceof Timestamp) return colomboToday(value.toDate());
  if (value instanceof Date && !Number.isNaN(value.getTime())) return colomboToday(value);
  return '';
}

/**
 * Reads an invoice document. Returns null for a document the balance functions
 * do not handle (any other type), and a rejection for one that cannot be used.
 */
export function readInvoice(data: Record<string, unknown> | undefined): Parsed<InvoiceFacts> | null {
  const source = data ?? {};
  const type = source.type;
  if (type !== 'sale' && type !== 'return' && type !== 'distributor_sale') return null;

  const kind: InvoiceKind = type === 'distributor_sale' ? 'bill' : type;
  const partyType: PartyType = kind === 'bill' ? 'distributor' : 'customer';
  const distributorId = textOf(source.distributorId);
  const partyId = kind === 'bill' ? distributorId : textOf(source.customerId);
  const reject = (reason: string): Rejected => ({
    ok: false,
    reason,
    partyType,
    partyId: isSafeId(partyId) ? partyId : '',
  });
  if (!isSafeId(partyId)) return reject('invalid_party');
  if (!isSafeId(distributorId)) return reject('invalid_distributor');

  const totals = source.totals;
  const nested = isRecord(totals) ? totals.total : undefined;
  const raw = kind === 'bill' ? nested : (source.total ?? nested);
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0 || raw > MAX_AMOUNT) {
    return reject('invalid_total');
  }

  const status = textOf(source.status).toLowerCase();
  const explicitDate = textOf(source.issueDate) || textOf(source.date);
  const issueDate = DATE_ONLY.test(explicitDate) ? explicitDate : colomboDateOf(source.createdAt);
  const dueDate = textOf(source.dueDate);
  return {
    ok: true,
    facts: {
      kind,
      partyType,
      partyId,
      distributorId,
      total: raw,
      paid: Math.max(0, intOr(source.paidAmount, 0)),
      cancelled: VOID_STATUSES.includes(status),
      cashRefund: kind === 'return' && source.cashRefund === true,
      issueDate,
      dueDate: DATE_ONLY.test(dueDate) ? dueDate : '',
    },
  };
}

/** What an invoice does to what its party owes, in cents. */
export function balanceEffect(facts: Pick<InvoiceFacts, 'kind' | 'total' | 'cashRefund'>): number {
  if (facts.kind !== 'return') return facts.total;
  return facts.cashRefund || facts.total === 0 ? 0 : -facts.total;
}

// ------------------------------------------------------------- adjustments

export type AdjustmentFacts = {
  type: AdjustmentType;
  partyType: PartyType;
  partyId: string;
  distributorId: string;
  /** Signed cents: positive makes the party owe more. */
  amount: number;
  reason: string;
};

/**
 * Reads a balanceAdjustments document. Opening balances written by the
 * customers module carry only customerId; they are customer adjustments.
 */
export function readAdjustment(data: Record<string, unknown> | undefined): Parsed<AdjustmentFacts> {
  const source = data ?? {};
  const explicit = source.partyType;
  const partyType: PartyType | '' = isPartyType(explicit)
    ? explicit
    : isSafeId(source.customerId)
      ? 'customer'
      : '';
  if (partyType === '') return { ok: false, reason: 'invalid_party', partyType: '', partyId: '' };

  const rawParty =
    partyType === 'customer' ? (source.customerId ?? source.partyId) : (source.partyId ?? source.distributorId);
  const partyId = isSafeId(rawParty) ? rawParty : '';
  const reject = (reason: string): Rejected => ({ ok: false, reason, partyType, partyId });
  if (partyId === '') return reject('invalid_party');

  const distributorId = textOf(source.distributorId);
  if (!isSafeId(distributorId)) return reject('invalid_distributor');
  if (partyType === 'distributor' && distributorId !== partyId) return reject('distributor_mismatch');

  const type = source.type;
  if (!isAdjustmentType(type)) return reject('invalid_type');
  const amount = source.amount;
  if (
    typeof amount !== 'number' ||
    !Number.isSafeInteger(amount) ||
    amount === 0 ||
    Math.abs(amount) > MAX_AMOUNT
  ) {
    return reject('invalid_amount');
  }
  if ((type === 'write_off' || type === 'credit_note') && amount > 0) return reject('invalid_amount');

  return {
    ok: true,
    facts: {
      type,
      partyType,
      partyId,
      distributorId,
      amount,
      reason: (textOf(source.reason) || textOf(source.note)).slice(0, 200),
    },
  };
}
