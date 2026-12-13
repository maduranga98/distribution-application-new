/**
 * Payments as the dashboard reads and writes them, and the arithmetic of
 * sharing a payment over unpaid bills. Money is integer LKR cents.
 *
 * A payment is a create-only document (companies/{id}/payments/{id}). A rep
 * records one from a customer; the company's staff record one from a
 * distributor. Everything derived (the receipt number, how it was shared out,
 * the balances) is written by Cloud Functions, so a payment is read tolerantly.
 */

import { z } from 'zod';
import { toCsv, type CsvCell } from './csv';
import { isDateString, toColomboDate } from './dates';
import type { MessageKey } from './i18n';
import { centsToDecimal } from './money';
import { isRecord, readBool, readDate, readInt, readText } from './readers';
import type { PartyType } from './financeSources';

export const PAYMENT_METHODS = ['cash', 'cheque', 'bank_transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['received', 'banked', 'bounced', 'cancelled'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const METHOD_KEYS: Record<PaymentMethod, MessageKey> = {
  cash: 'payments.method.cash',
  cheque: 'payments.method.cheque',
  bank_transfer: 'payments.method.bank_transfer',
};

export const STATUS_KEYS: Record<PaymentStatus, MessageKey> = {
  received: 'payments.status.received',
  banked: 'payments.status.banked',
  bounced: 'payments.status.bounced',
  cancelled: 'payments.status.cancelled',
};

export type PaymentTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export const STATUS_TONES: Record<PaymentStatus, PaymentTone> = {
  received: 'accent',
  banked: 'success',
  bounced: 'danger',
  cancelled: 'neutral',
};

/** Largest amount accepted for one payment: Rs. 1,000,000,000.00 in cents. */
export const MAX_PAYMENT_CENTS = 100_000_000_000;

/** Most invoices one payment can be shared over (the rules allow the same). */
export const MAX_ALLOCATIONS = 50;

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && (PAYMENT_METHODS as readonly string[]).includes(value);
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === 'string' && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

export type Allocation = { invoiceId: string; amount: number };

export type Payment = {
  id: string;
  type: PartyType;
  partyId: string;
  distributorId: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  chequeNo: string;
  /** YYYY-MM-DD printed on the cheque, or ''. */
  chequeDate: string;
  bank: string;
  postDated: boolean;
  note: string;
  /** What the payer asked to be paid off (the applied shares are in paymentAllocations). */
  allocations: Allocation[];
  receivedBy: string;
  repId: string;
  status: PaymentStatus;
  /** Assigned by the payment function; '' until it has run. */
  receiptNo: string;
  statusReason: string;
  statusChangedAt: Date | null;
  bankedAt: Date | null;
  /** The deposit slip this cheque was banked on, or ''. */
  chequeDepositId: string;
  /** The bank's fee for a bounced cheque (cents), 0 when none. */
  bounceCharge: number;
  /** YYYY-MM-DD the cheque bounced, or ''. */
  bouncedAt: string;
  createdAt: Date | null;
};

function parseAllocations(value: unknown): Allocation[] {
  if (!Array.isArray(value)) return [];
  const rows: Allocation[] = [];
  for (const row of value as unknown[]) {
    if (!isRecord(row)) continue;
    const invoiceId = readText(row, 'invoiceId');
    const amount = readInt(row, 'amount');
    if (invoiceId !== '' && amount > 0) rows.push({ invoiceId, amount });
  }
  return rows;
}

