/**
 * The figures the owner decides with: profit for a period, VAT, the last
 * months, how each distributor is doing, and what needs attention. Pure.
 * Money is integer LKR cents; margins are basis points.
 */

import {
  NOT_IN_PROFIT,
  isLiveReceipt,
  expenseRows,
  accountEffects,
  moneyDate,
  type CompanyCategory,
  type CompanyEntry,
  type ExpenseRow,
  type Receipt,
} from './companyAccounts';
import { billBalance, isOverdue, type Bill } from './bills';
import { addDays, startOfMonth } from './dates';

/** A credit note (market return) or a written-off debt on a distributor's account. */
export type DistributorCredit = {
  distributorId: string;
  type: 'credit_note' | 'write_off';
  /** Cents taken off what the distributor owes (positive). */
  amount: number;
  date: string;
};

export type Books = {
  bills: readonly Bill[];
  credits: readonly DistributorCredit[];
  entries: readonly CompanyEntry[];
  receipts: readonly Receipt[];
  /** Cost price per base unit, by product id. */
  costs: ReadonlyMap<string, number>;
};

export type Period = { from: string; to: string };

const within = (date: string, { from, to }: Period) =>
  date !== '' && (from === '' || date >= from) && (to === '' || date <= to);

export type Trading = {
  /** Billed to distributors after trade discount, without VAT. */
  sales: number;
  credits: number;
  costOfGoods: number;
  grossProfit: number;
  /** Item lines sold whose product has no cost price, so profit is overstated. */
  uncostedLines: number;
};

function costOf(bill: Bill, costs: ReadonlyMap<string, number>) {
  let cost = 0;
  let uncosted = 0;
  for (const item of bill.items) {
    const unit = costs.get(item.productId) ?? 0;
    if (unit > 0) cost += unit * item.qty;
    else uncosted += 1;
  }
  return { cost, uncosted };
}

const soldBills = (bills: readonly Bill[], period: Period) =>
  bills.filter((bill) => bill.status !== 'cancelled' && within(bill.issueDate, period));

export type ProfitAndLoss = Trading & {
  expenses: number;
  byCategory: { category: CompanyCategory; total: number }[];
  writtenOff: number;
  otherIncome: number;
  netProfit: number;
  /** VAT charged on bills, VAT paid on expenses, and what is left to pay over. */
  vatOut: number;
  vatIn: number;
  vatDue: number;
};

export function profitAndLoss(books: Books, period: Period): ProfitAndLoss {
  let sales = 0;
  let costOfGoods = 0;
  let uncostedLines = 0;
  let vatOut = 0;
  for (const bill of soldBills(books.bills, period)) {
    sales += bill.totals.total - bill.totals.vat;
    vatOut += bill.totals.vat;
    const { cost, uncosted } = costOf(bill, books.costs);
    costOfGoods += cost;
    uncostedLines += uncosted;
  }

  let credits = 0;
  let writtenOff = 0;
  for (const credit of books.credits) {
    if (!within(credit.date, period)) continue;
    if (credit.type === 'credit_note') credits += credit.amount;
    else writtenOff += credit.amount;
  }

  let expenses = 0;
  let otherIncome = 0;
  let vatIn = 0;
  const categories = new Map<CompanyCategory, number>();
  for (const entry of books.entries) {
    if (!within(entry.date, period)) continue;
    if (entry.kind === 'income') otherIncome += entry.amount;
    if (entry.kind !== 'expense') continue;
    vatIn += entry.vat;
    const category = entry.category || 'other';
    if (NOT_IN_PROFIT.includes(category)) continue;
    const cost = entry.amount - entry.vat;
    expenses += cost;
    categories.set(category, (categories.get(category) ?? 0) + cost);
  }

  const grossProfit = sales - credits - costOfGoods;
  return {
    sales,
    credits,
    costOfGoods,
    grossProfit,
    uncostedLines,
    expenses,
    byCategory: [...categories.entries()]
      .filter(([, total]) => total !== 0)
      .map(([category, total]) => ({ category, total }))
      .sort((a, b) => b.total - a.total),
    writtenOff,
    otherIncome,
    netProfit: grossProfit - expenses - writtenOff + otherIncome,
    vatOut,
    vatIn,
    vatDue: vatOut - vatIn,
  };
}

/** Part of a whole in basis points; 0 when there is no whole. */
export function marginBp(part: number, whole: number): number {
  return whole > 0 ? Math.round((part * 10_000) / whole) : 0;
}

/** Money that came in and went out of the company in a period. Transfers net to nothing. */
export function cashFlow(books: Books, period: Period): { moneyIn: number; moneyOut: number } {
  let moneyIn = 0;
  let moneyOut = 0;
  for (const receipt of books.receipts) {
    if (within(moneyDate(receipt), period)) moneyIn += receipt.amount;
  }
  for (const entry of books.entries) {
    if (entry.kind === 'transfer' || !within(entry.date, period)) continue;
    for (const [, cents] of accountEffects(entry)) {
      // A reversal stays on the side of what it reverses.
      const incoming = entry.kind === 'income' || entry.kind === 'owner_in';
      if (incoming) moneyIn += cents;
      else moneyOut -= cents;
    }
  }
  return { moneyIn, moneyOut };
}

