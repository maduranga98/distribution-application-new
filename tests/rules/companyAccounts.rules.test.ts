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

const account = (extra: Record<string, unknown> = {}) => ({
  name: 'BOC',
  type: 'bank',
  openingBalance: 100_000,
  openingDate: '2026-12-01',
  active: true,
  createdBy: uid,
  createdAt: stamp(),
  ...extra,
});

const entry = (extra: Record<string, unknown> = {}) => ({
  kind: 'expense',
  date: '2026-12-05',
  amount: 5_000,
  accountId: '',
  toAccountId: '',
  category: 'rent',
  payee: 'Landlord',
  note: '',
  vat: 0,
  dueDate: '2026-12-31',
  refId: '',
  reversesId: '',
  createdBy: uid,
  createdAt: stamp(),
  ...extra,
});

const payment = (extra: Record<string, unknown> = {}) =>
  entry({ kind: 'payment', accountId: 'boc', category: '', dueDate: '', refId: 'e1', ...extra });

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
    await db.doc(`${A}/companyAccounts/boc`).set({ ...account(), createdAt: new Date() });
    await db.doc(`${A}/companyEntries/e1`).set({ ...entry(), createdAt: new Date() });
  });
});

const db = (key: UserKey) => as(env, key).firestore();
const write = (id: string, data: Record<string, unknown>, key: UserKey = 'ownerA') =>
  db(key).doc(`${A}/companyEntries/${id}`).set(data);

describe('company accounts', () => {
  it('are read and written by owner and manager only', async () => {
    await assertSucceeds(db('managerA').doc(`${A}/companyAccounts/boc`).get());
    await assertSucceeds(db('ownerA').doc(`${A}/companyAccounts/new`).set(account()));
    for (const key of ['storeA', 'distributorA1', 'repA1', 'ownerB'] as const) {
      await assertFails(db(key).doc(`${A}/companyAccounts/boc`).get());
      await assertFails(db(key).doc(`${A}/companyEntries/e1`).get());
      await assertFails(write('x', entry({ createdBy: USERS[key].uid }), key));
    }
  });

  it('keep their type and are never deleted', async () => {
    const ref = db('ownerA').doc(`${A}/companyAccounts/boc`);
    await assertSucceeds(ref.update({ active: false, updatedBy: uid, updatedAt: stamp() }));
    await assertFails(ref.update({ type: 'cash', updatedBy: uid }));
    await assertFails(ref.delete());
  });
});

describe('company entries', () => {
  it('take an expense to pay, and a transfer between two accounts', async () => {
    await assertSucceeds(write('new', entry()));
    await assertFails(write('t', entry({ kind: 'transfer', accountId: 'boc', category: '' })));
    await env.withSecurityRulesDisabled(async (context) => {
      await context
        .firestore()
        .doc(`${A}/companyAccounts/till`)
        .set(account({ type: 'cash' }));
    });
    await assertSucceeds(
      write('t', entry({ kind: 'transfer', accountId: 'boc', toAccountId: 'till', category: '' })),
    );
  });

  it('refuse bad amounts, unknown accounts and unpaid income', async () => {
    await assertFails(write('n', entry({ amount: -1 })));
    await assertFails(write('n', entry({ amount: 0 })));
    await assertFails(write('n', entry({ vat: 6_000 })));
    await assertFails(write('n', entry({ accountId: 'nope' })));
    await assertFails(write('n', entry({ kind: 'income', category: '' })));
  });

  it('are never edited or deleted', async () => {
    await assertFails(db('ownerA').doc(`${A}/companyEntries/e1`).update({ amount: 1 }));
    await assertFails(db('ownerA').doc(`${A}/companyEntries/e1`).delete());
  });

  it('pay an expense once, in full', async () => {
    await assertFails(write('pay_e1', payment({ amount: 4_000 })));
    await assertFails(write('other', payment()));
    await assertSucceeds(write('pay_e1', payment()));
    await assertFails(write('pay_e1', payment()));
  });

  it('reverse an entry exactly, once', async () => {
    const reversal = (extra: Record<string, unknown> = {}) =>
      entry({ amount: -5_000, reversesId: 'e1', ...extra });
    await assertFails(write('rev_e1', reversal({ amount: -4_000 })));
    await assertFails(write('rev_e1', reversal({ date: '2026-12-06' })));
    await assertSucceeds(write('rev_e1', reversal()));
    await assertFails(write('rev_e1', reversal()));
    await assertFails(write('pay_e1', payment()));
  });
});
