/**
 * The Balances page: per party, the balance over a period (opening, billed,
 * paid, adjustments, closing), how much of it is overdue (ageing from the
 * invoices' due dates) and how much of the credit limit is used. Money is
 * integer LKR cents; percentages are integers.
 */

import type { CsvCell } from './csv';
import { toCsv } from './csv';
import { centsToDecimal } from './money';
import type { InvoiceSource, PartyType } from './financeSources';
import type { MessageKey } from './i18n';
import { sumMovements, type Movement } from './statement';

export const AGE_BUCKETS = ['current', 'd1_30', 'd31_60', 'd61_90', 'over90'] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];

export const AGE_BUCKET_KEYS: Record<AgeBucket, MessageKey> = {
  current: 'balances.age.current',
  d1_30: 'balances.age.d1_30',
  d31_60: 'balances.age.d31_60',
  d61_90: 'balances.age.d61_90',
  over90: 'balances.age.over90',
};

export type Ageing = Record<AgeBucket, number>;

export function emptyAgeing(): Ageing {
  return { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
}

const DAY_MS = 86_400_000;

function dayNumber(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return Math.floor(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1) / DAY_MS);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). Both are YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** Which bucket an invoice falls in, by days past its due date (not yet due is current). */
export function bucketOf(daysPastDue: number): AgeBucket {
  if (daysPastDue <= 0) return 'current';
  if (daysPastDue <= 30) return 'd1_30';
  if (daysPastDue <= 60) return 'd31_60';
  if (daysPastDue <= 90) return 'd61_90';
  return 'over90';
}

/** What is still owed on one invoice, by due date (the issue date when it has none). */
export type OpenItem = { partyId: string; date: string; dueDate: string; due: number };

export function openItemOf(invoice: InvoiceSource): OpenItem | null {
  if (invoice.kind === 'return' || invoice.cancelled || invoice.due <= 0) return null;
  return {
    partyId: invoice.partyId,
    date: invoice.date,
    dueDate: invoice.dueDate,
    due: invoice.due,
  };
}

export function ageingByParty(items: readonly OpenItem[], today: string): Map<string, Ageing> {
  const map = new Map<string, Ageing>();
  for (const item of items) {
    if (item.due <= 0) continue;
    const anchor = item.dueDate || item.date;
    const days = anchor === '' ? 0 : daysBetween(anchor, today);
    const row = map.get(item.partyId) ?? emptyAgeing();
    row[bucketOf(days)] += item.due;
    map.set(item.partyId, row);
  }
  return map;
}

export function ageingTotal(ageing: Ageing): number {
  return AGE_BUCKETS.reduce((total, bucket) => total + ageing[bucket], 0);
}

/** Share of the credit limit used, a whole percent (0 when the balance is not positive); null with no limit. */
export function creditUsagePercent(balance: number, creditLimit: number): number | null {
  if (creditLimit <= 0) return null;
  if (balance <= 0) return 0;
  return Math.floor((balance * 100) / creditLimit);
}

export type CreditTone = 'ok' | 'warn' | 'over';

export function creditTone(percent: number): CreditTone {
  if (percent >= 100) return 'over';
  if (percent >= 80) return 'warn';
  return 'ok';
}

export type PeriodSummary = {
  opening: number;
  /** Invoices and bills, less returns and cancellations. */
  billed: number;
  /** Payments received, less any that bounced or were cancelled (a positive figure). */
  paid: number;
  adjustments: number;
  closing: number;
};

/**
 * The balance over [from, to], anchored on the stored balance. Opening and
 * closing are derived from it, so closing = opening + billed - paid + adjustments.
 */
export function summarizePeriod(
  movements: readonly Movement[],
  storedBalance: number,
  from: string,
  to: string,
): PeriodSummary {
  const sinceFrom = sumMovements(movements.filter((m) => m.date >= from));
  const sinceAfter = sumMovements(movements.filter((m) => m.date > to));
  let billed = 0;
  let paid = 0;
  let adjustments = 0;
  for (const movement of movements) {
    if (movement.date < from || movement.date > to) continue;
    switch (movement.kind) {
      case 'payment':
      case 'payment_reversed':
        paid -= movement.amount;
        break;
      case 'adjustment':
        adjustments += movement.amount;
        break;
      default:
        billed += movement.amount;
    }
  }
  return {
    opening: storedBalance - sinceFrom,
    billed,
    paid,
    adjustments,
    closing: storedBalance - sinceAfter,
  };
}

/** What the credit view adds to a row: hold, how old the oldest unpaid invoice is, last payment, open promise. */
export type RowExtras = {
  creditHold: boolean;
  /** Days since the oldest unpaid invoice was issued; null when none is unpaid. */
  oldestDays: number | null;
  /** Days the most overdue unpaid invoice is past its due date; 0 when none is overdue. */
  overdueDays: number;
  /** YYYY-MM-DD of the latest payment received (and not bounced or cancelled), or ''. */
  lastPaymentDate: string;
  hasOpenPromise: boolean;
};

export const NO_EXTRAS: RowExtras = {
  creditHold: false,
  oldestDays: null,
  overdueDays: 0,
  lastPaymentDate: '',
  hasOpenPromise: false,
};

