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

/** What a distributor writes when it records an expense. */
function expense(uid: string, extra: Record<string, unknown> = {}) {
  return {
    distributorId: 'd1',
    date: '2026-12-12',
    category: 'fuel',
    amount: 20_000,
    note: 'Fuel for the van',
    createdBy: uid,
    createdAt: stamp(),
    ...extra,
  };
}

const ALL: UserKey[] = ['ownerA', 'managerA', 'storeA', 'distributorA1', 'distributorA2', 'repA1'];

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
    await db.doc(A).set({ name: 'A', settings: { mode: 'principal' } });
    await db.doc(`${A}/expenses/e1`).set({ ...expense('u'), createdAt: new Date() });
    await db
      .doc(`${A}/expenses/e2`)
      .set({ ...expense('u', { distributorId: 'd2' }), createdAt: new Date() });
    await db
      .doc(`${A}/cashbook/expense_e1`)
      .set({ distributorId: 'd1', kind: 'expense', amount: -20_000 });
    await db
      .doc(`${A}/cashbook/expense_e2`)
      .set({ distributorId: 'd2', kind: 'expense', amount: -20_000 });
    await db.doc(`${A}/dayCashCloses/d1_2026-12-12`).set({ distributorId: 'd1', counted: 0 });
  });
});

const uidOf = (key: UserKey) => USERS[key].uid;
const db = (key: UserKey) => as(env, key).firestore();

describe('expenses', () => {
  it('a distributor creates an expense for its own distributor only', async () => {
    await assertSucceeds(
      db('distributorA1')
        .doc(`${A}/expenses/new`)
        .set(expense(uidOf('distributorA1'))),
    );
    await assertFails(
      db('distributorA1')
        .doc(`${A}/expenses/other`)
        .set(expense(uidOf('distributorA1'), { distributorId: 'd2' })),
    );
    await assertFails(
      db('distributorA2')
        .doc(`${A}/expenses/other2`)
        .set(expense(uidOf('distributorA2'))),
    );
  });

  it('nobody else creates one', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA', 'repA1'] as UserKey[]) {
      await assertFails(
        db(key)
          .doc(`${A}/expenses/x-${key}`)
          .set(expense(uidOf(key))),
      );
    }
    await assertFails(
      env.unauthenticatedContext().firestore().doc(`${A}/expenses/anon`).set(expense('x')),
    );
  });

  it('refuses a zero, fractional or oversized amount and an unknown category', async () => {
    const me = uidOf('distributorA1');
    for (const [n, change] of [
      [1, { amount: 0 }],
      [2, { amount: 10.5 }],
      [3, { amount: 100_000_000_001 }],
      [4, { category: 'holiday' }],
      [5, { date: '12/12/2026' }],
      [6, { note: 'x'.repeat(301) }],
      [7, { distributorId: '' }],
    ] as [number, Record<string, unknown>][]) {
      await assertFails(db('distributorA1').doc(`${A}/expenses/bad${n}`).set(expense(me, change)));
    }
  });

  it('refuses a stranger’s name, a missing stamp and extra fields', async () => {
    const me = uidOf('distributorA1');
    await assertFails(db('distributorA1').doc(`${A}/expenses/c1`).set(expense('someone-else')));
    await assertFails(
      db('distributorA1')
        .doc(`${A}/expenses/c2`)
        .set(expense(me, { createdAt: new Date('2020-01-01') })),
    );
    await assertFails(
      db('distributorA1')
        .doc(`${A}/expenses/c3`)
        .set(expense(me, { approved: true })),
    );
  });

  it('puts a mistake right with a reversing entry that names the expense and gives a reason', async () => {
    const me = uidOf('distributorA1');
    await assertSucceeds(
      db('distributorA1')
        .doc(`${A}/expenses/rev`)
        .set(expense(me, { amount: -20_000, reversesId: 'e1', note: 'Entered twice' })),
    );
    await assertFails(
      db('distributorA1')
        .doc(`${A}/expenses/rev2`)
        .set(expense(me, { amount: -20_000, note: 'No link' })),
    );
    await assertFails(
      db('distributorA1')
        .doc(`${A}/expenses/rev3`)
        .set(expense(me, { amount: -20_000, reversesId: 'e1', note: '' })),
    );
  });

  it('is never edited or deleted, by anyone', async () => {
    for (const key of ALL) {
      await assertFails(db(key).doc(`${A}/expenses/e1`).update({ amount: 1 }));
      await assertFails(db(key).doc(`${A}/expenses/e1`).delete());
    }
  });

  it('is read by its distributor and staff, never by another distributor or a rep', async () => {
    await assertSucceeds(db('distributorA1').doc(`${A}/expenses/e1`).get());
    await assertSucceeds(db('ownerA').doc(`${A}/expenses/e2`).get());
    await assertSucceeds(db('managerA').doc(`${A}/expenses/e1`).get());
    await assertFails(db('distributorA1').doc(`${A}/expenses/e2`).get());
    await assertFails(db('repA1').doc(`${A}/expenses/e1`).get());
    await assertFails(db('ownerB').doc(`${A}/expenses/e1`).get());
  });
});

describe('cash book and day closes', () => {
  it('cannot be written by any client, including the distributor', async () => {
    for (const key of ALL) {
      await assertFails(
        db(key)
          .doc(`${A}/cashbook/forged`)
          .set({ distributorId: 'd1', kind: 'collection', amount: 1_000_000 }),
      );
      await assertFails(db(key).doc(`${A}/cashbook/expense_e1`).update({ amount: 0 }));
      await assertFails(db(key).doc(`${A}/cashbook/expense_e1`).delete());
      await assertFails(
        db(key).doc(`${A}/dayCashCloses/d1_2026-12-13`).set({ distributorId: 'd1', counted: 5 }),
      );
    }
  });

  it('is read by its distributor and staff only', async () => {
    for (const path of ['cashbook/expense_e1', 'dayCashCloses/d1_2026-12-12']) {
      await assertSucceeds(db('distributorA1').doc(`${A}/${path}`).get());
      await assertSucceeds(db('ownerA').doc(`${A}/${path}`).get());
      await assertFails(db('distributorA2').doc(`${A}/${path}`).get());
      await assertFails(db('repA1').doc(`${A}/${path}`).get());
      await assertFails(db('storeA').doc(`${A}/${path}`).get());
    }
  });

  it('lets a distributor read a day close that does not exist yet, but only its own', async () => {
    const missing = `${A}/dayCashCloses/d1_2030-01-01`;
    await assertSucceeds(db('distributorA1').doc(missing).get());
    await assertSucceeds(db('ownerA').doc(missing).get());
    await assertFails(db('distributorA2').doc(missing).get());
    await assertFails(db('repA1').doc(missing).get());
  });
});
