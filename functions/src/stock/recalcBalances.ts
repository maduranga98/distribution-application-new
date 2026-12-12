import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { parseInput } from '../auth/schemas';
import { balanceDistributorId, balanceId, isTracked, parseLocation } from './locations';

/** How many products are rebuilt at the same time. */
const CONCURRENCY = 8;

const recalcSchema = z.object({ location: z.string().min(1).max(140) });

export type RecalcResult = { location: string; products: number; corrected: number };

/**
 * Rebuilds the balances of one location from its movements, for recovery.
 *
 * Only movements that were applied count (stockProcessed status 'applied'), so
 * rejected movements are left out and a movement still waiting for its trigger
 * is not counted twice when the trigger applies it later. Each product is
 * rebuilt in its own transaction that reads the balance first, so a movement
 * applied during the rebuild makes the transaction retry rather than be lost.
 */
export async function rebuildLocation(
  companyId: string,
  location: string,
  db: Firestore = adminDb(),
): Promise<RecalcResult> {
  const found = parseLocation(location);
  if (!found || !isTracked(found)) throw new Error(`Not a stock location: ${location}`);
  const parsed = found;

  const companyRef = db.doc(`companies/${companyId}`);
  const movements = companyRef.collection('stockMovements');
  const balances = companyRef.collection('stockBalances');

  const [outgoing, incoming, existing, vehicle] = await Promise.all([
    movements.where('fromLocation', '==', location).select('productId').get(),
    movements.where('toLocation', '==', location).select('productId').get(),
    balances.where('location', '==', location).select('productId').get(),
    parsed.kind === 'vehicle' ? companyRef.collection('vehicles').doc(parsed.id).get() : null,
  ]);

  const productIds = new Set<string>();
  for (const snap of [...outgoing.docs, ...incoming.docs]) {
    const productId: unknown = snap.get('productId');
    if (typeof productId === 'string' && productId !== '') productIds.add(productId);
  }
  for (const snap of existing.docs) {
    const productId: unknown = snap.get('productId');
    if (typeof productId === 'string' && productId !== '') productIds.add(productId);
  }
  const vehicleDistributor: unknown = vehicle?.get('distributorId');
  const knownDistributor = typeof vehicleDistributor === 'string' ? vehicleDistributor : null;

  const { kind, id: locationId } = parsed;
  const queue = [...productIds];
  let corrected = 0;

  async function rebuildProduct(productId: string): Promise<void> {
    const balanceRef = balances.doc(balanceId(location, productId));
    const changed = await db.runTransaction(async (tx) => {
      const [balance, out, inn] = await Promise.all([
        tx.get(balanceRef),
        tx.get(movements.where('fromLocation', '==', location).where('productId', '==', productId)),
        tx.get(movements.where('toLocation', '==', location).where('productId', '==', productId)),
      ]);
      const markerRefs = [...out.docs, ...inn.docs].map((doc) =>
        companyRef.collection('stockProcessed').doc(doc.id),
      );
      const markers = markerRefs.length > 0 ? await tx.getAll(...markerRefs) : [];
      const applied = new Set(
        markers.filter((marker) => marker.get('status') === 'applied').map((marker) => marker.id),
      );
      const sum = (docs: typeof out.docs) =>
        docs.reduce((total, doc) => {
          const qty: unknown = doc.get('qty');
          return applied.has(doc.id) && typeof qty === 'number' ? total + qty : total;
        }, 0);
      const qty = sum(inn.docs) - sum(out.docs);

      const stored: unknown = balance.get('qty');
      const storedDistributor: unknown = balance.get('distributorId');
      const movementDistributor =
        knownDistributor ?? (typeof storedDistributor === 'string' ? storedDistributor : null);
      tx.set(
        balanceRef,
        {
          productId,
          location,
          locationType: kind,
          locationId,
          distributorId: balanceDistributorId(parsed, movementDistributor),
          qty,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      return stored !== qty;
    });
    if (changed) corrected += 1;
  }

  async function worker(): Promise<void> {
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      await rebuildProduct(next);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));

  return { location, products: productIds.size, corrected };
}

/**
 * Owners only. Rebuilds the balances of one location from its movement history.
 * The company comes from the caller's claims, never from the request.
 */
export const recalcBalances = onCall<unknown, Promise<RecalcResult>>(
  { timeoutSeconds: 540, memory: '512MiB' },
  callable('recalcBalances', async (request) => {
    const caller = readCaller(request);
    if (caller.role !== 'owner') {
      throw new HttpsError('permission-denied', 'Only owners can rebuild stock balances.');
    }
    const { location } = parseInput(recalcSchema, request.data);
    const parsed = parseLocation(location);
    if (!parsed || !isTracked(parsed)) {
      throw new HttpsError('invalid-argument', 'Choose a store, distributor or vehicle location.');
    }
    return rebuildLocation(caller.companyId, parsed.location);
  }),
);
