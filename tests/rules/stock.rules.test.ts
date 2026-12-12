import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { COMPANY_A, USERS, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;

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
    await db
      .doc(`${A}/stores/s1`)
      .set({ name: 'Main', code: 'MAIN', isDefault: true, active: true });
    await db
      .doc(`${A}/stores/s2`)
      .set({ name: 'Second', code: 'S2', isDefault: false, active: true });
    await db
      .doc(`${A}/stockBalances/store_s1_p1`)
      .set({ productId: 'p1', distributorId: null, qty: 5 });
    await db
      .doc(`${A}/stockBalances/dist_d1_p1`)
      .set({ productId: 'p1', distributorId: 'd1', qty: 5 });
    await db
      .doc(`${A}/stockBalances/dist_d2_p1`)
      .set({ productId: 'p1', distributorId: 'd2', qty: 5 });
    await db.doc(`${A}/stockMovements/m1`).set({ distributorId: 'd1', productId: 'p1', qty: 5 });
    await db.doc(`${A}/stockErrors/e1`).set({ movementId: 'm1', status: 'open' });
  });
});

const poster: UserKey[] = ['ownerA', 'managerA', 'storeA'];
const others: UserKey[] = ['distributorA1', 'repA1'];

const stamp = () => firebase.firestore.FieldValue.serverTimestamp();

function adjustment(uid: string, extra: Record<string, unknown> = {}) {
  return {
    type: 'adjustment',
    productId: 'p1',
    qty: 4,
    fromLocation: null,
    toLocation: 'store_s1',
    refType: 'manual',
    refId: '',
    note: 'Stock count correction',
    createdBy: uid,
    createdByName: 'Someone',
    createdAt: stamp(),
    distributorId: null,
    ...extra,
  };
}

const movement = (key: UserKey, id: string) =>
  as(env, key).firestore().doc(`${A}/stockMovements/${id}`);

describe('manual stock movements', () => {
  it('lets owner, manager and store post an adjustment', async () => {
    for (const key of poster) {
      await assertSucceeds(movement(key, `adj-${key}`).set(adjustment(USERS[key].uid)));
    }
  });

  it('stops distributors and reps from posting to a store, and reps from posting at all', async () => {
    for (const key of others) {
      await assertFails(movement(key, `adj-${key}`).set(adjustment(USERS[key].uid)));
    }
  });

  it('accepts opening stock, and a decrease with only a from location', async () => {
    const uid = USERS.ownerA.uid;
    await assertSucceeds(
      movement('ownerA', 'open').set(adjustment(uid, { type: 'opening', refType: 'import' })),
    );
    await assertSucceeds(
      movement('ownerA', 'dec').set(
        adjustment(uid, { fromLocation: 'store_s1', toLocation: null }),
      ),
    );
  });

  it('lets staff adjust a distributor market returns area', async () => {
    const uid = USERS.ownerA.uid;
    await assertSucceeds(
      movement('ownerA', 'ret').set(adjustment(uid, { toLocation: 'ret_d1', distributorId: 'd1' })),
    );
  });

  it('requires a reason', async () => {
    const uid = USERS.ownerA.uid;
    await assertFails(movement('ownerA', 'a').set(adjustment(uid, { note: '' })));
    await assertFails(movement('ownerA', 'b').set(adjustment(uid, { note: '   ' })));
    await assertFails(movement('ownerA', 'c').set(adjustment(uid, { note: 'x'.repeat(301) })));
    const { note: _note, ...withoutNote } = adjustment(uid);
    void _note;
    await assertFails(movement('ownerA', 'd').set(withoutNote));
  });

  it('only allows the manual types, as the caller, stamped by the server', async () => {
    const uid = USERS.ownerA.uid;
    for (const type of [
      'sale',
      'return',
      'load',
      'unload',
      'grn_in',
      'grn_out',
      'damage',
      'writeoff',
    ]) {
      await assertFails(movement('ownerA', `t-${type}`).set(adjustment(uid, { type })));
    }
    await assertFails(movement('ownerA', 'who').set(adjustment('someone-else')));
    await assertFails(
      movement('ownerA', 'when').set(adjustment(uid, { createdAt: new Date('2020-01-01') })),
    );
  });

  it('checks quantity and locations', async () => {
    const uid = USERS.ownerA.uid;
    await assertFails(movement('ownerA', 'q0').set(adjustment(uid, { qty: 0 })));
    await assertFails(movement('ownerA', 'q-').set(adjustment(uid, { qty: -3 })));
    await assertFails(movement('ownerA', 'qf').set(adjustment(uid, { qty: 1.5 })));
    await assertFails(
      movement('ownerA', 'both').set(adjustment(uid, { fromLocation: 'store_s2' })),
    );
    await assertFails(
      movement('ownerA', 'none').set(adjustment(uid, { fromLocation: null, toLocation: null })),
    );
    await assertFails(movement('ownerA', 'cust').set(adjustment(uid, { toLocation: 'cust_c1' })));
    await assertFails(movement('ownerA', 'path').set(adjustment(uid, { toLocation: 'a/b' })));
    await assertFails(
      movement('ownerA', 'open-from').set(
        adjustment(uid, { type: 'opening', fromLocation: 'store_s2' }),
      ),
    );
  });

  it('rejects unexpected fields', async () => {
    const uid = USERS.ownerA.uid;
    await assertFails(movement('ownerA', 'x').set(adjustment(uid, { approved: true })));
  });

  it('can never be edited or deleted, by anyone', async () => {
    const uid = USERS.ownerA.uid;
    await assertSucceeds(movement('ownerA', 'keep').set(adjustment(uid)));
    for (const key of ['ownerA', 'managerA', 'storeA'] as const) {
      await assertFails(movement(key, 'keep').update({ note: 'changed' }));
      await assertFails(movement(key, 'keep').delete());
    }
  });

  it('cannot write into another company', async () => {
    await assertFails(
      as(env, 'ownerB').firestore().doc(`${A}/stockMovements/x`).set(adjustment(USERS.ownerB.uid)),
    );
  });
});

