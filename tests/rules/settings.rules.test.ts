import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { COMPANY_A, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;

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
    await db.doc(A).set({
      name: 'Company A',
      mode: 'principal',
      invoicePrefix: 'INV',
      settings: { mode: 'principal', vatRate: 18, smsSenderId: 'ACME' },
    });
    await db.doc(`${A}/counters/order`).set({ value: 4 });
  });
});

const serverTime = () => firebase.firestore.FieldValue.serverTimestamp();

function entry(uid: string, role: string, overrides: Record<string, unknown> = {}) {
  return {
    at: serverTime(),
    what: 'settings.sales',
    who: { uid, email: '', name: '', role },
    old: { vatRate: 18 },
    new: { vatRate: 15 },
    ...overrides,
  };
}

describe('company settings', () => {
  it('lets owners and managers update editable settings', async () => {
    for (const key of ['ownerA', 'managerA'] as UserKey[]) {
      await assertSucceeds(
        as(env, key).firestore().doc(A).update({ name: 'Acme Ltd', 'settings.vatRate': 15 }),
      );
    }
  });

  it('blocks other roles, other companies and signed-out users', async () => {
    for (const key of ['storeA', 'distributorA1', 'repA1', 'ownerB'] as UserKey[]) {
      await assertFails(as(env, key).firestore().doc(A).update({ 'settings.vatRate': 15 }));
    }
    await assertFails(env.unauthenticatedContext().firestore().doc(A).update({ name: 'x' }));
  });

  it('keeps mode, invoice prefix and SMS sender ID out of client reach', async () => {
    const owner = as(env, 'ownerA').firestore().doc(A);
    await assertFails(owner.update({ 'settings.mode': 'direct' }));
    await assertFails(owner.update({ mode: 'direct' }));
    await assertFails(owner.update({ invoicePrefix: 'X' }));
    await assertFails(owner.update({ 'settings.smsSenderId': 'EVIL' }));
  });

  it('lets the owner set the SMS cost per part', async () => {
    const owner = as(env, 'ownerA').firestore().doc(A);
    await assertSucceeds(owner.update({ 'settings.smsCostPerPart': 70 }));
  });

  it('rejects unknown settings keys and an empty name', async () => {
    const owner = as(env, 'ownerA').firestore().doc(A);
    await assertFails(owner.update({ 'settings.plan': 'free' }));
    await assertFails(owner.update({ name: '' }));
  });
});

describe('audit log', () => {
  it('is create-only for owners and managers', async () => {
    const ref = as(env, 'ownerA').firestore().doc(`${A}/auditLog/a1`);
    await assertSucceeds(ref.set(entry('owner-a', 'owner')));
    await assertFails(ref.update({ what: 'tampered' }));
    await assertFails(ref.delete());
    await assertSucceeds(ref.get());
  });

  it('must name the real caller, the real role and the server time', async () => {
    const ref = as(env, 'ownerA').firestore().doc(`${A}/auditLog/a2`);
    await assertFails(ref.set(entry('someone-else', 'owner')));
    await assertFails(ref.set(entry('owner-a', 'manager')));
    const stale = { at: firebase.firestore.Timestamp.fromMillis(1) };
    await assertFails(ref.set(entry('owner-a', 'owner', stale)));
  });

  it('is closed to other roles', async () => {
    const ref = as(env, 'storeA').firestore().doc(`${A}/auditLog/a3`);
    await assertFails(ref.set(entry('store-a', 'store')));
    await assertFails(ref.get());
  });
});

describe('counters', () => {
  it('are readable by staff and never writable by clients', async () => {
    const counter = (key: UserKey) => as(env, key).firestore().doc(`${A}/counters/order`);
    await assertSucceeds(counter('ownerA').get());
    await assertSucceeds(counter('managerA').get());
    await assertFails(counter('storeA').get());
    await assertFails(counter('repA1').get());
    await assertFails(counter('ownerA').set({ value: 0 }));
  });
});
