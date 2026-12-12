import {
  markerId,
  readAdjustment,
  readInvoice,
  readPayment,
  type InvoiceKind,
} from './model';

/**
 * The balance a party should have, worked out from its source documents. This
 * is what recalcPartyBalance rebuilds and what the nightly check compares with
 * the stored balance, so both agree with what the incremental functions did.
 *
 * What counts:
 *   distributor bills        every bill that is not cancelled (a bill is put on
 *                            the balance when it is issued, never by a trigger)
 *   sales and returns        those the invoice function applied (marker applied)
 *   payments                 those applied and not taken back (bounced, cancelled)
 *   adjustments              those applied
 * A document with no marker yet is still waiting for its trigger; it is
 * counted as `unprocessed` and left out, so a document created while the
 * rebuild runs can never be counted twice.
 */

export type MarkerView = {
  status: string;
  reversed: boolean;
  effect: number;
  reversalEffect: number;
};

export type FoldInput = {
  /** Raw documents (id and data) of the party's invoices, payments and adjustments. */
  invoices: readonly { id: string; data: Record<string, unknown> }[];
  payments: readonly { id: string; data: Record<string, unknown> }[];
  adjustments: readonly { id: string; data: Record<string, unknown> }[];
  /** The party's markers, keyed by marker document id (pay_…, inv_…, adj_…). */
  markers: ReadonlyMap<string, MarkerView>;
};

export type FoldResult = {
  balance: number;
  /** Source documents still waiting for their trigger. */
  unprocessed: number;
  /** Markers whose recorded effect differs from what the source document says. */
  mismatches: number;
};

const SIGN: Record<InvoiceKind, number> = { sale: 1, return: -1, bill: 1 };

export function foldBalance(input: FoldInput): FoldResult {
  let balance = 0;
  let unprocessed = 0;
  let mismatches = 0;

  for (const { id, data } of input.invoices) {
    const parsed = readInvoice(data);
    if (parsed === null || !parsed.ok) continue;
    const { facts } = parsed;
    if (facts.kind === 'bill') {
      if (!facts.cancelled) balance += facts.total;
      continue;
    }
    const marker = input.markers.get(markerId('invoice', id));
    if (!marker) {
      unprocessed += 1;
      continue;
    }
    if (marker.status !== 'applied') continue;
    const effect = SIGN[facts.kind] * facts.total;
    if (marker.effect !== effect) mismatches += 1;
    balance += effect;
  }

  for (const { id, data } of input.payments) {
    const parsed = readPayment(data);
    if (!parsed.ok) continue;
    const marker = input.markers.get(markerId('payment', id));
    if (!marker) {
      unprocessed += 1;
      continue;
    }
    if (marker.status !== 'applied') continue;
    if (marker.effect !== -parsed.facts.amount) mismatches += 1;
    if (!marker.reversed) balance -= parsed.facts.amount;
  }

  for (const { id, data } of input.adjustments) {
    const parsed = readAdjustment(data);
    if (!parsed.ok) continue;
    const marker = input.markers.get(markerId('adjustment', id));
    if (!marker) {
      unprocessed += 1;
      continue;
    }
    if (marker.status !== 'applied') continue;
    if (marker.effect !== parsed.facts.amount) mismatches += 1;
    balance += parsed.facts.amount;
  }

  return { balance, unprocessed, mismatches };
}
