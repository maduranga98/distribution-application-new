/**
 * Distributor bills as the dashboard reads them. A bill is an invoice with
 * type 'distributor_sale' (companies/{companyId}/invoices/{billNo}), written
 * only by the bill functions, so everything here reads tolerantly and never
 * writes. The arithmetic is in billing.ts. Money is integer LKR cents.
 */

import type { BillTotals } from './billing';
import { toCsv, type CsvCell } from './csv';
import { addDays } from './dates';
import type { MessageKey } from './i18n';
import { centsToDecimal } from './money';
import { isRecord, readDate, readInt, readText } from './readers';

export const BILL_TYPE = 'distributor_sale';

export const BILL_STATUSES = ['issued', 'part_paid', 'paid', 'cancelled'] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];

export function isBillStatus(value: unknown): value is BillStatus {
  return typeof value === 'string' && (BILL_STATUSES as readonly string[]).includes(value);
}

export const BILL_STATUS_KEYS: Record<BillStatus, MessageKey> = {
  issued: 'bills.status.issued',
  part_paid: 'bills.status.part_paid',
  paid: 'bills.status.paid',
  cancelled: 'bills.status.cancelled',
};

export type BillTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export type BillItem = {
  productId: string;
  code: string;
  name: string;
  qty: number;
  unitPrice: number;
  lineDiscount: number;
  lineTotal: number;
  vatApplicable: boolean;
};

export type BillHistoryType = 'issued' | 'notice_sent' | 'cancelled';

export type BillHistoryEntry = {
  type: BillHistoryType;
  by: string;
  at: Date | null;
  note: string;
};

export type CreditOverride = {
  reason: string;
  balance: number;
  creditLimit: number;
  billTotal: number;
  overBy: number;
};

export type Bill = {
  /** The document id, which is also the bill number. */
  id: string;
  billNo: string;
  distributorId: string;
  distributorName: string;
  orderId: string | null;
  orderNo: string;
  source: 'order' | 'manual';
  items: BillItem[];
  totals: BillTotals;
  vatRate: number;
  tradeDiscountPercent: number;
  paymentTermsDays: number;
  /** YYYY-MM-DD */
  issueDate: string;
  /** YYYY-MM-DD */
  dueDate: string;
  status: BillStatus;
  /** Cents allocated to this bill by payments. Written by the payment functions. */
  paidAmount: number;
  note: string;
  noticeCount: number;
  creditOverride: CreditOverride | null;
  cancelReason: string;
  history: BillHistoryEntry[];
  createdBy: string;
  createdAt: Date | null;
};

function parseItem(raw: unknown): BillItem[] {
  if (!isRecord(raw)) return [];
  return [
    {
      productId: readText(raw, 'productId'),
      code: readText(raw, 'code'),
      name: readText(raw, 'name'),
      qty: readInt(raw, 'qty'),
      unitPrice: readInt(raw, 'unitPrice'),
      lineDiscount: readInt(raw, 'lineDiscount'),
      lineTotal: readInt(raw, 'lineTotal'),
      vatApplicable: raw.vatApplicable !== false,
    },
  ];
}

function parseHistory(raw: unknown): BillHistoryEntry[] {
  if (!isRecord(raw)) return [];
  const type = raw.type;
  if (type !== 'issued' && type !== 'notice_sent' && type !== 'cancelled') return [];
  return [{ type, by: readText(raw, 'by'), at: readDate(raw, 'at'), note: readText(raw, 'note') }];
}

function parseOverride(raw: unknown): CreditOverride | null {
  if (!isRecord(raw)) return null;
  return {
    reason: readText(raw, 'reason'),
    balance: readInt(raw, 'balance'),
    creditLimit: readInt(raw, 'creditLimit'),
    billTotal: readInt(raw, 'billTotal'),
    overBy: readInt(raw, 'overBy'),
  };
}

export function parseBill(id: string, raw: unknown): Bill {
  const data = isRecord(raw) ? raw : {};
  const totals = isRecord(data.totals) ? data.totals : {};
  const status = data.status;
  const items: unknown[] = Array.isArray(data.items) ? (data.items as unknown[]) : [];
  const history: unknown[] = Array.isArray(data.history) ? (data.history as unknown[]) : [];
  return {
    id,
    billNo: readText(data, 'billNo') || id,
    distributorId: readText(data, 'distributorId'),
    distributorName: readText(data, 'distributorName'),
    orderId: readText(data, 'orderId') || null,
    orderNo: readText(data, 'orderNo'),
    source: data.source === 'manual' ? 'manual' : 'order',
    items: items.flatMap(parseItem),
    totals: {
      subtotal: readInt(totals, 'subtotal'),
      tradeDiscount: readInt(totals, 'tradeDiscount'),
      vatableAmount: readInt(totals, 'vatableAmount'),
      vat: readInt(totals, 'vat'),
      total: readInt(totals, 'total'),
    },
    vatRate: readInt(data, 'vatRate', 18),
    tradeDiscountPercent: readInt(data, 'tradeDiscountPercent'),
    paymentTermsDays: readInt(data, 'paymentTermsDays'),
    issueDate: readText(data, 'issueDate'),
    dueDate: readText(data, 'dueDate'),
    status: isBillStatus(status) ? status : 'issued',
    paidAmount: readInt(data, 'paidAmount'),
    note: readText(data, 'note'),
    noticeCount: readInt(data, 'noticeCount'),
    creditOverride: parseOverride(data.creditOverride),
    cancelReason: readText(data, 'cancelReason'),
    history: history.flatMap(parseHistory),
    createdBy: readText(data, 'createdBy'),
    createdAt: readDate(data, 'createdAt'),
  };
}

