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

const LINE = { productId: 'p1', name: 'Tea 400g', qty: 48, unitPrice: 10_000 };

function draft(uid: string, extra: Record<string, unknown> = {}) {
  return {
    date: '2026-12-12',
    distributorId: 'd1',
    vehicleId: 'v1',
    repId: 'rep1',
    status: 'draft',
    loadingNo: '',
    lines: [LINE],
    totalValue: 480_000,
    note: '',
    createdBy: uid,
    createdAt: stamp(),
    updatedAt: stamp(),
    ...extra,
  };
}

/** The fields a draft edit changes. */
const edit = (extra: Record<string, unknown> = {}) => ({
  lines: [{ ...LINE, qty: 24 }],
  totalValue: 240_000,
  updatedAt: stamp(),
  ...extra,
});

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
    const base = { ...draft('dist-user-1'), createdAt: new Date(), updatedAt: new Date() };
    await db.doc(`${A}/loadings/l-d1`).set(base);
    await db.doc(`${A}/loadings/l-d2`).set({ ...base, distributorId: 'd2', createdBy: 'dist-user-2' });
    await db.doc(`${A}/loadings/l-posted`).set({
      ...base,
      status: 'posted',
      loadingNo: 'LD-000001',
      postedBy: 'dist-user-1',
      postedAt: new Date(),
    });
    await db.doc(`${A}/loadings/l-cancelled`).set({
      ...base,
      status: 'cancelled',
      loadingNo: 'LD-000002',
      cancelReason: 'Mistake',
    });
  });
});

const loading = (key: UserKey, id: string) => as(env, key).firestore().doc(`${A}/loadings/${id}`);
const OTHERS: UserKey[] = ['ownerA', 'managerA', 'storeA', 'repA1'];

describe('reading loadings', () => {
  it('shows a distributor its own sheets, staff all, and nobody else any', async () => {
    await assertSucceeds(loading('distributorA1', 'l-d1').get());
    await assertSucceeds(loading('ownerA', 'l-d2').get());
    await assertSucceeds(loading('managerA', 'l-posted').get());
    await assertFails(loading('distributorA1', 'l-d2').get());
    await assertFails(loading('distributorA2', 'l-d1').get());
    await assertFails(loading('storeA', 'l-d1').get());
    await assertFails(loading('repA1', 'l-d1').get());
    await assertFails(loading('ownerB', 'l-d1').get());
  });
});

describe('creating a draft', () => {
  const uid = USERS.distributorA1.uid;

  it('lets a distributor create a draft for itself', async () => {
    await assertSucceeds(loading('distributorA1', 'new').set(draft(uid)));
  });

  it('lets nobody else create one', async () => {
    for (const key of OTHERS) {
      await assertFails(loading(key, `by-${key}`).set(draft(USERS[key].uid)));
    }
  });

  it('refuses a draft for another distributor', async () => {
    await assertFails(loading('distributorA1', 'x').set(draft(uid, { distributorId: 'd2' })));
    await assertFails(loading('distributorA2', 'y').set(draft(USERS.distributorA2.uid)));
  });

  it('refuses a status other than draft or a number from the client', async () => {
    for (const status of ['posted', 'cancelled', 'Draft', '']) {
      await assertFails(loading('distributorA1', `s-${status}`).set(draft(uid, { status })));
    }
    await assertFails(loading('distributorA1', 'n').set(draft(uid, { loadingNo: 'LD-000099' })));
  });

  it('refuses the fields only the functions write', async () => {
    await assertFails(loading('distributorA1', 'a').set(draft(uid, { postedBy: uid })));
    await assertFails(loading('distributorA1', 'b').set(draft(uid, { postedAt: stamp() })));
    await assertFails(loading('distributorA1', 'c').set(draft(uid, { cancelReason: 'x' })));
    await assertFails(loading('distributorA1', 'd').set(draft(uid, { extra: 1 })));
  });

  it('checks the shape of the document', async () => {
    const bad: Record<string, unknown>[] = [
      { date: '12/12/2026' },
      { date: 20261212 },
      { vehicleId: '' },
      { vehicleId: 'v'.repeat(101) },
      { repId: 7 },
      { lines: [] },
      { lines: 'x' },
      { lines: Array.from({ length: 101 }, (_, i) => ({ ...LINE, productId: `p${i}` })) },
      { totalValue: -1 },
      { totalValue: 1.5 },
      { totalValue: '480000' },
      { note: 'x'.repeat(501) },
    ];
    for (const [index, extra] of bad.entries()) {
      await assertFails(loading('distributorA1', `bad-${index}`).set(draft(uid, extra)));
    }
  });

  it('requires the caller as creator and server timestamps', async () => {
    await assertFails(loading('distributorA1', 'who').set(draft('someone-else')));
    await assertFails(
      loading('distributorA1', 'when').set(draft(uid, { createdAt: new Date('2020-01-01') })),
    );
    await assertFails(
      loading('distributorA1', 'upd').set(draft(uid, { updatedAt: new Date('2020-01-01') })),
    );
  });
});

