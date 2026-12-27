import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc(A).set({ name: 'A', active: true, settings: { mode: 'principal' } });
    await db.doc(B).set({ name: 'B', active: true, settings: { mode: 'principal' } });
    for (const [id, distributorId, code] of [
      ['c1', 'd1', 'S1'],
      ['c2', 'd2', 'S2'],
      ['c3', 'd1', 'S3'],
    ] as const) {
      await db.doc(`${A}/customers/${id}`).set({
        distributorId,
        code,
        name: `Shop ${id}`,
        nameLower: `shop ${id}`,
        active: true,
        balance: 1000,
        routeId: 'r1',
      });
    }
    await db
      .doc(`${B}/customers/cb1`)
      .set({ distributorId: 'd1', code: 'S1', name: 'Other tenant' });
    await db.doc(`${A}/customerRequests/q1`).set({
      status: 'pending_approval',
      distributorId: 'd1',
      repId: 'rep1',
      draft: { name: 'New Shop' },
    });
    await db.doc(`${A}/customerRequests/q2`).set({
      status: 'pending_approval',
      distributorId: 'd2',
      repId: 'rep-other',
      draft: { name: 'Other Shop' },
    });
    await db.doc(`${A}/balanceAdjustments/a1`).set({
      type: 'opening',
      customerId: 'c1',
      distributorId: 'd1',
      amount: 5000,
      date: '2026-12-01',
      note: '',
      createdBy: 'dist-user-1',
    });
    await db.doc(`${A}/balanceAdjustments/a2`).set({
      type: 'opening',
      customerId: 'c2',
      distributorId: 'd2',
      amount: 7000,
      date: '2026-12-01',
      note: '',
      createdBy: 'dist-user-2',
    });
  });
});

const ids = (snapshot: { docs: { id: string }[] }) => snapshot.docs.map((doc) => doc.id).sort();

describe('customers are scoped to their distributor', () => {
  it('lets a distributor list only its own customers, and only when the query says so', async () => {
    const db = as(env, 'distributorA1').firestore();
    const own = await assertSucceeds(
      db.collection(`${A}/customers`).where('distributorId', '==', 'd1').get(),
    );
    expect(ids(own)).toEqual(['c1', 'c3']);
    await assertFails(db.collection(`${A}/customers`).get());
    await assertFails(db.collection(`${A}/customers`).where('distributorId', '==', 'd2').get());
    await assertFails(
      db.collection(`${A}/customers`).where('distributorId', 'in', ['d1', 'd2']).get(),
    );
  });

  it('supports the paged list query: scoped, filtered and ordered by name', async () => {
    const db = as(env, 'distributorA1').firestore();
    const page = await assertSucceeds(
      db
        .collection(`${A}/customers`)
        .where('distributorId', '==', 'd1')
        .where('routeId', '==', 'r1')
        .orderBy('nameLower')
        .limit(51)
        .get(),
    );
    expect(ids(page)).toEqual(['c1', 'c3']);
  });

  it('refuses another distributor’s customer by id', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.doc(`${A}/customers/c1`).get());
    await assertFails(db.doc(`${A}/customers/c2`).get());
  });

  it('lets owner and manager read every customer in the company, never another company’s', async () => {
    for (const key of ['ownerA', 'managerA'] as UserKey[]) {
      const db = as(env, key).firestore();
      expect(ids(await assertSucceeds(db.collection(`${A}/customers`).get()))).toEqual([
        'c1',
        'c2',
        'c3',
      ]);
      await assertFails(db.doc(`${B}/customers/cb1`).get());
    }
    await assertFails(as(env, 'ownerB').firestore().doc(`${A}/customers/c1`).get());
  });

  it('lets a rep read only its own distributor’s customers', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(db.doc(`${A}/customers/c1`).get());
    await assertFails(db.doc(`${A}/customers/c2`).get());
  });

  it('keeps the store role out', async () => {
    await assertFails(as(env, 'storeA').firestore().doc(`${A}/customers/c1`).get());
  });
});

