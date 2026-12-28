/**
 * A customer's ledger: invoices (bills), returns, payments and opening-balance
 * adjustments in date order with a running balance, and the list of
 * outstanding bills.
 *
 * These records are written by other modules (and, for balances, Cloud
 * Functions), so documents are read tolerantly. Money is integer cents.
 * Invoices and opening balances raise what the customer owes; returns and
 * payments lower it. Voided and cancelled invoices are left out. An invoice's
 * outstanding amount is `total - paidAmount` unless the document carries its own
 * `balanceDue`.
 */

import { isRecord, readDate, readInt, readText } from './readers';

export const LEDGER_KINDS = ['opening', 'invoice', 'return', 'payment'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

const VOID_STATUSES = ['void', 'voided', 'cancelled', 'canceled', 'rejected', 'bounced'];

export type LedgerSource = {
  id: string;
  kind: LedgerKind;
  number: string;
  date: Date | null;
  /** Always positive; the kind decides whether it raises or lowers the balance. */
  amount: number;
  /** For invoices: what is still unpaid. */
  due: number;
  dueDate: string;
  note: string;
  voided: boolean;
};

function readLedgerDate(data: Record<string, unknown>): Date | null {
  const created = readDate(data, 'createdAt');
  if (created) return created;
  const text = readText(data, 'date');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const parsed = new Date(`${text}T00:00:00.000+05:30`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function isVoided(data: Record<string, unknown>): boolean {
  return VOID_STATUSES.includes(readText(data, 'status').toLowerCase());
}

export function parseInvoiceEntry(id: string, raw: unknown): LedgerSource {
  const data = isRecord(raw) ? raw : {};
  const total = Math.abs(readInt(data, 'total', 0));
  const hasDue = typeof data.balanceDue === 'number' && Number.isSafeInteger(data.balanceDue);
  const due = hasDue
    ? readInt(data, 'balanceDue', 0)
    : total - Math.abs(readInt(data, 'paidAmount', 0));
  // A rep's sales return is an invoice of type 'return': it lowers what the shop owes.
  const isReturn = data.type === 'return';
  return {
    id,
    kind: isReturn ? 'return' : 'invoice',
    number: readText(data, 'number') || id,
    date: readLedgerDate(data),
    amount: total,
    due: isReturn ? 0 : Math.max(0, due),
    dueDate: readText(data, 'dueDate'),
    note: readText(data, 'status'),
    voided: isVoided(data) || (isReturn && data.cashRefund === true),
  };
}

export function parseReturnEntry(id: string, raw: unknown): LedgerSource {
  const data = isRecord(raw) ? raw : {};
  const amount = Math.abs(readInt(data, 'total', readInt(data, 'amount', 0)));
  return {
    id,
    kind: 'return',
    number: readText(data, 'number') || id,
    date: readLedgerDate(data),
    amount,
    due: 0,
    dueDate: '',
    note: readText(data, 'reason'),
    voided: isVoided(data),
  };
}

export function parsePaymentEntry(id: string, raw: unknown): LedgerSource {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    kind: 'payment',
    number: readText(data, 'number') || readText(data, 'reference') || id,
    date: readLedgerDate(data),
    amount: Math.abs(readInt(data, 'amount', 0)),
    due: 0,
    dueDate: '',
    note: readText(data, 'method'),
    voided: isVoided(data),
  };
}

/** A balanceAdjustments document. Only opening balances are ledger entries here. */
export function parseAdjustmentEntry(id: string, raw: unknown): LedgerSource | null {
  const data = isRecord(raw) ? raw : {};
  if (readText(data, 'type') !== 'opening') return null;
  const signed = readInt(data, 'amount', 0);
  return {
    id,
    kind: 'opening',
    number: '',
    date: readLedgerDate(data),
    // A negative opening balance (the customer is in credit) is kept as a payment-like credit.
    amount: signed,
    due: 0,
    dueDate: '',
    note: readText(data, 'note'),
    voided: false,
  };
}

export type LedgerRow = {
  key: string;
  kind: LedgerKind;
  id: string;
  number: string;
  date: Date | null;
  note: string;
  /** Raises what the customer owes (cents, 0 when the row is a credit). */
  debit: number;
  /** Lowers what the customer owes (cents, 0 when the row is a debit). */
  credit: number;
  /** The balance after this row. */
  balance: number;
};

const KIND_ORDER: Record<LedgerKind, number> = { opening: 0, invoice: 1, return: 2, payment: 3 };

function signedEffect(source: LedgerSource): number {
  if (source.kind === 'opening' || source.kind === 'invoice') return source.amount;
  return -source.amount;
}

function compareSources(a: LedgerSource, b: LedgerSource): number {
  const left = a.date?.getTime() ?? 0;
  const right = b.date?.getTime() ?? 0;
  return (
    left - right ||
    KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
    a.number.localeCompare(b.number) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Ledger rows oldest first, each with the running balance. Voided entries are
 * dropped. Entries without a date sort first so they never hide dated ones.
 */
export function buildLedger(sources: readonly LedgerSource[]): LedgerRow[] {
  const rows: LedgerRow[] = [];
  let balance = 0;
  for (const source of [...sources].filter((item) => !item.voided).sort(compareSources)) {
    const effect = signedEffect(source);
    balance += effect;
    rows.push({
      key: `${source.kind}:${source.id}`,
      kind: source.kind,
      id: source.id,
      number: source.number,
      date: source.date,
      note: source.note,
      debit: effect > 0 ? effect : 0,
      credit: effect < 0 ? -effect : 0,
      balance,
    });
  }
  return rows;
}

/** The balance at the end of the ledger, 0 for an empty one. */
export function closingBalance(rows: readonly LedgerRow[]): number {
  return rows.length === 0 ? 0 : (rows[rows.length - 1]?.balance ?? 0);
}

export type OutstandingBill = {
  id: string;
  number: string;
  date: Date | null;
  dueDate: string;
  total: number;
  due: number;
  /** Whole days since the bill date; null when it has no date. */
  ageDays: number | null;
};

const DAY_MS = 86_400_000;

/** Invoices with an unpaid amount, oldest first. */
export function outstandingBills(
  sources: readonly LedgerSource[],
  now: Date = new Date(),
): OutstandingBill[] {
  return sources
    .filter((item) => item.kind === 'invoice' && !item.voided && item.due > 0)
    .map((item) => ({
      id: item.id,
      number: item.number,
      date: item.date,
      dueDate: item.dueDate,
      total: item.amount,
      due: item.due,
      ageDays: item.date
        ? Math.max(0, Math.floor((now.getTime() - item.date.getTime()) / DAY_MS))
        : null,
    }))
    .sort(
      (a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0) || a.id.localeCompare(b.id),
    );
}

/** The date of the latest non-voided invoice, or null. */
export function lastBillDate(sources: readonly LedgerSource[]): Date | null {
  let latest: Date | null = null;
  for (const item of sources) {
    if (item.kind !== 'invoice' || item.voided || !item.date) continue;
    if (!latest || item.date.getTime() > latest.getTime()) latest = item.date;
  }
  return latest;
}
