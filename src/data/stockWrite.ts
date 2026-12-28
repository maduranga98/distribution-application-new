import { collection, doc, serverTimestamp, setDoc, type WriteBatch } from 'firebase/firestore';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import { db, storage } from '../firebase';
import { compressImage, imageExtension } from '../lib/image';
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
    // photoPath is optional; the rules refuse an unknown or foreign path.
    ...(movement.photoPath ? { photoPath: movement.photoPath } : {}),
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

/**
 * Posts stock that has arrived, one movement per product, in one batch. The
 * caller keeps the list within a batch (see MAX_RECEIVE_LINES).
 */
export async function postReceivedStock(params: {
  companyId: string;
  actor: AuditActor;
  movements: readonly ManualMovement[];
  /** The distributor of the receiving location; null for a store. */
  distributorId: string | null;
}): Promise<void> {
  const { companyId, actor, movements, distributorId } = params;
  await commitInChunks({
    items: movements,
    writesOf: () => 1,
    write: (batch: WriteBatch, movement) => {
      batch.set(
        doc(movementsRef(companyId)),
        manualMovementData({ actor, movement, distributorId, refType: 'manual', refId: '' }),
      );
    },
  });
}

/** Longest side of a stock photo after compression, in pixels. */
const PHOTO_MAX_SIZE = 1280;

/**
 * Uploads a photo kept with an adjustment and returns its storage path, the
 * value stored as `photoPath`. `scope` is the distributor id, or 'company' for
 * staff; the storage rules allow only the caller's own scope.
 */
export async function uploadStockPhoto(params: {
  companyId: string;
  scope: string;
  file: File;
}): Promise<string> {
  const { companyId, scope, file } = params;
  const blob = await compressImage(file, PHOTO_MAX_SIZE);
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${imageExtension(blob.type)}`;
  const path = `companies/${companyId}/stockPhotos/${scope}/${name}`;
  await uploadBytes(storageRef(storage, path), blob, { contentType: blob.type });
  return path;
}

/**
 * Asks an owner or manager to approve an adjustment above the company's limit.
 * The request is create-only for the distributor; approveStockAdjust decides it
 * and writes the movement. `value` is the distributor's estimate at cost.
 */
export async function createAdjustRequest(params: {
  companyId: string;
  actor: AuditActor;
  movement: ManualMovement;
  distributorId: string;
  value: number;
}): Promise<string> {
  const { companyId, actor, movement, distributorId, value } = params;
  const ref = doc(collection(db, 'companies', companyId, 'stockAdjustRequests'));
  await setDoc(ref, {
    type: movement.type,
    productId: movement.productId,
    qty: movement.qty,
    fromLocation: movement.fromLocation,
    toLocation: movement.toLocation,
    note: movement.note,
    ...(movement.photoPath ? { photoPath: movement.photoPath } : {}),
    value,
    distributorId,
    status: 'pending',
    createdBy: actor.uid,
    createdByName: actorName(actor),
    createdAt: serverTimestamp(),
  });
  return ref.id;
}
