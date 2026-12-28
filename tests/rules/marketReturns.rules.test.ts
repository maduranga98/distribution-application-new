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
const ID = 'MR-RVK-000001';

const LINE = {
  productId: 'p1',
  name: 'Tea 100g',
  qty: 10,
  reason: 'expired',
  unitCost: 8000,
  unitPrice: 10000,
};

/** What the rep app writes when it collects goods from a shop. */
function collected(extra: Record<string, unknown> = {}) {
  return {
    returnNo: ID,
    distributorId: 'd1',
    repId: USERS.repA1.uid,
    customerId: 'c1',
    date: '2026-12-10',
    vehicleId: 'v1',
    lines: [LINE],
    totalAtCost: 80000,
    totalAtPrice: 100000,
    status: 'collected',
    note: '',
    photoPaths: [],
    ...extra,
  };
}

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
    await db.doc(`${A}/marketReturns/existing`).set({ ...collected(), returnNo: 'existing' });
    await db.doc(`${A}/marketReturns/other`).set({
      ...collected(),
      returnNo: 'other',
      distributorId: 'd2',
    });
    await db.doc(`${A}/marketClaims/cl1`).set({
      claimNo: 'CL-000001',
      distributorId: 'd1',
      status: 'submitted',
      totalValue: 80000,
    });
    await db.doc(`${A}/marketClaims/cl2`).set({
      claimNo: 'CL-000002',
      distributorId: 'd2',
      status: 'submitted',
      totalValue: 1,
    });
  });
});

const rep = () => as(env, 'repA1').firestore();

describe('a rep recording a market return', () => {
  it('creates its own, as a collected fact', async () => {
    await assertSucceeds(rep().doc(`${A}/marketReturns/${ID}`).set(collected()));
  });

  it('may stamp createdAt with the server time', async () => {
    await assertSucceeds(
      rep()
        .doc(`${A}/marketReturns/${ID}`)
        .set(collected({ createdAt: stamp() })),
    );
  });

  it('may name the bill it was deducted on', async () => {
    await assertSucceeds(
      rep().doc(`${A}/marketReturns/${ID}`).set(collected({ billNo: 'RT-ABC-000001' })),
    );
  });

  it('cannot start in any status but collected', async () => {
    for (const status of ['received', 'inspected', 'claimed', 'settled']) {
      await assertFails(rep().doc(`${A}/marketReturns/${ID}`).set(collected({ status })));
    }
  });

  it('cannot write the fields only functions set', async () => {
    for (const extra of [
      { receivedQty: 10 },
      { creditTotal: 100000 },
      { creditNoteNo: 'CCN-000001' },
      { creditAppliedAt: stamp() },
      { claimId: 'x' },
      { shortLines: 0 },
    ]) {
      await assertFails(rep().doc(`${A}/marketReturns/${ID}`).set(collected(extra)));
    }
  });

  it('cannot name another rep, another distributor or a number that is not its id', async () => {
    await assertFails(
      rep()
        .doc(`${A}/marketReturns/${ID}`)
        .set(collected({ repId: 'someone' })),
    );
    await assertFails(
      rep()
        .doc(`${A}/marketReturns/${ID}`)
        .set(collected({ distributorId: 'd2' })),
    );
    await assertFails(rep().doc(`${A}/marketReturns/other-id`).set(collected()));
  });

  it('cannot send an empty, non-integer or malformed return', async () => {
    await assertFails(
      rep()
        .doc(`${A}/marketReturns/${ID}`)
        .set(collected({ lines: [] })),
    );
    await assertFails(
      rep()
        .doc(`${A}/marketReturns/${ID}`)
        .set(collected({ totalAtCost: 1.5 })),
    );
    await assertFails(
      rep()
        .doc(`${A}/marketReturns/${ID}`)
        .set(collected({ totalAtPrice: -1 })),
    );
    await assertFails(
      rep()
        .doc(`${A}/marketReturns/${ID}`)
        .set(collected({ date: 'today' })),
    );
    await assertFails(
      rep()
        .doc(`${A}/marketReturns/${ID}`)
        .set(collected({ customerId: '' })),
    );
  });

  it('can only create: no edit, no delete, and no reading back', async () => {
    await assertFails(rep().doc(`${A}/marketReturns/existing`).update({ status: 'received' }));
    await assertFails(rep().doc(`${A}/marketReturns/existing`).delete());
    await assertFails(rep().doc(`${A}/marketReturns/existing`).get());
  });
});