describe('editing a draft', () => {
  it('lets a distributor edit its own draft', async () => {
    await assertSucceeds(loading('distributorA1', 'l-d1').update(edit()));
    await assertSucceeds(loading('distributorA1', 'l-d1').update(edit({ note: 'Early start' })));
    await assertSucceeds(
      loading('distributorA1', 'l-d1').update(edit({ vehicleId: 'v2', repId: 'rep2' })),
    );
  });

  it("refuses to edit another distributor's draft", async () => {
    await assertFails(loading('distributorA1', 'l-d2').update(edit()));
    await assertFails(loading('distributorA2', 'l-d1').update(edit()));
  });

  it('refuses everybody else', async () => {
    for (const key of OTHERS) await assertFails(loading(key, 'l-d1').update(edit()));
  });

  it('can never change the status or the number', async () => {
    for (const status of ['posted', 'cancelled']) {
      await assertFails(loading('distributorA1', 'l-d1').update(edit({ status })));
    }
    await assertFails(loading('distributorA1', 'l-d1').update(edit({ loadingNo: 'LD-000050' })));
    await assertFails(loading('distributorA1', 'l-d1').update(edit({ postedBy: 'dist-user-1' })));
    await assertFails(loading('distributorA1', 'l-d1').update(edit({ postedAt: stamp() })));
    await assertFails(loading('distributorA1', 'l-d1').update(edit({ cancelReason: 'x' })));
  });

  it('cannot hand the draft to another distributor or change who made it', async () => {
    await assertFails(loading('distributorA1', 'l-d1').update(edit({ distributorId: 'd2' })));
    await assertFails(loading('distributorA1', 'l-d1').update(edit({ createdBy: 'someone-else' })));
    await assertFails(loading('distributorA1', 'l-d1').update(edit({ createdAt: stamp() })));
  });

  it('stops once the loading is posted or cancelled', async () => {
    await assertFails(loading('distributorA1', 'l-posted').update(edit()));
    await assertFails(loading('distributorA1', 'l-cancelled').update(edit()));
    await assertFails(loading('ownerA', 'l-posted').update(edit()));
  });
});

describe('discarding a draft', () => {
  it('lets a distributor delete its own draft only', async () => {
    await assertSucceeds(loading('distributorA1', 'l-d1').delete());
    await assertFails(loading('distributorA1', 'l-d2').delete());
    for (const key of [...OTHERS, 'distributorA2' as UserKey]) {
      await assertFails(loading(key, 'l-d1').delete());
    }
  });

  it('never deletes a posted or cancelled loading', async () => {
    for (const key of ['distributorA1', 'ownerA', 'managerA'] as UserKey[]) {
      await assertFails(loading(key, 'l-posted').delete());
      await assertFails(loading(key, 'l-cancelled').delete());
    }
  });
});
