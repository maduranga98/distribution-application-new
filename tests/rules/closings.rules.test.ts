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
const DATE = '2026-12-10';
const ID = `v1_${DATE}`;

const DECLARED = {
  stock: [{ productId: 'p1', qty: 5 }],
  cash: 10_000,
  cheques: 0,
  chequeCount: 0,
};

/** What the rep app writes: declared counts only. */
function submission(extra: Record<string, unknown> = {}) {
  return {
    distributorId: 'd1',
    vehicleId: 'v1',
    repId: USERS.repA1.uid,
    date: DATE,
    status: 'submitted',
    version: 1,
    declared: DECLARED,
    submittedBy: USERS.repA1.uid,
    submittedAt: stamp(),
    ...extra,
  };
}

/** A closing as the functions leave it after the trigger and a rejection. */
const STORED = {
  distributorId: 'd1',
  vehicleId: 'v1',
  repId: 'rep1',
  date: DATE,
  status: 'rejected',
  version: 1,
  declared: DECLARED,
  expected: { stock: [{ productId: 'p1', qty: 6 }], cash: 10_000, cheques: 0, chequeCount: 0 },
  expectedVersion: 1,
  differences: { stock: [{ productId: 'p1', qty: -1 }], cash: 0, cheques: 0 },
  reviewedBy: 'dist-user-1',
  reviewNote: 'Recount',
  submittedBy: 'rep1',
};

async function seed(): Promise<void> {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc(A).set({ name: 'A', settings: { mode: 'principal' } });
    await db.doc(`${A}/dayClosings/${ID}`).set(STORED);
    await db.doc(`${A}/dayClosings/v1_2026-12-09`).set({ ...STORED, status: 'submitted' });
    await db.doc(`${A}/dayClosings/v1_2026-12-08`).set({ ...STORED, status: 'approved' });
    await db
      .doc(`${A}/dayClosings/v9_${DATE}`)
      .set({ ...STORED, vehicleId: 'v9', repId: 'rep9', status: 'submitted' });
    await db
      .doc(`${A}/dayClosings/v2_${DATE}`)
      .set({ ...STORED, distributorId: 'd2', vehicleId: 'v2', repId: 'rep2' });
    await db
      .doc(`${A}/repShortages/s1`)
      .set({ distributorId: 'd1', repId: 'rep1', status: 'open' });
  });
}

