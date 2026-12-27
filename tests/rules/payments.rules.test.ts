import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { COMPANY_A, COMPANY_B, USERS, as, createEnv, type UserKey } from './helpers';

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

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc(A).set({ name: 'A', active: true, settings: { mode: 'principal' } });
    await db.doc(B).set({ name: 'B', active: true, settings: { mode: 'principal' } });
    await db.doc(`${A}/payments/p-c1`).set({
      type: 'customer',
      partyId: 'c1',
      distributorId: 'd1',
      repId: 'rep1',
      amount: 1000,
      method: 'cash',
      status: 'received',
      createdBy: 'rep1',
    });
    await db.doc(`${A}/payments/p-c2`).set({
      type: 'customer',
      partyId: 'c2',
      distributorId: 'd2',
      repId: 'rep9',
      amount: 1000,
      method: 'cash',
      status: 'received',
      createdBy: 'rep9',
    });
    await db.doc(`${A}/payments/p-d1`).set({
      type: 'distributor',
      partyId: 'd1',
      distributorId: 'd1',
      amount: 5000,
      method: 'cash',
      status: 'received',
      createdBy: 'owner-a',
    });
    await db
      .doc(`${A}/financeProcessed/pay_p-c1`)
      .set({ status: 'applied', partyKey: 'customer:c1' });
    await db.doc(`${A}/balanceAdjustments/a1`).set({
      type: 'correction',
      partyType: 'distributor',
      partyId: 'd1',
      distributorId: 'd1',
      amount: 100,
      reason: 'x',
    });
  });
});

const payment = (user: UserKey, overrides: Record<string, unknown> = {}) => {
  const uid = USERS[user].uid;
  return {
    type: 'customer',
    partyId: 'c1',
    distributorId: 'd1',
    repId: uid,
    amount: 2500,
    method: 'cash',
    reference: '',
    chequeNo: '',
    chequeDate: '',
    bank: '',
    allocations: [{ invoiceId: 'i1', amount: 2500 }],
    receivedBy: uid,
    createdBy: uid,
    status: 'received',
    createdAt: stamp(),
    ...overrides,
  };
};

const distributorPayment = (user: UserKey, overrides: Record<string, unknown> = {}) =>
  payment(user, {
    type: 'distributor',
    partyId: 'd1',
    distributorId: 'd1',
    repId: undefined,
    ...overrides,
  });

function clean(data: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
}

