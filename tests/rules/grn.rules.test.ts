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

const LINE = {
  productId: 'p1',
  code: 'P1',
  name: 'Tea',
  packSize: 12,
  baseUnit: 'pcs',
  qtySent: 12,
  qtyReceived: null,
  unitPrice: 1000,
};

function draft(uid: string, extra: Record<string, unknown> = {}) {
  return {
    status: 'draft',
    distributorId: 'd1',
    fromStoreId: 's1',
    items: [LINE],
    notes: '',
    vehicleNo: 'WP CAB-1234',
    driverName: 'Nimal',
    createdBy: uid,
    createdAt: stamp(),
    updatedAt: stamp(),
    ...extra,
  };
}

async function seed(mode: 'principal' | 'direct'): Promise<void> {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc(A).set({ name: 'A', settings: { mode } });
    await db.doc(`${A}/grns/draft-d1`).set({
      status: 'draft',
      distributorId: 'd1',
      fromStoreId: 's1',
      items: [LINE],
      notes: '',
      vehicleNo: '',
      driverName: '',
      createdBy: 'owner-a',
    });
    for (const [id, status, distributorId] of [
      ['sent-d1', 'sent', 'd1'],
      ['approved-d1', 'approved', 'd1'],
      ['cancelled-d1', 'cancelled', 'd1'],
      ['sent-d2', 'sent', 'd2'],
    ] as const) {
      await db.doc(`${A}/grns/${id}`).set({
        status,
        distributorId,
        fromStoreId: 's1',
        grnNo: `GRN-${id}`,
        items: [LINE],
        createdBy: 'owner-a',
      });
    }
  });
}

beforeAll(async () => {
  env = await createEnv({ firestore: true });
});

afterAll(async () => {
  await env.cleanup();
});