describe('customer writes', () => {
  it('lets a distributor create a customer for itself only', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(
      db.doc(`${A}/customers/new1`).set({ distributorId: 'd1', code: 'N1', name: 'New' }),
    );
    await assertFails(
      db.doc(`${A}/customers/new2`).set({ distributorId: 'd2', code: 'N2', name: 'New' }),
    );
  });

  it('never lets a client write the derived balance or last bill date', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertFails(db.doc(`${A}/customers/c1`).update({ balance: 0 }));
    await assertFails(db.doc(`${A}/customers/c1`).update({ lastBillAt: stamp() }));
    await assertFails(
      db.doc(`${A}/customers/new3`).set({ distributorId: 'd1', name: 'x', balance: 5 }),
    );
    await assertFails(
      db.doc(`${A}/customers/new4`).set({ distributorId: 'd1', name: 'x', lastBillAt: stamp() }),
    );
  });

  it('never lets a client move a customer to another distributor', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertFails(db.doc(`${A}/customers/c1`).update({ distributorId: 'd2' }));
    await assertFails(
      as(env, 'managerA').firestore().doc(`${A}/customers/c1`).update({ distributorId: 'd2' }),
    );
  });

  it('lets a distributor edit, deactivate and merge its own customers but not another’s', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.doc(`${A}/customers/c1`).update({ name: 'Renamed', active: false }));
    await assertSucceeds(
      db.doc(`${A}/customers/c3`).update({
        mergedFrom: firebase.firestore.FieldValue.arrayUnion({
          id: 'c1',
          code: 'S1',
          name: 'Shop c1',
          at: '2026-12-11',
        }),
      }),
    );
    await assertSucceeds(db.doc(`${A}/customers/c1`).update({ mergedInto: 'c3' }));
    await assertFails(db.doc(`${A}/customers/c2`).update({ name: 'Hijacked' }));
  });

  it('never deletes a customer', async () => {
    await assertFails(as(env, 'distributorA1').firestore().doc(`${A}/customers/c1`).delete());
    await assertFails(as(env, 'ownerA').firestore().doc(`${A}/customers/c1`).delete());
  });

  it('keeps reps and the store role from writing customers', async () => {
    await assertFails(
      as(env, 'repA1').firestore().doc(`${A}/customers/x`).set({ distributorId: 'd1', name: 'x' }),
    );
    await assertFails(as(env, 'storeA').firestore().doc(`${A}/customers/c1`).update({ name: 'x' }));
  });
});

const request = (overrides: Record<string, unknown> = {}) => ({
  status: 'pending_approval',
  distributorId: 'd1',
  repId: 'rep1',
  createdBy: 'rep1',
  createdAt: stamp(),
  draft: { name: 'Field Shop', phones: ['+94771234567'] },
  ...overrides,
});

describe('the approval queue', () => {
  it('lets a rep create a pending request for its own distributor as itself', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(db.doc(`${A}/customerRequests/new`).set(request()));
    await assertFails(db.doc(`${A}/customerRequests/other`).set(request({ distributorId: 'd2' })));
    await assertFails(
      db.doc(`${A}/customerRequests/spoof`).set(request({ repId: 'someone-else' })),
    );
    await assertFails(
      db.doc(`${A}/customerRequests/spoof2`).set(request({ createdBy: 'someone-else' })),
    );
  });

  it('refuses a request that is already approved or carries review fields', async () => {
    const db = as(env, 'repA1').firestore();
    await assertFails(db.doc(`${A}/customerRequests/x1`).set(request({ status: 'approved' })));
    await assertFails(db.doc(`${A}/customerRequests/x2`).set(request({ customerId: 'c9' })));
    await assertFails(db.doc(`${A}/customerRequests/x3`).set(request({ draft: 'not a map' })));
  });

  it('lets the owning distributor and managers read requests; a rep only its own', async () => {
    const d1 = as(env, 'distributorA1').firestore();
    expect(
      ids(
        await assertSucceeds(
          d1.collection(`${A}/customerRequests`).where('distributorId', '==', 'd1').get(),
        ),
      ),
    ).toEqual(['q1']);
    await assertFails(d1.doc(`${A}/customerRequests/q2`).get());
    await assertFails(d1.collection(`${A}/customerRequests`).get());
    await assertSucceeds(as(env, 'managerA').firestore().collection(`${A}/customerRequests`).get());
    await assertSucceeds(as(env, 'repA1').firestore().doc(`${A}/customerRequests/q1`).get());
    await assertFails(as(env, 'repA1').firestore().doc(`${A}/customerRequests/q2`).get());
  });

  it('lets a distributor approve its own request with the customer it created', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(
      db.doc(`${A}/customerRequests/q1`).update({
        status: 'approved',
        customerId: 'new-customer',
        reviewedBy: 'dist-user-1',
        reviewedAt: stamp(),
      }),
    );
  });

  it('lets a manager reject with a reason but not without one', async () => {
    const db = as(env, 'managerA').firestore();
    await assertFails(
      db.doc(`${A}/customerRequests/q1`).update({
        status: 'rejected',
        reviewedBy: 'manager-a',
        reviewedAt: stamp(),
      }),
    );
    await assertFails(
      db.doc(`${A}/customerRequests/q1`).update({
        status: 'rejected',
        rejectReason: '   ',
        reviewedBy: 'manager-a',
        reviewedAt: stamp(),
      }),
    );
    await assertSucceeds(
      db.doc(`${A}/customerRequests/q1`).update({
        status: 'rejected',
        rejectReason: 'Duplicate shop',
        reviewedBy: 'manager-a',
        reviewedAt: stamp(),
      }),
    );
  });

  it('refuses another distributor’s approval, a rep, and approving without a customer', async () => {
    const approve = {
      status: 'approved',
      customerId: 'c-new',
      reviewedBy: 'dist-user-2',
      reviewedAt: stamp(),
    };
    await assertFails(
      as(env, 'distributorA2').firestore().doc(`${A}/customerRequests/q1`).update(approve),
    );
    await assertFails(
      as(env, 'repA1')
        .firestore()
        .doc(`${A}/customerRequests/q1`)
        .update({ ...approve, reviewedBy: 'rep1' }),
    );
    await assertFails(
      as(env, 'distributorA1')
        .firestore()
        .doc(`${A}/customerRequests/q1`)
        .update({ status: 'approved', reviewedBy: 'dist-user-1', reviewedAt: stamp() }),
    );
  });

  it('moves a request once and never edits its draft or deletes it', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertFails(db.doc(`${A}/customerRequests/q1`).update({ draft: { name: 'Edited' } }));
    await assertFails(db.doc(`${A}/customerRequests/q1`).delete());
    await env.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc(`${A}/customerRequests/q1`).update({ status: 'approved' });
    });
    await assertFails(
      db.doc(`${A}/customerRequests/q1`).update({
        status: 'rejected',
        rejectReason: 'Changed my mind',
        reviewedBy: 'dist-user-1',
        reviewedAt: stamp(),
      }),
    );
  });
});

