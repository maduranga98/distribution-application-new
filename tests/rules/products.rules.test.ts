import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { COMPANY_A, COMPANY_B, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;
const B = `companies/${COMPANY_B}`;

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
    await db.doc(`${A}/products/p1`).set({ name: 'Tea', active: true });
    await db.doc(`${A}/categories/c1`).set({ name: 'Tea', active: true });
    await db.doc(`${A}/brands/b1`).set({ name: 'Acme', active: true });
    await db.doc(`${A}/priceLists/l1`).set({ name: 'Wholesale', effectiveFrom: '2026-12-01' });
    await db.doc(`${A}/priceLists/l1/items/i1`).set({ productId: 'p1', companyPrice: 900 });
    await db.doc(`${A}/products/p1/priceHistory/h1`).set({ source: 'form', old: {}, new: {} });
    await db
      .doc(`${A}/priceLists/l1/priceHistory/h1`)
      .set({ source: 'priceList', old: {}, new: {} });
    await db.doc(`${B}/categories/cb1`).set({ name: 'Other tenant' });
    await db.doc(`${A}/stockMovements/m1`).set({ distributorId: 'd1', productId: 'p1', qty: 5 });
    await db.doc(`${A}/stockMovements/m2`).set({ distributorId: 'd2', productId: 'p1', qty: 5 });
  });
});

const everyone: UserKey[] = ['ownerA', 'managerA', 'storeA', 'distributorA1', 'repA1'];
const staff: UserKey[] = ['ownerA', 'managerA'];
const others: UserKey[] = ['storeA', 'distributorA1', 'repA1'];

const serverTime = () => firebase.firestore.FieldValue.serverTimestamp();

function history(uid: string, role: string, extra: Record<string, unknown> = {}) {
  return {
    at: serverTime(),
    by: { uid, email: 'a@example.com', name: 'A', role },
    source: 'form',
    old: { companyPrice: 1000 },
    new: { companyPrice: 1100 },
    ...extra,
  };
}

// The same master data rules apply to each of these collections.
const MASTER_PATHS = [
  ['categories', 'c1'],
  ['brands', 'b1'],
  ['priceLists', 'l1'],
  ['priceLists/l1/items', 'i1'],
] as const;

describe.each(MASTER_PATHS)('%s (master data)', (collection, existing) => {
  it('is readable by every role in the company and not by another company', async () => {
    for (const key of everyone) {
      await assertSucceeds(as(env, key).firestore().doc(`${A}/${collection}/${existing}`).get());
    }
    await assertFails(as(env, 'ownerB').firestore().doc(`${A}/${collection}/${existing}`).get());
    await assertFails(
      env.unauthenticatedContext().firestore().doc(`${A}/${collection}/${existing}`).get(),
    );
  });

  it('is written by owner and manager only', async () => {
    for (const key of staff) {
      const db = as(env, key).firestore();
      await assertSucceeds(
        db.doc(`${A}/${collection}/new-${key}`).set({ name: 'x', active: true }),
      );
      await assertSucceeds(db.doc(`${A}/${collection}/${existing}`).update({ active: false }));
    }
    for (const key of others) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/${collection}/n-${key}`).set({ name: 'x' }));
      await assertFails(db.doc(`${A}/${collection}/${existing}`).update({ active: false }));
    }
  });

  it('is never deleted, and never written into another company', async () => {
    await assertFails(as(env, 'ownerA').firestore().doc(`${A}/${collection}/${existing}`).delete());
    await assertFails(as(env, 'ownerB').firestore().doc(`${A}/${collection}/x`).set({ name: 'x' }));
    await assertFails(as(env, 'ownerA').firestore().doc(`${B}/${collection}/x`).set({ name: 'x' }));
  });
});

describe.each([['products/p1'], ['priceLists/l1']])('%s price history', (parent) => {
  const path = (id: string) => `${A}/${parent}/priceHistory/${id}`;

  it('is created by owner and manager as themselves, with the server time', async () => {
    for (const key of staff) {
      const uid = key === 'ownerA' ? 'owner-a' : 'manager-a';
      const role = key === 'ownerA' ? 'owner' : 'manager';
      await assertSucceeds(
        as(env, key)
          .firestore()
          .doc(path(`new-${key}`))
          .set(history(uid, role)),
      );
    }
  });

  it('must name the real caller and role, a known source, and the server time', async () => {
    const ref = as(env, 'ownerA').firestore().doc(path('x'));
    await assertFails(ref.set(history('someone-else', 'owner')));
    await assertFails(ref.set(history('owner-a', 'manager')));
    await assertFails(ref.set(history('owner-a', 'owner', { source: 'hacked' })));
    await assertFails(
      ref.set(history('owner-a', 'owner', { at: firebase.firestore.Timestamp.fromMillis(1) })),
    );
    await assertFails(ref.set(history('owner-a', 'owner', { old: 'nope' })));
  });

  it('is never changed or deleted', async () => {
    const ref = as(env, 'ownerA').firestore().doc(path('h1'));
    await assertFails(ref.update({ source: 'bulk' }));
    await assertFails(ref.delete());
  });

  it('is readable by owner and manager only', async () => {
    for (const key of staff) await assertSucceeds(as(env, key).firestore().doc(path('h1')).get());
    for (const key of others) await assertFails(as(env, key).firestore().doc(path('h1')).get());
    await assertFails(as(env, 'ownerB').firestore().doc(path('h1')).get());
  });

  it('cannot be created by other roles', async () => {
    await assertFails(
      as(env, 'storeA').firestore().doc(path('s')).set(history('store-a', 'store')),
    );
    await assertFails(
      as(env, 'distributorA1')
        .firestore()
        .doc(path('d'))
        .set(history('dist-user-1', 'distributor')),
    );
  });
});

describe('stockMovements', () => {
  const movement = (key: UserKey, id: string) =>
    as(env, key).firestore().doc(`${A}/stockMovements/${id}`);

  it('are readable by staff and store, and by a distributor for its own stock only', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA'] as const) {
      await assertSucceeds(movement(key, 'm1').get());
      await assertSucceeds(movement(key, 'm2').get());
    }
    await assertSucceeds(movement('distributorA1', 'm1').get());
    await assertFails(movement('distributorA1', 'm2').get());
    await assertFails(as(env, 'ownerB').firestore().doc(`${A}/stockMovements/m1`).get());
  });

  it('are never edited or deleted by a client, and a sale cannot be forged', async () => {
    for (const key of everyone) {
      await assertFails(movement(key, 'new').set({ distributorId: 'd1', productId: 'p1', qty: 1 }));
      await assertFails(movement(key, 'm1').update({ qty: 99 }));
      await assertFails(movement(key, 'm1').delete());
    }
  });
});