describe('distributor manual movements', () => {
  const uid = USERS.distributorA1.uid;
  const own = (extra: Record<string, unknown> = {}) =>
    adjustment(uid, { toLocation: 'dist_d1', distributorId: 'd1', ...extra });

  it('lets a distributor adjust its own warehouse and vehicles, up or down', async () => {
    await assertSucceeds(movement('distributorA1', 'up').set(own()));
    await assertSucceeds(
      movement('distributorA1', 'down').set(own({ toLocation: null, fromLocation: 'dist_d1' })),
    );
    await assertSucceeds(movement('distributorA1', 'veh').set(own({ toLocation: 'v1' })));
    await assertSucceeds(
      movement('distributorA1', 'veh-down').set(own({ toLocation: null, fromLocation: 'v1' })),
    );
  });

  it('requires the movement to carry its own distributorId', async () => {
    await assertFails(movement('distributorA1', 'none').set(own({ distributorId: null })));
    await assertFails(movement('distributorA1', 'other').set(own({ distributorId: 'd2' })));
    const { distributorId: _id, ...without } = own();
    void _id;
    await assertFails(movement('distributorA1', 'missing').set(without));
  });

  it('refuses every location that is not its own warehouse or a vehicle', async () => {
    for (const location of ['dist_d2', 'store_s1', 'ret_d1', 'transit_g1', 'cust_c1', 'a/b']) {
      await assertFails(
        movement('distributorA1', `to-${location.replace('/', '-')}`).set(
          own({ toLocation: location }),
        ),
      );
      await assertFails(
        movement('distributorA1', `from-${location.replace('/', '-')}`).set(
          own({ toLocation: null, fromLocation: location }),
        ),
      );
    }
    await assertFails(
      movement('distributorA1', 'between').set(
        own({ fromLocation: 'store_s1', toLocation: 'dist_d1' }),
      ),
    );
  });

  it('allows only a manual adjustment, with a reason, as itself', async () => {
    for (const type of ['opening', 'damage', 'writeoff', 'sale', 'return', 'load', 'grn_in']) {
      await assertFails(movement('distributorA1', `t-${type}`).set(own({ type })));
    }
    await assertFails(movement('distributorA1', 'import').set(own({ refType: 'import' })));
    await assertFails(movement('distributorA1', 'noreason').set(own({ note: '' })));
    await assertFails(movement('distributorA1', 'who').set(own({ createdBy: 'someone-else' })));
    await assertFails(movement('distributorA1', 'extra').set(own({ approved: true })));
  });

  it("never lets another distributor, a rep or another company post on d1's behalf", async () => {
    const mine = own();
    await assertFails(
      movement('distributorA2', 'x2').set({ ...mine, createdBy: USERS.distributorA2.uid }),
    );
    await assertFails(movement('repA1', 'xr').set({ ...mine, createdBy: USERS.repA1.uid }));
    await assertFails(
      as(env, 'ownerB')
        .firestore()
        .doc(`${A}/stockMovements/xb`)
        .set({ ...mine, createdBy: USERS.ownerB.uid }),
    );
  });

  it('cannot be edited or deleted afterwards', async () => {
    await assertSucceeds(movement('distributorA1', 'keep').set(own()));
    await assertFails(movement('distributorA1', 'keep').update({ note: 'changed' }));
    await assertFails(movement('distributorA1', 'keep').delete());
  });
});