/** Per party: the age of the oldest unpaid invoice and how far the worst one is past due. */
export function ageFacts(
  items: readonly OpenItem[],
  today: string,
): Map<string, Pick<RowExtras, 'oldestDays' | 'overdueDays'>> {
  const facts = new Map<string, Pick<RowExtras, 'oldestDays' | 'overdueDays'>>();
  for (const item of items) {
    if (item.due <= 0) continue;
    const anchor = item.dueDate || item.date;
    const age = item.date === '' ? null : Math.max(0, daysBetween(item.date, today));
    const late = anchor === '' ? 0 : Math.max(0, daysBetween(anchor, today));
    const known = facts.get(item.partyId) ?? { oldestDays: null, overdueDays: 0 };
    facts.set(item.partyId, {
      oldestDays: age === null ? known.oldestDays : Math.max(known.oldestDays ?? 0, age),
      overdueDays: Math.max(known.overdueDays, late),
    });
  }
  return facts;
}

/** Per party: the date of the latest payment among its movements. */
export function lastPaymentDates(
  movements: ReadonlyMap<string, readonly Movement[]>,
): Map<string, string> {
  const dates = new Map<string, string>();
  for (const [partyId, list] of movements) {
    let latest = '';
    for (const movement of list) {
      if (movement.kind === 'payment' && movement.date > latest) latest = movement.date;
    }
    if (latest !== '') dates.set(partyId, latest);
  }
  return dates;
}

export type BalanceRow = PeriodSummary &
  RowExtras & {
    partyType: PartyType;
    partyId: string;
    code: string;
    name: string;
    distributorId: string;
    /** What the party owes now (the stored balance). */
    balance: number;
    creditLimit: number;
    ageing: Ageing;
    overdue: number;
    usagePercent: number | null;
  };

export type PartyInfo = {
  id: string;
  code: string;
  name: string;
  distributorId: string;
  balance: number;
  creditLimit: number;
  creditHold?: boolean;
};

export function buildBalanceRows(
  partyType: PartyType,
  parties: readonly PartyInfo[],
  movements: ReadonlyMap<string, Movement[]>,
  ageing: ReadonlyMap<string, Ageing>,
  from: string,
  to: string,
  extras: ReadonlyMap<string, Partial<RowExtras>> = new Map(),
): BalanceRow[] {
  return parties.map((party) => {
    const own = ageing.get(party.id) ?? emptyAgeing();
    const extra: RowExtras = {
      ...NO_EXTRAS,
      ...extras.get(party.id),
      creditHold: party.creditHold === true,
    };
    const summary = summarizePeriod(movements.get(party.id) ?? [], party.balance, from, to);
    return {
      ...summary,
      ...extra,
      partyType,
      partyId: party.id,
      code: party.code,
      name: party.name,
      distributorId: party.distributorId,
      balance: party.balance,
      creditLimit: party.creditLimit,
      ageing: own,
      overdue: ageingTotal(own) - own.current,
      usagePercent: creditUsagePercent(party.balance, party.creditLimit),
    };
  });
}

export type BalanceTotals = PeriodSummary & { balance: number; ageing: Ageing; overdue: number };

export function totalBalances(rows: readonly BalanceRow[]): BalanceTotals {
  const totals: BalanceTotals = {
    opening: 0,
    billed: 0,
    paid: 0,
    adjustments: 0,
    closing: 0,
    balance: 0,
    ageing: emptyAgeing(),
    overdue: 0,
  };
  for (const row of rows) {
    totals.opening += row.opening;
    totals.billed += row.billed;
    totals.paid += row.paid;
    totals.adjustments += row.adjustments;
    totals.closing += row.closing;
    totals.balance += row.balance;
    totals.overdue += row.overdue;
    for (const bucket of AGE_BUCKETS) totals.ageing[bucket] += row.ageing[bucket];
  }
  return totals;
}

export function balancesCsv(rows: readonly BalanceRow[], t: (key: MessageKey) => string): string {
  const header: CsvCell[] = [
    t('balances.col.code'),
    t('balances.col.name'),
    t('balances.col.opening'),
    t('balances.col.billed'),
    t('balances.col.paid'),
    t('balances.col.adjustments'),
    t('balances.col.closing'),
    ...AGE_BUCKETS.map((bucket) => t(AGE_BUCKET_KEYS[bucket])),
    t('balances.col.creditLimit'),
    t('balances.col.usage'),
    t('balances.col.hold'),
    t('balances.col.oldest'),
    t('balances.col.lastPayment'),
  ];
  const body = rows.map<CsvCell[]>((row) => [
    row.code,
    row.name,
    centsToDecimal(row.opening),
    centsToDecimal(row.billed),
    centsToDecimal(row.paid),
    centsToDecimal(row.adjustments),
    centsToDecimal(row.closing),
    ...AGE_BUCKETS.map((bucket) => centsToDecimal(row.ageing[bucket])),
    row.creditLimit > 0 ? centsToDecimal(row.creditLimit) : '',
    row.usagePercent === null ? '' : `${row.usagePercent}%`,
    row.creditHold ? 'Yes' : '',
    row.oldestDays === null ? '' : row.oldestDays,
    row.lastPaymentDate,
  ]);
  return toCsv([header, ...body]);
}
