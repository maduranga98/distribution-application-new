import { collection, doc, serverTimestamp, setDoc, type WriteBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { storeLocation } from '../lib/stockLocations';
import type { ManualMovement } from '../lib/stock';
import { commitInChunks, type Progress } from './commitInChunks';
import type { AuditActor } from './audit';

function movementsRef(companyId: string) {
  return collection(db, 'companies', companyId, 'stockMovements');
}

/** Who posted the movement, for the history page. */
function actorName(actor: AuditActor): string {
  return actor.displayName || actor.email || '';
}

/**
 * The fields the rules allow on a manual movement (see validManualMovement in
 * firestore.rules). `createdBy` is the caller and `createdAt` the server time;
 * a Cloud Function applies the movement to the balances.
 */
function manualMovementData(params: {
  actor: AuditActor;
  movement: ManualMovement;
  distributorId: string | null;
  refType: 'manual' | 'import';
  refId: string;
}) {
  const { actor, movement, distributorId, refType, refId } = params;
  return {
    type: movement.type,
    productId: movement.productId,
    qty: movement.qty,
    fromLocation: movement.fromLocation,
    toLocation: movement.toLocation,
    refType,
    refId,
    note: movement.note,
    createdBy: actor.uid,
    createdByName: actorName(actor),
    createdAt: serverTimestamp(),
    distributorId,
  };
}

/** Posts one adjustment or opening movement. Returns the movement id. */
export async function postManualMovement(params: {
  companyId: string;
  actor: AuditActor;
  movement: ManualMovement;
  /** The distributor of a vehicle or distributor location; null for a store. */
  distributorId: string | null;
}): Promise<string> {
  const { companyId, actor, movement, distributorId } = params;
  const ref = doc(movementsRef(companyId));
  await setDoc(
    ref,
    manualMovementData({ actor, movement, distributorId, refType: 'manual', refId: '' }),
  );
  return ref.id;
}

export type OpeningLine = { storeId: string; productId: string; qty: number };

/**
 * Posts one 'opening' movement per line, in batches. Every movement carries the
 * same import id as its reference and the reason as its note. A failure after
 * the first batch throws PartialWriteError; batches already saved stay saved,
 * and re-reading the opening movements shows what was posted.
 */
export async function postOpeningStock(params: {
  companyId: string;
  actor: AuditActor;
  lines: readonly OpeningLine[];
  reason: string;
  onProgress?: (progress: Progress) => void;
}): Promise<{ importId: string; count: number }> {
  const { companyId, actor, lines, reason, onProgress } = params;
  const importId = doc(movementsRef(companyId)).id;
  await commitInChunks({
    items: lines,
    writesOf: () => 1,
    onProgress,
    write: (batch: WriteBatch, line) => {
      batch.set(
        doc(movementsRef(companyId)),
        manualMovementData({
          actor,
          distributorId: null,
          refType: 'import',
          refId: importId,
          movement: {
            type: 'opening',
            productId: line.productId,
            qty: line.qty,
            fromLocation: null,
            toLocation: storeLocation(line.storeId),
            note: reason.trim(),
          },
        }),
      );
    },
  });
  return { importId, count: lines.length };
}