describe('creating a payment', () => {
  it('lets a rep record a payment from a customer of its own distributor', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(db.doc(`${A}/payments/new`).set(payment('repA1')));
  });

  it('lets a rep post a cheque with its number, date and bank', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(
      db.doc(`${A}/payments/chq`).set(
        payment('repA1', {
          method: 'cheque',
          chequeNo: '000123',
          chequeDate: '2026-12-30',
          bank: 'Sampath',
          postDated: true,
        }),
      ),
    );
    await assertFails(
      db.doc(`${A}/payments/chq2`).set(payment('repA1', { method: 'cheque', chequeNo: '' })),
    );
    await assertFails(
      db
        .doc(`${A}/payments/chq3`)
        .set(payment('repA1', { method: 'cheque', chequeNo: '1', chequeDate: '30/12/2026' })),
    );
  });

  it('lets a rep stamp the business day of a payment, in YYYY-MM-DD form only', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(
      db.doc(`${A}/payments/dated`).set(payment('repA1', { date: '2026-12-27' })),
    );
    await assertFails(db.doc(`${A}/payments/bad`).set(payment('repA1', { date: '27/12/2026' })));
  });

  it('lets a distributor record a payment from its own customer only', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(
      db.doc(`${A}/payments/new`).set(clean(payment('distributorA1', { repId: undefined }))),
    );
    await assertFails(
      db
        .doc(`${A}/payments/other`)
        .set(clean(payment('distributorA1', { distributorId: 'd2', repId: undefined }))),
    );
  });

  it('lets owner and manager record a distributor payment, and nothing else', async () => {
    for (const user of ['ownerA', 'managerA'] as const) {
      const db = as(env, user).firestore();
      await assertSucceeds(db.doc(`${A}/payments/d-${user}`).set(clean(distributorPayment(user))));
      await assertFails(db.doc(`${A}/payments/c-${user}`).set(payment(user)));
    }
  });

  it('keeps a distributor, a store user and a rep from recording a payment to the company', async () => {
    for (const user of ['distributorA1', 'storeA', 'repA1'] as const) {
      const db = as(env, user).firestore();
      await assertFails(db.doc(`${A}/payments/x-${user}`).set(clean(distributorPayment(user))));
    }
    await assertFails(as(env, 'storeA').firestore().doc(`${A}/payments/s`).set(payment('storeA')));
  });

  it('refuses a rep posting for another rep, another distributor or another company', async () => {
    const db = as(env, 'repA1').firestore();
    await assertFails(db.doc(`${A}/payments/n1`).set(payment('repA1', { repId: 'rep9' })));
    await assertFails(db.doc(`${A}/payments/n2`).set(payment('repA1', { distributorId: 'd2' })));
    await assertFails(db.doc(`${B}/payments/n3`).set(payment('repA1')));
  });

  it('refuses a spoofed receiver, author or client timestamp', async () => {
    const db = as(env, 'repA1').firestore();
    await assertFails(db.doc(`${A}/payments/s1`).set(payment('repA1', { receivedBy: 'other' })));
    await assertFails(db.doc(`${A}/payments/s2`).set(payment('repA1', { createdBy: 'other' })));
    await assertFails(
      db.doc(`${A}/payments/s3`).set(payment('repA1', { createdAt: new Date('2020-01-01') })),
    );
  });

  it('refuses amounts that are not whole positive cents', async () => {
    const db = as(env, 'repA1').firestore();
    for (const [index, amount] of [0, -100, 10.5, '100', null].entries()) {
      await assertFails(db.doc(`${A}/payments/a${index}`).set(payment('repA1', { amount })));
    }
  });

  it('refuses a payment that starts in any status but received', async () => {
    const db = as(env, 'repA1').firestore();
    for (const status of ['banked', 'bounced', 'cancelled']) {
      await assertFails(db.doc(`${A}/payments/t-${status}`).set(payment('repA1', { status })));
    }
  });

  it('refuses an unknown method or party type, too many allocations and extra fields', async () => {
    const db = as(env, 'repA1').firestore();
    await assertFails(db.doc(`${A}/payments/m1`).set(payment('repA1', { method: 'card' })));
    await assertFails(db.doc(`${A}/payments/m2`).set(payment('repA1', { type: 'supplier' })));
    await assertFails(
      db.doc(`${A}/payments/m3`).set(
        payment('repA1', {
          allocations: Array.from({ length: 51 }, (_, i) => ({ invoiceId: `i${i}`, amount: 1 })),
        }),
      ),
    );
    await assertFails(db.doc(`${A}/payments/m4`).set(payment('repA1', { receiptNo: 'RC-000001' })));
    await assertFails(db.doc(`${A}/payments/m5`).set(payment('repA1', { balance: 5 })));
  });

  it('requires a distributor payment to name the distributor as its own party', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(
      db
        .doc(`${A}/payments/mismatch`)
        .set(clean(distributorPayment('ownerA', { distributorId: 'd2' }))),
    );
  });
});

describe('reading and changing payments', () => {
  it('lets staff read all, a distributor and rep only their own', async () => {
    await assertSucceeds(as(env, 'ownerA').firestore().doc(`${A}/payments/p-c2`).get());
    await assertSucceeds(as(env, 'distributorA1').firestore().doc(`${A}/payments/p-c1`).get());
    await assertSucceeds(as(env, 'distributorA1').firestore().doc(`${A}/payments/p-d1`).get());
    await assertFails(as(env, 'distributorA1').firestore().doc(`${A}/payments/p-c2`).get());
    await assertSucceeds(as(env, 'repA1').firestore().doc(`${A}/payments/p-c1`).get());
    await assertFails(as(env, 'repA1').firestore().doc(`${A}/payments/p-c2`).get());
    await assertFails(as(env, 'storeA').firestore().doc(`${A}/payments/p-c1`).get());
  });

  it('never lets a client update or delete a payment, whoever they are', async () => {
    for (const user of ['ownerA', 'managerA', 'distributorA1', 'repA1'] as const) {
      const db = as(env, user).firestore();
      await assertFails(db.doc(`${A}/payments/p-c1`).update({ status: 'banked' }));
      await assertFails(db.doc(`${A}/payments/p-c1`).update({ amount: 1 }));
      await assertFails(db.doc(`${A}/payments/p-c1`).delete());
    }
  });
});

const manual = (overrides: Record<string, unknown> = {}) => ({
  type: 'correction',
  partyType: 'distributor',
  partyId: 'd1',
  distributorId: 'd1',
  amount: -2500,
  date: '2026-12-12',
  reason: 'Duplicate bill DB-000007',
  createdBy: 'owner-a',
  createdAt: stamp(),
  ...overrides,
});

const manualCustomer = (overrides: Record<string, unknown> = {}) =>
  manual({ partyType: 'customer', partyId: 'c1', customerId: 'c1', ...overrides });

