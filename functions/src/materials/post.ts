import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import type { Caller } from '../auth/policy';
import { parseInput } from '../auth/schemas';
import { callable } from '../observe/log';
import { materialBalanceId, moveSchema, signedQty } from './model';

export type MoveResult = {
  movementId: string;
  /** On hand in the store afterwards, in base units. */
  qty: number;
  noop: boolean;
};

/**
 * Posts one raw material movement. The balance is checked and changed in the
 * same transaction that writes the movement, so stock never goes below zero and
 * a repeated request changes nothing. A price given on receiving becomes the
 * material's cost. Action: material.move
 */
export async function runPostMaterialMovement(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<MoveResult> {
  if (!['owner', 'manager', 'store'].includes(caller.role)) {
    throw new HttpsError('permission-denied', 'Your role cannot do this.');
  }
  const input = parseInput(moveSchema, data);
  if (input.unitCost !== null && caller.role === 'store') {
    throw new HttpsError('permission-denied', 'Only an owner or a manager records prices.');
  }
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const movementRef = companyRef.collection('materialMovements').doc(input.requestId);
  const materialRef = companyRef.collection('rawMaterials').doc(input.materialId);
  const storeRef = companyRef.collection('stores').doc(input.storeId);
  const balanceRef = companyRef
    .collection('materialBalances')
    .doc(materialBalanceId(input.storeId, input.materialId));

  return db.runTransaction(async (tx): Promise<MoveResult> => {
    const [movement, material, store, balance, user] = await Promise.all([
      tx.get(movementRef),
      tx.get(materialRef),
      tx.get(storeRef),
      tx.get(balanceRef),
      tx.get(companyRef.collection('users').doc(caller.uid)),
    ]);
    const stored: unknown = balance.get('qty');
    const onHand = typeof stored === 'number' && Number.isSafeInteger(stored) ? stored : 0;
    if (movement.exists) return { movementId: movementRef.id, qty: onHand, noop: true };
    if (!material.exists) throw new HttpsError('not-found', 'That raw material does not exist.');
    if (!store.exists) throw new HttpsError('not-found', 'That store does not exist.');

    const delta = signedQty(input.kind, input.qty);
    // Stock that is already there can still be used up after a store or material is closed.
    if (delta > 0 && (store.get('active') === false || material.get('active') === false)) {
      throw new HttpsError('failed-precondition', 'The store or raw material is not active.');
    }
    const next = onHand + delta;
    if (next < 0) {
      throw new HttpsError('failed-precondition', 'There is not enough stock in this store.');
    }
    if (!Number.isSafeInteger(next)) {
      throw new HttpsError('failed-precondition', 'The quantity is too large.');
    }

    const name: unknown = user.get('name');
    tx.create(movementRef, {
      kind: input.kind,
      materialId: input.materialId,
      storeId: input.storeId,
      qty: input.qty,
      delta,
      unitCost: input.unitCost,
      supplier: input.supplier,
      note: input.note,
      createdBy: caller.uid,
      createdByName: typeof name === 'string' ? name : '',
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.set(balanceRef, {
      materialId: input.materialId,
      storeId: input.storeId,
      qty: next,
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (input.unitCost !== null && input.unitCost > 0) {
      tx.update(materialRef, {
        cost: input.unitCost,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
      });
    }
    return { movementId: movementRef.id, qty: next, noop: false };
  });
}

/** { requestId, kind, storeId, materialId, qty, unitCost?, supplier?, note? } */
export const postMaterialMovement = onCall<unknown, Promise<MoveResult>>(
  callable('postMaterialMovement', async (request) =>
    runPostMaterialMovement(readCaller(request), request.data),
  ),
);