/** One slice of a payment applied to a bill (companies/{id}/paymentAllocations). */
export type PaymentAllocation = {
  id: string;
  paymentId: string;
  billId: string;
  amount: number;
  method: string;
  reference: string;
  createdAt: Date | null;
};

export function parseAllocation(id: string, raw: unknown): PaymentAllocation {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    paymentId: readText(data, 'paymentId'),
    billId: readText(data, 'billId'),
    amount: readInt(data, 'amount'),
    method: readText(data, 'method'),
    reference: readText(data, 'reference'),
    createdAt: readDate(data, 'createdAt'),
  };
}

// ----------------------------------------------------------- money and status

/** What is still owed on a bill. A cancelled bill owes nothing. */
export function billBalance(bill: Pick<Bill, 'status' | 'totals' | 'paidAmount'>): number {
  if (bill.status === 'cancelled') return 0;
  return Math.max(0, bill.totals.total - bill.paidAmount);
}

/** Money received for a bill: the paid amount, but never more than the total. */
export function billPaid(bill: Pick<Bill, 'status' | 'totals' | 'paidAmount'>): number {
  if (bill.status === 'cancelled') return 0;
  return Math.min(bill.paidAmount, bill.totals.total);
}

/** A bill is overdue when money is still owed after its due date. `today` is a Colombo YYYY-MM-DD. */
export function isOverdue(
  bill: Pick<Bill, 'status' | 'totals' | 'paidAmount' | 'dueDate'>,
  today: string,
): boolean {
  if (bill.status === 'cancelled' || bill.status === 'paid') return false;
  return bill.dueDate !== '' && bill.dueDate < today && billBalance(bill) > 0;
}

/** Whole days past the due date (0 when not overdue). */
export function daysOverdue(
  bill: Pick<Bill, 'status' | 'totals' | 'paidAmount' | 'dueDate'>,
  today: string,
): number {
  if (!isOverdue(bill, today)) return 0;
  let days = 0;
  let cursor = bill.dueDate;
  while (cursor < today && days < 36_500) {
    cursor = addDays(cursor, 1);
    days += 1;
  }
  return days;
}

/** The colour of a status badge; an overdue bill shows red whatever its status. */
export function billTone(status: BillStatus, overdue: boolean): BillTone {
  if (overdue) return 'danger';
  switch (status) {
    case 'issued':
      return 'accent';
    case 'part_paid':
      return 'warning';
    case 'paid':
      return 'success';
    case 'cancelled':
      return 'neutral';
  }
}

// -------------------------------------------------------------------- filters

export type BillFilters = {
  distributorId: string;
  status: '' | BillStatus;
  overdueOnly: boolean;
  /** Inclusive range of issue dates, YYYY-MM-DD; an empty end is open. */
  from: string;
  to: string;
};

export const NO_FILTERS: BillFilters = {
  distributorId: '',
  status: '',
  overdueOnly: false,
  from: '',
  to: '',
};

export function hasFilters(filters: BillFilters): boolean {
  return (
    filters.distributorId !== '' ||
    filters.status !== '' ||
    filters.overdueOnly ||
    filters.from !== '' ||
    filters.to !== ''
  );
}

export function filterBills(bills: readonly Bill[], filters: BillFilters, today: string): Bill[] {
  return bills.filter((bill) => {
    if (filters.distributorId !== '' && bill.distributorId !== filters.distributorId) return false;
    if (filters.status !== '' && bill.status !== filters.status) return false;
    if (filters.overdueOnly && !isOverdue(bill, today)) return false;
    if (filters.from !== '' && bill.issueDate < filters.from) return false;
    if (filters.to !== '' && bill.issueDate > filters.to) return false;
    return true;
  });
}

// --------------------------------------------------------------------- totals

