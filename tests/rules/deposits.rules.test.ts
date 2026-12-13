import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { COMPANY_A, COMPANY_B, as, createEnv, type UserKey } from './helpers';

const A = `companies/${COMPANY_A}`;
const B = `companies/${COMPANY_B}`;
const stamp = () => firebase.firestore.FieldValue.serverTimestamp();

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createEnv({ firestore: true });
});
afterAll(async () => {
  await env.cleanup();
});

const slip = (distributorId: string): Record<string, unknown> => ({
  depositNo: 'DEP-000001',
  distributorId,
  bankName: 'Sampath Bank',
  accountLast4: '4321',
  date: '2026-12-13',
  paymentIds: ['p1'],
  totalAmount: 100_000,
  chequeCount: 1,
  requestId: 'req-aaaaaaaa1',
  createdBy: 'dist-user-1',
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc(A).set({ name: 'A', active: true, settings: { mode: 'principal' } });
    await db.doc(B).set({ name: 'B', active: true, settings: { mode: 'principal' } });
    await db.doc(`${A}/chequeDeposits/s1`).set(slip('d1'));
    await db.doc(`${A}/chequeDeposits/s2`).set(slip('d2'));
    await db.doc(`${A}/payments/p1`).set({
      type: 'customer',
      partyId: 'c1',
      distributorId: 'd1',
      method: 'cheque',
      status: 'received',
      amount: 100_000,
      chequeDate: '2026-12-10',
    });
  });
});

const db = (key: UserKey) => as(env, key).firestore();
const WRITERS: UserKey[] = ['ownerA', 'managerA', 'storeA', 'distributorA1', 'repA1', 'ownerB'];

describe('chequeDeposits are written only by the callable', () => {
  it.each(WRITERS)('%s cannot create, change or delete a slip', async (key) => {
    await assertFails(
      db(key)
        .doc(`${A}/chequeDeposits/new`)
        .set({ ...slip('d1'), createdAt: stamp() }),
    );
    await assertFails(db(key).doc(`${A}/chequeDeposits/s1`).update({ totalAmount: 1 }));
    await assertFails(db(key).doc(`${A}/chequeDeposits/s1`).delete());
  });

  it('a distributor cannot stamp a cheque onto a slip or bank it from the client', async () => {
    await assertFails(
      db('distributorA1').doc(`${A}/payments/p1`).update({ chequeDepositId: 's1' }),
    );
    await assertFails(db('distributorA1').doc(`${A}/payments/p1`).update({ status: 'banked' }));
  });
});

describe('chequeDeposits are read within scope', () => {
  it('staff read every slip, a distributor only its own', async () => {
    await assertSucceeds(db('ownerA').doc(`${A}/chequeDeposits/s2`).get());
    await assertSucceeds(db('managerA').doc(`${A}/chequeDeposits/s1`).get());
    await assertSucceeds(db('distributorA1').doc(`${A}/chequeDeposits/s1`).get());
    await assertFails(db('distributorA1').doc(`${A}/chequeDeposits/s2`).get());
  });

  it('a scoped list works and an unscoped one is refused', async () => {
    await assertSucceeds(
      db('distributorA1')
        .collection(`${A}/chequeDeposits`)
        .where('distributorId', '==', 'd1')
        .get(),
    );
    await assertFails(db('distributorA1').collection(`${A}/chequeDeposits`).get());
  });

  it('another company reads nothing', async () => {
    await assertFails(db('ownerB').doc(`${A}/chequeDeposits/s1`).get());
  });
});
