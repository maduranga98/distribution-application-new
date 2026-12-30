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
const MONTH = '2026-12';
const ID = `rep1_${MONTH}`;
const stamp = () => firebase.firestore.FieldValue.serverTimestamp();

function fresh(extra: Record<string, unknown> = {}) {
  return {
    distributorId: 'd1',
    repId: 'rep1',
    month: MONTH,
    salesTarget: 1_000_000,
    collectionTarget: 800_000,
    visitsTarget: 40,
    note: '',
    createdBy: USERS.ownerA.uid,
    createdAt: stamp(),
    ...extra,
  };
}

const target = (key: UserKey, id = ID) => as(env, key).firestore().doc(`${A}/targets/${id}`);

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
    await db.doc(`${A}/users/rep1`).set({ role: 'rep', distributorId: 'd1', active: true });
    await db.doc(`${A}/users/rep2`).set({ role: 'rep', distributorId: 'd2', active: true });
    await db.doc(`${A}/users/mgr`).set({ role: 'manager', active: true });
    await db.doc(`${A}/distributors/d1`).set({ name: 'D1' });
  });
});

async function seedTarget(): Promise<void> {
  await env.withSecurityRulesDisabled(async (context) => {
    await context.firestore().doc(`${A}/targets/${ID}`).set({
      distributorId: 'd1',
      repId: 'rep1',
      month: MONTH,
      salesTarget: 1_000_000,
      collectionTarget: 800_000,
      note: '',
      createdBy: 'dist-user-1',
      createdAt: new Date(),
    });
  });
}

describe('creating a target', () => {
  it.each(['ownerA', 'managerA'] as const)('lets %s set a rep target', async (key) => {
    await assertSucceeds(target(key).set(fresh({ createdBy: USERS[key].uid })));
  });

  it('allows the visits target to be left out', async () => {
    const { visitsTarget: _visits, ...rest } = fresh();
    void _visits;
    await assertSucceeds(target('ownerA').set(rest));
  });

  const distributorTarget = (extra: Record<string, unknown> = {}) => fresh({ repId: '', ...extra });

  it('takes a distributor target with the id dist_{distributorId}_{month}', async () => {
    await assertSucceeds(target('ownerA', `dist_d1_${MONTH}`).set(distributorTarget()));
    await assertSucceeds(
      target('ownerA', `dist_self_${MONTH}`).set(distributorTarget({ distributorId: 'self' })),
    );
    await assertFails(target('ownerA', `d1_${MONTH}`).set(distributorTarget()));
    await assertFails(
      target('ownerA', `dist_ghost_${MONTH}`).set(distributorTarget({ distributorId: 'ghost' })),
    );
  });

  it("refuses a rep under the wrong distributor, a non-rep and a rep that doesn't exist", async () => {
    await assertFails(target('ownerA', `rep2_${MONTH}`).set(fresh({ repId: 'rep2' })));
    await assertFails(target('ownerA', `mgr_${MONTH}`).set(fresh({ repId: 'mgr' })));
    await assertFails(target('ownerA', `ghost_${MONTH}`).set(fresh({ repId: 'ghost' })));
  });

  it('refuses a wrong id, a bad month, negative or float money, and extra fields', async () => {
    await assertFails(target('ownerA', 'whatever').set(fresh()));
    await assertFails(target('ownerA', 'rep1_2026-13').set(fresh({ month: '2026-13' })));
    await assertFails(target('ownerA').set(fresh({ salesTarget: -1 })));
    await assertFails(target('ownerA').set(fresh({ salesTarget: 10.5 })));
    await assertFails(target('ownerA').set(fresh({ collectionTarget: '5' })));
    await assertFails(target('ownerA').set(fresh({ balance: 5 })));
    await assertFails(target('ownerA').set(fresh({ createdBy: 'someone-else' })));
  });

  it.each(['distributorA1', 'storeA', 'repA1', 'ownerB'] as const)('refuses %s', async (key) => {
    await assertFails(target(key).set(fresh({ createdBy: USERS[key].uid })));
  });

  it('refuses a signed-out user', async () => {
    await assertFails(
      env.unauthenticatedContext().firestore().doc(`${A}/targets/${ID}`).set(fresh()),
    );
  });
});

describe('updating and deleting a target', () => {
  beforeEach(seedTarget);

  const change = (extra: Record<string, unknown>) => ({
    ...extra,
    updatedBy: USERS.ownerA.uid,
    updatedAt: stamp(),
  });

  it('lets the company change the amounts and the note', async () => {
    await assertSucceeds(
      target('ownerA').update(change({ salesTarget: 2_000_000, note: 'Festival month' })),
    );
  });

  it('never changes who the target is for', async () => {
    await assertFails(target('ownerA').update(change({ repId: 'rep2' })));
    await assertFails(target('ownerA').update(change({ month: '2027-01' })));
    await assertFails(target('ownerA').update(change({ distributorId: 'd2' })));
    await assertFails(target('ownerA').update(change({ createdBy: 'x' })));
  });

  it('refuses every other role', async () => {
    for (const key of ['distributorA1', 'storeA', 'repA1', 'ownerB'] as const) {
      await assertFails(target(key).update(change({ salesTarget: 1, updatedBy: USERS[key].uid })));
    }
  });

  it('refuses an update without the audit fields', async () => {
    await assertFails(target('ownerA').update({ salesTarget: 5 }));
  });

  it('refuses every delete', async () => {
    for (const key of ['distributorA1', 'ownerA', 'managerA'] as const) {
      await assertFails(target(key).delete());
    }
  });
});

describe('reading targets', () => {
  beforeEach(seedTarget);

  it('lets company staff, the distributor and that rep read, and nobody else', async () => {
    for (const key of ['ownerA', 'managerA', 'distributorA1', 'repA1'] as const) {
      await assertSucceeds(target(key).get());
    }
    for (const key of ['distributorA2', 'storeA', 'ownerB'] as const) {
      await assertFails(target(key).get());
    }
    await assertFails(env.unauthenticatedContext().firestore().doc(`${A}/targets/${ID}`).get());
  });

  it("refuses listings without the caller's own filters", async () => {
    const list = (key: UserKey) => as(env, key).firestore().collection(`${A}/targets`);
    await assertFails(list('distributorA1').get());
    await assertSucceeds(list('distributorA1').where('distributorId', '==', 'd1').get());
    await assertFails(list('repA1').where('distributorId', '==', 'd1').get());
    await assertSucceeds(
      list('repA1')
        .where('distributorId', '==', 'd1')
        .where('repId', '==', USERS.repA1.uid)
        .where('month', '==', MONTH)
        .get(),
    );
  });
});
