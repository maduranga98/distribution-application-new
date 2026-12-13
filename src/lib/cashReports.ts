/**
 * The expenses and cash summary reports: pure grouping over the expenses and
 * cash book entries the data layer loads. Money is integer LKR cents.
 */

import type { CashEntry, Expense } from './cashbook';
import { EXPENSE_CATEGORY_KEYS } from './expenseCategories';
import { t } from './i18n';

export const EXPENSE_GROUPS = ['category', 'vehicle', 'rep', 'month'] as const;
export type ExpenseGroup = (typeof EXPENSE_GROUPS)[number];

export function isExpenseGroup(value: string): value is ExpenseGroup {
  return (EXPENSE_GROUPS as readonly string[]).includes(value);
}

export type ExpenseRow = { id: string; name: string; count: number; total: number };

type Names = { vehicles: ReadonlyMap<string, string>; reps: ReadonlyMap<string, string> };

function keyOf(expense: Expense, group: ExpenseGroup): string {
  switch (group) {
    case 'category':
      return expense.category;
    case 'vehicle':
      return expense.vehicleId;
    case 'rep':
      return expense.repId;
    case 'month':
      return expense.date.slice(0, 7);
  }
}

function labelOf(key: string, group: ExpenseGroup, names: Names): string {
  if (key === '') return t('reports.expenses.unassigned');
  switch (group) {
    case 'category':
      return t(EXPENSE_CATEGORY_KEYS[key as keyof typeof EXPENSE_CATEGORY_KEYS]);
    case 'vehicle':
      return names.vehicles.get(key) ?? key;
    case 'rep':
      return names.reps.get(key) ?? key;
    case 'month':
      return key;
  }
}

/**
 * Expenses grouped by category, vehicle, rep or month. A reversing expense
 * (negative amount) nets against what it reverses, so a group that nets to zero
 * is left out. Months are in date order; the others, largest first.
 */
export function groupExpenses(
  expenses: readonly Expense[],
  group: ExpenseGroup,
  names: Names,
): ExpenseRow[] {
  const sums = new Map<string, { count: number; total: number }>();
  for (const expense of expenses) {
    const key = keyOf(expense, group);
    const entry = sums.get(key) ?? { count: 0, total: 0 };
    entry.count += expense.amount > 0 ? 1 : 0;
    entry.total += expense.amount;
    sums.set(key, entry);
  }
  const rows = [...sums.entries()]
    .filter(([, value]) => value.total !== 0)
    .map(([key, value]) => ({
      id: key || '-',
      name: labelOf(key, group, names),
      count: value.count,
      total: value.total,
    }));
  return group === 'month'
    ? rows.sort((a, b) => a.id.localeCompare(b.id))
    : rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export type CashSummaryRow = {
  /** YYYY-MM-DD */
  date: string;
  collections: number;
  handovers: number;
  recoveries: number;
  expenses: number;
  deposits: number;
  adjustments: number;
  net: number;
};

/**
 * One row per day with cash movement: collections, rep handovers, shortages
 * recovered, expenses and bank deposits (as positive numbers) and the day's net
 * change in cash. Opening and adjustment entries count in the net only.
 */
export function cashSummary(entries: readonly CashEntry[]): CashSummaryRow[] {
  const days = new Map<string, CashSummaryRow>();
  for (const entry of entries) {
    const row = days.get(entry.date) ?? {
      date: entry.date,
      collections: 0,
      handovers: 0,
      recoveries: 0,
      expenses: 0,
      deposits: 0,
      adjustments: 0,
      net: 0,
    };
    switch (entry.kind) {
      case 'collection':
        row.collections += entry.amount;
        break;
      case 'handover_in':
        row.handovers += entry.amount;
        break;
      case 'shortage_recovery':
        row.recoveries += entry.amount;
        break;
      case 'expense':
        row.expenses -= entry.amount;
        break;
      case 'bank_deposit':
        row.deposits -= entry.amount;
        break;
      default:
        row.adjustments += entry.amount;
    }
    row.net += entry.amount;
    days.set(entry.date, row);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}