export type BillSummary = {
  /** Every bill in view, cancelled ones included. */
  count: number;
  /** Cancelled bills are counted above but add nothing to the money below. */
  cancelled: number;
  total: number;
  paid: number;
  balance: number;
};

export function summarizeBills(bills: readonly Bill[]): BillSummary {
  const summary: BillSummary = { count: bills.length, cancelled: 0, total: 0, paid: 0, balance: 0 };
  for (const bill of bills) {
    if (bill.status === 'cancelled') {
      summary.cancelled += 1;
      continue;
    }
    summary.total += bill.totals.total;
    summary.paid += billPaid(bill);
    summary.balance += billBalance(bill);
  }
  return summary;
}

// ------------------------------------------------------------------------ CSV

export const BILL_CSV_HEADERS: readonly MessageKey[] = [
  'bills.col.number',
  'bills.col.distributor',
  'bills.col.order',
  'bills.col.date',
  'bills.col.due',
  'bills.col.total',
  'bills.col.paid',
  'bills.col.balance',
  'bills.col.status',
];

/**
 * The CSV of a bill list: one row per bill and a totals row at the end.
 * `label` turns a message key into text, so the file follows the UI language.
 */
export function billsCsv(
  bills: readonly Bill[],
  today: string,
  label: (key: MessageKey) => string,
): string {
  const rows: (readonly CsvCell[])[] = [BILL_CSV_HEADERS.map(label)];
  for (const bill of bills) {
    const overdue = isOverdue(bill, today);
    rows.push([
      bill.billNo,
      bill.distributorName || bill.distributorId,
      bill.orderNo,
      bill.issueDate,
      bill.dueDate,
      centsToDecimal(bill.totals.total),
      centsToDecimal(billPaid(bill)),
      centsToDecimal(billBalance(bill)),
      overdue
        ? `${label(BILL_STATUS_KEYS[bill.status])} (${label('bills.overdue')})`
        : label(BILL_STATUS_KEYS[bill.status]),
    ]);
  }
  const summary = summarizeBills(bills);
  rows.push([
    label('bills.totals'),
    '',
    '',
    '',
    '',
    centsToDecimal(summary.total),
    centsToDecimal(summary.paid),
    centsToDecimal(summary.balance),
    '',
  ]);
  return toCsv(rows);
}

// ------------------------------------------------------------------- timeline

export type TimelineKind = 'issued' | 'payment' | 'notice' | 'cancelled' | 'overdue';

export type TimelineEntry = {
  key: string;
  kind: TimelineKind;
  at: Date | null;
  /** Free text: the order number, a payment reference, the cancel reason. */
  note: string;
  /** Cents, for a payment. */
  amount: number;
};

const KIND_OF: Record<BillHistoryType, TimelineKind> = {
  issued: 'issued',
  notice_sent: 'notice',
  cancelled: 'cancelled',
};

/**
 * Everything that happened to a bill, oldest first: issued, notices sent,
 * payments allocated, cancelled. An unpaid bill past its due date ends with an
 * overdue entry on the day after the due date.
 */
export function buildBillTimeline(
  bill: Bill,
  allocations: readonly PaymentAllocation[],
  today: string,
): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    ...bill.history.map((entry, index) => ({
      key: `h${index}`,
      kind: KIND_OF[entry.type],
      at: entry.at,
      note: entry.note,
      amount: 0,
    })),
    ...allocations.map((allocation) => ({
      key: `p${allocation.id}`,
      kind: 'payment' as const,
      at: allocation.createdAt,
      note: allocation.reference,
      amount: allocation.amount,
    })),
  ];
  entries.sort((a, b) => (a.at?.getTime() ?? Infinity) - (b.at?.getTime() ?? Infinity));
  if (isOverdue(bill, today)) {
    entries.push({
      key: 'overdue',
      kind: 'overdue',
      at: new Date(`${addDays(bill.dueDate, 1)}T00:00:00.000+05:30`),
      note: bill.dueDate,
      amount: 0,
    });
  }
  return entries;
}

// ------------------------------------------------------------- credit warning

export type CreditWarning = {
  balance: number;
  creditLimit: number;
  billTotal: number;
  overBy: number;
  mode: 'warn' | 'block';
  /** Whether the signed-in role may go ahead (the server decided). */
  canOverride: boolean;
};

/** The credit warning inside a failed call's error details, or null when it is some other error. */
export function parseCreditWarning(details: unknown): CreditWarning | null {
  if (!isRecord(details) || details.code !== 'credit_limit_exceeded') return null;
  return {
    balance: readInt(details, 'balance'),
    creditLimit: readInt(details, 'creditLimit'),
    billTotal: readInt(details, 'billTotal'),
    overBy: readInt(details, 'overBy'),
    mode: details.mode === 'block' ? 'block' : 'warn',
    canOverride: details.canOverride === true,
  };
}
