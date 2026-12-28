import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { adminDb } from '../admin';
import { dayRange, isDateString } from './dates';
import { readTotals, type StockLine, type Totals } from './model';
import { computeDifferences, summarisePayments } from './plan';
import { planInvoiceMovements } from '../stock/invoices';
import { summariseDay } from './summary';

/**
 * Fills in what the books say a rep should hand in, and the differences, on a
 * closing the rep has just submitted. Clients can never write these fields; the
 * rules refuse them and this function (Admin SDK) is the only writer.
 *
 * The app only marks the day as ended: with nothing declared, what the books say
 * is taken as handed in (`counted: false`) and the distributor corrects it if
 * the unloading differs. Because those figures move stock, the function first
 * waits for the day's bills to reach the vehicle's balances. Older app versions
 * still send counts, which are compared as before.
 *
 * `expectedVersion` records which version of the closing the figures belong to.
 * A closing whose expectedVersion equals its version is already done, so a
 * retry or a duplicate event writes nothing. A rep who resubmits a rejected
 * closing raises the version, which makes the figures count again.
 */

export type ExpectedOutcome =
  | { status: 'computed' }
  | { status: 'already_done' }
  | { status: 'missing' }
  | { status: 'invalid'; reason: string };

/** After this long the figures are worked out even if a bill's stock never arrived. */
const STOCK_WAIT_MS = 10 * 60 * 1000;

/** The stockProcessed ids that exist once a bill has reached the balances. */
function stockMarkers(invoiceId: string, data: unknown): string[] {
  const plan = planInvoiceMovements(invoiceId, data);
  if (plan.kind === 'ignored') return [];
  return [`invoice_${invoiceId}`, ...plan.movements.map((movement) => movement.id)];
}

function versionOf(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : 1;
}

export async function computeExpected(
  companyId: string,
  closingId: string,
  db: Firestore = adminDb(),
): Promise<ExpectedOutcome> {
  const companyRef = db.doc(`companies/${companyId}`);
  const closingRef = companyRef.collection('dayClosings').doc(closingId);

  return db.runTransaction(async (tx): Promise<ExpectedOutcome> => {
    const snap = await tx.get(closingRef);
    if (!snap.exists) return { status: 'missing' };

    const version = versionOf(snap.get('version'));
    if (readTotals(snap.get('expected')) !== null && snap.get('expectedVersion') === version) {
      return { status: 'already_done' };
    }
    if (snap.get('status') !== 'submitted') return { status: 'already_done' };

    const vehicleId: unknown = snap.get('vehicleId');
    const repId: unknown = snap.get('repId');
    const distributorId: unknown = snap.get('distributorId');
    const date: unknown = snap.get('date');
    const sent: unknown = snap.get('declared');
    const counted = sent !== undefined;
    const declared = counted ? readTotals(sent) : null;
    if (
      typeof vehicleId !== 'string' ||
      typeof repId !== 'string' ||
      typeof distributorId !== 'string' ||
      !isDateString(date) ||
      (counted && declared === null)
    ) {
      // The counts cannot be used: send it back so the rep counts again, rather than leave it waiting.
      tx.update(closingRef, {
        status: 'rejected',
        reviewedBy: 'system',
        reviewedAt: FieldValue.serverTimestamp(),
        reviewNote: 'The counts were not valid. Count again and resubmit.',
        expectedVersion: version,
      });
      return { status: 'invalid', reason: 'declared_invalid' };
    }

    const { start, end } = dayRange(date);
    const [balances, invoices, payments] = await Promise.all([
      tx.get(companyRef.collection('stockBalances').where('location', '==', vehicleId)),
      tx.get(
        companyRef
          .collection('invoices')
          .where('distributorId', '==', distributorId)
          .where('repId', '==', repId)
          .where('date', '==', date),
      ),
      tx.get(
        companyRef
          .collection('payments')
          .where('distributorId', '==', distributorId)
          .where('receivedBy', '==', repId)
          .where('createdAt', '>=', Timestamp.fromDate(start))
          .where('createdAt', '<', Timestamp.fromDate(end)),
      ),
    ]);

    const submitted: unknown = snap.get('submittedAt');
    const waiting =
      submitted instanceof Timestamp && Date.now() - submitted.toMillis() < STOCK_WAIT_MS;
    if (!counted && waiting) {
      const markers = invoices.docs.flatMap((doc) => stockMarkers(doc.id, doc.data()));
      const refs = markers.map((id) => companyRef.collection('stockProcessed').doc(id));
      const found = refs.length > 0 ? await tx.getAll(...refs) : [];
      // Thrown so the trigger runs again once the stock has caught up.
      if (found.some((marker) => !marker.exists)) {
        throw new Error(`Stock for closing ${closingId} is still being applied.`);
      }
    }

    const stock: StockLine[] = [];
    for (const doc of balances.docs) {
      const qty: unknown = doc.get('qty');
      const productId: unknown = doc.get('productId');
      if (
        typeof productId === 'string' &&
        typeof qty === 'number' &&
        Number.isSafeInteger(qty) &&
        qty > 0
      ) {
        stock.push({ productId, qty });
      }
    }
    stock.sort((a, b) => a.productId.localeCompare(b.productId));
    const taken = payments.docs.map((doc) => ({
      type: doc.get('type') as unknown,
      method: doc.get('method') as unknown,
      status: doc.get('status') as unknown,
      amount: doc.get('amount') as unknown,
      allocations: doc.get('allocations') as unknown,
    }));
    const money = summarisePayments(taken);
    const summary = summariseDay(
      invoices.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      taken,
    );

    // Cash paid back for returns came out of the money the rep collected.
    const expected: Totals = { stock, ...money, cash: Math.max(0, money.cash - summary.cashReturns) };
    tx.update(closingRef, {
      expected,
      summary,
      counted,
      ...(declared === null ? { declared: expected } : {}),
      differences: computeDifferences(expected, declared ?? expected),
      expectedVersion: version,
      expectedAt: FieldValue.serverTimestamp(),
    });
    return { status: 'computed' };
  });
}

/** Logs the outcome of a trigger run; an invalid closing is worth a warning. */
export function logExpected(companyId: string, closingId: string, outcome: ExpectedOutcome): void {
  if (outcome.status === 'invalid') {
    logger.warn('Closing sent back', { companyId, closingId, reason: outcome.reason });
  }
}