export function parsePayment(id: string, raw: unknown): Payment {
  const data = isRecord(raw) ? raw : {};
  const method = data.method;
  const status = data.status;
  return {
    id,
    type: data.type === 'distributor' ? 'distributor' : 'customer',
    partyId: readText(data, 'partyId'),
    distributorId: readText(data, 'distributorId'),
    amount: readInt(data, 'amount'),
    method: isPaymentMethod(method) ? method : 'cash',
    reference: readText(data, 'reference'),
    chequeNo: readText(data, 'chequeNo'),
    chequeDate: readText(data, 'chequeDate'),
    bank: readText(data, 'bank'),
    postDated: readBool(data, 'postDated', false),
    note: readText(data, 'note'),
    allocations: parseAllocations(data.allocations),
    receivedBy: readText(data, 'receivedBy'),
    repId: readText(data, 'repId'),
    status: isPaymentStatus(status) ? status : 'received',
    receiptNo: readText(data, 'receiptNo'),
    statusReason: readText(data, 'statusReason'),
    statusChangedAt: readDate(data, 'statusChangedAt'),
    bankedAt: readDate(data, 'bankedAt'),
    chequeDepositId: readText(data, 'chequeDepositId'),
    bounceCharge: readInt(data, 'bounceCharge'),
    bouncedAt: readText(data, 'bouncedAt'),
    createdAt: readDate(data, 'createdAt'),
  };
}

/** The Colombo date a payment was recorded, or ''. */
export function paymentDate(payment: Pick<Payment, 'createdAt'>): string {
  return payment.createdAt ? toColomboDate(payment.createdAt) : '';
}

/** Whether a payment counts towards the party's balance (not bounced or cancelled). */
export function isEffective(status: PaymentStatus): boolean {
  return status === 'received' || status === 'banked';
}

// ------------------------------------------------------------------ cheques

/** A cheque dated after `today` cannot be banked yet. */
export function isPostDated(chequeDate: string, today: string): boolean {
  return isDateString(chequeDate) && chequeDate > today;
}

export type ChequeBucket = 'post_dated' | 'ready' | 'banked' | 'bounced' | 'cancelled';

export const CHEQUE_BUCKET_KEYS: Record<ChequeBucket, MessageKey> = {
  post_dated: 'cheques.bucket.post_dated',
  ready: 'cheques.bucket.ready',
  banked: 'cheques.bucket.banked',
  bounced: 'cheques.bucket.bounced',
  cancelled: 'cheques.bucket.cancelled',
};

/** Where a cheque stands: waiting for its date, ready to bank, banked, bounced or cancelled. */
export function chequeBucket(
  payment: Pick<Payment, 'status' | 'chequeDate'>,
  today: string,
): ChequeBucket {
  if (payment.status !== 'received') return payment.status;
  return isPostDated(payment.chequeDate, today) ? 'post_dated' : 'ready';
}

export const CHEQUE_BUCKETS: readonly ChequeBucket[] = [
  'post_dated',
  'ready',
  'banked',
  'bounced',
  'cancelled',
];

export function chequesOnly(payments: readonly Payment[]): Payment[] {
  return payments.filter((payment) => payment.method === 'cheque');
}

/** Whether a payment can still be marked banked, bounced or cancelled, by status. */
export function nextStatuses(status: PaymentStatus): PaymentStatus[] {
  switch (status) {
    case 'received':
      return ['banked', 'bounced', 'cancelled'];
    case 'banked':
      return ['bounced'];
    default:
      return [];
  }
}

// ------------------------------------------------------------- allocations

/** An unpaid bill a payment can be put against. */
export type OpenBill = {
  id: string;
  number: string;
  /** YYYY-MM-DD issued. */
  date: string;
  /** YYYY-MM-DD, or ''. */
  dueDate: string;
  total: number;
  /** What is still owed (cents, above zero). */
  due: number;
};

