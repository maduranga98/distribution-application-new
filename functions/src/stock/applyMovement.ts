import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { adminDb } from '../admin';
import { balanceDistributorId, balanceId } from './locations';
import { checkMovement, legsOf, vehiclesToVerify } from './movement';

export type ApplyStatus =
  /** The balances were changed. */
  | 'applied'
  /** The movement was refused (negative stock or invalid) and recorded in stockErrors. */
  | 'rejected'
  /** The movement had been processed before; nothing changed. */
  | 'duplicate'
  /** There is no such movement (yet); nothing changed. */
  | 'missing';

export type ApplyResult = { status: ApplyStatus };

/**
 * The negative-stock rule, in one place. A change of `delta` on a balance of
 * `before` is refused when it takes the balance below zero and the company does
 * not allow negative stock. applyMovement uses it for every movement the stock
 * trigger applies; the GRN ledger and postLoading use it to check a whole batch
 * before anything is written, so they refuse exactly what the trigger would.
 */
export function breaksZeroFloor(before: number, delta: number, allowNegative: boolean): boolean {
  return !allowNegative && delta < 0 && before + delta < 0;
}

/** Where processed movement ids are kept, so a retry cannot count twice. */
export function processedPath(companyId: string, id: string): string {
  return `companies/${companyId}/stockProcessed/${id}`;
}

/**
 * Applies one movement to stockBalances/{location}_{productId} exactly once.
 *
 * Everything happens in one transaction: it reads the processed marker, the
 * movement, the company settings and each balance it changes, then writes the
 * new balances and the marker together. Firestore retries the transaction when
 * another one touches the same balance, so concurrent movements never lose an
 * update, and a second run (a trigger retry, a duplicate delivery) finds the
 * marker and does nothing.
 *
 * Negative stock: unless settings.allowNegativeStock is true, a movement that
 * would take a store, a distributor warehouse or a vehicle below zero is not
 * applied. It is marked processed (so a retry stays quiet) and recorded in
 * stockErrors/{movementId} for review.
 */
export async function applyMovement(
  companyId: string,
  movementId: string,
  db: Firestore = adminDb(),
): Promise<ApplyResult> {
  if (!companyId || !movementId) throw new Error('companyId and movementId are required');
  const companyRef = db.doc(`companies/${companyId}`);
  const movementRef = companyRef.collection('stockMovements').doc(movementId);
  const markerRef = db.doc(processedPath(companyId, movementId));
  const errorRef = companyRef.collection('stockErrors').doc(movementId);

  return db.runTransaction(async (tx): Promise<ApplyResult> => {
    const [marker, movementSnap, company] = await Promise.all([
      tx.get(markerRef),
      tx.get(movementRef),
      tx.get(companyRef),
    ]);
    if (marker.exists) return { status: 'duplicate' };
    if (!movementSnap.exists) return { status: 'missing' };

    const raw = movementSnap.data();
    const checked = checkMovement(raw);
    if (!checked.ok) {
      tx.create(markerRef, { status: 'rejected', at: FieldValue.serverTimestamp() });
      tx.create(errorRef, {
        movementId,
        reason: 'invalid_movement',
        message: checked.reason,
        productId: typeof raw?.productId === 'string' ? raw.productId : null,
        status: 'open',
        createdAt: FieldValue.serverTimestamp(),
      });
      return { status: 'rejected' };
    }

    const { movement } = checked;

    // A distributor's manual movement may name only its own vehicles. Reads come
    // before any write in a transaction, so the vehicles are read here.
    const vehicleIds = vehiclesToVerify(movement, raw?.refType);
    const vehicleSnaps = await Promise.all(
      vehicleIds.map((id) => tx.get(companyRef.collection('vehicles').doc(id))),
    );
    const foreign = vehicleSnaps.find(
      (snap) => !snap.exists || snap.get('distributorId') !== movement.distributorId,
    );
    if (foreign) {
      tx.create(markerRef, { status: 'rejected', at: FieldValue.serverTimestamp() });
      tx.create(errorRef, {
        movementId,
        reason: 'vehicle_not_owned',
        message: `Vehicle ${foreign.id} does not belong to distributor ${movement.distributorId ?? ''}.`,
        productId: movement.productId,
        type: movement.type,
        qty: movement.qty,
        distributorId: movement.distributorId,
        status: 'open',
        createdAt: FieldValue.serverTimestamp(),
      });
      return { status: 'rejected' };
    }

    const allowNegative = company.get('settings.allowNegativeStock') === true;
    const legs = legsOf(movement);

    const refs = legs.map((leg) =>
      companyRef
        .collection('stockBalances')
        .doc(balanceId(leg.location.location, movement.productId)),
    );
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
    const current = snaps.map((snap) => {
      const value: unknown = snap.get('qty');
      return typeof value === 'number' && Number.isSafeInteger(value) ? value : 0;
    });

    for (const [index, leg] of legs.entries()) {
      if (breaksZeroFloor(current[index] ?? 0, leg.delta, allowNegative)) {
        tx.create(markerRef, { status: 'rejected', at: FieldValue.serverTimestamp() });
        tx.create(errorRef, {
          movementId,
          reason: 'negative_stock',
          message: `Would take ${leg.location.location} below zero.`,
          productId: movement.productId,
          type: movement.type,
          qty: movement.qty,
          location: leg.location.location,
          available: current[index] ?? 0,
          distributorId: movement.distributorId,
          status: 'open',
          createdAt: FieldValue.serverTimestamp(),
        });
        return { status: 'rejected' };
      }
    }

    for (const [index, leg] of legs.entries()) {
      const ref = refs[index];
      if (!ref) continue;
      tx.set(
        ref,
        {
          productId: movement.productId,
          location: leg.location.location,
          locationType: leg.location.kind,
          locationId: leg.location.id,
          distributorId: balanceDistributorId(leg.location, movement.distributorId),
          qty: (current[index] ?? 0) + leg.delta,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    }
    tx.create(markerRef, { status: 'applied', at: FieldValue.serverTimestamp() });
    return { status: 'applied' };
  });
}