describe('stock balances and errors', () => {
  it('scopes balance reads: staff and store see all, a distributor only its own', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA'] as const) {
      await assertSucceeds(as(env, key).firestore().collection(`${A}/stockBalances`).get());
    }
    const d1 = as(env, 'distributorA1').firestore();
    await assertSucceeds(d1.doc(`${A}/stockBalances/dist_d1_p1`).get());
    await assertFails(d1.doc(`${A}/stockBalances/dist_d2_p1`).get());
    await assertFails(d1.doc(`${A}/stockBalances/store_s1_p1`).get());
    const own = await assertSucceeds(
      d1.collection(`${A}/stockBalances`).where('distributorId', '==', 'd1').get(),
    );
    expect(own.size).toBe(1);
    await assertFails(d1.collection(`${A}/stockBalances`).get());
  });

  it('is never written by a client', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA'] as const) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/stockBalances/store_s1_p1`).update({ qty: 99 }));
      await assertFails(db.doc(`${A}/stockBalances/new`).set({ productId: 'p1', qty: 1 }));
      await assertFails(db.doc(`${A}/stockProcessed/m1`).set({ status: 'applied' }));
    }
  });

  it('shows stockErrors to owner, manager and store only, and never lets a client write them', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA'] as const) {
      await assertSucceeds(as(env, key).firestore().doc(`${A}/stockErrors/e1`).get());
      await assertFails(
        as(env, key).firestore().doc(`${A}/stockErrors/e1`).update({ status: 'done' }),
      );
      await assertFails(
        as(env, key).firestore().doc(`${A}/stockErrors/e2`).set({ status: 'open' }),
      );
    }
    for (const key of others) {
      await assertFails(as(env, key).firestore().doc(`${A}/stockErrors/e1`).get());
    }
  });

  it('keeps processed markers closed to clients', async () => {
    await assertFails(as(env, 'ownerA').firestore().doc(`${A}/stockProcessed/m1`).get());
  });
});

describe('stores', () => {
  const store = (key: UserKey, id: string) => as(env, key).firestore().doc(`${A}/stores/${id}`);
  const fresh = (uid: string, extra: Record<string, unknown> = {}) => ({
    name: 'Depot',
    code: 'DEP',
    address: '',
    managerUid: null,
    managerName: '',
    distributorId: null,
    isDefault: false,
    active: true,
    createdBy: uid,
    createdAt: stamp(),
    ...extra,
  });

  it('is readable by everyone in the company and writable by owner and manager only', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA', 'distributorA1', 'repA1'] as const) {
      await assertSucceeds(store(key, 's1').get());
    }
    for (const key of ['ownerA', 'managerA'] as const) {
      await assertSucceeds(store(key, `new-${key}`).set(fresh(USERS[key].uid)));
      await assertSucceeds(store(key, 's2').update({ name: `Renamed by ${key}` }));
    }
    for (const key of ['storeA', 'distributorA1', 'repA1'] as const) {
      await assertFails(store(key, `x-${key}`).set(fresh(USERS[key].uid)));
      await assertFails(store(key, 's2').update({ name: 'nope' }));
    }
  });

  it('cannot create a second default store or sign as someone else', async () => {
    const uid = USERS.ownerA.uid;
    await assertFails(store('ownerA', 'd2').set(fresh(uid, { isDefault: true })));
    await assertFails(store('ownerA', 'd3').set(fresh('someone-else')));
  });

  it('cannot deactivate or re-flag the default store, but can deactivate another', async () => {
    await assertFails(store('ownerA', 's1').update({ active: false }));
    await assertFails(store('ownerA', 's1').update({ isDefault: false }));
    await assertFails(store('ownerA', 's2').update({ isDefault: true }));
    await assertSucceeds(store('ownerA', 's2').update({ active: false }));
  });

  it('is never deleted', async () => {
    await assertFails(store('ownerA', 's2').delete());
  });
});
