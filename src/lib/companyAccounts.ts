/**
 * The company's own accounts: cash and bank accounts, and an append-only book
 * of money facts (expenses, payments of what is owed, other income, transfers,
 * owner money). Nothing here is stored as a total: every balance is worked out
 * from the facts, so there is no second copy to drift. Money is integer LKR cents.
 */

import { toColomboDate } from './dates';
import type { MessageKey } from './i18n';
import { isRecord, readBool, readDate, readInt, readText } from './readers';

export const ACCOUNT_TYPES = ['cash', 'bank'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ENTRY_KINDS = [
  'expense',
  'payment',
  'income',
  'transfer',
  'owner_in',
  'owner_out',
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** The kinds a person picks when recording money; 'payment' is made by paying an expense. */
export const NEW_ENTRY_KINDS = ['expense', 'income', 'transfer', 'owner_in', 'owner_out'] as const;
export type NewEntryKind = (typeof NEW_ENTRY_KINDS)[number];

/** The same list is in firestore.rules (validCompanyEntry). */
export const COMPANY_CATEGORIES = [
  'stock_purchase',
  'salaries',
  'transport',
  'fuel',
  'rent',
  'utilities',
  'marketing',
  'sms',
  'repairs',
  'bank_charges',
  'equipment',
  'loan',
  'tax',
  'other',
] as const;
export type CompanyCategory = (typeof COMPANY_CATEGORIES)[number];

/**
 * Cash out that is not a running cost: stock is costed when it is sold, and
 * equipment, loan repayments and tax paid over are not part of trading profit.
 */
export const NOT_IN_PROFIT: readonly CompanyCategory[] = [
  'stock_purchase',
  'equipment',
  'loan',
  'tax',
];

export const ENTRY_KIND_KEYS: Record<EntryKind, MessageKey> = {
  expense: 'accounts.kind.expense',
  payment: 'accounts.kind.payment',
  income: 'accounts.kind.income',
  transfer: 'accounts.kind.transfer',
  owner_in: 'accounts.kind.owner_in',
  owner_out: 'accounts.kind.owner_out',
};

export const CATEGORY_KEYS: Record<CompanyCategory, MessageKey> = {
  stock_purchase: 'accounts.category.stock_purchase',
  salaries: 'accounts.category.salaries',
  transport: 'accounts.category.transport',
  fuel: 'accounts.category.fuel',
  rent: 'accounts.category.rent',
  utilities: 'accounts.category.utilities',
  marketing: 'accounts.category.marketing',
  sms: 'accounts.category.sms',
  repairs: 'accounts.category.repairs',
  bank_charges: 'accounts.category.bank_charges',
  equipment: 'accounts.category.equipment',
  loan: 'accounts.category.loan',
  tax: 'accounts.category.tax',
  other: 'accounts.category.other',
};

export function isCompanyCategory(value: unknown): value is CompanyCategory {
  return typeof value === 'string' && (COMPANY_CATEGORIES as readonly string[]).includes(value);
}

export function isAccountType(value: unknown): value is AccountType {
  return value === 'cash' || value === 'bank';
}

export function isEntryKind(value: unknown): value is EntryKind {
  return typeof value === 'string' && (ENTRY_KINDS as readonly string[]).includes(value);
}

export function isNewEntryKind(value: unknown): value is NewEntryKind {
  return typeof value === 'string' && (NEW_ENTRY_KINDS as readonly string[]).includes(value);
}

export type CompanyAccount = {
  id: string;
  name: string;
  type: AccountType;
  /** Cents in the account at the start of `openingDate`. */
  openingBalance: number;
  openingDate: string;
  active: boolean;
  createdAt: Date | null;
};

export type CompanyEntry = {
  id: string;
  kind: EntryKind;
  date: string;
  /** Cents; positive, or negative on a reversing entry. */
  amount: number;
  /** '' on an expense that is still to be paid. */
  accountId: string;
  /** The receiving account of a transfer. */
  toAccountId: string;
  category: CompanyCategory | '';
  payee: string;
  note: string;
  /** VAT inside an expense's amount, cents. */
  vat: number;
  dueDate: string;
  /** The expense a payment settles. */
  refId: string;
  reversesId: string;
  createdAt: Date | null;
};

export function parseCompanyAccount(id: string, raw: unknown): CompanyAccount {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    name: readText(data, 'name'),
    type: isAccountType(data.type) ? data.type : 'cash',
    openingBalance: readInt(data, 'openingBalance'),
    openingDate: readText(data, 'openingDate'),
    active: readBool(data, 'active', true),
    createdAt: readDate(data, 'createdAt'),
  };
}

export function parseCompanyEntry(id: string, raw: unknown): CompanyEntry {
  const data = isRecord(raw) ? raw : {};
  const createdAt = readDate(data, 'createdAt');
  return {
    id,
    kind: isEntryKind(data.kind) ? data.kind : 'expense',
    date: readText(data, 'date') || (createdAt ? toColomboDate(createdAt) : ''),
    amount: readInt(data, 'amount'),
    accountId: readText(data, 'accountId'),
    toAccountId: readText(data, 'toAccountId'),
    category: isCompanyCategory(data.category) ? data.category : '',
    payee: readText(data, 'payee'),
    note: readText(data, 'note'),
    vat: readInt(data, 'vat'),
    dueDate: readText(data, 'dueDate'),
    refId: readText(data, 'refId'),
    reversesId: readText(data, 'reversesId'),
    createdAt,
  };
}

// ------------------------------------------------------------ distributor money

/** A distributor's payment to the company, as the accounts count it. */
export type Receipt = {
  distributorId: string;
  amount: number;
  method: 'cash' | 'cheque' | 'bank_transfer';
  status: 'received' | 'banked' | 'bounced' | 'cancelled';
  /** Colombo date it was recorded. */
  date: string;
  /** Colombo date a cheque was banked, or ''. */
  bankedDate: string;
};

export function isLiveReceipt(receipt: Receipt): boolean {
  return receipt.status === 'received' || receipt.status === 'banked';
}

/** A cheque that has not reached the bank yet. */
export function isChequeInHand(receipt: Receipt): boolean {
  return receipt.method === 'cheque' && receipt.status === 'received';
}

/** The day a receipt's money is in an account, or '' if it is not (yet). */
export function moneyDate(receipt: Receipt): string {
  if (!isLiveReceipt(receipt) || isChequeInHand(receipt)) return '';
  if (receipt.method !== 'cheque') return receipt.date;
  return receipt.bankedDate || receipt.date;
}

// -------------------------------------------------------------------- balances

/**
 * The account distributor money lands in: the first one made of each type. Cash
 * receipts go to the cash account; transfers and banked cheques to the bank account.
 */
export function receivingAccounts(accounts: readonly CompanyAccount[]): {
  cash: CompanyAccount | null;
  bank: CompanyAccount | null;
} {
  const inOrder = [...accounts].sort(
    (a, b) =>
      (a.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (b.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id),
  );
  return {
    cash: inOrder.find((account) => account.type === 'cash') ?? null,
    bank: inOrder.find((account) => account.type === 'bank') ?? null,
  };
}

/** What an entry does to each account it touches, in cents. */
export function accountEffects(entry: CompanyEntry): [string, number][] {
  if (entry.accountId === '') return [];
  switch (entry.kind) {
    case 'income':
    case 'owner_in':
      return [[entry.accountId, entry.amount]];
    case 'expense':
    case 'payment':
    case 'owner_out':
      return [[entry.accountId, -entry.amount]];
    case 'transfer':
      return [
        [entry.accountId, -entry.amount],
        [entry.toAccountId, entry.amount],
      ];
  }
}

export type AccountBalance = CompanyAccount & { balance: number };

/** Each account's balance: its opening amount plus everything dated on or after the opening day. */
export function accountBalances(
  accounts: readonly CompanyAccount[],
  entries: readonly CompanyEntry[],
  receipts: readonly Receipt[],
): AccountBalance[] {
  const balances = new Map(
    accounts.map((account) => [account.id, { ...account, balance: account.openingBalance }]),
  );
  const move = (accountId: string, date: string, cents: number) => {
    const account = balances.get(accountId);
    if (account && date >= account.openingDate) account.balance += cents;
  };
  for (const entry of entries) {
    for (const [accountId, cents] of accountEffects(entry)) move(accountId, entry.date, cents);
  }
  const receiving = receivingAccounts(accounts);
  for (const receipt of receipts) {
    const date = moneyDate(receipt);
    const account = receipt.method === 'cash' ? receiving.cash : receiving.bank;
    if (date !== '' && account) move(account.id, date, receipt.amount);
  }
  return [...balances.values()].sort(
    (a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name),
  );
}

// -------------------------------------------------------------------- payables

export type ExpenseStatus = 'paid' | 'unpaid' | 'reversed';

export type ExpenseRow = CompanyEntry & {
  status: ExpenseStatus;
  /** The payment that settled a bill entered as "pay later", or null. */
  payment: CompanyEntry | null;
};

/** The ids of entries that have been reversed. */
export function reversedIds(entries: readonly CompanyEntry[]): Set<string> {
  return new Set(entries.map((entry) => entry.reversesId).filter((id) => id !== ''));
}

/** Every expense as recorded, with whether it has been paid or reversed. */
export function expenseRows(entries: readonly CompanyEntry[]): ExpenseRow[] {
  const reversed = reversedIds(entries);
  const payments = new Map<string, CompanyEntry>();
  for (const entry of entries) {
    if (entry.kind === 'payment' && entry.reversesId === '' && !reversed.has(entry.id)) {
      payments.set(entry.refId, entry);
    }
  }
  return entries
    .filter((entry) => entry.kind === 'expense' && entry.reversesId === '')
    .map((entry) => {
      const payment = payments.get(entry.id) ?? null;
      const status: ExpenseStatus = reversed.has(entry.id)
        ? 'reversed'
        : entry.accountId !== '' || payment
          ? 'paid'
          : 'unpaid';
      return { ...entry, status, payment };
    });
}

/** The id that lets an expense be paid once: a second write to it is refused. */
export function paymentId(expenseId: string): string {
  return `pay_${expenseId}`;
}

/** The id that lets an entry be reversed once. */
export function reversalId(entryId: string): string {
  return `rev_${entryId}`;
}
