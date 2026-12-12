import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { COMPANY_A, USERS, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;
const stamp = () => firebase.firestore.FieldValue.serverTimestamp();

beforeAll(async () => {
  env = await createEnv({ firestore: true });
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const base = {
      scope: 'all',
      startedBy: 'dist-user-1',
      lines: [{ productId: 'p1', expected: 5, counted: null }],
      counts: {},
    };
    await db.doc(`${A}/stocktakes/s-d1`).set({
      ...base,
      distributorId: 'd1',
      location: 'dist_d1',
      status: 'counting',
    });
    await db.doc(`${A}/stocktakes/s-d2`).set({
      ...base,
      distributorId: 'd2',
      location: 'dist_d2',
      status: 'counting',
    });
    await db.doc(`${A}/stocktakes/s-review`).set({
      ...base,
      distributorId: 'd1',
      location: 'v1',
      status: 'review',
    });
    await db.doc(`${A}/stocktakes/s-done`).set({
      ...base,
      distributorId: 'd1',
      location: 'ret_d1',
      status: 'finished',
    });
    await db.doc(`${A}/stocktakes/s-store`).set({
      ...base,
      distributorId: '',
      location: 'store_s1',
      status: 'counting',
    });
  });
});

const stocktake = (key: UserKey, id: string) =>
  as(env, key).firestore().doc(`${A}/stocktakes/${id}`);
const progress = (counts: Record<string, unknown> = { p1: 3 }) => ({ counts, updatedAt: stamp() });

describe('reading stocktakes', () => {
  it('shows a distributor its own, staff all, and nobody else any', async () => {
    await assertSucceeds(stocktake('distributorA1', 's-d1').get());
    await assertFails(stocktake('distributorA1', 's-d2').get());
    await assertFails(stocktake('distributorA1', 's-store').get());
    await assertSucceeds(stocktake('distributorA2', 's-d2').get());
    for (const key of ['ownerA', 'managerA'] as const) {
      await assertSucceeds(stocktake(key, 's-d1').get());
      await assertSucceeds(stocktake(key, 's-store').get());
    }
    for (const key of ['storeA', 'repA1', 'ownerB'] as const) {
      await assertFails(stocktake(key, 's-d1').get());
    }
  });
});

describe('saving counting progress', () => {
  it('lets the distributor, an owner and a manager save counts while counting', async () => {
    await assertSucceeds(stocktake('distributorA1', 's-d1').update(progress()));
    await assertSucceeds(stocktake('ownerA', 's-d1').update(progress({ p1: 4 })));
    await assertSucceeds(stocktake('managerA', 's-d1').update(progress({ p1: 5 })));
    await assertSucceeds(
      stocktake('distributorA1', 's-d1').update({ 'counts.p1': 7, updatedAt: stamp() }),
    );
    await assertSucceeds(stocktake('ownerA', 's-store').update(progress()));
  });

  it("refuses another distributor's count, a store user and a rep", async () => {
    await assertFails(stocktake('distributorA1', 's-d2').update(progress()));
    await assertFails(stocktake('distributorA2', 's-d1').update(progress()));
    await assertFails(stocktake('distributorA1', 's-store').update(progress()));
    for (const key of ['storeA', 'repA1', 'ownerB'] as const) {
      await assertFails(stocktake(key, 's-d1').update(progress()));
    }
  });

  it('refuses any other field: status, lines, location, distributor', async () => {
    for (const key of ['distributorA1', 'ownerA'] as const) {
      await assertFails(stocktake(key, 's-d1').update({ ...progress(), status: 'finished' }));
      await assertFails(stocktake(key, 's-d1').update({ status: 'finished', updatedAt: stamp() }));
      await assertFails(
        stocktake(key, 's-d1').update({ ...progress(), lines: [{ productId: 'p9', expected: 1 }] }),
      );
      await assertFails(stocktake(key, 's-d1').update({ ...progress(), location: 'dist_d2' }));
      await assertFails(stocktake(key, 's-d1').update({ ...progress(), distributorId: 'd2' }));
      await assertFails(
        stocktake(key, 's-d1').update({ ...progress(), status: 'counting', extra: 1 }),
      );
    }
  });

  it('needs a server timestamp and a map of counts', async () => {
    await assertFails(stocktake('distributorA1', 's-d1').update({ counts: { p1: 1 } }));
    await assertFails(
      stocktake('distributorA1', 's-d1').update({ counts: { p1: 1 }, updatedAt: new Date() }),
    );
    await assertFails(stocktake('distributorA1', 's-d1').update({ counts: 5, updatedAt: stamp() }));
  });

  it('cannot be edited once it is in review, finished or cancelled', async () => {
    await assertFails(stocktake('distributorA1', 's-review').update(progress()));
    await assertFails(stocktake('ownerA', 's-review').update(progress()));
    await assertFails(stocktake('distributorA1', 's-done').update(progress()));
    await assertFails(stocktake('ownerA', 's-done').update(progress()));
  });

  it('is never created or deleted by a client', async () => {
    const fresh = {
      distributorId: 'd1',
      location: 'dist_d1',
      scope: 'all',
      status: 'counting',
      lines: [],
      counts: {},
    };
    for (const key of ['ownerA', 'managerA', 'distributorA1', 'storeA'] as const) {
      await assertFails(stocktake(key, 'new').set(fresh));
      await assertFails(stocktake(key, 's-d1').delete());
    }
  });
});

