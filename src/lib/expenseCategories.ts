import type { MessageKey } from './i18n';

/**
 * Expense categories a distributor books. A fixed list on purpose: the Firestore
 * rule (validExpense) lists the same values, and reports group by them. Adding
 * one means changing both, not a company setting.
 */
export const EXPENSE_CATEGORIES = [
  'fuel',
  'vehicle_repair',
  'rep_allowance',
  'salary_advance',
  'rent_utilities',
  'loading_labour',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_KEYS: Record<ExpenseCategory, MessageKey> = {
  fuel: 'expense.category.fuel',
  vehicle_repair: 'expense.category.vehicle_repair',
  rep_allowance: 'expense.category.rep_allowance',
  salary_advance: 'expense.category.salary_advance',
  rent_utilities: 'expense.category.rent_utilities',
  loading_labour: 'expense.category.loading_labour',
  other: 'expense.category.other',
};

export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return typeof value === 'string' && (EXPENSE_CATEGORIES as readonly string[]).includes(value);
}
