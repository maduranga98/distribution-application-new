import {
  FieldValue,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { balanceDistributorId, balanceId, type ParsedLocation } from '../stock/locations';
import { checkMovement, legsOf, type Movement } from '../stock/movement';
import { breaksZeroFloor } from '../stock/applyMovement';

/**
 * Posts stock movements inside the caller's transaction.
 *
 * The normal path writes a movement and lets onStockMovementCreated apply it a
 * moment later. A GRN changes its status and its stock in one step, so here
 * the movement, its processed marker and the new balances are all written in
 * the same transaction; the trigger then finds the marker and does nothing.
 * Either everything happens or nothing does.
 */

export type Leg = { location: ParsedLocation; delta: number };

/**
 * A movement to post: its document id and its data. The GRN and loading plans
 * both produce this shape; checkMovement validates the data before it is used.
 */
export type PlannedMovement = { readonly id: string; readonly data: object };

type Checked = { planned: PlannedMovement; movement: Movement; legs: Leg[] };

export type LedgerFailure = {
  location: string;
  productId: string;
  available: number;
  needed: number;
};

function check(planned: PlannedMovement): Checked {
  const result = checkMovement(planned.data);
  if (!result.ok) {
    // A plan is built by this module from validated items, so this is a bug, not bad input.
    throw new Error(`Invalid planned movement ${planned.id}: ${result.reason}`);
  }
  return { planned, movement: result.movement, legs: legsOf(result.movement) };
}

function balanceRef(companyRef: DocumentReference, location: string, productId: string) {
  return companyRef.collection('stockBalances').doc(balanceId(location, productId));
}

/** Reads the current quantity of every balance the movements touch. Call before any write. */
export async function loadBalances(
  tx: Transaction,
  companyRef: DocumentReference,
  planned: readonly PlannedMovement[],
): Promise<Map<string, number>> {
  const refs = new Map<string, DocumentReference>();
  for (const { movement, legs } of planned.map(check)) {
    for (const leg of legs) {
      const id = balanceId(leg.location.location, movement.productId);
      if (!refs.has(id)) {
        refs.set(id, balanceRef(companyRef, leg.location.location, movement.productId));
      }
    }
  }
  const ids = [...refs.keys()];
  const snaps =
    ids.length > 0 ? await tx.getAll(...ids.map((id) => refs.get(id) as DocumentReference)) : [];
  const balances = new Map<string, number>();
  snaps.forEach((snap, index) => {
    const value: unknown = snap.get('qty');
    balances.set(
      ids[index] as string,
      typeof value === 'number' && Number.isSafeInteger(value) ? value : 0,
    );
  });
  return balances;
}

/**
 * Applies the movements in order to an in-memory copy of the balances and
 * returns the first one that would take a location below zero, or null.
 * Goods in transit may never go below zero; a store, distributor warehouse or
 * vehicle may only when the company allows negative stock.
 */
export function simulate(
  planned: readonly PlannedMovement[],
  current: ReadonlyMap<string, number>,
  allowNegative: boolean,
): { failure: LedgerFailure | null; next: Map<string, number> } {
  const next = new Map(current);
  for (const { movement, legs } of planned.map(check)) {
    for (const leg of legs) {
      const key = balanceId(leg.location.location, movement.productId);
      const before = next.get(key) ?? 0;
      const after = before + leg.delta;
      const mayGoNegative = allowNegative && leg.location.kind !== 'transit';
      if (breaksZeroFloor(before, leg.delta, mayGoNegative)) {
        return {
          failure: {
            location: leg.location.location,
            productId: movement.productId,
            available: before,
            needed: -leg.delta,
          },
          next,
        };
      }
      next.set(key, after);
    }
  }
  return { failure: null, next };
}

/**
 * Writes the movements, their processed markers and the changed balances.
 * `next` comes from simulate. Creating a movement that already exists fails
 * the transaction, which is a second guard behind the status check that makes
 * a GRN post once.
 */
export function stageMovements(
  tx: Transaction,
  db: Firestore,
  companyId: string,
  planned: readonly PlannedMovement[],
  next: ReadonlyMap<string, number>,
): void {
  const companyRef = db.doc(`companies/${companyId}`);
  const touched = new Map<string, { movement: Movement; leg: Leg }>();

  for (const { planned: item, movement, legs } of planned.map(check)) {
    tx.create(companyRef.collection('stockMovements').doc(item.id), {
      ...item.data,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.create(companyRef.collection('stockProcessed').doc(item.id), {
      status: 'applied',
      at: FieldValue.serverTimestamp(),
    });
    for (const leg of legs) {
      touched.set(balanceId(leg.location.location, movement.productId), { movement, leg });
    }
  }

  for (const [key, { movement, leg }] of touched) {
    tx.set(
      balanceRef(companyRef, leg.location.location, movement.productId),
      {
        productId: movement.productId,
        location: leg.location.location,
        locationType: leg.location.kind,
        locationId: leg.location.id,
        distributorId: balanceDistributorId(leg.location, movement.distributorId),
        qty: next.get(key) ?? 0,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }
}
