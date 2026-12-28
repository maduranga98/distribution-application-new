import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { adminDb } from '../admin';
import { dayRange, isDateString } from './dates';
import { readTotals, type StockLine, type Totals } from './model';
import { computeDifferences, summarisePayments } from './plan';
import { summariseDay } from './summary';

/**
 * Fills in what the books say a rep should hand in, and the differences, on a
 * closing the rep has just submitted. Clients can never write these fields; the
 * rules refuse them and this function (Admin SDK) is the only writer.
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
    const declared = readTotals(snap.get('declared'));
    if (
      typeof vehicleId !== 'string' ||
      typeof repId !== 'string' ||
      typeof distributorId !== 'string' ||
      !isDateString(date) ||
      declared === null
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
      differences: computeDifferences(expected, declared),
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
