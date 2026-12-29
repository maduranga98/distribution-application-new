import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const serverTimestamp = () => firebase.firestore.FieldValue.serverTimestamp();
import { COMPANY_A, COMPANY_B, as, createEnv, type UserKey } from './helpers';

const A = `companies/${COMPANY_A}`;
const B = `companies/${COMPANY_B}`;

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

    const rep = (name: string, distributorId: string) => ({
      role: 'rep',
      displayName: name,
      distributorId,
      active: true,
    });
    await db.doc(`${A}/users/rep-1a`).set(rep('Rep 1a', 'd1'));
    await db.doc(`${A}/users/rep-1b`).set(rep('Rep 1b', 'd1'));
    await db.doc(`${A}/users/rep-2a`).set(rep('Rep 2a', 'd2'));
    await db.doc(`${A}/users/manager-a`).set({ role: 'manager', displayName: 'Manager' });
    await db.doc(`${B}/users/rep-b`).set(rep('Rep B', 'd1'));

    await db
      .doc(`${A}/vehicles/v-d1`)
      .set({ distributorId: 'd1', locationType: 'vehicle', locationId: 'v-d1', active: true });
    await db
      .doc(`${A}/vehicles/v-d2`)
      .set({ distributorId: 'd2', locationType: 'vehicle', locationId: 'v-d2', active: true });
    await db.doc(`${A}/routes/r-d1`).set({ distributorId: 'd1', name: 'R1', repIds: ['rep-1a'] });
    await db.doc(`${A}/routes/r-d2`).set({ distributorId: 'd2', name: 'R2', repIds: [] });
    await db.doc(`${A}/customers/c-d1`).set({ distributorId: 'd1', name: 'S1', routeId: 'r-d1' });
    await db.doc(`${A}/customers/c-d2`).set({ distributorId: 'd2', name: 'S2', routeId: 'r-d2' });

    for (const [repId, distributorId] of [
      ['rep-1a', 'd1'],
      ['rep-2a', 'd2'],
    ] as const) {
      const counter = `${A}/repCounters/${repId}`;
      await db.doc(counter).set({ repId, distributorId, lastEnd: 300, blockCount: 1 });
      await db
        .doc(`${counter}/blocks/b1`)
        .set({ repId, distributorId, start: 1, end: 300, status: 'active', deviceId: 'dev-1' });
      await db.doc(`${counter}/devices/dev-1`).set({ repId, distributorId, revoked: false });
    }
  });
});

const names = (snapshot: { docs: { id: string }[] }) => snapshot.docs.map((doc) => doc.id).sort();