const opening = (overrides: Record<string, unknown> = {}) => ({
  type: 'opening',
  customerId: 'c1',
  distributorId: 'd1',
  amount: 150000,
  date: '2026-12-11',
  note: 'Opening balance',
  createdBy: 'dist-user-1',
  createdAt: stamp(),
  ...overrides,
});

describe('opening balances', () => {
  it('lets a distributor record an opening balance for itself', async () => {
    await assertSucceeds(
      as(env, 'distributorA1').firestore().doc(`${A}/balanceAdjustments/new`).set(opening()),
    );
  });

  it('refuses anything but type opening, so it can never be a payment', async () => {
    const db = as(env, 'distributorA1').firestore();
    for (const type of ['payment', 'adjustment', 'writeoff']) {
      await assertFails(db.doc(`${A}/balanceAdjustments/t-${type}`).set(opening({ type })));
    }
  });

  it('refuses another distributor’s id, a spoofed author and a client timestamp', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertFails(db.doc(`${A}/balanceAdjustments/o1`).set(opening({ distributorId: 'd2' })));
    await assertFails(db.doc(`${A}/balanceAdjustments/o2`).set(opening({ createdBy: 'someone' })));
    await assertFails(
      db.doc(`${A}/balanceAdjustments/o3`).set(opening({ createdAt: new Date('2020-01-01') })),
    );
  });

  it('refuses a zero, fractional or non-numeric amount and a bad date', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertFails(db.doc(`${A}/balanceAdjustments/b1`).set(opening({ amount: 0 })));
    await assertFails(db.doc(`${A}/balanceAdjustments/b2`).set(opening({ amount: 10.5 })));
    await assertFails(db.doc(`${A}/balanceAdjustments/b3`).set(opening({ amount: '100' })));
    await assertFails(db.doc(`${A}/balanceAdjustments/b4`).set(opening({ date: '11/12/2026' })));
  });

  it('refuses extra fields such as a balance', async () => {
    await assertFails(
      as(env, 'distributorA1')
        .firestore()
        .doc(`${A}/balanceAdjustments/extra`)
        .set(opening({ balance: 1 })),
    );
  });

  it('is append-only', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertFails(db.doc(`${A}/balanceAdjustments/a1`).update({ amount: 1 }));
    await assertFails(db.doc(`${A}/balanceAdjustments/a1`).delete());
  });

  it('scopes reads to the distributor, with the company seeing all', async () => {
    const db = as(env, 'distributorA1').firestore();
    const own = await assertSucceeds(
      db
        .collection(`${A}/balanceAdjustments`)
        .where('distributorId', '==', 'd1')
        .where('customerId', '==', 'c1')
        .where('type', '==', 'opening')
        .get(),
    );
    expect(ids(own)).toEqual(['a1']);
    await assertFails(db.collection(`${A}/balanceAdjustments`).get());
    await assertFails(db.doc(`${A}/balanceAdjustments/a2`).get());
    expect(
      ids(
        await assertSucceeds(
          as(env, 'ownerA').firestore().collection(`${A}/balanceAdjustments`).get(),
        ),
      ),
    ).toEqual(['a1', 'a2']);
  });

  it('keeps reps and the store role from writing them', async () => {
    await assertFails(
      as(env, 'repA1')
        .firestore()
        .doc(`${A}/balanceAdjustments/r`)
        .set(opening({ createdBy: 'rep1' })),
    );
    await assertFails(
      as(env, 'storeA')
        .firestore()
        .doc(`${A}/balanceAdjustments/s`)
        .set(opening({ createdBy: 'store-a' })),
    );
  });
});