beforeAll(async () => {
  env = await createEnv({ firestore: true });
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(seed);

const rep = () => as(env, 'repA1').firestore();

describe('a rep submits a closing', () => {
  it('creates its own vehicle’s closing as submitted, with declared fields only', async () => {
    await assertSucceeds(
      rep()
        .doc(`${A}/dayClosings/v1_2026-12-11`)
        .set(submission({ date: '2026-12-11' })),
    );
    await assertSucceeds(
      rep()
        .doc(`${A}/dayClosings/v1_2026-12-12`)
        .set(submission({ date: '2026-12-12', repNote: 'Rain, one shop closed' })),
    );
  });

  it('may only mark the day as ended, with nothing counted', async () => {
    const marked: Record<string, unknown> = submission({ date: '2026-12-11' });
    delete marked.declared;
    await assertSucceeds(rep().doc(`${A}/dayClosings/v1_2026-12-11`).set(marked));
  });

  it('can end the day again after a rejection, once the functions have written their figures', async () => {
    await env.withSecurityRulesDisabled((context) =>
      context
        .firestore()
        .doc(`${A}/dayClosings/${ID}`)
        .update({ summary: { bills: 1 }, counted: false }),
    );
    await assertSucceeds(
      rep().doc(`${A}/dayClosings/${ID}`).update({
        status: 'submitted',
        version: 2,
        declared: firebase.firestore.FieldValue.delete(),
        submittedBy: USERS.repA1.uid,
        submittedAt: stamp(),
      }),
    );
  });

  it('cannot set expected, differences, review fields or history', async () => {
    const forbidden: Record<string, unknown> = {
      expected: DECLARED,
      differences: { stock: [], cash: 0, cheques: 0 },
      expectedVersion: 1,
      expectedAt: stamp(),
      reviewedBy: 'x',
      reviewedAt: stamp(),
      reviewNote: 'fine',
      history: [],
      hasSurplus: false,
    };
    for (const [key, value] of Object.entries(forbidden)) {
      await assertFails(
        rep()
          .doc(`${A}/dayClosings/v1_2026-12-11`)
          .set(submission({ date: '2026-12-11', [key]: value })),
      );
    }
  });

  it('cannot close another vehicle, as another rep, or for another distributor', async () => {
    await assertFails(
      rep()
        .doc(`${A}/dayClosings/v9_${DATE}`)
        .set(submission({ vehicleId: 'v9', date: DATE })),
    );
    await assertFails(
      rep()
        .doc(`${A}/dayClosings/v1_2026-12-11`)
        .set(submission({ date: '2026-12-11', repId: 'rep2' })),
    );
    await assertFails(
      rep()
        .doc(`${A}/dayClosings/v1_2026-12-11`)
        .set(submission({ date: '2026-12-11', submittedBy: 'rep2' })),
    );
    await assertFails(
      rep()
        .doc(`${A}/dayClosings/v1_2026-12-11`)
        .set(submission({ date: '2026-12-11', distributorId: 'd2' })),
    );
  });

  it('needs the id to be {vehicleId}_{date}', async () => {
    await assertFails(
      rep()
        .doc(`${A}/dayClosings/anything`)
        .set(submission({ date: '2026-12-11' })),
    );
    await assertFails(
      rep()
        .doc(`${A}/dayClosings/v1_2026-12-12`)
        .set(submission({ date: '2026-12-11' })),
    );
    await assertFails(
      rep()
        .doc(`${A}/dayClosings/v1_2026-13-40`)
        .set(submission({ date: '2026-13-40' })),
    );
  });

  it('must be submitted, version 1, with whole-number counts and a server timestamp', async () => {
    const at = (extra: Record<string, unknown>) =>
      rep()
        .doc(`${A}/dayClosings/v1_2026-12-11`)
        .set(submission({ date: '2026-12-11', ...extra }));
    await assertFails(at({ status: 'approved' }));
    await assertFails(at({ status: 'adjusted' }));
    await assertFails(at({ version: 2 }));
    await assertFails(at({ submittedAt: new Date() }));
    await assertFails(at({ declared: { ...DECLARED, cash: 10.5 } }));
    await assertFails(at({ declared: { ...DECLARED, cash: -1 } }));
    await assertFails(at({ declared: { ...DECLARED, extra: 1 } }));
    await assertFails(at({ declared: { ...DECLARED, stock: 'lots' } }));
  });

  it('cannot be done by another role', async () => {
    for (const key of [
      'ownerA',
      'managerA',
      'storeA',
      'distributorA1',
      'distributorA2',
    ] as UserKey[]) {
      await assertFails(
        as(env, key)
          .firestore()
          .doc(`${A}/dayClosings/v1_2026-12-11`)
          .set(submission({ date: '2026-12-11', submittedBy: USERS[key].uid })),
      );
    }
  });
});

describe('a rep cannot edit after submitting', () => {
  it('cannot change a submitted or approved closing', async () => {
    for (const id of ['v1_2026-12-09', 'v1_2026-12-08']) {
      await assertFails(
        rep()
          .doc(`${A}/dayClosings/${id}`)
          .update({ declared: { ...DECLARED, cash: 1 } }),
      );
      await assertFails(
        rep().doc(`${A}/dayClosings/${id}`).update({ status: 'submitted', version: 2 }),
      );
    }
  });

  it('can resubmit a rejected closing as a new version, with new counts', async () => {
    await assertSucceeds(
      rep()
        .doc(`${A}/dayClosings/${ID}`)
        .update({
          status: 'submitted',
          version: 2,
          declared: { ...DECLARED, cash: 9_000 },
          submittedBy: USERS.repA1.uid,
          submittedAt: stamp(),
        }),
    );
  });

  it('cannot resubmit without raising the version by one, or change anything else', async () => {
    const base = { status: 'submitted', submittedBy: USERS.repA1.uid, submittedAt: stamp() };
    const doc = () => rep().doc(`${A}/dayClosings/${ID}`);
    await assertFails(doc().update({ ...base, version: 1 }));
    await assertFails(doc().update({ ...base, version: 3 }));
    await assertFails(doc().update({ ...base, version: 2, expected: DECLARED }));
    await assertFails(
      doc().update({ ...base, version: 2, differences: { stock: [], cash: 0, cheques: 0 } }),
    );
    await assertFails(doc().update({ ...base, version: 2, reviewNote: '' }));
    await assertFails(doc().update({ ...base, version: 2, vehicleId: 'v9' }));
    await assertFails(doc().update({ ...base, version: 2, repId: 'rep2' }));
    await assertFails(doc().update({ version: 2, status: 'approved' }));
  });

  it('cannot resubmit another rep’s closing', async () => {
    await assertFails(
      rep().doc(`${A}/dayClosings/v9_${DATE}`).update({
        status: 'submitted',
        version: 2,
        submittedBy: USERS.repA1.uid,
        submittedAt: stamp(),
      }),
    );
  });

  it('cannot delete a closing', async () => {
    await assertFails(rep().doc(`${A}/dayClosings/${ID}`).delete());
  });
});

describe('staff and distributors do not write closings from the client', () => {
  it('refuses every update and delete, because approval goes through the functions', async () => {
    for (const key of [
      'ownerA',
      'managerA',
      'storeA',
      'distributorA1',
      'distributorA2',
    ] as UserKey[]) {
      const doc = as(env, key).firestore().doc(`${A}/dayClosings/v1_2026-12-09`);
      await assertFails(doc.update({ status: 'approved' }));
      await assertFails(doc.update({ reviewNote: 'ok' }));
      await assertFails(doc.delete());
    }
  });
});

describe('who reads a closing', () => {
  it('shows a rep only its own', async () => {
    await assertSucceeds(rep().doc(`${A}/dayClosings/${ID}`).get());
    await assertFails(rep().doc(`${A}/dayClosings/v9_${DATE}`).get());
  });

  it('shows a distributor only its own, and staff all', async () => {
    const d1 = as(env, 'distributorA1').firestore();
    await assertSucceeds(d1.doc(`${A}/dayClosings/${ID}`).get());
    await assertSucceeds(d1.doc(`${A}/dayClosings/v9_${DATE}`).get());
    await assertFails(d1.doc(`${A}/dayClosings/v2_${DATE}`).get());
    await assertFails(as(env, 'distributorA2').firestore().doc(`${A}/dayClosings/${ID}`).get());
    await assertSucceeds(as(env, 'ownerA').firestore().doc(`${A}/dayClosings/v2_${DATE}`).get());
    await assertSucceeds(as(env, 'managerA').firestore().doc(`${A}/dayClosings/${ID}`).get());
    await assertFails(as(env, 'storeA').firestore().doc(`${A}/dayClosings/${ID}`).get());
  });

  it('lets a distributor list only its own closings', async () => {
    const d1 = as(env, 'distributorA1').firestore();
    await assertSucceeds(
      d1.collection(`${A}/dayClosings`).where('distributorId', '==', 'd1').get(),
    );
    await assertFails(d1.collection(`${A}/dayClosings`).get());
  });
});

describe('shortages are read-only to clients', () => {
  it('lets a distributor of that shortage read it and nobody write it', async () => {
    await assertSucceeds(as(env, 'distributorA1').firestore().doc(`${A}/repShortages/s1`).get());
    await assertFails(as(env, 'distributorA2').firestore().doc(`${A}/repShortages/s1`).get());
    await assertFails(rep().doc(`${A}/repShortages/s1`).get());
    for (const key of ['ownerA', 'distributorA1', 'repA1'] as UserKey[]) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/repShortages/s1`).update({ status: 'waived' }));
      await assertFails(
        db.doc(`${A}/repShortages/new`).set({ distributorId: 'd1', status: 'open' }),
      );
    }
  });
});