/** Oldest first: by due date (or issue date when there is none), then issue date, then number. */
export function oldestFirst<T extends Pick<OpenBill, 'id' | 'number' | 'date' | 'dueDate'>>(
  bills: readonly T[],
): T[] {
  const key = (bill: T): string => bill.dueDate || bill.date || '9999-12-31';
  return [...bills].sort(
    (a, b) =>
      key(a).localeCompare(key(b)) ||
      a.date.localeCompare(b.date) ||
      a.number.localeCompare(b.number) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Shares `amount` over the bills, oldest first, each up to what it owes. Whatever
 * is left after the last bill stays on account.
 */
export function autoAllocate(bills: readonly OpenBill[], amount: number): Allocation[] {
  const rows: Allocation[] = [];
  let remaining = amount;
  for (const bill of oldestFirst(bills)) {
    if (remaining <= 0 || rows.length >= MAX_ALLOCATIONS) break;
    const share = Math.min(bill.due, remaining);
    if (share <= 0) continue;
    rows.push({ invoiceId: bill.id, amount: share });
    remaining -= share;
  }
  return rows;
}

export function allocatedTotal(allocations: readonly Allocation[]): number {
  return allocations.reduce((total, row) => total + row.amount, 0);
}

export type AllocationProblem = 'exceeds_payment' | 'exceeds_due' | 'unknown_bill' | 'too_many';

/** What is wrong with a set of allocations, or null when they can be saved. */
export function checkAllocations(
  allocations: readonly Allocation[],
  bills: readonly OpenBill[],
  amount: number,
): AllocationProblem | null {
  if (allocations.length > MAX_ALLOCATIONS) return 'too_many';
  const byId = new Map(bills.map((bill) => [bill.id, bill]));
  for (const row of allocations) {
    const bill = byId.get(row.invoiceId);
    if (!bill) return 'unknown_bill';
    if (row.amount > bill.due) return 'exceeds_due';
  }
  if (allocatedTotal(allocations) > amount) return 'exceeds_payment';
  return null;
}

export const ALLOCATION_PROBLEM_KEYS: Record<AllocationProblem, MessageKey> = {
  exceeds_payment: 'payments.error.allocExceedsPayment',
  exceeds_due: 'payments.error.allocExceedsDue',
  unknown_bill: 'payments.error.allocUnknown',
  too_many: 'payments.error.allocTooMany',
};

// -------------------------------------------------------------------- form

export const paymentFormSchema = z
  .object({
    distributorId: z
      .string({ error: 'payments.error.distributor' })
      .min(1, { error: 'payments.error.distributor' }),
    /** Integer cents. */
    amount: z
      .number({ error: 'payments.error.amount' })
      .int({ error: 'payments.error.amount' })
      .min(1, { error: 'payments.error.amount' })
      .max(MAX_PAYMENT_CENTS, { error: 'payments.error.amount' }),
    method: z.enum(PAYMENT_METHODS, { error: 'payments.error.method' }),
    reference: z.string().trim().max(100, { error: 'payments.error.long' }),
    chequeNo: z.string().trim().max(40, { error: 'payments.error.long' }),
    chequeDate: z.string(),
    bank: z.string().trim().max(80, { error: 'payments.error.long' }),
    note: z.string().trim().max(200, { error: 'payments.error.long' }),
  })
  .superRefine((values, context) => {
    if (values.method === 'cheque') {
      if (values.chequeNo === '') {
        context.addIssue({
          code: 'custom',
          path: ['chequeNo'],
          message: 'payments.error.chequeNo',
        });
      }
      if (!isDateString(values.chequeDate)) {
        context.addIssue({
          code: 'custom',
          path: ['chequeDate'],
          message: 'payments.error.chequeDate',
        });
      }
    }
    if (values.method === 'bank_transfer' && values.reference === '') {
      context.addIssue({
        code: 'custom',
        path: ['reference'],
        message: 'payments.error.reference',
      });
    }
  });

export type PaymentFormValues = z.infer<typeof paymentFormSchema>;

export function emptyPaymentForm(distributorId = ''): PaymentFormValues {
  return {
    distributorId,
    amount: 0,
    method: 'cash',
    reference: '',
    chequeNo: '',
    chequeDate: '',
    bank: '',
    note: '',
  };
}

/** The fields the rules allow on a distributor payment (the author and time are added when it is saved). */
export type DistributorPaymentWrite = {
  type: 'distributor';
  partyId: string;
  distributorId: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  chequeNo: string;
  chequeDate: string;
  bank: string;
  postDated: boolean;
  note: string;
  allocations: Allocation[];
  status: 'received';
};

export function toPaymentWrite(
  values: PaymentFormValues,
  allocations: readonly Allocation[],
  today: string,
): DistributorPaymentWrite {
  const cheque = values.method === 'cheque';
  return {
    type: 'distributor',
    partyId: values.distributorId,
    distributorId: values.distributorId,
    amount: values.amount,
    method: values.method,
    reference: values.reference,
    chequeNo: cheque ? values.chequeNo : '',
    chequeDate: cheque ? values.chequeDate : '',
    bank: cheque ? values.bank : '',
    postDated: cheque && isPostDated(values.chequeDate, today),
    note: values.note,
    allocations: allocations.filter((row) => row.amount > 0).map((row) => ({ ...row })),
    status: 'received',
  };
}

// ---------------------------------------------------------------- list & csv

export type PaymentFilters = {
  type: '' | PartyType;
  method: '' | PaymentMethod;
  status: '' | PaymentStatus;
  /** YYYY-MM-DD, or '' for no limit. */
  from: string;
  to: string;
};

export const NO_PAYMENT_FILTERS: PaymentFilters = {
  type: '',
  method: '',
  status: '',
  from: '',
  to: '',
};

export function hasPaymentFilters(filters: PaymentFilters): boolean {
  return Object.values(filters).some((value) => value !== '');
}

export function filterPayments(rows: readonly Payment[], filters: PaymentFilters): Payment[] {
  return rows.filter((row) => {
    if (filters.type && row.type !== filters.type) return false;
    if (filters.method && row.method !== filters.method) return false;
    if (filters.status && row.status !== filters.status) return false;
    const date = paymentDate(row);
    if (filters.from && (date === '' || date < filters.from)) return false;
    if (filters.to && (date === '' || date > filters.to)) return false;
    return true;
  });
}

export type PaymentSummary = { count: number; received: number; bounced: number };

/** The count, the money that counts (received and banked) and the money bounced. */
export function summarizePayments(rows: readonly Payment[]): PaymentSummary {
  let received = 0;
  let bounced = 0;
  for (const row of rows) {
    if (isEffective(row.status)) received += row.amount;
    else if (row.status === 'bounced') bounced += row.amount;
  }
  return { count: rows.length, received, bounced };
}

/** Text for a payment's reference: the cheque number, the transfer reference, or both. */
export function referenceOf(
  payment: Pick<Payment, 'method' | 'reference' | 'chequeNo' | 'bank'>,
): string {
  if (payment.method === 'cheque') {
    return [payment.chequeNo, payment.bank].filter((part) => part !== '').join(' · ');
  }
  return payment.reference;
}

export function paymentsCsv(
  rows: readonly Payment[],
  partyName: (payment: Payment) => string,
  t: (key: MessageKey) => string,
): string {
  const header: CsvCell[] = [
    t('payments.col.receipt'),
    t('payments.col.date'),
    t('payments.col.type'),
    t('payments.col.party'),
    t('payments.col.method'),
    t('payments.col.reference'),
    t('payments.col.chequeDate'),
    t('payments.col.amount'),
    t('payments.col.status'),
  ];
  const body = rows.map<CsvCell[]>((row) => [
    row.receiptNo,
    paymentDate(row),
    row.type === 'distributor' ? t('payments.type.distributor') : t('payments.type.customer'),
    partyName(row),
    t(METHOD_KEYS[row.method]),
    referenceOf(row),
    row.chequeDate,
    centsToDecimal(row.amount),
    t(STATUS_KEYS[row.status]),
  ]);
  return toCsv([header, ...body]);
}
