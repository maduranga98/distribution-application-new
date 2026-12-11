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
    await db.doc(A).set({ name: 'Company A', settings: { mode: 'principal' } });
    await db.doc(B).set({ name: 'Company B', settings: { mode: 'principal' } });
    await db.doc(`${A}/distributors/settled`).set({ name: 'Settled', active: true, balance: 0 });
    await db.doc(`${A}/distributors/owing`).set({ name: 'Owing', active: true, balance: 25_000 });
    await db
      .doc(`${A}/distributors/credit`)
      .set({ name: 'In credit', active: true, balance: -500 });
    await db.doc(`${A}/distributors/legacy`).set({ name: 'No flags' });
    await db.doc(`${A}/distributors/off`).set({ name: 'Off', active: false, balance: 700 });
  });
});

const staff: UserKey[] = ['ownerA', 'managerA'];

describe('distributor master data', () => {
  it('lets owners and managers create a distributor without a balance', async () => {
    for (const key of staff) {
      const db = as(env, key).firestore();
      await assertSucceeds(
        db.doc(`${A}/distributors/new-${key}`).set({
          code: 'DST-9',
          name: 'New',
          phone: '+94771234567',
          creditLimit: 100_000,
          active: true,
        }),
      );
    }
  });

  it('never lets a client write the derived balance', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${A}/distributors/x`).set({ name: 'X', balance: 5 }));
    await assertFails(db.doc(`${A}/distributors/settled`).update({ balance: 5 }));
  });

  it('keeps other roles, other companies and deletion out', async () => {
    for (const key of ['storeA', 'distributorA1', 'repA1', 'ownerB'] as UserKey[]) {
      await assertFails(
        as(env, key).firestore().doc(`${A}/distributors/settled`).update({ name: 'Hacked' }),
      );
    }
    await assertFails(as(env, 'ownerA').firestore().doc(`${A}/distributors/settled`).delete());
  });
});

describe('deactivating a distributor', () => {
  it('is allowed at a zero balance', async () => {
    await assertSucceeds(
      as(env, 'managerA').firestore().doc(`${A}/distributors/settled`).update({ active: false }),
    );
  });

  it('is allowed when the stored document has no active flag and no balance', async () => {
    await assertSucceeds(
      as(env, 'managerA').firestore().doc(`${A}/distributors/legacy`).update({ active: false }),
    );
  });

  it('is refused while money is owed or held in credit', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${A}/distributors/owing`).update({ active: false }));
    await assertFails(db.doc(`${A}/distributors/credit`).update({ active: false }));
  });

  it('does not stop other edits to a distributor with a balance', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertSucceeds(db.doc(`${A}/distributors/owing`).update({ creditLimit: 9_000_000 }));
    await assertSucceeds(db.doc(`${A}/distributors/owing`).update({ active: true }));
  });

  it('does not stop reactivating or editing an inactive distributor', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertSucceeds(db.doc(`${A}/distributors/off`).update({ name: 'Renamed' }));
    await assertSucceeds(db.doc(`${A}/distributors/off`).update({ active: true }));
  });
});

describe('distributor audit entries', () => {
  const entry = (uid: string, role: string, what: string) => ({
    at: firebase.firestore.FieldValue.serverTimestamp(),
    what,
    who: { uid, email: '', name: '', role },
    old: {},
    new: { code: 'DST-9' },
    distributorId: 'settled',
    source: 'import',
  });

  it('accepts create, update and deactivate entries from staff', async () => {
    const db = as(env, 'managerA').firestore();
    for (const what of ['distributor.create', 'distributor.update', 'distributor.deactivate']) {
      await assertSucceeds(
        db
          .collection(`${A}/auditLog`)
          .doc()
          .set(entry('manager-a', 'manager', what)),
      );
    }
  });

  it('refuses entries from other roles and entries naming someone else', async () => {
    await assertFails(
      as(env, 'storeA')
        .firestore()
        .collection(`${A}/auditLog`)
        .doc()
        .set(entry('store-a', 'store', 'distributor.update')),
    );
    await assertFails(
      as(env, 'managerA')
        .firestore()
        .collection(`${A}/auditLog`)
        .doc()
        .set(entry('owner-a', 'manager', 'distributor.update')),
    );
  });
});
