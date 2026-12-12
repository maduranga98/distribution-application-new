import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import type { BillHistoryEntry } from './issue';
import { decideCancel, intOr, textOf } from './plan';

const cancelSchema = z.object({
  billId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  reason: z.string().trim().min(1).max(200),
});

export type CancelBillResult = { billId: string; billNo: string; alreadyDone: boolean };

/**
 * cancelBill: the owner withdraws a bill that nothing has been paid against.
 * Nothing is deleted. The bill keeps its record and becomes 'cancelled'; a
 * cancellation record is written; a reversing ledger entry takes the bill's
 * total back off the distributor's balance; and the audit log says who and why.
 * All in one transaction, and safe to repeat.
 */
export async function runCancelBill(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<CancelBillResult> {
  if (caller.role !== 'owner') {
    throw new HttpsError('permission-denied', 'Only the owner can cancel a bill.', {
      code: 'forbidden',
    });
  }
  const parsed = cancelSchema.safeParse(data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', 'Give a reason for cancelling.', {
      code: 'reason_required',
    });
  }
  const { billId, reason } = parsed.data;
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const billRef = companyRef.collection('invoices').doc(billId);

  return db.runTransaction(async (tx) => {
    const billSnap = await tx.get(billRef);
    if (!billSnap.exists) throw new HttpsError('not-found', 'Bill not found.');
    const distributorId = textOf(billSnap.get('distributorId'));
    const distributorRef = companyRef.collection('distributors').doc(distributorId);
    const distributorSnap = distributorId ? await tx.get(distributorRef) : null;

    const billNo = textOf(billSnap.get('billNo')) || billId;
    const decision = decideCancel({
      role: caller.role,
      type: textOf(billSnap.get('type')),
      status: textOf(billSnap.get('status')),
      paidAmount: intOr(billSnap.get('paidAmount'), 0),
      reason,
    });
    if (!decision.ok) {
      throw new HttpsError(
        decision.code === 'forbidden' ? 'permission-denied' : 'failed-precondition',
        decision.message,
        { code: decision.code },
      );
    }
    if (decision.alreadyCancelled) return { billId, billNo, alreadyDone: true };

    const total = intOr(billSnap.get('totals.total'), 0);
    const balance = intOr(distributorSnap?.get('balance'), 0);
    const balanceAfter = balance - total;
    const history: unknown = billSnap.get('history');
    const entry: BillHistoryEntry = {
      type: 'cancelled',
      by: caller.uid,
      at: Timestamp.now(),
      note: reason,
    };

    tx.update(billRef, {
      status: 'cancelled',
      balanceDue: 0,
      paymentStatus: 'cancelled',
      cancelledAt: FieldValue.serverTimestamp(),
      cancelledBy: caller.uid,
      cancelReason: reason,
      history: [...(Array.isArray(history) ? (history as BillHistoryEntry[]) : []), entry],
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.create(companyRef.collection('billCancellations').doc(billId), {
      billId,
      billNo,
      distributorId,
      orderId: textOf(billSnap.get('orderId')) || null,
      total,
      reason,
      cancelledBy: caller.uid,
      cancelledAt: FieldValue.serverTimestamp(),
    });
    if (distributorSnap?.exists) tx.update(distributorRef, { balance: balanceAfter });
    tx.create(companyRef.collection('distributorLedger').doc(`${billId}_cancel`), {
      distributorId,
      kind: 'bill_cancel',
      refType: 'invoice',
      refId: billId,
      refNo: billNo,
      amount: -total,
      balanceAfter,
      reverses: billId,
      note: reason,
      createdBy: caller.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.create(companyRef.collection('auditLog').doc(), {
      at: FieldValue.serverTimestamp(),
      what: 'bill.cancel',
      who: { uid: caller.uid, role: caller.role },
      old: { status: textOf(billSnap.get('status')), balance },
      new: { status: 'cancelled', balance: balanceAfter, reason },
      distributorId,
      billNo,
    });
    return { billId, billNo, alreadyDone: false };
  });
}
