import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { parseInput } from '../auth/schemas';
import type { Caller } from '../auth/policy';
import { callable } from '../observe/log';
import { locationOwner, requireStaff } from './access';
import { balanceId } from './locations';
import { checkMovement } from './movement';
import { changeValue } from './stocktake';

const decideSchema = z.object({
  requestId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[^/]+$/),
  decision: z.enum(['approve', 'reject']).default('approve'),
  /** Why it was rejected; shown to the distributor. */
  note: z.string().trim().max(300).default(''),
});

export type DecideResult = {
  requestId: string;
  status: 'approved' | 'rejected';
  /** The movement written by this call; '' when rejected or already decided. */
  movementId: string;
  noop: boolean;
};

/**
 * An owner or manager decides an adjustment a distributor asked for because it
 * was above settings.stockAdjustApprovalValue. Approving re-checks everything
 * the rules cannot (the product, the vehicle's owner, the balance) and writes the
 * movement with the Admin SDK; the stock trigger then applies it. The movement id
 * is derived from the request id, so a second approval can never post it twice.
 */
export async function runApproveStockAdjust(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<DecideResult> {
  requireStaff(caller);
  const input = parseInput(decideSchema, data);
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const ref = companyRef.collection('stockAdjustRequests').doc(input.requestId);

  return db.runTransaction(async (tx): Promise<DecideResult> => {
    const [snap, company] = await Promise.all([tx.get(ref), tx.get(companyRef)]);
    if (!snap.exists) throw new HttpsError('not-found', 'That request does not exist.');
    const wanted = input.decision === 'approve' ? 'approved' : 'rejected';
    const status = String(snap.get('status') ?? '');
    if (status === wanted) {
      return { requestId: input.requestId, status: wanted, movementId: '', noop: true };
    }
    if (status !== 'pending') {
      throw new HttpsError('failed-precondition', `This request was already ${status}.`);
    }

    if (input.decision === 'reject') {
      tx.update(ref, {
        status: 'rejected',
        decidedBy: caller.uid,
        decidedAt: FieldValue.serverTimestamp(),
        decisionNote: input.note,
      });
      return { requestId: input.requestId, status: 'rejected', movementId: '', noop: false };
    }

    const distributorId = String(snap.get('distributorId') ?? '');
    const movementDoc = {
      type: snap.get('type') as unknown,
      productId: snap.get('productId') as unknown,
      qty: snap.get('qty') as unknown,
      fromLocation: (snap.get('fromLocation') as unknown) ?? null,
      toLocation: (snap.get('toLocation') as unknown) ?? null,
      distributorId,
    };
    const checked = checkMovement(movementDoc);
    if (!checked.ok || !['adjustment', 'damage', 'writeoff'].includes(checked.movement.type)) {
      throw new HttpsError('failed-precondition', 'This request is not a valid adjustment.');
    }
    const { movement } = checked;

    // Every location must belong to the distributor that asked.
    for (const leg of [movement.from, movement.to]) {
      if (leg === null || leg.kind === 'customer') continue;
      const owner = await locationOwner((r) => tx.get(r), db, caller.companyId, leg);
      if ((owner ?? '') !== distributorId) {
        throw new HttpsError('failed-precondition', 'A location is not this distributor’s.');
      }
    }

    const productRef = companyRef.collection('products').doc(movement.productId);
    const fromRef =
      movement.from === null
        ? null
        : companyRef
            .collection('stockBalances')
            .doc(balanceId(movement.from.location, movement.productId));
    const [product, fromBalance] = await Promise.all([
      tx.get(productRef),
      fromRef ? tx.get(fromRef) : Promise.resolve(null),
    ]);
    if (!product.exists)
      throw new HttpsError('failed-precondition', 'The product no longer exists.');
    const allowNegative = company.get('settings.allowNegativeStock') === true;
    const onHand: unknown = fromBalance?.get('qty');
    if (
      !allowNegative &&
      movement.from !== null &&
      (typeof onHand === 'number' ? onHand : 0) < movement.qty
    ) {
      throw new HttpsError(
        'failed-precondition',
        'There is not enough stock to take this out now. Reject the request or wait for stock.',
      );
    }
    const cost: unknown = product.get('cost');
    const value = changeValue(movement.qty, typeof cost === 'number' ? cost : 0);

    const movementId = `req_${input.requestId}`;
    const photoPath: unknown = snap.get('photoPath');
    tx.create(companyRef.collection('stockMovements').doc(movementId), {
      type: movement.type,
      productId: movement.productId,
      qty: movement.qty,
      fromLocation: movement.from?.location ?? null,
      toLocation: movement.to?.location ?? null,
      refType: 'manual',
      refId: input.requestId,
      note: String(snap.get('note') ?? ''),
      photoPath: typeof photoPath === 'string' ? photoPath : '',
      createdBy: String(snap.get('createdBy') ?? ''),
      createdByName: String(snap.get('createdByName') ?? ''),
      approvedBy: caller.uid,
      createdAt: FieldValue.serverTimestamp(),
      distributorId: distributorId === '' ? null : distributorId,
    });
    tx.update(ref, {
      status: 'approved',
      decidedBy: caller.uid,
      decidedAt: FieldValue.serverTimestamp(),
      movementId,
      approvedValue: value,
    });
    return { requestId: input.requestId, status: 'approved', movementId, noop: false };
  });
}

/** { requestId, decision?: 'approve' | 'reject', note? } -> owner or manager decides an adjustment request. */
export const approveStockAdjust = onCall<unknown, Promise<DecideResult>>(
  callable('approveStockAdjust', async (request) =>
    runApproveStockAdjust(readCaller(request), request.data),
  ),
);