export type MonthRow = {
  /** YYYY-MM */
  month: string;
  sales: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  moneyIn: number;
  moneyOut: number;
};

/** The last `count` months up to and including today's, oldest first. */
export function monthlyTrend(books: Books, today: string, count = 6): MonthRow[] {
  const rows: MonthRow[] = [];
  let start = startOfMonth(today);
  for (let index = 0; index < count; index += 1) {
    const period = { from: start, to: addDays(startOfMonth(addDays(start, 32)), -1) };
    const profit = profitAndLoss(books, period);
    rows.unshift({
      month: start.slice(0, 7),
      sales: profit.sales,
      grossProfit: profit.grossProfit,
      expenses: profit.expenses,
      netProfit: profit.netProfit,
      ...cashFlow(books, period),
    });
    start = startOfMonth(addDays(start, -1));
  }
  return rows;
}

export type DistributorParty = {
  id: string;
  name: string;
  balance: number;
  creditLimit: number;
};

export type DistributorRow = DistributorParty & {
  sales: number;
  grossProfit: number;
  marginBp: number;
  received: number;
  overdue: number;
};

/** How each distributor is doing in the period, with what it owes today. Largest sales first. */
export function distributorRows(
  books: Books,
  parties: readonly DistributorParty[],
  period: Period,
  today: string,
): DistributorRow[] {
  return parties
    .map((party) => {
      const own = books.bills.filter((bill) => bill.distributorId === party.id);
      let sales = 0;
      let cost = 0;
      for (const bill of soldBills(own, period)) {
        sales += bill.totals.total - bill.totals.vat;
        cost += costOf(bill, books.costs).cost;
      }
      const credited = books.credits
        .filter(
          (c) => c.distributorId === party.id && c.type === 'credit_note' && within(c.date, period),
        )
        .reduce((sum, c) => sum + c.amount, 0);
      const received = books.receipts
        .filter((r) => r.distributorId === party.id && isLiveReceipt(r) && within(r.date, period))
        .reduce((sum, r) => sum + r.amount, 0);
      const overdue = own
        .filter((bill) => isOverdue(bill, today))
        .reduce((sum, bill) => sum + billBalance(bill), 0);
      const grossProfit = sales - credited - cost;
      return {
        ...party,
        sales,
        grossProfit,
        marginBp: marginBp(grossProfit, sales - credited),
        received,
        overdue,
      };
    })
    .sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name));
}

export type Payables = {
  total: number;
  overdue: number;
  /** Due from today to seven days ahead. */
  dueSoon: number;
  /** Due within thirty days, overdue included; a bill with no due date counts as due now. */
  due30: number;
  rows: ExpenseRow[];
};

export function payables(entries: readonly CompanyEntry[], today: string): Payables {
  const rows = expenseRows(entries).filter((row) => row.status === 'unpaid');
  const sum = (list: readonly ExpenseRow[]) => list.reduce((total, row) => total + row.amount, 0);
  const week = addDays(today, 7);
  const month = addDays(today, 30);
  return {
    total: sum(rows),
    overdue: sum(rows.filter((row) => row.dueDate !== '' && row.dueDate < today)),
    dueSoon: sum(rows.filter((row) => row.dueDate >= today && row.dueDate <= week)),
    due30: sum(rows.filter((row) => row.dueDate === '' || row.dueDate <= month)),
    rows,
  };
}

export type Attention =
  | { type: 'payablesOverdue'; amount: number }
  | { type: 'payablesDueSoon'; amount: number }
  | { type: 'cashShort'; amount: number }
  | { type: 'distributorsOverdue'; amount: number; count: number }
  | { type: 'overLimit'; count: number }
  | { type: 'monthLoss'; amount: number }
  | { type: 'uncosted'; count: number };

/** The things to act on, most urgent first. */
export function attention(input: {
  payables: Payables;
  /** Money in all accounts, or null when no account has been set up. */
  cash: number | null;
  distributors: readonly DistributorRow[];
  month: ProfitAndLoss;
}): Attention[] {
  const { payables: owed, cash, distributors, month } = input;
  const items: Attention[] = [];
  if (owed.overdue > 0) items.push({ type: 'payablesOverdue', amount: owed.overdue });
  if (cash !== null && owed.due30 > cash) {
    items.push({ type: 'cashShort', amount: owed.due30 - cash });
  }
  const late = distributors.filter((row) => row.overdue > 0);
  if (late.length > 0) {
    items.push({
      type: 'distributorsOverdue',
      amount: late.reduce((sum, row) => sum + row.overdue, 0),
      count: late.length,
    });
  }
  const over = distributors.filter((row) => row.creditLimit > 0 && row.balance > row.creditLimit);
  if (over.length > 0) items.push({ type: 'overLimit', count: over.length });
  if (owed.dueSoon > 0) items.push({ type: 'payablesDueSoon', amount: owed.dueSoon });
  if (month.netProfit < 0) items.push({ type: 'monthLoss', amount: -month.netProfit });
  if (month.uncostedLines > 0) items.push({ type: 'uncosted', count: month.uncostedLines });
  return items;
}
