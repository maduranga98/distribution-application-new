/**
 * Cheque register helpers: the reminder counts shown on the Ready tab, the
 * deposit slip and its CSV, and a shop's bounce history. Pure; money is
 * integer LKR cents.
 */

import { toCsv, type CsvCell } from './csv';
import { formatDate, isDateString } from './dates';
import { centsToDecimal } from './money';
import { isRecord, readDate, readInt, readText } from './readers';
import type { Payment } from './payments';

/** Where a deposit slip opens (the slip id follows). */
export const DEPOSITS_PATH = '/payments/cheques/deposits';

/** A cheque is overdue to bank once it is this many days past its date. */
export const STALE_AFTER_DAYS = 7;

/** Most cheques one slip can carry (the function enforces the same). */
export const MAX_DEPOSIT_CHEQUES = 100;

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export type ChequeCounts = {
  dueToday: number;
  dueTomorrow: number;
  /** Still 'received' more than STALE_AFTER_DAYS after the cheque date. */
  stale: number;
};

/** The same three counts the daily reminder function writes, for the badges. */
export function chequeCounts(rows: readonly Payment[], today: string): ChequeCounts {
  const tomorrow = addDays(today, 1);
  const staleBefore = addDays(today, -STALE_AFTER_DAYS);
  const counts: ChequeCounts = { dueToday: 0, dueTomorrow: 0, stale: 0 };
  for (const row of rows) {
    if (row.method !== 'cheque' || row.status !== 'received' || !isDateString(row.chequeDate))
      continue;
    if (row.chequeDate === today) counts.dueToday += 1;
    else if (row.chequeDate === tomorrow) counts.dueTomorrow += 1;
    else if (row.chequeDate < staleBefore) counts.stale += 1;
  }
  return counts;
}

/** Cheques that can go on a slip: received, dated today or earlier. */
export function isDepositable(payment: Payment, today: string): boolean {
  return (
    payment.method === 'cheque' &&
    payment.status === 'received' &&
    payment.chequeDepositId === '' &&
    !(isDateString(payment.chequeDate) && payment.chequeDate > today)
  );
}

/** What the confirmation shows before a slip is made. */
export function depositSummary(rows: readonly Pick<Payment, 'amount' | 'distributorId'>[]): {
  count: number;
  total: number;
  distributorIds: string[];
} {
  return {
    count: rows.length,
    total: rows.reduce((sum, row) => sum + row.amount, 0),
    distributorIds: [...new Set(rows.map((row) => row.distributorId))].sort(),
  };
}

/** A bank account's last four digits, or '' when not entered. Anything longer is refused. */
export function normaliseLast4(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') return '';
  return /^\d{4}$/.test(trimmed) ? trimmed : null;
}

// ----------------------------------------------------------------- slip

export type ChequeDeposit = {
  id: string;
  depositNo: string;
  distributorId: string;
  bankName: string;
  accountLast4: string;
  /** YYYY-MM-DD. */
  date: string;
  paymentIds: string[];
  totalAmount: number;
  chequeCount: number;
  createdBy: string;
  createdAt: Date | null;
};

export function parseDeposit(id: string, raw: unknown): ChequeDeposit {
  const data = isRecord(raw) ? raw : {};
  const ids = Array.isArray(data.paymentIds)
    ? (data.paymentIds as unknown[]).filter((item): item is string => typeof item === 'string')
    : [];
  return {
    id,
    depositNo: readText(data, 'depositNo'),
    distributorId: readText(data, 'distributorId'),
    bankName: readText(data, 'bankName'),
    accountLast4: readText(data, 'accountLast4'),
    date: readText(data, 'date'),
    paymentIds: ids,
    totalAmount: readInt(data, 'totalAmount'),
    chequeCount: readInt(data, 'chequeCount'),
    createdBy: readText(data, 'createdBy'),
    createdAt: readDate(data, 'createdAt'),
  };
}

export type SlipRow = {
  chequeNo: string;
  drawer: string;
  chequeDate: string;
  amount: number;
};

/** Slip lines in cheque-number order, so the paper matches the bank's sorting. */
export function slipRows(
  payments: readonly Payment[],
  nameOf: (payment: Payment) => string,
): SlipRow[] {
  return payments
    .map((payment) => ({
      chequeNo: payment.chequeNo,
      drawer: nameOf(payment),
      chequeDate: payment.chequeDate,
      amount: payment.amount,
    }))
    .sort(
      (a, b) =>
        a.chequeNo.localeCompare(b.chequeNo, 'en', { numeric: true }) || a.amount - b.amount,
    );
}

export function slipTotal(rows: readonly SlipRow[]): number {
  return rows.reduce((sum, row) => sum + row.amount, 0);
}

/** "Sampath Bank ••4321", or just the bank. */
export function bankLabel(deposit: Pick<ChequeDeposit, 'bankName' | 'accountLast4'>): string {
  return deposit.accountLast4 === ''
    ? deposit.bankName
    : `${deposit.bankName} ••${deposit.accountLast4}`;
}

export type SlipCsvLabels = {
  depositNo: string;
  bank: string;
  date: string;
  chequeNo: string;
  drawer: string;
  chequeDate: string;
  amount: string;
  total: string;
};

/** The slip as CSV (lib/csv.ts): a header line per fact, the cheques, then the total. */
export function slipCsv(
  deposit: ChequeDeposit,
  rows: readonly SlipRow[],
  labels: SlipCsvLabels,
): string {
  const lines: CsvCell[][] = [
    [labels.depositNo, deposit.depositNo],
    [labels.bank, bankLabel(deposit)],
    [labels.date, deposit.date],
    [],
    [labels.chequeNo, labels.drawer, labels.chequeDate, labels.amount],
    ...rows.map((row) => [row.chequeNo, row.drawer, row.chequeDate, centsToDecimal(row.amount)]),
    [labels.total, '', '', centsToDecimal(slipTotal(rows))],
  ];
  return toCsv(lines);
}

export function slipFileName(
  deposit: Pick<ChequeDeposit, 'depositNo' | 'id'>,
  ext: 'pdf' | 'csv',
): string {
  return `${deposit.depositNo || `deposit-${deposit.id}`}.${ext}`;
}

/** Printable date, or an em dash. */
export function slipDate(date: string): string {
  return isDateString(date) ? formatDate(date) : '—';
}

// --------------------------------------------------------------- bounces

/** A shop's bounced cheques, newest bounce first. */
export function bounceHistory(payments: readonly Payment[], customerId: string): Payment[] {
  return payments
    .filter(
      (payment) =>
        payment.type === 'customer' &&
        payment.partyId === customerId &&
        payment.method === 'cheque' &&
        payment.status === 'bounced',
    )
    .sort(
      (a, b) =>
        (b.bouncedAt || b.chequeDate).localeCompare(a.bouncedAt || a.chequeDate) ||
        b.id.localeCompare(a.id),
    );
}

export function bounceChargeTotal(rows: readonly Pick<Payment, 'bounceCharge'>[]): number {
  return rows.reduce((sum, row) => sum + row.bounceCharge, 0);
}
