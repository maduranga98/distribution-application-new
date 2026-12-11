import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { COMPANY_A, COMPANY_B, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;
const B = `companies/${COMPANY_B}`;

const ALL_USERS: UserKey[] = [
  'ownerA',
  'managerA',
  'storeA',
  'distributorA1',
  'distributorA2',
  'repA1',
];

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
    const order = { status: 'placed', orderNo: 'ORD-000001', items: [], createdBy: 'dist-user-1' };
    await db.doc(`${A}/orders/o1`).set({ ...order, distributorId: 'd1' });
    await db.doc(`${A}/orders/o2`).set({ ...order, distributorId: 'd2' });
    await db.doc(`${A}/pickLists/o1`).set({ orderId: 'o1', distributorId: 'd1', lines: [] });
    await db.doc(`${A}/reservations/o1_p1`).set({ orderId: 'o1', distributorId: 'd1', qty: 5 });
    await db.doc(`${A}/reservedTotals/s1_p1`).set({ storeId: 's1', productId: 'p1', qty: 5 });
    const note = { kind: 'order', orderId: 'o1', status: 'placed', createdAt: new Date() };
    await db
      .doc(`${A}/notifications/n-company`)
      .set({ ...note, audience: 'company', distributorId: 'd1' });
    await db
      .doc(`${A}/notifications/n-store`)
      .set({ ...note, audience: 'store', distributorId: 'd1' });
    await db
      .doc(`${A}/notifications/n-d1`)
      .set({ ...note, audience: 'distributor', distributorId: 'd1' });
    await db
      .doc(`${A}/notifications/n-d2`)
      .set({ ...note, audience: 'distributor', distributorId: 'd2' });
    await db.doc(`${B}/orders/ob1`).set({ ...order, distributorId: 'd1' });
  });
});

const get = (key: UserKey, path: string) => as(env, key).firestore().doc(`${A}/${path}`).get();

describe('orders are read-only to clients', () => {
  it('lets owner, manager and store read any order', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA'] as const) {
      await assertSucceeds(get(key, 'orders/o1'));
      await assertSucceeds(get(key, 'orders/o2'));
    }
  });

  it('keeps a distributor to its own orders', async () => {
    await assertSucceeds(get('distributorA1', 'orders/o1'));
    await assertFails(get('distributorA1', 'orders/o2'));
    await assertFails(get('distributorA2', 'orders/o1'));
  });

  it('keeps other companies out', async () => {
    await assertFails(as(env, 'ownerA').firestore().doc(`${B}/orders/ob1`).get());
    await assertFails(as(env, 'ownerB').firestore().doc(`${A}/orders/o1`).get());
  });

  it('refuses every client write, for every role', async () => {
    for (const key of ALL_USERS) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/orders/new`).set({ status: 'placed', distributorId: 'd1' }));
      await assertFails(db.doc(`${A}/orders/o1`).update({ status: 'accepted' }));
      await assertFails(db.doc(`${A}/orders/o1`).update({ notes: 'edit' }));
      await assertFails(db.doc(`${A}/orders/o1`).delete());
    }
  });

  it('lets a distributor list its own orders only with its own filter', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.collection(`${A}/orders`).where('distributorId', '==', 'd1').get());
    await assertFails(db.collection(`${A}/orders`).get());
  });
});

describe('pick lists and reservations', () => {
  const paths = ['pickLists/o1', 'reservations/o1_p1', 'reservedTotals/s1_p1'];

  it('are readable by owner, manager and store only', async () => {
    for (const path of paths) {
      for (const key of ['ownerA', 'managerA', 'storeA'] as const)
        await assertSucceeds(get(key, path));
      for (const key of ['distributorA1', 'repA1'] as const) await assertFails(get(key, path));
    }
  });

  it('are never written by a client', async () => {
    for (const path of paths) {
      for (const key of ALL_USERS) {
        const ref = as(env, key).firestore().doc(`${A}/${path}`);
        await assertFails(ref.set({ qty: 1 }));
        await assertFails(ref.update({ qty: 1 }));
        await assertFails(ref.delete());
      }
    }
  });
});

describe('notifications', () => {
  it('show each role only its own audience', async () => {
    await assertSucceeds(get('ownerA', 'notifications/n-company'));
    await assertSucceeds(get('managerA', 'notifications/n-company'));
    await assertFails(get('ownerA', 'notifications/n-store'));
    await assertFails(get('ownerA', 'notifications/n-d1'));

    await assertSucceeds(get('storeA', 'notifications/n-store'));
    await assertFails(get('storeA', 'notifications/n-company'));

    await assertSucceeds(get('distributorA1', 'notifications/n-d1'));
    await assertFails(get('distributorA1', 'notifications/n-d2'));
    await assertFails(get('distributorA1', 'notifications/n-company'));
    await assertFails(get('repA1', 'notifications/n-d1'));
  });

  it('can be listed with the audience filter', async () => {
    const owner = as(env, 'ownerA').firestore();
    await assertSucceeds(
      owner.collection(`${A}/notifications`).where('audience', '==', 'company').get(),
    );
    await assertFails(owner.collection(`${A}/notifications`).get());

    const dist = as(env, 'distributorA1').firestore();
    await assertSucceeds(
      dist
        .collection(`${A}/notifications`)
        .where('audience', '==', 'distributor')
        .where('distributorId', '==', 'd1')
        .get(),
    );
    await assertFails(
      dist.collection(`${A}/notifications`).where('audience', '==', 'distributor').get(),
    );
  });

  it('are never written by a client', async () => {
    for (const key of ALL_USERS) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/notifications/new`).set({ audience: 'company' }));
      await assertFails(db.doc(`${A}/notifications/n-company`).delete());
    }
  });
});

describe('the mail queue', () => {
  it('is closed to every client', async () => {
    for (const key of ALL_USERS) {
      const db = as(env, key).firestore();
      await assertFails(db.doc('mail/m1').get());
      await assertFails(db.doc('mail/m1').set({ to: ['x@example.com'] }));
    }
  });
});

describe('order settings', () => {
  it('lets staff switch the new-order email on, and nobody else', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context
        .firestore()
        .doc(A)
        .set({ name: 'Co A', settings: { mode: 'principal' } });
    });
    await assertSucceeds(
      as(env, 'managerA').firestore().doc(A).update({ 'settings.orderEmailEnabled': true }),
    );
    await assertFails(
      as(env, 'storeA').firestore().doc(A).update({ 'settings.orderEmailEnabled': false }),
    );
    await assertFails(
      as(env, 'distributorA1').firestore().doc(A).update({ 'settings.orderEmailEnabled': false }),
    );
  });
});
