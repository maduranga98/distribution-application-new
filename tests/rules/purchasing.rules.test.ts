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
const uid = USERS.ownerA.uid;

const supplier = (extra: Record<string, unknown> = {}) => ({
  name: 'Lanka Sugar',
  phone: '',
  email: '',
  address: '',
  vatNumber: '',
  paymentTermsDays: 30,
  notes: '',
  active: true,
  createdAt: stamp(),
  createdBy: uid,
  updatedAt: stamp(),
  updatedBy: uid,
  ...extra,
});

/** A supplier bill as receivePurchase writes it. */
const bill = {
  kind: 'expense',
  date: '2026-12-05',
  amount: 5_000,
  accountId: '',
  toAccountId: '',
  category: 'stock_purchase',
  payee: 'Lanka Sugar',
  note: 'PR-000001',
  vat: 0,
  dueDate: '2027-01-04',
  refId: '',
  reversesId: '',
  createdBy: uid,
};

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
    await db.doc(`${A}/companyAccounts/boc`).set({
      name: 'BOC',
      type: 'bank',
      openingBalance: 0,
      openingDate: '2026-12-01',
      active: true,
    });
    await db.doc(`${A}/companyEntries/pur_r1`).set({ ...bill, createdAt: new Date() });
  });
});

const db = (key: UserKey) => as(env, key).firestore();

describe('suppliers', () => {
  it('are written by owner and manager and never deleted', async () => {
    await assertSucceeds(db('ownerA').doc(`${A}/suppliers/s1`).set(supplier()));
    await assertSucceeds(db('storeA').doc(`${A}/suppliers/s1`).get());
    await assertFails(db('storeA').doc(`${A}/suppliers/s2`).set(supplier()));
    await assertFails(
      db('ownerA')
        .doc(`${A}/suppliers/s3`)
        .set(supplier({ balance: 1 })),
    );
    await assertFails(
      db('ownerA')
        .doc(`${A}/suppliers/s4`)
        .set(supplier({ paymentTermsDays: -1 })),
    );
    await assertFails(db('ownerA').doc(`${A}/suppliers/s1`).delete());
  });
});

describe('supplier bills in the accounts book', () => {
  const entry = (extra: Record<string, unknown>) => ({ ...bill, createdAt: stamp(), ...extra });

  it('are paid like any other bill', async () => {
    await assertSucceeds(
      db('ownerA')
        .doc(`${A}/companyEntries/pay_pur_r1`)
        .set(
          entry({
            kind: 'payment',
            accountId: 'boc',
            category: '',
            dueDate: '',
            refId: 'pur_r1',
          }),
        ),
    );
  });

  it('are not created or reversed by a client', async () => {
    await assertFails(db('ownerA').doc(`${A}/companyEntries/pur_r2`).set(entry({})));
    await assertFails(
      db('ownerA')
        .doc(`${A}/companyEntries/rev_pur_r1`)
        .set(entry({ amount: -5_000, reversesId: 'pur_r1' })),
    );
  });
});