describe('a distributor sees only its own distributor’s team', () => {
  it('lists only its own reps, and only when the query is scoped to it', async () => {
    const db = as(env, 'distributorA1').firestore();
    const own = await assertSucceeds(
      db
        .collection(`${A}/users`)
        .where('role', '==', 'rep')
        .where('distributorId', '==', 'd1')
        .get(),
    );
    expect(names(own)).toEqual(['rep-1a', 'rep-1b']);

    // Without the distributorId filter the query could return another distributor's reps.
    await assertFails(db.collection(`${A}/users`).where('role', '==', 'rep').get());
    await assertFails(db.collection(`${A}/users`).get());
    await assertFails(
      db
        .collection(`${A}/users`)
        .where('role', '==', 'rep')
        .where('distributorId', '==', 'd2')
        .get(),
    );
  });

  it('cannot read another distributor’s rep, or a manager, by id', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.doc(`${A}/users/rep-1a`).get());
    await assertFails(db.doc(`${A}/users/rep-2a`).get());
    await assertFails(db.doc(`${A}/users/manager-a`).get());
    await assertFails(db.doc(`${B}/users/rep-b`).get());
  });

  it('shows the second distributor its own reps only', async () => {
    const db = as(env, 'distributorA2').firestore();
    const own = await assertSucceeds(
      db.collection(`${A}/users`).where('distributorId', '==', 'd2').get(),
    );
    expect(names(own)).toEqual(['rep-2a']);
    await assertFails(db.collection(`${A}/users`).where('distributorId', '==', 'd1').get());
  });

  it('lets owners and managers see every rep in the company, and nothing from another company', async () => {
    for (const key of ['ownerA', 'managerA'] as UserKey[]) {
      const db = as(env, key).firestore();
      const reps = await assertSucceeds(
        db.collection(`${A}/users`).where('role', '==', 'rep').get(),
      );
      expect(names(reps)).toEqual(['rep-1a', 'rep-1b', 'rep-2a']);
      await assertFails(db.doc(`${B}/users/rep-b`).get());
    }
  });

  it('scopes vehicles, routes, invoice blocks and devices the same way', async () => {
    const db = as(env, 'distributorA1').firestore();
    for (const collection of ['vehicles', 'routes', 'repCounters']) {
      const own = await assertSucceeds(
        db.collection(`${A}/${collection}`).where('distributorId', '==', 'd1').get(),
      );
      expect(own.size).toBe(1);
      await assertFails(db.collection(`${A}/${collection}`).get());
      await assertFails(
        db.collection(`${A}/${collection}`).where('distributorId', '==', 'd2').get(),
      );
    }
    await assertSucceeds(
      db.collection(`${A}/repCounters/rep-1a/blocks`).where('distributorId', '==', 'd1').get(),
    );
    await assertFails(db.collection(`${A}/repCounters/rep-2a/blocks`).get());
    await assertFails(db.doc(`${A}/repCounters/rep-2a/devices/dev-1`).get());
    await assertSucceeds(db.doc(`${A}/repCounters/rep-1a/devices/dev-1`).get());
  });

  it('keeps reps and stores away from invoice blocks', async () => {
    for (const key of ['repA1', 'storeA'] as UserKey[]) {
      await assertFails(as(env, key).firestore().doc(`${A}/repCounters/rep-1a`).get());
    }
  });
});

