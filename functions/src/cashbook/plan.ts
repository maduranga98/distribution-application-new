/**
 * The distributor's cash book: one entry per cash movement, positive when cash
 * comes in and negative when it goes out. Cheques are not cash and never enter
 * it. Entries are built here (pure), written by functions only, and each has a
 * deterministic id ({kind}_{refId}) so a retried trigger writes it once.
 *
 * Cash a rep collected reaches the book when the distributor approves the day
 * closing and counts it in (handover_in); cash the distributor's own office
 * collected enters as a collection. A payment is never in both, so closing
 * cash = opening + collections + handovers + shortage recoveries - expenses - deposits.
 */

export const CASH_KINDS = [
  'collection',
  'expense',
  'handover_in',
  'shortage_recovery',
  'bank_deposit',
  'opening',
  'adjustment',
] as const;
export type CashKind = (typeof CASH_KINDS)[number];

export const MAX_CASH = 100_000_000_000;

export type CashEntry = {
  distributorId: string;
  /** Asia/Colombo YYYY-MM-DD. */
  date: string;
  kind: CashKind;
  /** Cents; positive in, negative out. */
  amount: number;
  refType: string;
  refId: string;
  note: string;
};

export function entryId(kind: CashKind, refId: string): string {
  return `${kind}_${refId}`;
}

/** A positive whole number of cents within the limit. */
export function isCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_CASH;
}

type PaymentFacts = {
  paymentId: string;
  /** 'customer' for a shop's payment; a payment from a distributor goes to the company, not this book. */
  type: string;
  method: string;
  status: string;
  distributorId: string;
  repId: string;
  amount: number;
  date: string;
  note?: string;
};

/**
 * A cash payment the distributor's own office took. Null for a cheque, for a
 * payment a rep took (it enters at the day closing), for a payment from a
 * distributor, or for one that is no longer 'received'.
 */
export function collectionEntry(payment: PaymentFacts): CashEntry | null {
  if (payment.type !== 'customer' || payment.method !== 'cash') return null;
  if (payment.status !== 'received' || payment.repId !== '' || payment.distributorId === '') {
    return null;
  }
  if (!isCents(payment.amount)) return null;
  return {
    distributorId: payment.distributorId,
    date: payment.date,
    kind: 'collection',
    amount: payment.amount,
    refType: 'payment',
    refId: payment.paymentId,
    note: payment.note ?? '',
  };
}

/** Undoes a collection when its payment is bounced or cancelled. */
export function reversalEntry(collection: CashEntry, date: string, reason: string): CashEntry {
  return {
    distributorId: collection.distributorId,
    date,
    kind: 'adjustment',
    amount: -collection.amount,
    refType: 'paymentReversal',
    refId: collection.refId,
    note: reason,
  };
}

/**
 * An expense takes its amount out; a reversing expense (negative amount, with a
 * reason) puts it back. Zero and malformed amounts make no entry.
 */
export function expenseEntry(expense: {
  expenseId: string;
  distributorId: string;
  amount: number;
  date: string;
  note: string;
}): CashEntry | null {
  const { amount } = expense;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount === 0) return null;
  if (Math.abs(amount) > MAX_CASH || expense.distributorId === '') return null;
  return {
    distributorId: expense.distributorId,
    date: expense.date,
    kind: 'expense',
    amount: -amount,
    refType: 'expense',
    refId: expense.expenseId,
    note: expense.note,
  };
}

/** The cash a rep handed in, as the distributor counted it at day closing approval. */
export function handoverEntry(handover: {
  closingId: string;
  distributorId: string;
  receivedCash: number;
  date: string;
}): CashEntry | null {
  if (!isCents(handover.receivedCash)) return null;
  return {
    distributorId: handover.distributorId,
    date: handover.date,
    kind: 'handover_in',
    amount: handover.receivedCash,
    refType: 'closing',
    refId: handover.closingId,
    note: '',
  };
}

/** Cash a rep paid back for a shortage. */
export function shortageRecoveryEntry(recovery: {
  shortageId: string;
  distributorId: string;
  amount: number;
  date: string;
  note: string;
}): CashEntry | null {
  if (!isCents(recovery.amount)) return null;
  return {
    distributorId: recovery.distributorId,
    date: recovery.date,
    kind: 'shortage_recovery',
    amount: recovery.amount,
    refType: 'repShortage',
    refId: recovery.shortageId,
    note: recovery.note,
  };
}

/** Cash taken to the bank. */
export function bankDepositEntry(deposit: {
  depositId: string;
  distributorId: string;
  amount: number;
  date: string;
  bank: string;
  reference: string;
}): CashEntry | null {
  if (!isCents(deposit.amount)) return null;
  return {
    distributorId: deposit.distributorId,
    date: deposit.date,
    kind: 'bank_deposit',
    amount: -deposit.amount,
    refType: 'bankDeposit',
    refId: deposit.depositId,
    note: [deposit.bank, deposit.reference].filter((part) => part !== '').join(' · '),
  };
}

/** Closing cash for a day: opening plus the day's entries. */
export function closingCash(opening: number, amounts: readonly number[]): number {
  return amounts.reduce((sum, amount) => sum + amount, opening);
}

/** What the count differs from the book by: counted minus closing. Negative is short. */
export function cashDifference(closing: number, counted: number): number {
  return counted - closing;
}
