/**
 * The movements that make up a party's balance, and the ledger built from
 * them. A movement is one signed change: invoices and bills raise what the
 * party owes, returns, payments and cancellations lower it, a bounced or
 * cancelled payment puts its amount back, adjustments carry their own sign.
 *
 * The stored balance (written by Cloud Functions) anchors every figure: the
 * opening balance of a period is the stored balance less everything dated on
 * or after the period starts. If the stored balance ever drifted from the
 * documents, the ledger still ends on the balance the rest of the app shows.
 */

import type { CsvCell } from './csv';
import { toCsv } from './csv';
import { centsToDecimal } from './money';
import {
  type AdjustmentSource,
  type AdjustmentType,
  type InvoiceSource,
  type PartyType,
} from './financeSources';
import type { MessageKey } from './i18n';
import { isEffective, paymentDate, type Payment } from './payments';
import { toColomboDate } from './dates';
import { ADJUSTMENT_TYPE_KEYS } from './adjustments';

export type MovementKind =
  | 'sale'
  | 'return'
  | 'bill'
  | 'bill_cancelled'
  | 'payment'
  | 'payment_reversed'
  | 'adjustment';

export type Movement = {
  id: string;
  kind: MovementKind;
  /** YYYY-MM-DD. */
  date: string;
  /** The invoice, bill or receipt number. */
  number: string;
  /** A reference, cheque number or the adjustment reason. */
  text: string;
  /** Signed cents: positive raises what the party owes. */
  amount: number;
  /** Milliseconds the record was made, to order movements of one day. */
  order: number;
  adjustmentType?: AdjustmentType;
};

export const MOVEMENT_KEYS: Record<MovementKind, MessageKey> = {
  sale: 'statement.kind.sale',
  return: 'statement.kind.return',
  bill: 'statement.kind.bill',
  bill_cancelled: 'statement.kind.bill_cancelled',
  payment: 'statement.kind.payment',
  payment_reversed: 'statement.kind.payment_reversed',
  adjustment: 'statement.kind.adjustment',
};

/**
 * The label of a statement line's type. A credit note (from a market return claim or
 * a shop return) is named as such, so a distributor's statement reads: opening,
 * bills, payments, credit notes, closing.
 */
export function movementLabelKey(
  line: Pick<Movement, 'kind' | 'adjustmentType'>,
): MessageKey {
  return line.kind === 'adjustment' && line.adjustmentType === 'credit_note'
    ? ADJUSTMENT_TYPE_KEYS.credit_note
    : MOVEMENT_KEYS[line.kind];
}

export type MovementSources = {
  invoices: readonly InvoiceSource[];
  payments: readonly Payment[];
  adjustments: readonly AdjustmentSource[];
};

function referenceText(payment: Payment): string {
  return payment.method === 'cheque'
    ? [payment.chequeNo, payment.bank].filter((part) => part !== '').join(' · ')
    : payment.reference;
}

