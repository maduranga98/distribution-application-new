import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import type { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { runApproveStockAdjust } from './adjustRequests';
import { applyMovement } from './applyMovement';
import { runCancelStocktake, runFinishStocktake, runStartStocktake } from './stocktakeCallables';

const db = adminDb();

type World = {
  companyId: string;
  owner: Caller;
  manager: Caller;
  d1: Caller;
  d2: Caller;
  store: Caller;
};

async function world(options: {
  threshold?: number;
  allowNegativeStock?: boolean;
  /** Balance at dist_d1 by product. */
  stock?: Record<string, number>;
}): Promise<World> {
  const companyId = `co-${randomUUID()}`;
  const co = db.doc(`companies/${companyId}`);
  await co.set({
    settings: {
      allowNegativeStock: options.allowNegativeStock ?? false,
      stockAdjustApprovalValue: options.threshold ?? 0,
    },
  });
  await co
    .collection('products')
    .doc('p1')
    .set({ name: 'Soap', active: true, cost: 100, categoryId: 'c1' });
  await co
    .collection('products')
    .doc('p2')
    .set({ name: 'Tea', active: true, cost: 100, categoryId: 'c2' });
  await co.collection('vehicles').doc('v1').set({ distributorId: 'd1' });
  await co.collection('vehicles').doc('v2').set({ distributorId: 'd2' });
  for (const [productId, qty] of Object.entries(options.stock ?? { p1: 10, p2: 4 })) {
    await setBalance(companyId, 'dist_d1', productId, qty);
  }
  const caller = (uid: string, role: Caller['role'], distributorId: string | null): Caller => ({
    uid,
    companyId,
    role,
    distributorId,
  });
  return {
    companyId,
    owner: caller('owner', 'owner', null),
    manager: caller('manager', 'manager', null),
    d1: caller('d1-user', 'distributor', 'd1'),
    d2: caller('d2-user', 'distributor', 'd2'),
    store: caller('store-user', 'store', null),
  };
}

async function setBalance(companyId: string, location: string, productId: string, qty: number) {
  await db.doc(`companies/${companyId}/stockBalances/${location}_${productId}`).set({
    productId,
    location,
    locationType: location.split('_')[0],
    distributorId: 'd1',
    qty,
  });
}

async function qty(companyId: string, location: string, productId: string): Promise<number> {
  const snap = await db.doc(`companies/${companyId}/stockBalances/${location}_${productId}`).get();
  return snap.exists ? (snap.get('qty') as number) : 0;
}

async function count(
  companyId: string,
  stocktakeId: string,
  counts: Record<string, number | null>,
) {
  await db.doc(`companies/${companyId}/stocktakes/${stocktakeId}`).update({ counts });
}

async function movementsOf(companyId: string, stocktakeId: string) {
  const snap = await db
    .collection(`companies/${companyId}/stockMovements`)
    .where('refId', '==', stocktakeId)
    .get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as Record<string, unknown>);
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<HttpsError> {
  try {
    await promise;
  } catch (error) {
    expect((error as HttpsError).code).toBe(code);
    return error as HttpsError;
  }
  throw new Error(`Expected ${code}, but the call succeeded`);
}

async function start(w: World, caller: Caller = w.d1, location = 'dist_d1', scope = 'all') {
  return runStartStocktake(caller, { location, scope }, db);
}

describe('startStocktake', () => {
  it('freezes the expected quantities from the balances', async () => {
    const w = await world({ stock: { p1: 10 } });
    const { stocktakeId, lines } = await start(w);
    expect(lines).toBe(2);
    const doc = await db.doc(`companies/${w.companyId}/stocktakes/${stocktakeId}`).get();
    expect(doc.get('status')).toBe('counting');
    expect(doc.get('distributorId')).toBe('d1');
    expect(doc.get('lines')).toEqual([
      { productId: 'p1', expected: 10, counted: null },
      { productId: 'p2', expected: 0, counted: null },
    ]);
  });

  it('can be limited to one category', async () => {
    const w = await world({});
    const { stocktakeId } = await start(w, w.d1, 'dist_d1', 'c2');
    const doc = await db.doc(`companies/${w.companyId}/stocktakes/${stocktakeId}`).get();
    expect((doc.get('lines') as { productId: string }[]).map((l) => l.productId)).toEqual(['p2']);
  });

  it('lets a distributor count only its own locations', async () => {
    const w = await world({});
    await rejectsWith(start(w, w.d2, 'dist_d1'), 'permission-denied');
    await rejectsWith(start(w, w.d1, 'dist_d2'), 'permission-denied');
    await rejectsWith(start(w, w.d1, 'store_s1'), 'permission-denied');
    await rejectsWith(start(w, w.d1, 'v2'), 'permission-denied');
    await start(w, w.d1, 'v1');
    await start(w, w.d1, 'ret_d1');
  });

  it('lets staff count any location, and refuses a store user and a customer location', async () => {
    const w = await world({});
    await start(w, w.owner, 'store_s1');
    await start(w, w.manager, 'dist_d2');
    await rejectsWith(start(w, w.store, 'store_s1'), 'permission-denied');
    await rejectsWith(start(w, w.owner, 'cust_c1'), 'invalid-argument');
  });

  it('allows one open count per location', async () => {
    const w = await world({});
    await start(w);
    await rejectsWith(start(w), 'failed-precondition');
  });
});

describe('finishStocktake: the difference is count minus the balance now', () => {
  it('respects a sale made during the count', async () => {
    const w = await world({ stock: { p1: 10, p2: 4 } });
    const { stocktakeId } = await start(w);
    // 3 of p1 are sold while people count: the system now says 7.
    await setBalance(w.companyId, 'dist_d1', 'p1', 7);
    await count(w.companyId, stocktakeId, { p1: 7, p2: 3 });
    const result = await runFinishStocktake(w.d1, { stocktakeId }, db);
    expect(result).toMatchObject({ status: 'finished', posted: 1, noop: false });

    const moved = await movementsOf(w.companyId, stocktakeId);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({
      type: 'adjustment',
      productId: 'p2',
      qty: 1,
      fromLocation: 'dist_d1',
      toLocation: null,
      refType: 'stocktake',
      refId: stocktakeId,
      distributorId: 'd1',
    });
    for (const move of moved) await applyMovement(w.companyId, move.id as string, db);
    expect(await qty(w.companyId, 'dist_d1', 'p1')).toBe(7);
    expect(await qty(w.companyId, 'dist_d1', 'p2')).toBe(3);
  });

  it('posts an increase for found stock and stores expected, counted and difference', async () => {
    const w = await world({ stock: { p1: 10, p2: 4 } });
    const { stocktakeId } = await start(w);
    await count(w.companyId, stocktakeId, { p1: 12, p2: 4 });
    await runFinishStocktake(w.d1, { stocktakeId }, db);
    const doc = await db.doc(`companies/${w.companyId}/stocktakes/${stocktakeId}`).get();
    expect(doc.get('status')).toBe('finished');
    expect(doc.get('lines')).toEqual([
      { productId: 'p1', expected: 10, counted: 12, difference: 2 },
      { productId: 'p2', expected: 4, counted: 4, difference: 0 },
    ]);
    expect(doc.get('counts')).toBeUndefined();
    const [move] = await movementsOf(w.companyId, stocktakeId);
    expect(move).toMatchObject({ qty: 2, fromLocation: null, toLocation: 'dist_d1' });
  });

  it('leaves uncounted lines alone', async () => {
    const w = await world({ stock: { p1: 10, p2: 4 } });
    const { stocktakeId } = await start(w);
    await count(w.companyId, stocktakeId, { p1: 9, p2: null });
    const result = await runFinishStocktake(w.d1, { stocktakeId }, db);
    expect(result.posted).toBe(1);
    const doc = await db.doc(`companies/${w.companyId}/stocktakes/${stocktakeId}`).get();
    expect((doc.get('lines') as { counted: number | null }[])[1]?.counted).toBeNull();
  });

  it('is idempotent: a second finish changes nothing and posts nothing', async () => {
    const w = await world({ stock: { p1: 10, p2: 4 } });
    const { stocktakeId } = await start(w);
    await count(w.companyId, stocktakeId, { p1: 8, p2: 5 });
    const first = await runFinishStocktake(w.d1, { stocktakeId }, db);
    expect(first).toMatchObject({ status: 'finished', posted: 2, noop: false });
    const before = await movementsOf(w.companyId, stocktakeId);

    const second = await runFinishStocktake(w.d1, { stocktakeId }, db);
    expect(second).toMatchObject({ status: 'finished', posted: 0, noop: true });
    // Even staff, and even concurrent calls, cannot post twice.
    const [third, fourth] = await Promise.all([
      runFinishStocktake(w.owner, { stocktakeId }, db),
      runFinishStocktake(w.d1, { stocktakeId }, db),
    ]);
    expect(third.noop && fourth.noop).toBe(true);

    const after = await movementsOf(w.companyId, stocktakeId);
    expect(after.map((m) => m.id).sort()).toEqual(before.map((m) => m.id).sort());
    expect(after).toHaveLength(2);
  });

  it('two finishes racing each other post exactly once', async () => {
    const w = await world({ stock: { p1: 10, p2: 4 } });
    const { stocktakeId } = await start(w);
    await count(w.companyId, stocktakeId, { p1: 1, p2: 1 });
    const results = await Promise.all([
      runFinishStocktake(w.d1, { stocktakeId }, db),
      runFinishStocktake(w.d1, { stocktakeId }, db),
    ]);
    expect(results.filter((r) => !r.noop)).toHaveLength(1);
    expect(await movementsOf(w.companyId, stocktakeId)).toHaveLength(2);
  });

  it('refuses the whole finish with a list when a line cannot be posted', async () => {
    const w = await world({ stock: { p1: 10, p2: 4 } });
    const { stocktakeId } = await start(w);
    await count(w.companyId, stocktakeId, { p1: -3, p2: 2 });
    const error = await rejectsWith(
      runFinishStocktake(w.d1, { stocktakeId }, db),
      'failed-precondition',
    );
    expect(error.message).toContain('p1');
    expect(error.message).not.toContain('p2 (');
    // Nothing was written: no movements, still counting.
    expect(await movementsOf(w.companyId, stocktakeId)).toHaveLength(0);
    const doc = await db.doc(`companies/${w.companyId}/stocktakes/${stocktakeId}`).get();
    expect(doc.get('status')).toBe('counting');
  });

  it('cannot be finished by another distributor, a store user or twice after cancelling', async () => {
    const w = await world({});
    const { stocktakeId } = await start(w);
    await rejectsWith(runFinishStocktake(w.d2, { stocktakeId }, db), 'permission-denied');
    await rejectsWith(runFinishStocktake(w.store, { stocktakeId }, db), 'permission-denied');
    await runCancelStocktake(w.d1, { stocktakeId }, db);
    await rejectsWith(runFinishStocktake(w.d1, { stocktakeId }, db), 'failed-precondition');
  });

  it('refuses a vehicle that has since moved to another distributor', async () => {
    const w = await world({});
    const { stocktakeId } = await start(w, w.d1, 'v1');
    await db.doc(`companies/${w.companyId}/vehicles/v1`).update({ distributorId: 'd2' });
    await count(w.companyId, stocktakeId, { p1: 1 });
    await rejectsWith(runFinishStocktake(w.d1, { stocktakeId }, db), 'failed-precondition');
  });
});

describe('approval threshold on a stocktake', () => {
  it('parks a distributor’s large count for review, and an owner posts it', async () => {
    // 10 units at cost 100 = 1000 cents, over the 500 limit.
    const w = await world({ threshold: 500, stock: { p1: 10, p2: 4 } });
    const { stocktakeId } = await start(w);
    await count(w.companyId, stocktakeId, { p1: 0 });
    const parked = await runFinishStocktake(w.d1, { stocktakeId }, db);
    expect(parked).toMatchObject({ status: 'review', posted: 0, noop: false });
    expect(await movementsOf(w.companyId, stocktakeId)).toHaveLength(0);
    const review = await db.doc(`companies/${w.companyId}/stocktakes/${stocktakeId}`).get();
    expect(review.get('status')).toBe('review');
    expect(review.get('reviewValue')).toBe(1000);

    // Asking again does not post and does not change anything.
    const again = await runFinishStocktake(w.d1, { stocktakeId }, db);
    expect(again).toMatchObject({ status: 'review', posted: 0, noop: true });

    const done = await runFinishStocktake(w.manager, { stocktakeId }, db);
    expect(done).toMatchObject({ status: 'finished', posted: 1 });
    expect(await movementsOf(w.companyId, stocktakeId)).toHaveLength(1);
  });

  it('posts a count at or below the limit straight away', async () => {
    const w = await world({ threshold: 1000, stock: { p1: 10, p2: 4 } });
    const { stocktakeId } = await start(w);
    await count(w.companyId, stocktakeId, { p1: 0 }); // exactly 1000
    const result = await runFinishStocktake(w.d1, { stocktakeId }, db);
    expect(result.status).toBe('finished');
  });

  it('never asks staff for approval, and a limit of 0 means none', async () => {
    const strict = await world({ threshold: 1, stock: { p1: 10, p2: 4 } });
    const a = await start(strict, strict.owner);
    await count(strict.companyId, a.stocktakeId, { p1: 0 });
    expect(
      (await runFinishStocktake(strict.owner, { stocktakeId: a.stocktakeId }, db)).status,
    ).toBe('finished');
    const open = await world({ threshold: 0, stock: { p1: 1_000_000, p2: 4 } });
    const b = await start(open);
    await count(open.companyId, b.stocktakeId, { p1: 0 });
    expect((await runFinishStocktake(open.d1, { stocktakeId: b.stocktakeId }, db)).status).toBe(
      'finished',
    );
  });

  it('a distributor cannot cancel a count that waits for approval; staff can', async () => {
    const w = await world({ threshold: 1, stock: { p1: 10, p2: 4 } });
    const { stocktakeId } = await start(w);
    await count(w.companyId, stocktakeId, { p1: 0 });
    await runFinishStocktake(w.d1, { stocktakeId }, db);
    await rejectsWith(runCancelStocktake(w.d1, { stocktakeId }, db), 'failed-precondition');
    expect((await runCancelStocktake(w.owner, { stocktakeId }, db)).status).toBe('cancelled');
  });
});

describe('approveStockAdjust', () => {
  async function request(
    w: World,
    extra: Record<string, unknown> = {},
    id = randomUUID(),
  ): Promise<string> {
    await db.doc(`companies/${w.companyId}/stockAdjustRequests/${id}`).set({
      type: 'damage',
      productId: 'p1',
      qty: 4,
      fromLocation: 'dist_d1',
      toLocation: null,
      note: 'Water damage',
      value: 400,
      distributorId: 'd1',
      status: 'pending',
      createdBy: 'd1-user',
      createdByName: 'D One',
      createdAt: FieldValue.serverTimestamp(),
      ...extra,
    });
    return id;
  }

  it('writes the movement once, and a second approval is a no-op', async () => {
    const w = await world({ threshold: 100 });
    const requestId = await request(w);
    const first = await runApproveStockAdjust(w.owner, { requestId, decision: 'approve' }, db);
    expect(first).toMatchObject({
      status: 'approved',
      movementId: `req_${requestId}`,
      noop: false,
    });
    const move = await db.doc(`companies/${w.companyId}/stockMovements/req_${requestId}`).get();
    expect(move.data()).toMatchObject({
      type: 'damage',
      qty: 4,
      fromLocation: 'dist_d1',
      toLocation: null,
      refType: 'manual',
      distributorId: 'd1',
      approvedBy: 'owner',
      createdBy: 'd1-user',
    });
    const second = await runApproveStockAdjust(w.manager, { requestId, decision: 'approve' }, db);
    expect(second).toMatchObject({ status: 'approved', noop: true });
    await applyMovement(w.companyId, `req_${requestId}`, db);
    expect(await qty(w.companyId, 'dist_d1', 'p1')).toBe(6);
  });

  it('can be rejected, after which it cannot be approved', async () => {
    const w = await world({});
    const requestId = await request(w);
    expect(
      await runApproveStockAdjust(
        w.owner,
        { requestId, decision: 'reject', note: 'Not enough proof' },
        db,
      ),
    ).toMatchObject({ status: 'rejected', movementId: '' });
    const doc = await db.doc(`companies/${w.companyId}/stockAdjustRequests/${requestId}`).get();
    expect(doc.get('status')).toBe('rejected');
    expect(doc.get('decisionNote')).toBe('Not enough proof');
    await rejectsWith(
      runApproveStockAdjust(w.owner, { requestId, decision: 'approve' }, db),
      'failed-precondition',
    );
    const missing = await db.doc(`companies/${w.companyId}/stockMovements/req_${requestId}`).get();
    expect(missing.exists).toBe(false);
  });

  it('is for owners and managers only', async () => {
    const w = await world({});
    const requestId = await request(w);
    for (const caller of [w.d1, w.d2, w.store]) {
      await rejectsWith(
        runApproveStockAdjust(caller, { requestId, decision: 'approve' }, db),
        'permission-denied',
      );
    }
  });

  it('refuses a request that would take more than is on hand, and one for a foreign location', async () => {
    const w = await world({ stock: { p1: 3, p2: 4 } });
    const tooMuch = await request(w, { qty: 4 });
    await rejectsWith(
      runApproveStockAdjust(w.owner, { requestId: tooMuch, decision: 'approve' }, db),
      'failed-precondition',
    );
    const foreign = await request(w, { qty: 1, fromLocation: 'dist_d2' });
    await rejectsWith(
      runApproveStockAdjust(w.owner, { requestId: foreign, decision: 'approve' }, db),
      'failed-precondition',
    );
    const foreignVehicle = await request(w, { qty: 1, fromLocation: 'v2' });
    await rejectsWith(
      runApproveStockAdjust(w.owner, { requestId: foreignVehicle, decision: 'approve' }, db),
      'failed-precondition',
    );
    // Nothing was written for any of them.
    const moves = await db.collection(`companies/${w.companyId}/stockMovements`).get();
    expect(moves.size).toBe(0);
  });

  it('lets an adjustment add stock, and approves when negative stock is allowed', async () => {
    const w = await world({ allowNegativeStock: true, stock: { p1: 1, p2: 4 } });
    const down = await request(w, { qty: 4 });
    expect((await runApproveStockAdjust(w.owner, { requestId: down }, db)).status).toBe('approved');
    const up = await request(w, {
      type: 'adjustment',
      fromLocation: null,
      toLocation: 'ret_d1',
      qty: 2,
    });
    expect((await runApproveStockAdjust(w.manager, { requestId: up }, db)).status).toBe('approved');
  });

  it('refuses an invalid request (an adjustment with both sides)', async () => {
    const w = await world({});
    const bad = await request(w, { type: 'adjustment', toLocation: 'dist_d1' });
    await rejectsWith(
      runApproveStockAdjust(w.owner, { requestId: bad, decision: 'approve' }, db),
      'failed-precondition',
    );
  });
});
