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
    createdBy: 'dist-user-1',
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
  it('lets a distributor set a target for its own rep, with the id {repId}_{month}', async () => {
    await assertSucceeds(target('distributorA1').set(fresh()));
  });

  it('allows the visits target to be left out', async () => {
    const { visitsTarget: _visits, ...rest } = fresh();
    void _visits;
    await assertSucceeds(target('distributorA1').set(rest));
  });

  it('refuses a rep of another distributor, and a distributor naming another distributor', async () => {
    await assertFails(
      target('distributorA1', `rep2_${MONTH}`).set(fresh({ repId: 'rep2' })),
    );
    await assertFails(target('distributorA2').set(fresh()));
    await assertFails(target('distributorA2').set(fresh({ distributorId: 'd2' })));
  });

  it('refuses a user that is not a rep, and a rep that does not exist', async () => {
    await assertFails(target('distributorA1', `mgr_${MONTH}`).set(fresh({ repId: 'mgr' })));
    await assertFails(target('distributorA1', `ghost_${MONTH}`).set(fresh({ repId: 'ghost' })));
  });

  it('refuses a wrong id, a bad month, negative or float money, and extra fields', async () => {
    await assertFails(target('distributorA1', 'whatever').set(fresh()));
    await assertFails(target('distributorA1', 'rep1_2026-13').set(fresh({ month: '2026-13' })));
    await assertFails(target('distributorA1').set(fresh({ salesTarget: -1 })));
    await assertFails(target('distributorA1').set(fresh({ salesTarget: 10.5 })));
    await assertFails(target('distributorA1').set(fresh({ collectionTarget: '5' })));
    await assertFails(target('distributorA1').set(fresh({ balance: 5 })));
    await assertFails(target('distributorA1').set(fresh({ createdBy: 'someone-else' })));
  });

  it.each(['ownerA', 'managerA', 'storeA', 'repA1', 'ownerB'] as const)(
    'refuses %s',
    async (key) => {
      await assertFails(target(key).set(fresh()));
    },
  );

  it('refuses a signed-out user', async () => {
    await assertFails(env.unauthenticatedContext().firestore().doc(`${A}/targets/${ID}`).set(fresh()));
  });
});

describe('updating and deleting a target', () => {
  beforeEach(seedTarget);

  const change = (extra: Record<string, unknown>) => ({
    ...extra,
    updatedBy: 'dist-user-1',
    updatedAt: stamp(),
  });

  it('lets the distributor change the amounts and the note', async () => {
    await assertSucceeds(
      target('distributorA1').update(change({ salesTarget: 2_000_000, note: 'Festival month' })),
    );
  });

  it('never changes the owner of the target', async () => {
    await assertFails(target('distributorA1').update(change({ repId: 'rep2' })));
    await assertFails(target('distributorA1').update(change({ month: '2027-01' })));
    await assertFails(target('distributorA1').update(change({ distributorId: 'd2' })));
    await assertFails(target('distributorA1').update(change({ createdBy: 'x' })));
  });

  it("refuses another distributor's update and every other role", async () => {
    for (const key of ['distributorA2', 'ownerA', 'managerA', 'storeA', 'repA1', 'ownerB'] as const) {
      await assertFails(target(key).update(change({ salesTarget: 1 })));
    }
  });

  it('refuses an update without the audit fields', async () => {
    await assertFails(target('distributorA1').update({ salesTarget: 5 }));
  });

  it('refuses every delete', async () => {
    for (const key of ['distributorA1', 'ownerA', 'managerA'] as const) {
      await assertFails(target(key).delete());
    }
  });
});

describe('reading targets', () => {
  beforeEach(seedTarget);

  it('lets company staff and the distributor read, and nobody else', async () => {
    for (const key of ['ownerA', 'managerA', 'distributorA1'] as const) {
      await assertSucceeds(target(key).get());
    }
    for (const key of ['distributorA2', 'storeA', 'repA1', 'ownerB'] as const) {
      await assertFails(target(key).get());
    }
    await assertFails(env.unauthenticatedContext().firestore().doc(`${A}/targets/${ID}`).get());
  });

  it('refuses a distributor listing without its own id filter', async () => {
    await assertFails(as(env, 'distributorA1').firestore().collection(`${A}/targets`).get());
    await assertSucceeds(
      as(env, 'distributorA1')
        .firestore()
        .collection(`${A}/targets`)
        .where('distributorId', '==', 'd1')
        .get(),
    );
  });
});

void COMPANY_B;