describe('ledger reads are scoped to the distributor', () => {
  it('lets a distributor query its customer’s bills only with its own distributorId', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await db.doc(`${A}/invoices/i1`).set({ distributorId: 'd1', customerId: 'c1', total: 100 });
      await db.doc(`${A}/invoices/i2`).set({ distributorId: 'd2', customerId: 'c2', total: 100 });
    });
    const db = as(env, 'distributorA1').firestore();
    const own = await assertSucceeds(
      db
        .collection(`${A}/invoices`)
        .where('distributorId', '==', 'd1')
        .where('customerId', '==', 'c1')
        .get(),
    );
    expect(ids(own)).toEqual(['i1']);
    await assertFails(db.collection(`${A}/invoices`).where('customerId', '==', 'c1').get());
    await assertFails(
      db
        .collection(`${A}/invoices`)
        .where('distributorId', '==', 'd2')
        .where('customerId', '==', 'c2')
        .get(),
    );
  });
});

describe('outlets a rep adds in the field', () => {
  const outlet = (user: UserKey, overrides: Record<string, unknown> = {}) => ({
    code: 'ABC-1A2B3C',
    name: 'Corner Shop',
    nameLower: 'corner shop',
    ownerName: '',
    phones: ['+94771234567'],
    address: '',
    area: '',
    latitude: 6.9,
    longitude: 79.8,
    routeId: '',
    repId: USERS[user].uid,
    priceListId: '',
    creditLimit: 0,
    creditDays: 14,
    customerType: 'retail',
    notes: '',
    active: true,
    distributorId: 'd1',
    createdBy: USERS[user].uid,
    updatedBy: USERS[user].uid,
    createdAt: stamp(),
    updatedAt: stamp(),
    ...overrides,
  });

  it('lets a rep create one for its own distributor and nothing wider', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(db.doc(`${A}/customers/n1`).set(outlet('repA1')));
    for (const [id, change] of Object.entries({
      other: { distributorId: 'd2' },
      spoof: { repId: 'someone-else' },
      balance: { balance: 0 },
      limit: { creditLimit: 5000 },
      prices: { priceListId: 'cheap' },
      extra: { creditHold: false },
    })) {
      await assertFails(db.doc(`${A}/customers/${id}`).set(outlet('repA1', change)));
    }
    await assertFails(db.doc(`${A}/customers/n1`).update({ name: 'Renamed' }));
  });

  const photo = (user: UserKey, overrides: Record<string, unknown> = {}) => ({
    distributorId: 'd1',
    repId: USERS[user].uid,
    image: 'data:image/jpeg;base64,abcd',
    createdBy: USERS[user].uid,
    createdAt: stamp(),
    ...overrides,
  });

  it('keeps an outlet photo write-once, small and inside the distributor', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(db.doc(`${A}/customerPhotos/n1`).set(photo('repA1')));
    await assertFails(db.doc(`${A}/customerPhotos/n1`).set(photo('repA1')));
    await assertFails(
      db.doc(`${A}/customerPhotos/n2`).set(photo('repA1', { image: 'https://example.com/x.jpg' })),
    );
    await assertFails(
      db
        .doc(`${A}/customerPhotos/n3`)
        .set(photo('repA1', { image: `data:image/jpeg;base64,${'a'.repeat(300_000)}` })),
    );
    await assertSucceeds(as(env, 'ownerA').firestore().doc(`${A}/customerPhotos/n1`).get());
    await assertSucceeds(db.doc(`${A}/customerPhotos/none`).get());
  });
});
