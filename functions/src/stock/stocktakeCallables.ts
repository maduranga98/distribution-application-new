import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { parseInput } from '../auth/schemas';
import type { Caller } from '../auth/policy';
import { callable } from '../observe/log';
import { locationOwner, mayActFor, plainReader, requireStockOperator, isStaffRole } from './access';
import { balanceId, isTracked, parseLocation } from './locations';
import {
  MAX_STOCKTAKE_LINES,
  applyCounts,
  changeValue,
  differenceMovement,
  needsApproval,
  planFinish,
  type StocktakeLine,
  type StocktakeStatus,
} from './stocktake';

const startSchema = z.object({
  location: z.string().min(1).max(140),
  /** 'all' products, or one category id. */
  scope: z.string().min(1).max(128).default('all'),
});
const idSchema = z.object({
  stocktakeId: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[^/]+$/),
});

export type StartResult = { stocktakeId: string; lines: number };
export type FinishResult = {
  stocktakeId: string;
  status: StocktakeStatus;
  /** Adjustment movements written by this call. */
  posted: number;
  /** True when the stocktake was already finished and nothing changed. */
  noop: boolean;
};

function stocktakePath(companyId: string, id: string): string {
  return `companies/${companyId}/stocktakes/${id}`;
}

function readLines(raw: unknown): StocktakeLine[] {
  if (!Array.isArray(raw)) return [];
  const lines: StocktakeLine[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.productId !== 'string') continue;
    lines.push({
      productId: row.productId,
      expected: typeof row.expected === 'number' ? row.expected : 0,
      counted: typeof row.counted === 'number' ? row.counted : null,
    });
  }
  return lines;
}

function readCounts(raw: unknown): Record<string, number | null> {
  const counts: Record<string, number | null> = {};
  if (typeof raw !== 'object' || raw === null) return counts;
  for (const [key, value] of Object.entries(raw)) {
    // Anything that is not a number is "not counted"; a bad number is caught by planFinish.
    counts[key] = typeof value === 'number' ? value : null;
  }
  return counts;
}

/**
 * Freezes what the system thinks is on hand and opens a count. Owner and manager
 * may count any location; a distributor only its own warehouse, vehicles and
 * returns area. One open count per location.
 */
