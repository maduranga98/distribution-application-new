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

describe('a distributor editing its own contact details (distributor.updateContact)', () => {
  const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
  const own = () => as(env, 'distributorA1').firestore().doc(`${A}/distributors/d1`);
  const CONTACT = {
    phone: '+94771234567',
    smsNumber: '+94771234567',
    email: 'd1@example.com',
    address: '1 Main Street',
    notes: 'Closed on poya',
  };

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (const id of ['d1', 'd2']) {
        await db.doc(`${A}/distributors/${id}`).set({
          code: id.toUpperCase(),
          name: `Distributor ${id}`,
          ownerName: 'Owner',
          phone: '+94770000000',
          smsNumber: '+94770000000',
          email: '',
          address: '',
          notes: '',
          area: 'Kandy',
          vatNumber: 'V1',
          creditLimit: 500_000,
          tradeDiscountPercent: 5,
          paymentTermsDays: 30,
          balance: 12_000,
          active: true,
        });
      }
    });
  });

  it('allows the phone, alone or with updatedAt', async () => {
    await assertSucceeds(own().update({ phone: '+94771112233' }));
    await assertSucceeds(own().update({ phone: '+94771112244', updatedAt: stamp() }));
  });

  it('allows all five contact fields together with updatedAt', async () => {
    await assertSucceeds(own().update({ ...CONTACT, updatedAt: stamp() }));
  });

  it('allows each contact field on its own', async () => {
    for (const key of Object.keys(CONTACT) as (keyof typeof CONTACT)[]) {
      await assertSucceeds(own().update({ [key]: CONTACT[key] }));
    }
  });

  it('allows contact fields on a document that does not have them yet', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc(`${A}/distributors/d1`).set({ name: 'Bare', balance: 0 });
    });
    await assertSucceeds(own().update({ notes: 'First note' }));
  });

  it('refuses the credit limit, the balance and the other terms', async () => {
    for (const change of [
      { creditLimit: 99_999_999 },
      { creditLimit: 0 },
      { balance: 0 },
      { tradeDiscountPercent: 50 },
      { paymentTermsDays: 365 },
      { code: 'NEW' },
      { active: false },
      { isSelf: true },
    ]) {
      await assertFails(own().update(change));
    }
  });

  it('refuses a manager-only field: name, owner, area or VAT number', async () => {
    for (const change of [
      { name: 'Renamed' },
      { ownerName: 'Someone else' },
      { area: 'Galle' },
      { vatNumber: 'V2' },
      { updatedBy: 'dist-user-1' },
      { createdAt: stamp() },
    ]) {
      await assertFails(own().update(change));
    }
  });

  it('refuses a contact change that carries a forbidden field with it', async () => {
    await assertFails(own().update({ phone: '+94771112233', creditLimit: 1 }));
    await assertFails(own().update({ ...CONTACT, balance: 0, updatedAt: stamp() }));
  });

  it('refuses contact values that are not text', async () => {
    await assertFails(own().update({ phone: 771112233 }));
    await assertFails(own().update({ notes: { text: 'x' } }));
    await assertFails(own().update({ email: ['a@b.lk'] }));
  });

  it("refuses another distributor's document, both ways", async () => {
    const d2 = as(env, 'distributorA2').firestore().doc(`${A}/distributors/d1`);
    await assertFails(d2.update({ phone: '+94771112233' }));
    await assertFails(
      as(env, 'distributorA1')
        .firestore()
        .doc(`${A}/distributors/d2`)
        .update({ notes: 'mine now' }),
    );
  });

  it('refuses a rep of that distributor, store, signed-out and another company', async () => {
    for (const key of ['repA1', 'storeA', 'ownerB'] as UserKey[]) {
      await assertFails(
        as(env, key).firestore().doc(`${A}/distributors/d1`).update({ phone: '+94771112233' }),
      );
    }
    await assertFails(
      env
        .unauthenticatedContext()
        .firestore()
        .doc(`${A}/distributors/d1`)
        .update({ phone: '+94771112233' }),
    );
  });

  it('never lets a distributor create or delete a distributor document', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertFails(db.doc(`${A}/distributors/d9`).set({ name: 'x', phone: '+94771112233' }));
    await assertFails(db.doc(`${A}/distributors/d1`).set({ phone: '+94771112233' }));
    await assertFails(own().delete());
  });

  it('still lets staff change the terms, and still refuses staff the balance', async () => {
    const owner = as(env, 'ownerA').firestore().doc(`${A}/distributors/d1`);
    await assertSucceeds(owner.update({ creditLimit: 1_000_000, tradeDiscountPercent: 8 }));
    await assertFails(owner.update({ balance: 0 }));
  });

  it('accepts the audit entry a distributor writes for itself, and no other', async () => {
    const entry = (distributorId: string) => ({
      at: stamp(),
      what: 'distributor.update',
      who: { uid: 'dist-user-1', email: '', name: '', role: 'distributor' },
      old: { phone: '+94770000000' },
      new: { phone: '+94771112233' },
      distributorId,
      source: 'self',
    });
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.collection(`${A}/auditLog`).doc().set(entry('d1')));
    await assertFails(db.collection(`${A}/auditLog`).doc().set(entry('d2')));
  });

  it('commits the contact update and its audit entry as one batch', async () => {
    const db = as(env, 'distributorA1').firestore();
    const batch = db.batch();
    batch.update(db.doc(`${A}/distributors/d1`), {
      phone: '+94771112233',
      smsNumber: '+94771112233',
      updatedAt: stamp(),
    });
    batch.set(db.collection(`${A}/auditLog`).doc(), {
      at: stamp(),
      what: 'distributor.update',
      who: { uid: 'dist-user-1', email: '', name: '', role: 'distributor' },
      old: { phone: '+94770000000' },
      new: { phone: '+94771112233' },
      distributorId: 'd1',
      source: 'self',
    });
    await assertSucceeds(batch.commit());
  });
});
