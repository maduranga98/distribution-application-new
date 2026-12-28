import { randomUUID } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { applyMovement } from '../stock/applyMovement';
import { runCancelLoading, runPostLoading } from './handlers';

const db = adminDb();

type World = {
  companyId: string;
  loadingId: string;
  owner: Caller;
  store: Caller;
  rep: Caller;
  dist1: Caller;
  dist2: Caller;
};

type Options = {
  mode?: 'principal' | 'direct';
  allowNegativeStock?: boolean;
  /** Warehouse stock of dist_d1 (dist_self in direct mode) per product. */
  stock?: Record<string, number>;
  /** Lines of the draft loading: product id -> quantity. */
  lines?: Record<string, number>;
  /** The vehicle belongs to this distributor. */
  vehicleOwner?: string;
  vehicleActive?: boolean;
};

function caller(
  companyId: string,
  role: Caller['role'],
  uid: string,
  distributorId: string | null,
): Caller {
  return { uid, companyId, role, distributorId };
}

/** A company with a distributor, a vehicle, two products, warehouse stock and one draft loading. */
async function world(options: Options = {}): Promise<World> {
  const mode = options.mode ?? 'principal';
  const own = mode === 'direct' ? 'self' : 'd1';
  const companyId = `co-${randomUUID()}`;
  const loadingId = `l${randomUUID().slice(0, 8)}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({ name: 'Test Co', settings: { mode, allowNegativeStock: options.allowNegativeStock ?? false } });
  for (const id of mode === 'direct' ? [] : ['d1', 'd2']) {
    await company.collection('distributors').doc(id).set({ name: `Distributor ${id}`, active: true });
  }
  await company.collection('vehicles').doc('v1').set({
    registrationNo: 'WP CAB-1234',
    distributorId: options.vehicleOwner ?? own,
    active: options.vehicleActive ?? true,
    locationType: 'vehicle',
    locationId: 'v1',
  });
  await company.collection('users').doc('rep-1').set({ role: 'rep', distributorId: own, active: true });
  const stock = options.stock ?? { p1: 100, p2: 20 };
  for (const [productId, qty] of Object.entries(stock)) {
    await company.collection('stockBalances').doc(`dist_${own}_${productId}`).set({
      productId,
      location: `dist_${own}`,
      locationType: 'distributor',
      locationId: own,
      distributorId: own,
      qty,
    });
  }
  const lines = options.lines ?? { p1: 48, p2: 10 };
  await company
    .collection('loadings')
    .doc(loadingId)
    .set({
      date: '2026-12-12',
      distributorId: own,
      vehicleId: 'v1',
      repId: 'rep-1',
      status: 'draft',
      loadingNo: '',
      lines: Object.entries(lines).map(([productId, qty]) => ({
        productId,
        name: `Product ${productId}`,
        qty,
        unitPrice: 10_000,
      })),
      totalValue: 0,
      note: '',
      createdBy: 'dist-user-1',
      createdAt: FieldValue.serverTimestamp(),
    });
  return {
    companyId,
    loadingId,
    owner: caller(companyId, 'owner', 'owner-1', null),
    store: caller(companyId, 'store', 'store-1', null),
    rep: caller(companyId, 'rep', 'rep-1', own),
    dist1: caller(companyId, 'distributor', 'dist-user-1', own),
    dist2: caller(companyId, 'distributor', 'dist-user-2', 'd2'),
  };
}

async function qty(w: World, location: string, productId = 'p1'): Promise<number | null> {
  const snap = await db.doc(`companies/${w.companyId}/stockBalances/${location}_${productId}`).get();
  return snap.exists ? (snap.get('qty') as number) : null;
}

async function loading(w: World) {
  return (await db.doc(`companies/${w.companyId}/loadings/${w.loadingId}`).get()).data() ?? {};
}

type Posted = { id: string; type?: string } & Record<string, unknown>;

async function movements(w: World): Promise<Posted[]> {
  const snap = await db
    .collection(`companies/${w.companyId}/stockMovements`)
    .where('refId', '==', w.loadingId)
    .get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<HttpsError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(HttpsError);
  expect((error as HttpsError).code).toBe(code);
  return error as HttpsError;
}

const ref = (w: World) => ({ loadingId: w.loadingId });

/** A sale movement out of the vehicle, as the invoice function writes it. */
async function sellFromVehicle(w: World, productId: string, quantity: number): Promise<void> {
  const id = `sale-${randomUUID().slice(0, 8)}`;
  await db.doc(`companies/${w.companyId}/stockMovements/${id}`).set({
    type: 'sale',
    productId,
    qty: quantity,
    fromLocation: 'v1',
    toLocation: 'cust_c1',
    refType: 'invoice',
    refId: 'inv-1',
    distributorId: 'd1',
    createdBy: 'rep-1',
    createdAt: FieldValue.serverTimestamp(),
  });
  await applyMovement(w.companyId, id, db);
}

describe('postLoading', () => {
  it('numbers the loading, moves stock from the warehouse to the vehicle and posts one load per line', async () => {
    const w = await world();
    const result = await runPostLoading(w.dist1, ref(w), db);
    expect(result).toEqual({
      loadingId: w.loadingId,
      loadingNo: 'LD-000001',
      status: 'posted',
      alreadyDone: false,
      short: [],
    });

    expect(await qty(w, 'dist_d1', 'p1')).toBe(52);
    expect(await qty(w, 'dist_d1', 'p2')).toBe(10);
    expect(await qty(w, 'v1', 'p1')).toBe(48);
    expect(await qty(w, 'v1', 'p2')).toBe(10);

    const data = await loading(w);
    expect(data).toMatchObject({
      status: 'posted',
      loadingNo: 'LD-000001',
      postedBy: 'dist-user-1',
      totalValue: 58 * 10_000,
    });
    expect(data.postedAt).toBeDefined();

    const posted = await movements(w);
    expect(posted).toHaveLength(2);
    expect(posted[0]).toMatchObject({
      type: 'load',
      fromLocation: 'dist_d1',
      toLocation: 'v1',
      refType: 'loading',
      refId: w.loadingId,
      refNo: 'LD-000001',
      distributorId: 'd1',
    });
    const balance = await db.doc(`companies/${w.companyId}/stockBalances/v1_p1`).get();
    expect(balance.data()).toMatchObject({ locationType: 'vehicle', distributorId: 'd1' });
  });

  it('is a no-op the second time: the same result, no new movements, no new number', async () => {
    const w = await world();
    await runPostLoading(w.dist1, ref(w), db);
    const again = await runPostLoading(w.dist1, ref(w), db);
    expect(again).toEqual({
      loadingId: w.loadingId,
      loadingNo: 'LD-000001',
      status: 'posted',
      alreadyDone: true,
      short: [],
    });
    expect(await qty(w, 'v1', 'p1')).toBe(48);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(52);
    expect(await movements(w)).toHaveLength(2);
    const counter = await db.doc(`companies/${w.companyId}/counters/loading`).get();
    expect(counter.get('value')).toBe(1);
  });

  it('lets an owner and a manager-level caller post for any distributor', async () => {
    const w = await world();
    const result = await runPostLoading(w.owner, ref(w), db);
    expect(result.status).toBe('posted');
    expect((await loading(w)).postedBy).toBe('owner-1');
  });

  it('returns the short lines and writes nothing when the warehouse cannot serve a line', async () => {
    const w = await world({ stock: { p1: 100, p2: 4 } });
    const result = await runPostLoading(w.dist1, ref(w), db);
    expect(result).toEqual({
      loadingId: w.loadingId,
      loadingNo: '',
      status: 'draft',
      alreadyDone: false,
      short: [{ productId: 'p2', name: 'Product p2', available: 4, requested: 10, short: 6 }],
    });

    expect((await loading(w)).status).toBe('draft');
    expect((await loading(w)).loadingNo).toBe('');
    expect(await qty(w, 'dist_d1', 'p1')).toBe(100);
    expect(await qty(w, 'dist_d1', 'p2')).toBe(4);
    expect(await qty(w, 'v1', 'p1')).toBeNull();
    expect(await movements(w)).toHaveLength(0);
    const counter = await db.doc(`companies/${w.companyId}/counters/loading`).get();
    expect(counter.exists).toBe(false);
    // No refused movement is left behind for the stock trigger to mark.
    const errors = await db.collection(`companies/${w.companyId}/stockErrors`).get();
    expect(errors.empty).toBe(true);
  });

  it('posts after the shortage is fixed', async () => {
    const w = await world({ stock: { p1: 100, p2: 4 } });
    expect((await runPostLoading(w.dist1, ref(w), db)).short).toHaveLength(1);
    await db.doc(`companies/${w.companyId}/stockBalances/dist_d1_p2`).update({ qty: 10 });
    expect((await runPostLoading(w.dist1, ref(w), db)).status).toBe('posted');
  });

  it('treats a product with no balance as empty', async () => {
    const w = await world({ stock: { p1: 100 } });
    const result = await runPostLoading(w.dist1, ref(w), db);
    expect(result.short.map((line) => line.productId)).toEqual(['p2']);
  });

  it('lets the warehouse go negative when the company allows it', async () => {
    const w = await world({ stock: { p1: 100, p2: 4 }, allowNegativeStock: true });
    const result = await runPostLoading(w.dist1, ref(w), db);
    expect(result.status).toBe('posted');
    expect(await qty(w, 'dist_d1', 'p2')).toBe(-6);
    expect(await qty(w, 'v1', 'p2')).toBe(10);
  });

  it("refuses another distributor's loading, a rep and a store user", async () => {
    const w = await world();
    await rejectsWith(runPostLoading(w.dist2, ref(w), db), 'permission-denied');
    await rejectsWith(runPostLoading(w.rep, ref(w), db), 'permission-denied');
    await rejectsWith(runPostLoading(w.store, ref(w), db), 'permission-denied');
    expect((await loading(w)).status).toBe('draft');
    expect(await movements(w)).toHaveLength(0);
  });

  it("refuses a vehicle that is inactive or belongs to another distributor", async () => {
    const inactive = await world({ vehicleActive: false });
    await rejectsWith(runPostLoading(inactive.dist1, ref(inactive), db), 'failed-precondition');
    const foreign = await world({ vehicleOwner: 'd2' });
    const error = await rejectsWith(runPostLoading(foreign.dist1, ref(foreign), db), 'failed-precondition');
    expect(error.details).toMatchObject({ code: 'vehicle_not_owned' });
    expect(await movements(foreign)).toHaveLength(0);
  });

  it('refuses malformed input and lines', async () => {
    const w = await world();
    await rejectsWith(runPostLoading(w.dist1, {}, db), 'invalid-argument');
    await rejectsWith(runPostLoading(w.dist1, { loadingId: '../x' }, db), 'invalid-argument');
    await rejectsWith(runPostLoading(w.dist1, { loadingId: 'missing' }, db), 'not-found');
    await db
      .doc(`companies/${w.companyId}/loadings/${w.loadingId}`)
      .update({ lines: [{ productId: 'p1', name: 'x', qty: 1.5, unitPrice: 1 }] });
    await rejectsWith(runPostLoading(w.dist1, ref(w), db), 'invalid-argument');
  });

  it('works for the single distributor of a direct-mode company', async () => {
    const w = await world({ mode: 'direct' });
    const result = await runPostLoading(w.dist1, ref(w), db);
    expect(result.status).toBe('posted');
    expect(await qty(w, 'dist_self', 'p1')).toBe(52);
    expect(await qty(w, 'v1', 'p1')).toBe(48);
  });

  it('refuses to post a cancelled loading', async () => {
    const w = await world();
    await runPostLoading(w.dist1, ref(w), db);
    await runCancelLoading(w.dist1, { ...ref(w), reason: 'Wrong vehicle' }, db);
    const error = await rejectsWith(runPostLoading(w.dist1, ref(w), db), 'failed-precondition');
    expect(error.details).toMatchObject({ code: 'wrong_status' });
  });
});

describe('cancelLoading', () => {
  it('returns the goods to the warehouse, records the reason and tells the distributor', async () => {
    const w = await world();
    await runPostLoading(w.dist1, ref(w), db);
    const result = await runCancelLoading(w.owner, { ...ref(w), reason: 'Wrong vehicle' }, db);
    expect(result).toEqual({
      loadingId: w.loadingId,
      loadingNo: 'LD-000001',
      status: 'cancelled',
      alreadyDone: false,
      short: [],
    });

    expect(await qty(w, 'dist_d1', 'p1')).toBe(100);
    expect(await qty(w, 'dist_d1', 'p2')).toBe(20);
    expect(await qty(w, 'v1', 'p1')).toBe(0);
    expect(await qty(w, 'v1', 'p2')).toBe(0);
    expect(await loading(w)).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Wrong vehicle',
      cancelledBy: 'owner-1',
    });

    const unloads = (await movements(w)).filter((movement) => movement.type === 'unload');
    expect(unloads).toHaveLength(2);
    expect(unloads[0]).toMatchObject({
      fromLocation: 'v1',
      toLocation: 'dist_d1',
      refType: 'loading',
      note: 'Wrong vehicle',
      distributorId: 'd1',
    });

    const note = await db
      .doc(`companies/${w.companyId}/notifications/${w.loadingId}_cancelled_distributor`)
      .get();
    expect(note.data()).toMatchObject({
      kind: 'loading',
      audience: 'distributor',
      distributorId: 'd1',
      loadingNo: 'LD-000001',
      status: 'cancelled',
      reason: 'Wrong vehicle',
    });
  });

  it('is a no-op the second time and sends one notification', async () => {
    const w = await world();
    await runPostLoading(w.dist1, ref(w), db);
    await runCancelLoading(w.dist1, { ...ref(w), reason: 'Mistake' }, db);
    const again = await runCancelLoading(w.dist1, { ...ref(w), reason: 'Mistake' }, db);
    expect(again).toMatchObject({ status: 'cancelled', alreadyDone: true });
    expect(await qty(w, 'dist_d1', 'p1')).toBe(100);
    expect(await movements(w)).toHaveLength(4);
    const notes = await db
      .collection(`companies/${w.companyId}/notifications`)
      .where('loadingId', '==', w.loadingId)
      .get();
    expect(notes.size).toBe(1);
  });

  it('refuses once a sale has left the vehicle, and points to the unload flow', async () => {
    const w = await world();
    await runPostLoading(w.dist1, ref(w), db);
    await sellFromVehicle(w, 'p1', 5);
    expect(await qty(w, 'v1', 'p1')).toBe(43);

    const error = await rejectsWith(
      runCancelLoading(w.dist1, { ...ref(w), reason: 'Too late' }, db),
      'failed-precondition',
    );
    expect(error.details).toMatchObject({ code: 'sold_since_loading' });
    expect(error.message).toContain('unload flow');

    expect((await loading(w)).status).toBe('posted');
    expect(await qty(w, 'v1', 'p1')).toBe(43);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(52);
    const note = await db
      .doc(`companies/${w.companyId}/notifications/${w.loadingId}_cancelled_distributor`)
      .get();
    expect(note.exists).toBe(false);
  });

  it('ignores a sale from before the loading was posted', async () => {
    const w = await world();
    const earlier = `sale-${randomUUID().slice(0, 8)}`;
    await db.doc(`companies/${w.companyId}/stockMovements/${earlier}`).set({
      type: 'sale',
      productId: 'p1',
      qty: 1,
      fromLocation: 'v1',
      toLocation: 'cust_c1',
      refType: 'invoice',
      refId: 'inv-0',
      distributorId: 'd1',
      createdBy: 'rep-1',
      createdAt: Timestamp.fromMillis(Date.now() - 86_400_000),
    });
    await runPostLoading(w.dist1, ref(w), db);
    const result = await runCancelLoading(w.dist1, { ...ref(w), reason: 'Mistake' }, db);
    expect(result.status).toBe('cancelled');
  });

  it('refuses when something other than a sale has taken the goods off the vehicle', async () => {
    const w = await world();
    await runPostLoading(w.dist1, ref(w), db);
    await db.doc(`companies/${w.companyId}/stockBalances/v1_p1`).update({ qty: 10 });
    const error = await rejectsWith(
      runCancelLoading(w.dist1, { ...ref(w), reason: 'Mistake' }, db),
      'failed-precondition',
    );
    expect(error.details).toMatchObject({ code: 'vehicle_stock_short' });
    expect(await qty(w, 'dist_d1', 'p1')).toBe(52);
  });

  it('only cancels a posted loading, with a reason, for the right caller', async () => {
    const w = await world();
    const draft = await rejectsWith(
      runCancelLoading(w.dist1, { ...ref(w), reason: 'x' }, db),
      'failed-precondition',
    );
    expect(draft.details).toMatchObject({ code: 'wrong_status' });
    await runPostLoading(w.dist1, ref(w), db);
    await rejectsWith(runCancelLoading(w.dist1, ref(w), db), 'invalid-argument');
    await rejectsWith(runCancelLoading(w.dist1, { ...ref(w), reason: '  ' }, db), 'invalid-argument');
    await rejectsWith(runCancelLoading(w.dist2, { ...ref(w), reason: 'x' }, db), 'permission-denied');
    await rejectsWith(runCancelLoading(w.rep, { ...ref(w), reason: 'x' }, db), 'permission-denied');
    expect((await loading(w)).status).toBe('posted');
  });
});

describe('postLoading and the rep', () => {
  const companyDoc = (w: World, path: string) => db.doc(`companies/${w.companyId}/${path}`);

  /** rep-2 holds v1, with a loading posted on `date` that has no closing yet. */
  async function heldByAnother(w: World, date: string) {
    await companyDoc(w, 'users/rep-2').set({ role: 'rep', distributorId: 'd1', active: true, vehicleId: 'v1' });
    await companyDoc(w, 'vehicles/v1').update({ repId: 'rep-2' });
    await companyDoc(w, 'loadings/old').set({
      date,
      distributorId: 'd1',
      vehicleId: 'v1',
      status: 'posted',
    });
  }

  it('gives the vehicle to the rep on the loading', async () => {
    const w = await world();
    await runPostLoading(w.dist1, ref(w), db);
    expect((await companyDoc(w, 'vehicles/v1').get()).get('repId')).toBe('rep-1');
    expect((await companyDoc(w, 'users/rep-1').get()).get('vehicleId')).toBe('v1');
  });

  it('moves the vehicle from a rep who has closed the day', async () => {
    const w = await world();
    await heldByAnother(w, '2026-12-11');
    await companyDoc(w, 'dayClosings/v1_2026-12-11').set({ status: 'submitted' });
    await runPostLoading(w.dist1, ref(w), db);
    expect((await companyDoc(w, 'users/rep-2').get()).get('vehicleId')).toBeNull();
    expect((await companyDoc(w, 'vehicles/v1').get()).get('repId')).toBe('rep-1');
  });

  it('refuses while the rep on the vehicle has not closed the day, and writes nothing', async () => {
    const w = await world();
    await heldByAnother(w, '2026-12-11');
    const error = await rejectsWith(runPostLoading(w.dist1, ref(w), db), 'failed-precondition');
    expect(error.details).toMatchObject({ code: 'vehicle_day_open' });
    expect((await loading(w)).status).toBe('draft');
    expect(await qty(w, 'dist_d1', 'p1')).toBe(100);
  });

  it('refuses a rep of another distributor', async () => {
    const w = await world();
    await companyDoc(w, 'users/rep-1').update({ distributorId: 'd2' });
    const error = await rejectsWith(runPostLoading(w.dist1, ref(w), db), 'failed-precondition');
    expect(error.details).toMatchObject({ code: 'rep_unavailable' });
  });
});