export async function runStartStocktake(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<StartResult> {
  requireStockOperator(caller);
  const input = parseInput(startSchema, data);
  const location = parseLocation(input.location);
  if (!location || !isTracked(location)) {
    throw new HttpsError('invalid-argument', 'Choose a store, warehouse, vehicle or returns area.');
  }
  const owner = await locationOwner(plainReader, db, caller.companyId, location);
  if (caller.role === 'distributor' && owner !== caller.distributorId) {
    throw new HttpsError('permission-denied', 'You can only count your own stock.');
  }

  const companyRef = db.doc(`companies/${caller.companyId}`);
  const open = await companyRef
    .collection('stocktakes')
    .where('location', '==', location.location)
    .where('status', 'in', ['counting', 'review'])
    .limit(1)
    .get();
  if (!open.empty) {
    throw new HttpsError('failed-precondition', 'This location already has a count in progress.');
  }

  const productsRef = companyRef.collection('products');
  const [balances, products] = await Promise.all([
    companyRef.collection('stockBalances').where('location', '==', location.location).get(),
    input.scope === 'all'
      ? productsRef.where('active', '==', true).get()
      : productsRef.where('categoryId', '==', input.scope).where('active', '==', true).get(),
  ]);

  const expected = new Map<string, number>();
  for (const snap of balances.docs) {
    const productId: unknown = snap.get('productId');
    const qty: unknown = snap.get('qty');
    if (typeof productId === 'string' && typeof qty === 'number') expected.set(productId, qty);
  }
  const ids = new Set<string>(products.docs.map((doc) => doc.id));
  if (input.scope === 'all') {
    // Stock of a product that is no longer active still has to be counted.
    for (const [productId, qty] of expected) if (qty !== 0) ids.add(productId);
  }
  if (ids.size === 0) {
    throw new HttpsError('failed-precondition', 'There are no products to count here.');
  }
  if (ids.size > MAX_STOCKTAKE_LINES) {
    throw new HttpsError(
      'failed-precondition',
      `A count holds at most ${MAX_STOCKTAKE_LINES} products. Count one category at a time.`,
    );
  }
  const lines: StocktakeLine[] = [...ids]
    .sort()
    .map((productId) => ({ productId, expected: expected.get(productId) ?? 0, counted: null }));

  const ref = companyRef.collection('stocktakes').doc();
  await ref.set({
    distributorId: owner ?? '',
    location: location.location,
    scope: input.scope,
    status: 'counting',
    startedBy: caller.uid,
    startedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    lines,
    counts: {},
  });
  return { stocktakeId: ref.id, lines: lines.length };
}

/**
 * Finishes a count: one transaction re-reads the balance of every counted line,
 * refuses the whole finish with a list if any line cannot be posted, and writes
 * one 'adjustment' movement per difference. Safe to call twice.
 *
 * A distributor's count worth more than settings.stockAdjustApprovalValue (at
 * cost, the sum of every difference) is parked as 'review'; an owner or manager
 * finishes it. Owners and managers never need approval.
 */
export async function runFinishStocktake(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<FinishResult> {
  requireStockOperator(caller);
  const { stocktakeId } = parseInput(idSchema, data);
  const companyRef = db.doc(`companies/${caller.companyId}`);
  const ref = db.doc(stocktakePath(caller.companyId, stocktakeId));

  return db.runTransaction(async (tx): Promise<FinishResult> => {
    const [snap, company] = await Promise.all([tx.get(ref), tx.get(companyRef)]);
    if (!snap.exists) throw new HttpsError('not-found', 'That stocktake does not exist.');
    const distributorId = String(snap.get('distributorId') ?? '');
    if (!mayActFor(caller, distributorId)) {
      throw new HttpsError('permission-denied', 'That stocktake is not yours.');
    }
    const status = snap.get('status') as StocktakeStatus;
    if (status === 'finished') return { stocktakeId, status, posted: 0, noop: true };
    if (status === 'cancelled') {
      throw new HttpsError('failed-precondition', 'This stocktake was cancelled.');
    }

    const location = String(snap.get('location') ?? '');
    const parsed = parseLocation(location);
    if (!parsed || !isTracked(parsed)) {
      throw new HttpsError('failed-precondition', 'This stocktake has an invalid location.');
    }
    // A vehicle must still belong to the distributor of the count.
    const owner = await locationOwner((r) => tx.get(r), db, caller.companyId, parsed);
    if ((owner ?? '') !== distributorId) {
      throw new HttpsError(
        'failed-precondition',
        'The location no longer belongs to this distributor.',
      );
    }

    const lines = applyCounts(readLines(snap.get('lines')), readCounts(snap.get('counts')));
    const counted = lines.filter((line) => line.counted !== null);
    const balanceRefs = counted.map((line) =>
      companyRef.collection('stockBalances').doc(balanceId(location, line.productId)),
    );
    const balanceSnaps = balanceRefs.length > 0 ? await tx.getAll(...balanceRefs) : [];
    const balances = new Map<string, number>();
    counted.forEach((line, index) => {
      const qty: unknown = balanceSnaps[index]?.get('qty');
      balances.set(line.productId, typeof qty === 'number' ? qty : 0);
    });

    const allowNegative = company.get('settings.allowNegativeStock') === true;
    const plan = planFinish(lines, (productId) => balances.get(productId) ?? 0, allowNegative);
    if (plan.problems.length > 0) {
      const list = plan.problems
        .map((problem) => `${problem.productId} (${problem.reason})`)
        .join(', ');
      throw new HttpsError(
        'failed-precondition',
        `The count cannot be finished. Fix these lines first: ${list}`,
        { problems: plan.problems },
      );
    }

    const productRefs = plan.changes.map((line) =>
      companyRef.collection('products').doc(line.productId),
    );
    const productSnaps = productRefs.length > 0 ? await tx.getAll(...productRefs) : [];
    let value = 0;
    plan.changes.forEach((line, index) => {
      const cost: unknown = productSnaps[index]?.get('cost');
      value += changeValue(line.difference, typeof cost === 'number' ? cost : 0);
    });

    const thresholdRaw: unknown = company.get('settings.stockAdjustApprovalValue');
    const threshold = typeof thresholdRaw === 'number' ? thresholdRaw : 0;
    if (caller.role === 'distributor' && needsApproval(value, threshold)) {
      if (status !== 'review') {
        tx.update(ref, {
          status: 'review',
          reviewValue: value,
          reviewRequestedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      return { stocktakeId, status: 'review', posted: 0, noop: status === 'review' };
    }

    for (const line of plan.changes) {
      const move = differenceMovement(location, line.difference);
      tx.create(
        companyRef.collection('stockMovements').doc(`st_${stocktakeId}_${line.productId}`),
        {
          type: 'adjustment',
          productId: line.productId,
          qty: move.qty,
          fromLocation: move.fromLocation,
          toLocation: move.toLocation,
          refType: 'stocktake',
          refId: stocktakeId,
          note: `Stocktake: counted ${line.counted ?? 0}, system ${line.balance}`,
          createdBy: caller.uid,
          createdByName: '',
          createdAt: FieldValue.serverTimestamp(),
          distributorId: distributorId === '' ? null : distributorId,
        },
      );
    }
    tx.update(ref, {
      status: 'finished',
      finishedBy: caller.uid,
      finishedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      postedValue: value,
      lines: plan.lines.map((line) => ({
        productId: line.productId,
        expected: line.expected,
        counted: line.counted,
        difference: line.difference,
      })),
      counts: FieldValue.delete(),
    });
    return { stocktakeId, status: 'finished', posted: plan.changes.length, noop: false };
  });
}

/** Cancels a count that is still counting or waiting for review. Nothing is posted. */
export async function runCancelStocktake(
  caller: Caller,
  data: unknown,
  db: Firestore = adminDb(),
): Promise<{ stocktakeId: string; status: StocktakeStatus }> {
  requireStockOperator(caller);
  const { stocktakeId } = parseInput(idSchema, data);
  const ref = db.doc(stocktakePath(caller.companyId, stocktakeId));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'That stocktake does not exist.');
    if (!mayActFor(caller, String(snap.get('distributorId') ?? ''))) {
      throw new HttpsError('permission-denied', 'That stocktake is not yours.');
    }
    const status = snap.get('status') as StocktakeStatus;
    if (status === 'cancelled') return { stocktakeId, status };
    if (status === 'finished') {
      throw new HttpsError('failed-precondition', 'A finished stocktake cannot be cancelled.');
    }
    // A distributor cannot cancel a count an owner or manager is already reviewing.
    if (status === 'review' && !isStaffRole(caller.role)) {
      throw new HttpsError('failed-precondition', 'This count is waiting for approval.');
    }
    tx.update(ref, {
      status: 'cancelled',
      cancelledBy: caller.uid,
      cancelledAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { stocktakeId, status: 'cancelled' as const };
  });
}

/** { location, scope } -> opens a count with the expected quantities frozen. */
export const startStocktake = onCall<unknown, Promise<StartResult>>(
  { timeoutSeconds: 120 },
  callable('startStocktake', async (request) =>
    runStartStocktake(readCaller(request), request.data),
  ),
);

/** { stocktakeId } -> posts the differences, or parks a large count for approval. */
export const finishStocktake = onCall<unknown, Promise<FinishResult>>(
  { timeoutSeconds: 300, memory: '512MiB' },
  callable('finishStocktake', async (request) =>
    runFinishStocktake(readCaller(request), request.data),
  ),
);

/** { stocktakeId } -> 'cancelled'. */
export const cancelStocktake = onCall<
  unknown,
  Promise<{ stocktakeId: string; status: StocktakeStatus }>
>(
  callable('cancelStocktake', async (request) =>
    runCancelStocktake(readCaller(request), request.data),
  ),
);
