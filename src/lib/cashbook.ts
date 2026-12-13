/**
 * The distributor's cash book as the dashboard reads it. Entries are written by
 * Cloud Functions only: positive cents are cash in, negative are cash out.
 * Cheques are not cash and never appear. Expenses are written by the distributor
 * and are never edited; a mistake is a reversing expense (negative amount).
 */

import type { MessageKey } from './i18n';
import { isExpenseCategory, type ExpenseCategory } from './expenseCategories';
import { isRecord, readDate, readInt, readText } from './readers';

export const CASH_KINDS = [
  'collection',
  'handover_in',
  'shortage_recovery',
  'opening',
  'adjustment',
  'expense',
  'bank_deposit',
] as const;
export type CashKind = (typeof CASH_KINDS)[number];

export const CASH_KIND_KEYS: Record<CashKind, MessageKey> = {
  collection: 'cashbook.kind.collection',
  handover_in: 'cashbook.kind.handover_in',
  shortage_recovery: 'cashbook.kind.shortage_recovery',
  opening: 'cashbook.kind.opening',
  adjustment: 'cashbook.kind.adjustment',
  expense: 'cashbook.kind.expense',
  bank_deposit: 'cashbook.kind.bank_deposit',
};

/** Kinds that count as money collected, for the month's collections total. */
const COLLECTION_KINDS: readonly CashKind[] = ['collection', 'handover_in', 'shortage_recovery'];

export type CashEntry = {
  id: string;
  distributorId: string;
  /** Asia/Colombo YYYY-MM-DD. */
  date: string;
  kind: CashKind;
  /** Cents; positive in, negative out. */
  amount: number;
  refType: string;
  refId: string;
  note: string;
  createdAt: Date | null;
};

export type Expense = {
  id: string;
  distributorId: string;
  date: string;
  category: ExpenseCategory;
  vehicleId: string;
  repId: string;
  /** Cents; positive is spending, negative is a reversing entry. */
  amount: number;
  note: string;
  receiptPath: string;
  reversesId: string;
  createdAt: Date | null;
};

export type DayClose = {
  id: string;
  date: string;
  opening: number;
  closing: number;
  counted: number;
  difference: number;
};

export function isCashKind(value: unknown): value is CashKind {
  return typeof value === 'string' && (CASH_KINDS as readonly string[]).includes(value);
}

export function parseCashEntry(id: string, raw: unknown): CashEntry {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    distributorId: readText(data, 'distributorId'),
    date: readText(data, 'date'),
    kind: isCashKind(data.kind) ? data.kind : 'adjustment',
    amount: readInt(data, 'amount'),
    refType: readText(data, 'refType'),
    refId: readText(data, 'refId'),
    note: readText(data, 'note'),
    createdAt: readDate(data, 'createdAt'),
  };
}

export function parseExpense(id: string, raw: unknown): Expense {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    distributorId: readText(data, 'distributorId'),
    date: readText(data, 'date'),
    category: isExpenseCategory(data.category) ? data.category : 'other',
    vehicleId: readText(data, 'vehicleId'),
    repId: readText(data, 'repId'),
    amount: readInt(data, 'amount'),
    note: readText(data, 'note'),
    receiptPath: readText(data, 'receiptPath'),
    reversesId: readText(data, 'reversesId'),
    createdAt: readDate(data, 'createdAt'),
  };
}

export function parseDayClose(id: string, raw: unknown): DayClose {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    date: readText(data, 'date'),
    opening: readInt(data, 'opening'),
    closing: readInt(data, 'closing'),
    counted: readInt(data, 'counted'),
    difference: readInt(data, 'difference'),
  };
}

const sum = (amounts: readonly number[]): number =>
  amounts.reduce((total, amount) => total + amount, 0);

// ----------------------------------------------------------------------- day

export type DayGroup = {
  kind: CashKind;
  total: number;
  entries: (CashEntry & { running: number })[];
};

export type DayFigures = {
  opening: number;
  /** Cash that came in, and cash that went out (positive number). */
  cashIn: number;
  cashOut: number;
  closing: number;
  /** Entries grouped by kind, each with the running total after it, in time order. */
  groups: DayGroup[];
};

function inOrder(entries: readonly CashEntry[]): CashEntry[] {
  return [...entries].sort(
    (a, b) =>
      (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) || a.id.localeCompare(b.id),
  );
}

/**
 * The figures for one day: closing cash is opening plus the day's entries. Each
 * entry carries the running total after it, counted in time order across all
 * kinds, and entries are then grouped by kind in the book's usual order.
 */
export function dayFigures(opening: number, entries: readonly CashEntry[]): DayFigures {
  let running = opening;
  const withRunning = inOrder(entries).map((entry) => {
    running += entry.amount;
    return { ...entry, running };
  });
  const groups: DayGroup[] = [];
  for (const kind of CASH_KINDS) {
    const list = withRunning.filter((entry) => entry.kind === kind);
    if (list.length > 0)
      groups.push({ kind, total: sum(list.map((e) => e.amount)), entries: list });
  }
  return {
    opening,
    cashIn: sum(entries.filter((e) => e.amount > 0).map((e) => e.amount)),
    cashOut: sum(entries.filter((e) => e.amount < 0).map((e) => -e.amount)),
    closing: running,
    groups,
  };
}

/** The entries of a month that fall before `date`, for the opening cash of a day inside it. */
export function openingFor(
  monthOpening: number,
  monthEntries: readonly CashEntry[],
  date: string,
): number {
  return monthOpening + sum(monthEntries.filter((entry) => entry.date < date).map((e) => e.amount));
}

// --------------------------------------------------------------------- month

export type CategoryTotal = { category: ExpenseCategory; total: number };

export type MonthFigures = {
  /** Collected in the month: office collections, rep handovers and shortage recoveries. */
  collections: number;
  /** Spent in the month, after reversing entries. */
  expenses: number;
  /** Collections minus expenses. */
  net: number;
  byCategory: CategoryTotal[];
};

/** A month's collections, expenses (by category, net of reversals) and the net. */
export function monthFigures(
  entries: readonly CashEntry[],
  expenses: readonly Expense[],
): MonthFigures {
  const collections = sum(
    entries.filter((entry) => COLLECTION_KINDS.includes(entry.kind)).map((e) => e.amount),
  );
  const totals = new Map<ExpenseCategory, number>();
  for (const expense of expenses) {
    totals.set(expense.category, (totals.get(expense.category) ?? 0) + expense.amount);
  }
  const byCategory = [...totals.entries()]
    .filter(([, total]) => total !== 0)
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);
  const spent = sum(expenses.map((expense) => expense.amount));
  return { collections, expenses: spent, net: collections - spent, byCategory };
}

/** Whether an expense can still be reversed: spending that has no reversing entry yet. */
export function isReversible(expense: Expense, all: readonly Expense[]): boolean {
  return expense.amount > 0 && !all.some((other) => other.reversesId === expense.id);
}

/** First and last day of the month containing a YYYY-MM-DD date. */
export function monthRange(date: string): { start: string; end: string } {
  const [year, month] = date.split('-').map(Number);
  const last = new Date(Date.UTC(year ?? 1970, month ?? 1, 0)).getUTCDate();
  const prefix = date.slice(0, 7);
  return { start: `${prefix}-01`, end: `${prefix}-${String(last).padStart(2, '0')}` };
}

/** The counted cash minus the book's closing cash; negative means the count is short. */
export function cashDifference(closing: number, counted: number): number {
  return counted - closing;
}
