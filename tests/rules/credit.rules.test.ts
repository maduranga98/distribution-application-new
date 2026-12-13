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

async function seed(mode: 'warn' | 'block'): Promise<void> {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db
      .doc(A)
      .set({ name: 'A', active: true, settings: { mode: 'principal', creditLimitMode: mode } });
    await db.doc(B).set({ name: 'B', active: true, settings: { mode: 'principal' } });
    await db.doc(`${A}/customers/held`).set({
      distributorId: 'd1',
      name: 'Held shop',
      balance: 90000,
      creditHold: true,
      creditHoldReason: 'Cheque bounced',
    });
    await db.doc(`${A}/customers/free`).set({ distributorId: 'd1', name: 'Free shop', balance: 0 });
    await db.doc(`${A}/followUps/f1`).set(followUp({ createdBy: 'dist-user-1' }));
    await db.doc(`${A}/followUps/f-rep`).set(followUp({ createdBy: 'rep1' }));
    await db
      .doc(`${A}/followUps/f-d2`)
      .set(followUp({ distributorId: 'd2', createdBy: 'dist-user-2' }));
  });
}

function followUp(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    distributorId: 'd1',
    customerId: 'held',
    type: 'call',
    status: 'open',
    dueDate: '2026-12-13',
    note: 'Ring about the cheque',
    createdBy: 'dist-user-1',
    ...over,
  };
}

function sale(customerId: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'sale',
    customerId,
    distributorId: 'd1',
    repId: 'rep1',
    total: 100000,
    paidAmount: 0,
    paymentType: 'credit',
    createdBy: 'rep1',
    createdAt: stamp(),
    ...over,
  };
}

const db = (key: UserKey) => as(env, key).firestore();

describe('customers: the hold fields are never client-written', () => {
  beforeEach(() => seed('warn'));

  it.each<UserKey>(['ownerA', 'managerA', 'distributorA1'])(
    '%s cannot set or clear a hold',
    async (key) => {
      await assertFails(db(key).doc(`${A}/customers/free`).update({ creditHold: true }));
      await assertFails(db(key).doc(`${A}/customers/held`).update({ creditHold: false }));
      await assertFails(db(key).doc(`${A}/customers/held`).update({ creditHoldReason: 'x' }));
      await assertFails(db(key).doc(`${A}/customers/held`).update({ creditHoldBy: key }));
      await assertFails(db(key).doc(`${A}/customers/held`).update({ creditHoldAt: stamp() }));
    },
  );

  it('cannot create a shop that is already on hold', async () => {
    await assertFails(
      db('distributorA1')
        .doc(`${A}/customers/new`)
        .set({ distributorId: 'd1', name: 'N', creditHold: true }),
    );
  });

  it('still lets the distributor edit the rest of the shop', async () => {
    await assertSucceeds(
      db('distributorA1').doc(`${A}/customers/held`).update({ notes: 'Call first' }),
    );
  });
});

describe('invoices to a shop on hold, creditLimitMode block', () => {
  beforeEach(() => seed('block'));

  it('refuses a credit sale', async () => {
    await assertFails(db('repA1').doc(`${A}/invoices/i1`).set(sale('held')));
    const byDistributor: Record<string, unknown> = {
      ...sale('held', { createdBy: 'dist-user-1' }),
    };
    delete byDistributor.repId;
    await assertFails(db('distributorA1').doc(`${A}/invoices/i1`).set(byDistributor));
  });

  it('refuses a credit sale even with an override reason', async () => {
    await assertFails(
      db('repA1')
        .doc(`${A}/invoices/i1`)
        .set(sale('held', { creditOverride: { reason: 'owner said yes' } })),
    );
  });

  it('refuses an untyped sale that is not paid in full', async () => {
    const untyped: Record<string, unknown> = { ...sale('held', { paidAmount: 100 }) };
    delete untyped.paymentType;
    await assertFails(db('repA1').doc(`${A}/invoices/i1`).set(untyped));
  });

  it('allows a cash sale', async () => {
    await assertSucceeds(
      db('repA1')
        .doc(`${A}/invoices/i1`)
        .set(sale('held', { paymentType: 'cash', paidAmount: 100000 })),
    );
  });

  it('allows a return', async () => {
    await assertSucceeds(
      db('repA1')
        .doc(`${A}/invoices/i1`)
        .set(sale('held', { type: 'return' })),
    );
  });

  it('allows a credit sale to a shop that is not held', async () => {
    await assertSucceeds(db('repA1').doc(`${A}/invoices/i1`).set(sale('free')));
  });
});

describe('invoices to a shop on hold, creditLimitMode warn', () => {
  beforeEach(() => seed('warn'));

  it('refuses a credit sale without an override', async () => {
    await assertFails(db('repA1').doc(`${A}/invoices/i1`).set(sale('held')));
    await assertFails(
      db('repA1')
        .doc(`${A}/invoices/i1`)
        .set(sale('held', { creditOverride: { reason: '   ' } })),
    );
  });

  it('allows a credit sale that carries an override reason', async () => {
    await assertSucceeds(
      db('repA1')
        .doc(`${A}/invoices/i1`)
        .set(sale('held', { creditOverride: { reason: 'Shop paid at the counter' } })),
    );
  });

  it('allows a cash sale without one', async () => {
    await assertSucceeds(
      db('repA1')
        .doc(`${A}/invoices/i1`)
        .set(sale('held', { paymentType: 'cash', paidAmount: 100000 })),
    );
  });
});