describe('GRN rules (principal company)', () => {
  beforeEach(() => seed('principal'));

  const staff: UserKey[] = ['ownerA', 'managerA', 'storeA'];

  for (const key of staff) {
    it(`lets ${key} create a draft and edit it`, async () => {
      const db = as(env, key).firestore();
      await assertSucceeds(db.doc(`${A}/grns/new`).set(draft(USERS[key].uid)));
      await assertSucceeds(
        db.doc(`${A}/grns/new`).update({ notes: 'Fragile', updatedAt: stamp() }),
      );
    });
  }

  it('refuses a GRN created in any status but draft', async () => {
    const db = as(env, 'ownerA').firestore();
    for (const status of ['sent', 'approved', 'rejected', 'cancelled', 'pending']) {
      await assertFails(db.doc(`${A}/grns/x-${status}`).set(draft('owner-a', { status })));
    }
  });

  it('refuses server-owned fields on a draft', async () => {
    const db = as(env, 'ownerA').firestore();
    for (const extra of [
      { grnNo: 'GRN-000001' },
      { approvedBy: 'x' },
      { discrepancy: {} },
      { sentAt: stamp() },
    ]) {
      await assertFails(db.doc(`${A}/grns/x`).set(draft('owner-a', extra)));
    }
  });

  it('refuses an empty or oversized item list, and drafts made in someone else name', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${A}/grns/x`).set(draft('owner-a', { items: [] })));
    await assertFails(
      db
        .doc(`${A}/grns/x`)
        .set(draft('owner-a', { items: Array.from({ length: 51 }, () => LINE) })),
    );
    await assertFails(db.doc(`${A}/grns/x`).set(draft('someone-else')));
  });

  it('blocks every client status change and edits after the draft stage', async () => {
    const owner = as(env, 'ownerA').firestore();
    await assertFails(
      owner.doc(`${A}/grns/draft-d1`).update({ status: 'sent', updatedAt: stamp() }),
    );
    await assertFails(
      owner.doc(`${A}/grns/draft-d1`).update({ grnNo: 'GRN-000099', updatedAt: stamp() }),
    );
    await assertFails(owner.doc(`${A}/grns/sent-d1`).update({ notes: 'late', updatedAt: stamp() }));
    await assertFails(owner.doc(`${A}/grns/approved-d1`).update({ status: 'cancelled' }));
    await assertFails(owner.doc(`${A}/grns/draft-d1`).delete());
  });

  it('does not let a distributor create or edit GRNs in a principal company', async () => {
    // The rule is by distributorId; sendGrn refuses the distributor anyway. A draft it makes is
    // invisible to it, because a distributor reads only sent GRNs in principal mode.
    const dist = as(env, 'distributorA1').firestore();
    await assertSucceeds(dist.doc(`${A}/grns/own`).set(draft('dist-user-1')));
    await assertFails(dist.doc(`${A}/grns/own`).get());
    await assertFails(
      dist.doc(`${A}/grns/other`).set(draft('dist-user-1', { distributorId: 'd2' })),
    );
    await assertFails(dist.doc(`${A}/grns/sent-d1`).update({ notes: 'x', updatedAt: stamp() }));
  });

  it('shows a distributor only the sent GRNs of its own distributor', async () => {
    const d1 = as(env, 'distributorA1').firestore();
    await assertSucceeds(d1.doc(`${A}/grns/sent-d1`).get());
    await assertSucceeds(d1.doc(`${A}/grns/approved-d1`).get());
    await assertSucceeds(d1.doc(`${A}/grns/cancelled-d1`).get());
    await assertFails(d1.doc(`${A}/grns/draft-d1`).get());
    await assertFails(d1.doc(`${A}/grns/sent-d2`).get());
  });

  it('answers the distributor list query only when it is filtered to sent statuses', async () => {
    const d1 = as(env, 'distributorA1').firestore();
    const statuses = ['sent', 'approved', 'rejected', 'cancelled'];
    await assertSucceeds(
      d1
        .collection(`${A}/grns`)
        .where('distributorId', '==', 'd1')
        .where('status', 'in', statuses)
        .get(),
    );
    await assertFails(d1.collection(`${A}/grns`).where('distributorId', '==', 'd1').get());
    await assertFails(
      d1
        .collection(`${A}/grns`)
        .where('distributorId', '==', 'd2')
        .where('status', 'in', statuses)
        .get(),
    );
    await assertFails(d1.collection(`${A}/grns`).get());
  });

  it('lets company staff and the store keeper read every GRN, and nobody else', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA'] as UserKey[]) {
      await assertSucceeds(as(env, key).firestore().doc(`${A}/grns/draft-d1`).get());
    }
    await assertFails(as(env, 'repA1').firestore().doc(`${A}/grns/sent-d1`).get());
    await assertFails(as(env, 'ownerB').firestore().doc(`${A}/grns/sent-d1`).get());
  });
});

describe('GRN rules (direct company)', () => {
  beforeEach(() => seed('direct'));

  it('lets the distributor see its own drafts, and only its own', async () => {
    const d1 = as(env, 'distributorA1').firestore();
    await assertSucceeds(d1.doc(`${A}/grns/draft-d1`).get());
    await assertSucceeds(d1.collection(`${A}/grns`).where('distributorId', '==', 'd1').get());
    await assertFails(as(env, 'distributorA2').firestore().doc(`${A}/grns/draft-d1`).get());
  });

  it('lets the distributor create and edit its own draft', async () => {
    const d1 = as(env, 'distributorA1').firestore();
    await assertSucceeds(d1.doc(`${A}/grns/mine`).set(draft('dist-user-1')));
    await assertSucceeds(d1.doc(`${A}/grns/mine`).update({ notes: 'ok', updatedAt: stamp() }));
    await assertFails(d1.doc(`${A}/grns/mine`).update({ status: 'approved', updatedAt: stamp() }));
    await assertFails(d1.doc(`${A}/grns/mine`).update({ distributorId: 'd2', updatedAt: stamp() }));
  });
});