describe('manual balance adjustments', () => {
  it('lets the owner adjust a distributor or a customer, up or down', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertSucceeds(db.doc(`${A}/balanceAdjustments/m1`).set(manual()));
    await assertSucceeds(db.doc(`${A}/balanceAdjustments/m2`).set(manual({ amount: 9000 })));
    await assertSucceeds(db.doc(`${A}/balanceAdjustments/m3`).set(manualCustomer()));
    await assertSucceeds(
      db.doc(`${A}/balanceAdjustments/m4`).set(manual({ type: 'write_off', amount: -100 })),
    );
    await assertSucceeds(
      db.doc(`${A}/balanceAdjustments/m5`).set(manual({ type: 'opening', amount: 500000 })),
    );
  });

  it('is the owner’s alone', async () => {
    for (const user of ['managerA', 'distributorA1', 'storeA', 'repA1'] as const) {
      const db = as(env, user).firestore();
      await assertFails(
        db.doc(`${A}/balanceAdjustments/x-${user}`).set(manual({ createdBy: USERS[user].uid })),
      );
    }
  });

  it('needs a reason', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${A}/balanceAdjustments/r1`).set(manual({ reason: '' })));
    await assertFails(db.doc(`${A}/balanceAdjustments/r2`).set(manual({ reason: '   ' })));
    await assertFails(
      db.doc(`${A}/balanceAdjustments/r3`).set(clean(manual({ reason: undefined }))),
    );
    await assertFails(
      db.doc(`${A}/balanceAdjustments/r4`).set(manual({ reason: 'x'.repeat(201) })),
    );
  });

  it('refuses zero, fractional amounts, a positive write-off and unknown types', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${A}/balanceAdjustments/a1x`).set(manual({ amount: 0 })));
    await assertFails(db.doc(`${A}/balanceAdjustments/a2`).set(manual({ amount: 10.5 })));
    await assertFails(
      db.doc(`${A}/balanceAdjustments/a3`).set(manual({ type: 'write_off', amount: 100 })),
    );
    await assertFails(db.doc(`${A}/balanceAdjustments/a4`).set(manual({ type: 'payment' })));
    await assertFails(db.doc(`${A}/balanceAdjustments/a5`).set(manual({ date: '12/12/2026' })));
  });

  it('refuses a spoofed author, a client timestamp and a mismatched party', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${A}/balanceAdjustments/s1`).set(manual({ createdBy: 'someone' })));
    await assertFails(
      db.doc(`${A}/balanceAdjustments/s2`).set(manual({ createdAt: new Date('2020-01-01') })),
    );
    await assertFails(db.doc(`${A}/balanceAdjustments/s3`).set(manual({ distributorId: 'd2' })));
    await assertFails(
      db.doc(`${A}/balanceAdjustments/s4`).set(manualCustomer({ customerId: 'c2' })),
    );
    await assertFails(db.doc(`${A}/balanceAdjustments/s5`).set(manual({ balance: 5 })));
  });

  it('is append-only: nobody edits or deletes one', async () => {
    for (const user of ['ownerA', 'managerA'] as const) {
      const db = as(env, user).firestore();
      await assertFails(db.doc(`${A}/balanceAdjustments/a1`).update({ amount: 1 }));
      await assertFails(db.doc(`${A}/balanceAdjustments/a1`).delete());
    }
  });

  it('is readable by staff and by the distributor it concerns', async () => {
    await assertSucceeds(as(env, 'ownerA').firestore().doc(`${A}/balanceAdjustments/a1`).get());
    await assertSucceeds(
      as(env, 'distributorA1').firestore().doc(`${A}/balanceAdjustments/a1`).get(),
    );
    await assertFails(as(env, 'distributorA2').firestore().doc(`${A}/balanceAdjustments/a1`).get());
  });
});

describe('finance markers', () => {
  it('are readable by staff and never writable', async () => {
    await assertSucceeds(as(env, 'ownerA').firestore().doc(`${A}/financeProcessed/pay_p-c1`).get());
    await assertSucceeds(
      as(env, 'managerA').firestore().doc(`${A}/financeProcessed/pay_p-c1`).get(),
    );
    await assertFails(
      as(env, 'distributorA1').firestore().doc(`${A}/financeProcessed/pay_p-c1`).get(),
    );
    for (const user of ['ownerA', 'managerA', 'distributorA1', 'repA1'] as const) {
      const db = as(env, user).firestore();
      await assertFails(db.doc(`${A}/financeProcessed/pay_new`).set({ status: 'applied' }));
      await assertFails(db.doc(`${A}/financeProcessed/pay_p-c1`).update({ status: 'ignored' }));
    }
  });
});