describe('everyone else and market returns', () => {
  const NOT_REPS: UserKey[] = ['ownerA', 'managerA', 'storeA', 'distributorA1', 'distributorA2'];

  it('refuses every client but a rep a create', async () => {
    for (const key of NOT_REPS) {
      await assertFails(
        as(env, key)
          .firestore()
          .doc(`${A}/marketReturns/${ID}`)
          .set(collected({ repId: USERS[key].uid })),
      );
    }
  });

  it('lets no client change status, received quantities or credit fields', async () => {
    for (const key of ['ownerA', 'managerA', 'distributorA1'] as UserKey[]) {
      const ref = as(env, key).firestore().doc(`${A}/marketReturns/existing`);
      await assertFails(ref.update({ status: 'received' }));
      await assertFails(ref.update({ lines: [{ ...LINE, receivedQty: 10 }] }));
      await assertFails(ref.update({ creditTotal: 5 }));
      await assertFails(ref.update({ creditAppliedAt: stamp() }));
      await assertFails(ref.delete());
    }
  });

  it('shows a distributor only its own returns and claims, and staff all', async () => {
    const own = as(env, 'distributorA1').firestore();
    await assertSucceeds(own.doc(`${A}/marketReturns/existing`).get());
    await assertFails(own.doc(`${A}/marketReturns/other`).get());
    await assertSucceeds(own.doc(`${A}/marketClaims/cl1`).get());
    await assertFails(own.doc(`${A}/marketClaims/cl2`).get());
    for (const key of ['ownerA', 'managerA'] as UserKey[]) {
      const db = as(env, key).firestore();
      await assertSucceeds(db.doc(`${A}/marketReturns/other`).get());
      await assertSucceeds(db.doc(`${A}/marketClaims/cl2`).get());
    }
    await assertFails(as(env, 'storeA').firestore().doc(`${A}/marketReturns/existing`).get());
    await assertFails(as(env, 'ownerB').firestore().doc(`${A}/marketReturns/existing`).get());
  });

  it('lets no client create or edit a claim', async () => {
    const claim = { claimNo: 'CL-000009', distributorId: 'd1', status: 'submitted', totalValue: 1 };
    for (const key of ['ownerA', 'managerA', 'distributorA1', 'repA1'] as UserKey[]) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/marketClaims/new-${key}`).set(claim));
      await assertFails(db.doc(`${A}/marketClaims/cl1`).update({ status: 'approved' }));
      await assertFails(db.doc(`${A}/marketClaims/cl1`).update({ approvedValue: 80000 }));
      await assertFails(db.doc(`${A}/marketClaims/cl1`).delete());
    }
  });
});

describe('credit notes are written only by functions', () => {
  const note = (over: Record<string, unknown> = {}) => ({
    type: 'credit_note',
    partyType: 'customer',
    partyId: 'c1',
    customerId: 'c1',
    distributorId: 'd1',
    amount: -50000,
    date: '2026-12-10',
    reason: 'Market return',
    createdBy: USERS.ownerA.uid,
    createdAt: stamp(),
    ...over,
  });

  it('refuses a client create of type credit_note from every role', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA', 'distributorA1', 'repA1'] as UserKey[]) {
      const db = as(env, key).firestore();
      await assertFails(
        db.doc(`${A}/balanceAdjustments/n-${key}`).set(note({ createdBy: USERS[key].uid })),
      );
      // The distributor's own shape, with the customer field the opening rule uses.
      await assertFails(
        db.doc(`${A}/balanceAdjustments/o-${key}`).set({
          type: 'credit_note',
          customerId: 'c1',
          distributorId: 'd1',
          amount: -50000,
          date: '2026-12-10',
          note: 'x',
          createdBy: USERS[key].uid,
          createdAt: stamp(),
        }),
      );
    }
  });

  it('refuses a credit note against a distributor too', async () => {
    const { customerId: _omitted, ...rest } = note({ partyType: 'distributor', partyId: 'd1' });
    void _omitted;
    await assertFails(as(env, 'ownerA').firestore().doc(`${A}/balanceAdjustments/dn`).set(rest));
  });

  it('still allows the types a person may post', async () => {
    await assertSucceeds(
      as(env, 'ownerA')
        .firestore()
        .doc(`${A}/balanceAdjustments/ok`)
        .set(note({ type: 'correction', amount: 100 })),
    );
  });
});