describe('stock adjustment requests', () => {
  const uid = USERS.distributorA1.uid;
  const request = (extra: Record<string, unknown> = {}) => ({
    type: 'damage',
    productId: 'p1',
    qty: 5,
    fromLocation: 'dist_d1',
    toLocation: null,
    note: 'Water damage',
    value: 150000,
    distributorId: 'd1',
    status: 'pending',
    createdBy: uid,
    createdByName: 'Dist One',
    createdAt: stamp(),
    ...extra,
  });
  const doc = (key: UserKey, id: string) =>
    as(env, key).firestore().doc(`${A}/stockAdjustRequests/${id}`);

  it('lets a distributor ask for approval on its own locations', async () => {
    await assertSucceeds(doc('distributorA1', 'r1').set(request()));
    await assertSucceeds(
      doc('distributorA1', 'r2').set(
        request({ type: 'adjustment', fromLocation: null, toLocation: 'ret_d1' }),
      ),
    );
    await assertSucceeds(doc('distributorA1', 'r3').set(request({ fromLocation: 'v1' })));
    await assertSucceeds(
      doc('distributorA1', 'r4').set(
        request({ photoPath: `companies/${COMPANY_A}/stockPhotos/d1/p-1.jpg` }),
      ),
    );
  });

  it("refuses another distributor's locations, a store and a foreign distributorId", async () => {
    await assertFails(doc('distributorA1', 'x1').set(request({ fromLocation: 'dist_d2' })));
    await assertFails(doc('distributorA1', 'x2').set(request({ fromLocation: 'store_s1' })));
    await assertFails(doc('distributorA1', 'x3').set(request({ distributorId: 'd2' })));
    await assertFails(
      doc('distributorA1', 'x4').set(request({ fromLocation: 'ret_d2', distributorId: 'd1' })),
    );
    await assertFails(
      doc('distributorA1', 'x5').set(
        request({ photoPath: `companies/${COMPANY_A}/stockPhotos/d2/p-1.jpg` }),
      ),
    );
  });

  it('is always created pending, as the caller, with a reason, and no extra fields', async () => {
    await assertFails(doc('distributorA1', 'y1').set(request({ status: 'approved' })));
    await assertFails(doc('distributorA1', 'y2').set(request({ createdBy: 'someone' })));
    await assertFails(doc('distributorA1', 'y3').set(request({ note: '  ' })));
    await assertFails(doc('distributorA1', 'y4').set(request({ decidedBy: 'me' })));
    await assertFails(doc('distributorA1', 'y5').set(request({ value: -1 })));
    await assertFails(doc('distributorA1', 'y6').set(request({ qty: 0 })));
    await assertFails(doc('distributorA1', 'y7').set(request({ type: 'opening' })));
    await assertFails(doc('distributorA1', 'y8').set(request({ type: 'sale' })));
    // damage and write-off take stock out only
    await assertFails(
      doc('distributorA1', 'y9').set(request({ fromLocation: null, toLocation: 'dist_d1' })),
    );
  });

  it('cannot be created by staff, a store user or a rep: only a distributor asks', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA', 'repA1'] as const) {
      await assertFails(doc(key, `s-${key}`).set(request({ createdBy: USERS[key].uid })));
    }
  });

  it('is read by its distributor and by staff only', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc(`${A}/stockAdjustRequests/seen`).set(request());
    });
    for (const key of ['distributorA1', 'ownerA', 'managerA'] as const) {
      await assertSucceeds(doc(key, 'seen').get());
    }
    for (const key of ['distributorA2', 'storeA', 'repA1', 'ownerB'] as const) {
      await assertFails(doc(key, 'seen').get());
    }
  });

  it('can never be changed or deleted by a client, even to approve it', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc(`${A}/stockAdjustRequests/fixed`).set(request());
    });
    for (const key of ['ownerA', 'managerA', 'distributorA1'] as const) {
      await assertFails(doc(key, 'fixed').update({ status: 'approved' }));
      await assertFails(doc(key, 'fixed').delete());
    }
  });
});