describe('followUps are scoped to the distributor', () => {
  beforeEach(() => seed('warn'));

  it('lets a distributor create and update its own', async () => {
    await assertSucceeds(db('distributorA1').doc(`${A}/followUps/new`).set(followUp()));
    await assertSucceeds(db('distributorA1').doc(`${A}/followUps/f1`).update({ status: 'done' }));
    await assertSucceeds(
      db('distributorA1').doc(`${A}/followUps/f1`).update({ note: 'Paid half' }),
    );
  });

  it('lets a promise carry an amount, a date and the balance it started from', async () => {
    await assertSucceeds(
      db('distributorA1')
        .doc(`${A}/followUps/promise`)
        .set(
          followUp({
            type: 'promise',
            promisedAmount: 50000,
            promisedDate: '2026-12-20',
            balanceAtPromise: 90000,
          }),
        ),
    );
  });

  it('refuses a promise without a date or a starting balance', async () => {
    await assertFails(
      db('distributorA1')
        .doc(`${A}/followUps/p1`)
        .set(followUp({ type: 'promise', balanceAtPromise: 1 })),
    );
    await assertFails(
      db('distributorA1')
        .doc(`${A}/followUps/p2`)
        .set(followUp({ type: 'promise', promisedDate: '2026-12-20' })),
    );
  });

  it('refuses a distributor writing for another distributor', async () => {
    await assertFails(db('distributorA2').doc(`${A}/followUps/new`).set(followUp()));
    await assertFails(db('distributorA2').doc(`${A}/followUps/f1`).update({ status: 'done' }));
    await assertFails(db('distributorA1').doc(`${A}/followUps/f-d2`).update({ status: 'done' }));
    await assertFails(db('distributorA2').doc(`${A}/followUps/f1`).get());
  });

  it('refuses a document with an unknown field, a bad type or a bad date', async () => {
    await assertFails(
      db('distributorA1')
        .doc(`${A}/followUps/n1`)
        .set(followUp({ extra: 1 })),
    );
    await assertFails(
      db('distributorA1')
        .doc(`${A}/followUps/n2`)
        .set(followUp({ type: 'email' })),
    );
    await assertFails(
      db('distributorA1')
        .doc(`${A}/followUps/n3`)
        .set(followUp({ dueDate: 'tomorrow' })),
    );
    await assertFails(
      db('distributorA1')
        .doc(`${A}/followUps/n4`)
        .set(
          followUp({
            promisedAmount: 1.5,
            type: 'promise',
            promisedDate: '2026-12-20',
            balanceAtPromise: 1,
          }),
        ),
    );
  });

  it('never changes the shop, the distributor, the creator or the type', async () => {
    await assertFails(db('ownerA').doc(`${A}/followUps/f1`).update({ customerId: 'free' }));
    await assertFails(db('ownerA').doc(`${A}/followUps/f1`).update({ distributorId: 'd2' }));
    await assertFails(db('ownerA').doc(`${A}/followUps/f1`).update({ createdBy: 'owner-a' }));
    await assertFails(db('ownerA').doc(`${A}/followUps/f1`).update({ type: 'visit' }));
  });

  it('lets a rep create its own and update only its own', async () => {
    await assertSucceeds(
      db('repA1')
        .doc(`${A}/followUps/rep-new`)
        .set(followUp({ createdBy: 'rep1', type: 'visit' })),
    );
    await assertSucceeds(db('repA1').doc(`${A}/followUps/f-rep`).update({ status: 'done' }));
    await assertFails(db('repA1').doc(`${A}/followUps/f1`).update({ status: 'done' }));
    await assertFails(db('repA1').doc(`${A}/followUps/f1`).get());
    await assertSucceeds(db('repA1').doc(`${A}/followUps/f-rep`).get());
  });

  it('refuses a create that names someone else as the creator', async () => {
    await assertFails(
      db('distributorA1')
        .doc(`${A}/followUps/n5`)
        .set(followUp({ createdBy: 'owner-a' })),
    );
  });

  it('lets company staff work across distributors', async () => {
    await assertSucceeds(
      db('managerA')
        .doc(`${A}/followUps/m1`)
        .set(followUp({ createdBy: 'manager-a', distributorId: 'd2' })),
    );
    await assertSucceeds(db('ownerA').doc(`${A}/followUps/f-d2`).update({ status: 'done' }));
  });

  it('never deletes, and keeps other companies and the store out', async () => {
    await assertFails(db('ownerA').doc(`${A}/followUps/f1`).delete());
    await assertFails(db('distributorA1').doc(`${A}/followUps/f1`).delete());
    await assertFails(db('ownerB').doc(`${A}/followUps/f1`).get());
    await assertFails(
      db('storeA')
        .doc(`${A}/followUps/new`)
        .set(followUp({ createdBy: USERS.storeA.uid })),
    );
  });
});

describe('credit settings', () => {
  beforeEach(() => seed('warn'));

  it('accepts creditGraceDays within 0 to 365 and a reminder template, and refuses the rest', async () => {
    const ref = db('ownerA').doc(A);
    await assertSucceeds(ref.update({ 'settings.creditGraceDays': 7 }));
    await assertSucceeds(
      ref.update({ 'settings.smsCreditReminderTemplate': 'Hi {customerName}, {amount}' }),
    );
    await assertFails(ref.update({ 'settings.creditGraceDays': -1 }));
    await assertFails(ref.update({ 'settings.creditGraceDays': 366 }));
    await assertFails(ref.update({ 'settings.creditGraceDays': 1.5 }));
    await assertFails(ref.update({ 'settings.smsCreditReminderTemplate': 'x'.repeat(481) }));
  });
});
