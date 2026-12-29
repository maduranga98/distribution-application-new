import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { COMPANY_A, USERS, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const PATH = `companies/${COMPANY_A}/productCostings/p1`;

beforeAll(async () => {
  env = await createEnv({ firestore: true });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

function costing(user: UserKey, extra: Record<string, unknown> = {}) {
  return {
    extrasQty: 40,
    extras: [{ kind: 'labour', label: 'Mixing', amount: 30000 }],
    wastageBp: 200,
    markupBp: 2500,
    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    updatedBy: USERS[user].uid,
    ...extra,
  };
}

const write = (user: UserKey, extra?: Record<string, unknown>) =>
  as(env, user).firestore().doc(PATH).set(costing(user, extra));

describe('product costings', () => {
  it('lets owner and manager save one', async () => {
    await assertSucceeds(write('ownerA'));
    await assertSucceeds(write('managerA'));
  });

  it('keeps everyone else out', async () => {
    for (const user of ['storeA', 'distributorA1', 'repA1', 'ownerB'] as const) {
      await assertFails(write(user));
      await assertFails(as(env, user).firestore().doc(PATH).get());
    }
  });

  it('refuses a manager whose profile has products switched off', async () => {
    const claims = { ...USERS.managerA.claims, off: ['products'] };
    const db = env.authenticatedContext(USERS.managerA.uid, claims).firestore();
    await assertFails(db.doc(PATH).set(costing('managerA')));
  });

  it('refuses a malformed costing and any delete', async () => {
    await assertFails(write('ownerA', { extrasQty: 0 }));
    await assertFails(write('ownerA', { markupBp: 1.5 }));
    await assertFails(write('ownerA', { surprise: true }));
    await assertFails(write('ownerA', { updatedBy: 'someone-else' }));
    await assertSucceeds(write('ownerA'));
    await assertFails(as(env, 'ownerA').firestore().doc(PATH).delete());
  });
});