describe('invoice blocks and devices are written by functions only', () => {
  it('refuses every client write', async () => {
    for (const key of ['ownerA', 'managerA', 'distributorA1', 'repA1'] as UserKey[]) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/repCounters/rep-1a`).update({ lastEnd: 0 }));
      await assertFails(db.doc(`${A}/repCounters/rep-1a/blocks/b1`).update({ status: 'void' }));
      await assertFails(db.doc(`${A}/repCounters/rep-1a/blocks/new`).set({ start: 1, end: 300 }));
      await assertFails(db.doc(`${A}/repCounters/rep-1a/devices/dev-1`).update({ revoked: true }));
      await assertFails(db.doc(`${A}/repCodes/ABC`).set({ uid: 'x' }));
      await assertFails(db.doc(`${A}/repCounters/rep-1a/blocks/b1`).delete());
    }
  });

  it('hides rep code reservations from everyone', async () => {
    await env.withSecurityRulesDisabled((context) =>
      context.firestore().doc(`${A}/repCodes/ABC`).set({ uid: 'rep-1a' }),
    );
    await assertFails(as(env, 'ownerA').firestore().doc(`${A}/repCodes/ABC`).get());
  });
});

describe('vehicles', () => {
  const vehicle = (distributorId: string, id: string) => ({
    distributorId,
    locationType: 'vehicle',
    locationId: id,
    registrationNo: 'WP CAB-1234',
    active: true,
  });

  it('are created as their own stock location', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertSucceeds(db.doc(`${A}/vehicles/new`).set(vehicle('d1', 'new')));
    await assertFails(db.doc(`${A}/vehicles/bad`).set(vehicle('d1', 'other-id')));
    await assertFails(
      db.doc(`${A}/vehicles/bad2`).set({ ...vehicle('d1', 'bad2'), locationType: 'store' }),
    );
  });

  it('are refused an id that starts with ret_, which names a market returns area', async () => {
    for (const key of ['ownerA', 'managerA', 'distributorA1'] as UserKey[]) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/vehicles/ret_d1`).set(vehicle('d1', 'ret_d1')));
      await assertFails(db.doc(`${A}/vehicles/ret_x`).set(vehicle('d1', 'ret_x')));
    }
    await assertSucceeds(
      as(env, 'ownerA').firestore().doc(`${A}/vehicles/retail`).set(vehicle('d1', 'retail')),
    );
  });

  it('let a distributor create and edit its own only', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.doc(`${A}/vehicles/mine`).set(vehicle('d1', 'mine')));
    await assertFails(db.doc(`${A}/vehicles/theirs`).set(vehicle('d2', 'theirs')));
    await assertSucceeds(db.doc(`${A}/vehicles/v-d1`).update({ registrationNo: 'NEW' }));
    await assertFails(db.doc(`${A}/vehicles/v-d2`).update({ registrationNo: 'NEW' }));
    await assertFails(db.doc(`${A}/vehicles/v-d1`).update({ distributorId: 'd2' }));
  });

  it('never take the assigned rep from a client', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${A}/vehicles/v-d1`).update({ repId: 'rep-1a' }));
    await assertFails(
      db.doc(`${A}/vehicles/with-rep`).set({ ...vehicle('d1', 'with-rep'), repId: 'x' }),
    );
    await assertFails(db.doc(`${A}/vehicles/v-d1`).delete());
  });

  it('are refused to stores and reps', async () => {
    for (const key of ['storeA', 'repA1'] as UserKey[]) {
      await assertFails(
        as(env, key).firestore().doc(`${A}/vehicles/v-d1`).update({ registrationNo: 'X' }),
      );
    }
  });
});

describe('routes', () => {
  it('let a distributor create and edit its own only', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(
      db.doc(`${A}/routes/new`).set({ distributorId: 'd1', name: 'N', repIds: [] }),
    );
    await assertFails(
      db.doc(`${A}/routes/foreign`).set({ distributorId: 'd2', name: 'N', repIds: [] }),
    );
    await assertSucceeds(db.doc(`${A}/routes/r-d1`).update({ repIds: ['rep-1a', 'rep-1b'] }));
    await assertFails(db.doc(`${A}/routes/r-d2`).update({ repIds: ['rep-1a'] }));
    await assertFails(db.doc(`${A}/routes/r-d1`).update({ distributorId: 'd2' }));
    await assertFails(db.doc(`${A}/routes/r-d1`).delete());
  });

  it('are readable by reps of the same distributor only', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(db.doc(`${A}/routes/r-d1`).get());
    await assertFails(db.doc(`${A}/routes/r-d2`).get());
  });

  it('let a distributor reorder only its own customers', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.doc(`${A}/customers/c-d1`).update({ routeOrder: 2 }));
    await assertFails(db.doc(`${A}/customers/c-d2`).update({ routeOrder: 2 }));
  });
});

describe('access profiles', () => {
  const restricted = (off: string[]) =>
    env
      .authenticatedContext('manager-a', { companyId: COMPANY_A, role: 'manager', off })
      .firestore();

  it('refuses writes in a switched-off area only', async () => {
    await assertFails(
      restricted(['products']).doc(`${A}/categories/c1`).set({ name: 'Drinks', active: true }),
    );
    await assertSucceeds(
      restricted(['finance']).doc(`${A}/categories/c1`).set({ name: 'Drinks', active: true }),
    );
    await assertFails(restricted(['reps']).doc(`${A}/routes/r-d1`).update({ name: 'R9' }));
    await assertSucceeds(restricted([]).doc(`${A}/routes/r-d1`).update({ name: 'R9' }));
  });

  it('keeps the company accounts from a manager without finance', async () => {
    const account = {
      name: 'Till',
      type: 'cash',
      openingBalance: 0,
      openingDate: '2026-12-01',
      active: true,
      createdBy: 'manager-a',
      createdAt: serverTimestamp(),
    };
    await assertFails(restricted(['finance']).doc(`${A}/companyAccounts/a1`).set(account));
    await assertSucceeds(restricted(['stock']).doc(`${A}/companyAccounts/a1`).set(account));
  });

  it('lets staff read profiles and nobody write them', async () => {
    await assertSucceeds(as(env, 'managerA').firestore().doc(`${A}/accessProfiles/p1`).get());
    await assertFails(as(env, 'storeA').firestore().doc(`${A}/accessProfiles/p1`).get());
    await assertFails(
      as(env, 'ownerA').firestore().doc(`${A}/accessProfiles/p1`).set({ name: 'x', off: [] }),
    );
  });
});