/** Movements of the parties of one type, as a map from party id. */
export function groupMovements(
  partyType: PartyType,
  sources: MovementSources,
): Map<string, Movement[]> {
  const groups = new Map<string, Movement[]>();
  const add = (partyId: string, movement: Movement) => {
    if (partyId === '' || movement.amount === 0) return;
    const list = groups.get(partyId);
    if (list) list.push(movement);
    else groups.set(partyId, [movement]);
  };
  const orderOf = (date: Date | null) => date?.getTime() ?? 0;

  for (const invoice of sources.invoices) {
    if (partyType === 'customer' ? invoice.kind === 'bill' : invoice.kind !== 'bill') continue;
    const order = orderOf(invoice.createdAt);
    const base = { id: invoice.id, number: invoice.number, text: '', order };
    if (invoice.kind === 'return') {
      if (!invoice.cancelled && !invoice.cashRefund) {
        add(invoice.partyId, { ...base, kind: 'return', date: invoice.date, amount: -invoice.total });
      }
      continue;
    }
    const kind = invoice.kind === 'bill' ? 'bill' : 'sale';
    if (invoice.cancelled && invoice.kind !== 'bill') continue;
    add(invoice.partyId, { ...base, kind, date: invoice.date, amount: invoice.total });
    if (invoice.cancelled) {
      add(invoice.partyId, {
        ...base,
        id: `${invoice.id}:cancel`,
        kind: 'bill_cancelled',
        date: invoice.cancelledDate || invoice.date,
        amount: -invoice.total,
        order: order + 1,
      });
    }
  }

  for (const payment of sources.payments) {
    if (payment.type !== partyType) continue;
    const date = paymentDate(payment);
    const order = orderOf(payment.createdAt);
    const text = referenceText(payment);
    add(payment.partyId, {
      id: payment.id,
      kind: 'payment',
      date,
      number: payment.receiptNo || payment.id,
      text,
      amount: -payment.amount,
      order,
    });
    if (!isEffective(payment.status)) {
      const changed = payment.statusChangedAt ? toColomboDate(payment.statusChangedAt) : date;
      add(payment.partyId, {
        id: `${payment.id}:reversal`,
        kind: 'payment_reversed',
        date: changed < date ? date : changed,
        number: payment.receiptNo || payment.id,
        text: payment.statusReason || text,
        amount: payment.amount,
        order: orderOf(payment.statusChangedAt) || order + 1,
      });
    }
  }

  for (const adjustment of sources.adjustments) {
    if (adjustment.partyType !== partyType) continue;
    add(adjustment.partyId, {
      id: adjustment.id,
      kind: 'adjustment',
      date: adjustment.date,
      number: '',
      text: adjustment.reason,
      amount: adjustment.amount,
      order: orderOf(adjustment.createdAt),
      adjustmentType: adjustment.type,
    });
  }

  for (const list of groups.values()) sortMovements(list);
  return groups;
}

/** Oldest first: by date, then by when it was recorded, then by id. */
export function sortMovements(list: Movement[]): Movement[] {
  return list.sort(
    (a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.id.localeCompare(b.id),
  );
}

export function sumMovements(list: readonly Movement[]): number {
  return list.reduce((total, movement) => total + movement.amount, 0);
}

export type StatementLine = Movement & {
  /** Added to what the party owes (0 when it lowered it). */
  debit: number;
  /** Taken off what the party owes (0 when it raised it). */
  credit: number;
  /** The balance after this line. */
  balance: number;
};

export type Statement = {
  from: string;
  to: string;
  opening: number;
  lines: StatementLine[];
  debits: number;
  credits: number;
  closing: number;
};

/**
 * The ledger for a date range, anchored on the stored balance: the opening is
 * the balance less everything dated on or after `from`.
 */
export function buildStatement(
  movements: readonly Movement[],
  storedBalance: number,
  from: string,
  to: string,
): Statement {
  const sorted = sortMovements([...movements]);
  const opening = storedBalance - sumMovements(sorted.filter((m) => m.date >= from));
  let balance = opening;
  let debits = 0;
  let credits = 0;
  const lines: StatementLine[] = [];
  for (const movement of sorted) {
    if (movement.date < from || movement.date > to) continue;
    balance += movement.amount;
    const debit = movement.amount > 0 ? movement.amount : 0;
    const credit = movement.amount < 0 ? -movement.amount : 0;
    debits += debit;
    credits += credit;
    lines.push({ ...movement, debit, credit, balance });
  }
  return { from, to, opening, lines, debits, credits, closing: balance };
}

export function statementCsv(
  statement: Statement,
  t: (key: MessageKey) => string,
): string {
  const header: CsvCell[] = [
    t('statement.col.date'),
    t('statement.col.type'),
    t('statement.col.number'),
    t('statement.col.details'),
    t('statement.col.debit'),
    t('statement.col.credit'),
    t('statement.col.balance'),
  ];
  const opening: CsvCell[] = [
    statement.from,
    t('statement.opening'),
    '',
    '',
    '',
    '',
    centsToDecimal(statement.opening),
  ];
  const body = statement.lines.map<CsvCell[]>((line) => [
    line.date,
    t(MOVEMENT_KEYS[line.kind]),
    line.number,
    line.text,
    line.debit ? centsToDecimal(line.debit) : '',
    line.credit ? centsToDecimal(line.credit) : '',
    centsToDecimal(line.balance),
  ]);
  const closing: CsvCell[] = [
    statement.to,
    t('statement.closing'),
    '',
    '',
    centsToDecimal(statement.debits),
    centsToDecimal(statement.credits),
    centsToDecimal(statement.closing),
  ];
  return toCsv([header, opening, ...body, closing]);
}
