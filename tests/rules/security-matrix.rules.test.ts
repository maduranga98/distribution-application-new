/**
 * The security matrix: every collection, every role, read and write.
 *
 * MATRIX below is the single table behind docs/SECURITY.md. For each
 * collection it names who may read a sample document (d1 is the distributor the
 * sample belongs to) and whether any client may write it at all. The tests then
 * try every user, including a user of another company and a distributor of
 * another distributor, so a rule that is too open or too closed fails here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { COMPANY_A, COMPANY_B, USERS, as, createEnv, type UserKey } from './helpers';

let env: RulesTestEnvironment;
const A = `companies/${COMPANY_A}`;
const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
const now = () => firebase.firestore.Timestamp.now();

const EVERYONE_A: UserKey[] = [
  'ownerA',
  'managerA',
  'storeA',
  'distributorA1',
  'distributorA2',
  'repA1',
];
const ALL: UserKey[] = [...EVERYONE_A, 'ownerB'];

type Entry = {
  path: string;
  data: Record<string, unknown>;
  /** Users who may read it. Everyone else (other company included) must be refused. */
  readers: UserKey[];
  /** True when some client may create or update it; false when only Cloud Functions write it. */
  clientWritable: boolean;
};

const STAFF: UserKey[] = ['ownerA', 'managerA'];
const STAFF_STORE: UserKey[] = [...STAFF, 'storeA'];
const OF_D1: UserKey[] = [...STAFF, 'distributorA1'];

const MATRIX: Entry[] = [
  { path: '', data: { name: 'A', settings: {} }, readers: EVERYONE_A, clientWritable: true },
  {
    path: '/users/dist-user-1',
    data: { distributorId: 'd1', role: 'distributor' },
    readers: [...STAFF, 'distributorA1'],
    clientWritable: false,
  },
  {
    path: '/users/rep1',
    data: { distributorId: 'd1', role: 'rep' },
    readers: [...OF_D1, 'repA1'],
    clientWritable: false,
  },
  { path: '/products/p1', data: { name: 'P' }, readers: EVERYONE_A, clientWritable: true },
  {
    path: '/products/p1/priceHistory/h1',
    data: { at: new Date() },
    readers: STAFF,
    clientWritable: true,
  },
  {
    path: '/productCostings/p1',
    data: { extrasQty: 1 },
    readers: STAFF,
    clientWritable: true,
  },
  { path: '/suppliers/s1', data: { name: 'S' }, readers: STAFF_STORE, clientWritable: true },
  {
    path: '/purchaseOrders/o1',
    data: { poNo: 'PO-000001' },
    readers: STAFF_STORE,
    clientWritable: false,
  },
  {
    path: '/purchaseReceipts/r1',
    data: { receiptNo: 'PR-000001' },
    readers: STAFF_STORE,
    clientWritable: false,
  },
  {
    path: '/companyAccounts/a1',
    data: { name: 'A', type: 'cash' },
    readers: STAFF,
    clientWritable: true,
  },
  {
    path: '/companyEntries/e1',
    data: { kind: 'expense' },
    readers: STAFF,
    clientWritable: true,
  },
  { path: '/categories/c1', data: { name: 'C' }, readers: EVERYONE_A, clientWritable: true },
  { path: '/brands/b1', data: { name: 'B' }, readers: EVERYONE_A, clientWritable: true },
  { path: '/priceLists/pl1', data: { name: 'L' }, readers: EVERYONE_A, clientWritable: true },
  {
    path: '/priceLists/pl1/items/i1',
    data: { productId: 'p1' },
    readers: EVERYONE_A,
    clientWritable: true,
  },
  {
    path: '/priceLists/pl1/priceHistory/h1',
    data: { at: new Date() },
    readers: STAFF,
    clientWritable: true,
  },
  {
    path: '/stores/s1',
    data: { name: 'S', active: true },
    readers: EVERYONE_A,
    clientWritable: true,
  },
  {
    path: '/distributors/d1',
    data: { name: 'D1', balance: 0 },
    readers: [...STAFF_STORE, 'distributorA1', 'repA1'],
    clientWritable: true,
  },
  {
    path: '/vehicles/v1',
    data: { distributorId: 'd1', locationType: 'vehicle', locationId: 'v1' },
    readers: [...STAFF_STORE, 'distributorA1', 'repA1'],
    clientWritable: true,
  },
  {
    path: '/routes/r1',
    data: { distributorId: 'd1', name: 'R', repIds: [] },
    readers: [...OF_D1, 'repA1'],
    clientWritable: true,
  },
  {
    path: '/repCounters/rep1',
    data: { distributorId: 'd1' },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/repCounters/rep1/blocks/b1',
    data: { distributorId: 'd1' },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/repCounters/rep1/devices/dv1',
    data: { distributorId: 'd1' },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/customers/c1',
    data: { distributorId: 'd1', balance: 0, name: 'Shop' },
    readers: [...OF_D1, 'repA1'],
    clientWritable: true,
  },
  {
    path: '/customerRequests/q1',
    data: { distributorId: 'd1', repId: 'rep1', status: 'pending_approval', draft: {} },
    readers: [...OF_D1, 'repA1'],
    clientWritable: true,
  },
  {
    path: '/balanceAdjustments/a1',
    data: { distributorId: 'd1', type: 'opening' },
    readers: OF_D1,
    clientWritable: true,
  },
  {
    path: '/orders/o1',
    data: { distributorId: 'd1', status: 'placed' },
    readers: [...STAFF_STORE, 'distributorA1'],
    clientWritable: false,
  },
  {
    path: '/pickLists/o1',
    data: { distributorId: 'd1' },
    readers: STAFF_STORE,
    clientWritable: false,
  },
  {
    path: '/reservations/r1',
    data: { distributorId: 'd1' },
    readers: STAFF_STORE,
    clientWritable: false,
  },
  { path: '/reservedTotals/t1', data: { qty: 1 }, readers: STAFF_STORE, clientWritable: false },
  {
    path: '/notifications/n1',
    data: { audience: 'company', distributorId: 'd1' },
    readers: STAFF,
    clientWritable: false,
  },
  {
    path: '/smsLog/m1',
    data: { distributorId: 'd1', status: 'queued' },
    readers: STAFF,
    clientWritable: false,
  },
  {
    path: '/grns/g1',
    data: { distributorId: 'd1', status: 'sent', items: [] },
    readers: [...STAFF_STORE, 'distributorA1'],
    clientWritable: true,
  },
  {
    path: '/invoices/i1',
    data: { distributorId: 'd1', type: 'distributor_sale' },
    readers: OF_D1,
    clientWritable: true,
  },
  {
    path: '/payments/pay1',
    data: { distributorId: 'd1', type: 'distributor', status: 'received' },
    readers: OF_D1,
    clientWritable: true,
  },
  { path: '/returns/rt1', data: { distributorId: 'd1' }, readers: OF_D1, clientWritable: true },
  { path: '/attendance/at1', data: { distributorId: 'd1' }, readers: OF_D1, clientWritable: true },
  { path: '/visits/v1', data: { distributorId: 'd1' }, readers: OF_D1, clientWritable: true },
  {
    path: '/billCancellations/bc1',
    data: { distributorId: 'd1' },
    readers: STAFF,
    clientWritable: false,
  },
  {
    path: '/distributorLedger/l1',
    data: { distributorId: 'd1' },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/financeProcessed/f1',
    data: { distributorId: 'd1' },
    readers: STAFF,
    clientWritable: false,
  },
  {
    path: '/paymentAllocations/pa1',
    data: { distributorId: 'd1' },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/stockBalances/s1_p1',
    data: { distributorId: 'd1', qty: 3 },
    readers: [...STAFF_STORE, 'distributorA1', 'repA1'],
    clientWritable: false,
  },
  {
    path: '/stockMovements/m1',
    data: { distributorId: 'd1', type: 'opening' },
    readers: [...STAFF_STORE, 'distributorA1', 'repA1'],
    clientWritable: true,
  },
  // A distributor reads the refused movements that name it (to see why its own was refused).
  {
    path: '/stockErrors/e1',
    data: { reason: 'x', distributorId: 'd1' },
    readers: [...STAFF_STORE, 'distributorA1'],
    clientWritable: false,
  },
  // Adjustments above the approval limit: a distributor creates a pending one,
  // approveStockAdjust decides it. No client updates or deletes.
  {
    path: '/stockAdjustRequests/r1',
    data: { distributorId: 'd1', status: 'pending', type: 'adjustment' },
    readers: OF_D1,
    clientWritable: true,
  },
  {
    path: '/dailyStats/day_d1',
    data: { distributorId: 'd1', scope: 'd_d1' },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/statsTotals/d_d1',
    data: { distributorId: 'd1', scope: 'd_d1' },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/distributorBalances/d1',
    data: { distributorId: 'd1' },
    readers: OF_D1,
    clientWritable: false,
  },
  // A loading that has left draft: no client writes it any more. (A draft is
  // editable by its own distributor and may be discarded, so it is not a
  // server-only document; tests/rules/loading.rules.test.ts covers drafts.)
  {
    path: '/loadings/x1',
    data: { distributorId: 'd1', status: 'posted', loadingNo: 'LD-000001' },
    readers: OF_D1,
    clientWritable: false,
  },
  // Distributor operations: read-only for every client, scoped to one distributor.
  // Later prompts loosen only the collection they own.
  ...[
    'cashHandovers',
    'repShortages',
    'stocktakes',
    'chequeDeposits',
    'cashbook',
    'expenses',
    'marketReturns',
    'marketClaims',
  ].map((name): Entry => ({
    path: `/${name}/x1`,
    data: { distributorId: 'd1', status: 'counting' },
    readers: OF_D1,
    clientWritable: false,
  })),
  // Targets: the company assigns them (tests/rules/targets.rules.test.ts); the
  // distributor and the rep read them. No delete.
  {
    path: '/targets/rep1_2026-12',
    data: {
      distributorId: 'd1',
      repId: 'rep1',
      month: '2026-12',
      salesTarget: 100,
      collectionTarget: 100,
      note: '',
    },
    readers: [...OF_D1, 'repA1'],
    clientWritable: true,
  },
  // A day's cash count: its id is {distributorId}_{date}, and a distributor's read is
  // checked on that id (the page listens before the day is closed).
  {
    path: '/dayCashCloses/d1_2026-12-13',
    data: { distributorId: 'd1', counted: 0 },
    readers: OF_D1,
    clientWritable: false,
  },
  // Follow-ups on a shop's balance: the distributor and company staff write them
  // within the distributor (tests/rules/credit.rules.test.ts); a rep reads only its own.
  {
    path: '/followUps/x1',
    data: {
      distributorId: 'd1',
      customerId: 'c1',
      type: 'call',
      status: 'open',
      dueDate: '2026-12-13',
      note: '',
    },
    readers: OF_D1,
    clientWritable: true,
  },
  // A rep creates its own closing and resubmits it once rejected (see 'day closings'
  // below and closings.rules.test.ts); nobody else writes it from a client.
  {
    path: '/dayClosings/dc1',
    data: { distributorId: 'd1', repId: 'rep1', status: 'submitted' },
    readers: [...OF_D1, 'repA1'],
    clientWritable: true,
  },
  { path: '/counters/order', data: { value: 4 }, readers: STAFF, clientWritable: false },
  { path: '/auditLog/au1', data: { what: 'x' }, readers: STAFF, clientWritable: true },
  // Distributor books: money and claim records are written by functions only.
  {
    path: '/cashbook/cb1',
    data: { distributorId: 'd1', kind: 'expense', amount: -100 },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/marketClaims/mc1',
    data: { distributorId: 'd1', status: 'submitted', approvedValue: 0, creditNoteNo: null },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/cashHandovers/ch1',
    data: { distributorId: 'd1', amount: 100 },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/chequeDeposits/cd1',
    data: { distributorId: 'd1', status: 'deposited' },
    readers: OF_D1,
    clientWritable: false,
  },
  {
    path: '/repShortages/rs1',
    data: { distributorId: 'd1', amount: 100 },
    readers: OF_D1,
    clientWritable: false,
  },
  // Facts a client may append (the create rules are tested elsewhere):
  {
    path: '/marketReturns/MR-000001',
    data: { distributorId: 'd1', repId: 'rep1', status: 'collected' },
    readers: OF_D1,
    clientWritable: true,
  },
  {
    path: '/expenses/ex1',
    data: { distributorId: 'd1', amount: 100 },
    readers: OF_D1,
    clientWritable: true,
  },
  {
    path: '/stocktakes/st1',
    data: { distributorId: 'd1', status: 'counting', counts: {} },
    readers: OF_D1,
    clientWritable: true,
  },
  // Never reachable by any client:
  { path: '/statsProcessed/k1', data: { x: 1 }, readers: [], clientWritable: false },
  { path: '/stockProcessed/k1', data: { x: 1 }, readers: [], clientWritable: false },
  { path: '/anythingElse/z1', data: { x: 1 }, readers: [], clientWritable: false },
];

const B_PATH = `companies/${COMPANY_B}`;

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
    for (const entry of MATRIX) {
      await db.doc(`${A}${entry.path}`).set(entry.data);
      if (entry.path !== '') await db.doc(`${B_PATH}${entry.path}`).set(entry.data);
    }
    await db.doc(B_PATH).set({ name: 'B', settings: {} });
  });
});

describe('read matrix: who can read each collection', () => {
  for (const entry of MATRIX) {
    it(`${entry.path || '(company document)'}`, async () => {
      for (const key of ALL) {
        const ref = as(env, key).firestore().doc(`${A}${entry.path}`);
        if (entry.readers.includes(key)) await assertSucceeds(ref.get());
        else await assertFails(ref.get());
      }
    });
  }

  it('lets another company read its own tree and nothing of company A', async () => {
    for (const entry of MATRIX) {
      if (entry.path === '' || entry.readers.length === 0) continue;
      await assertFails(as(env, 'ownerB').firestore().doc(`${A}${entry.path}`).get());
    }
  });

  it('refuses signed-out reads everywhere', async () => {
    const anonymous = env.unauthenticatedContext().firestore();
    for (const entry of MATRIX) await assertFails(anonymous.doc(`${A}${entry.path}`).get());
  });
});

describe('write matrix: server-only collections refuse every client', () => {
  for (const entry of MATRIX.filter((e) => !e.clientWritable)) {
    it(`${entry.path}`, async () => {
      for (const key of ALL) {
        const ref = as(env, key).firestore().doc(`${A}${entry.path}`);
        await assertFails(ref.set({ ...entry.data, extra: 1 }));
        await assertFails(ref.update({ extra: 2 }));
        await assertFails(ref.delete());
      }
    });
  }
});

describe('nothing is ever hard-deleted by a client', () => {
  for (const entry of MATRIX.filter((e) => e.clientWritable && e.path !== '')) {
    it(`${entry.path}`, async () => {
      for (const key of ALL) {
        await assertFails(as(env, key).firestore().doc(`${A}${entry.path}`).delete());
      }
    });
  }
});

describe('derived fields cannot be written by clients', () => {
  it('customers.balance and lastBillAt', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertFails(db.doc(`${A}/customers/c1`).update({ balance: 5000 }));
    await assertFails(db.doc(`${A}/customers/c1`).update({ lastBillAt: new Date() }));
    await assertFails(db.doc(`${A}/customers/c1`).update({ creditHold: true }));
    await assertFails(db.doc(`${A}/customers/c1`).update({ creditHoldReason: 'x' }));
    await assertFails(
      db.doc(`${A}/customers/new2`).set({ distributorId: 'd1', name: 'N', creditHold: true }),
    );
    await assertFails(
      db.doc(`${A}/customers/new`).set({ distributorId: 'd1', name: 'N', balance: 1 }),
    );
    await assertSucceeds(db.doc(`${A}/customers/c1`).update({ name: 'Renamed' }));
  });

  it('distributors.balance and isSelf, even for the owner', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${A}/distributors/d1`).update({ balance: 99 }));
    await assertFails(db.doc(`${A}/distributors/d1`).update({ isSelf: true }));
    await assertFails(db.doc(`${A}/distributors/d9`).set({ name: 'x', balance: 1 }));
    await assertFails(db.doc(`${A}/distributors/d9`).set({ name: 'x', isSelf: true }));
    await assertFails(db.doc(`${A}/distributors/self`).set({ name: 'x' }));
    await assertSucceeds(db.doc(`${A}/distributors/d9`).set({ name: 'x' }));
  });

  it('distributors: a distributor writes only its own contact fields, never terms or balance', async () => {
    const own = as(env, 'distributorA1').firestore().doc(`${A}/distributors/d1`);
    const other = as(env, 'distributorA2').firestore().doc(`${A}/distributors/d1`);
    await assertSucceeds(own.update({ phone: '+94771112233', notes: 'x', updatedAt: stamp() }));
    for (const change of [
      { balance: 1 },
      { creditLimit: 1 },
      { tradeDiscountPercent: 1 },
      { paymentTermsDays: 1 },
      { code: 'X' },
      { active: false },
      { isSelf: true },
      { name: 'Renamed' },
    ]) {
      await assertFails(own.update(change));
    }
    await assertFails(other.update({ phone: '+94771112233' }));
    for (const key of ['storeA', 'repA1', 'ownerB'] as UserKey[]) {
      await assertFails(
        as(env, key).firestore().doc(`${A}/distributors/d1`).update({ phone: '+94771112233' }),
      );
    }
  });

  it('targets: only company staff write them', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc(`${A}/users/rep1`).set({ role: 'rep', distributorId: 'd1' });
    });
    const body = {
      distributorId: 'd1',
      repId: 'rep1',
      month: '2027-01',
      salesTarget: 100,
      collectionTarget: 100,
      note: '',
      createdBy: USERS.ownerA.uid,
      createdAt: stamp(),
    };
    const path = `${A}/targets/rep1_2027-01`;
    for (const key of ['distributorA1', 'storeA', 'repA1', 'ownerB'] as UserKey[]) {
      await assertFails(
        as(env, key)
          .firestore()
          .doc(path)
          .set({ ...body, createdBy: USERS[key].uid }),
      );
    }
    await assertSucceeds(as(env, 'ownerA').firestore().doc(path).set(body));
  });

  it('a customer cannot be moved to another distributor', async () => {
    await assertFails(
      as(env, 'ownerA').firestore().doc(`${A}/customers/c1`).update({
        distributorId: 'd2',
      }),
    );
  });
});

describe('cross-distributor writes', () => {
  it('distributor 2 cannot create or change distributor 1 documents', async () => {
    const db = as(env, 'distributorA2').firestore();
    await assertFails(db.doc(`${A}/customers/x`).set({ distributorId: 'd1', name: 'Steal' }));
    await assertFails(db.doc(`${A}/customers/c1`).update({ name: 'Hijack' }));
    await assertFails(db.doc(`${A}/vehicles/v1`).update({ name: 'Hijack' }));
    await assertFails(db.doc(`${A}/routes/r1`).update({ name: 'Hijack' }));
    await assertFails(
      db.doc(`${A}/balanceAdjustments/x`).set({
        type: 'opening',
        customerId: 'c1',
        distributorId: 'd1',
        amount: -5000,
        date: '2026-01-01',
        note: '',
        createdBy: USERS.distributorA2.uid,
        createdAt: stamp(),
      }),
    );
  });
});

describe('day closings', () => {
  const DATE = '2026-12-10';
  const closing = (extra: Record<string, unknown> = {}) => ({
    distributorId: 'd1',
    vehicleId: 'v1',
    repId: USERS.repA1.uid,
    date: DATE,
    status: 'submitted',
    version: 1,
    declared: { stock: [{ productId: 'p1', qty: 5 }], cash: 1000, cheques: 0, chequeCount: 0 },
    submittedBy: USERS.repA1.uid,
    submittedAt: stamp(),
    ...extra,
  });

  it('lets a rep create its own vehicle’s submitted closing', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(db.doc(`${A}/dayClosings/v1_${DATE}`).set(closing()));
  });

  it('refuses a closing for another rep, vehicle or distributor, or in another status', async () => {
    const db = as(env, 'repA1').firestore();
    await assertFails(db.doc(`${A}/dayClosings/v1_${DATE}`).set(closing({ repId: 'rep2' })));
    await assertFails(db.doc(`${A}/dayClosings/v1_${DATE}`).set(closing({ submittedBy: 'rep2' })));
    await assertFails(db.doc(`${A}/dayClosings/v1_${DATE}`).set(closing({ distributorId: 'd2' })));
    await assertFails(db.doc(`${A}/dayClosings/v2_${DATE}`).set(closing({ vehicleId: 'v2' })));
    await assertFails(db.doc(`${A}/dayClosings/v1_${DATE}`).set(closing({ status: 'approved' })));
    await assertFails(db.doc(`${A}/dayClosings/v1_${DATE}`).set(closing({ reviewedBy: 'x' })));
    await assertFails(db.doc(`${A}/dayClosings/v1_${DATE}`).set(closing({ expected: {} })));
    await assertFails(
      // A phone's own clock, a minute behind: "now" can equal the server's millisecond.
      db
        .doc(`${A}/dayClosings/v1_${DATE}`)
        .set(closing({ submittedAt: new Date(Date.now() - 60_000) })),
    );
    await assertFails(db.doc(`${A}/dayClosings/not-the-id`).set(closing()));
  });

  it('refuses every other role, and every update or status change', async () => {
    for (const key of ['ownerA', 'managerA', 'storeA', 'distributorA1', 'distributorA2'] as const) {
      const db = as(env, key).firestore();
      await assertFails(
        db.doc(`${A}/dayClosings/v1_${DATE}`).set(closing({ submittedBy: USERS[key].uid })),
      );
    }
    for (const key of EVERYONE_A) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/dayClosings/dc1`).update({ status: 'approved' }));
    }
  });

  it('shows a rep only its own closing, and not another distributor to anyone', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context
        .firestore()
        .doc(`${A}/dayClosings/other-rep`)
        .set({ distributorId: 'd1', repId: 'rep9', status: 'submitted' });
    });
    await assertSucceeds(as(env, 'repA1').firestore().doc(`${A}/dayClosings/dc1`).get());
    await assertFails(as(env, 'repA1').firestore().doc(`${A}/dayClosings/other-rep`).get());
    await assertSucceeds(
      as(env, 'distributorA1').firestore().doc(`${A}/dayClosings/other-rep`).get(),
    );
    await assertFails(as(env, 'distributorA2').firestore().doc(`${A}/dayClosings/dc1`).get());
  });
});

describe('audit log', () => {
  const entry = (uid: string, role: string, extra: Record<string, string>) => ({
    at: stamp(),
    what: 'customer.create',
    who: { uid, role },
    old: {},
    new: {},
    ...extra,
  });

  it('a distributor can log changes to its own customers, so saving a customer works', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(
      db
        .collection(`${A}/auditLog`)
        .add(
          entry(USERS.distributorA1.uid, 'distributor', { distributorId: 'd1', customerId: 'c1' }),
        ),
    );
  });

  it('a distributor cannot log under another distributor, without one, or read the log', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertFails(
      db
        .collection(`${A}/auditLog`)
        .add(entry(USERS.distributorA1.uid, 'distributor', { distributorId: 'd2' })),
    );
    await assertFails(
      db.collection(`${A}/auditLog`).add(entry(USERS.distributorA1.uid, 'distributor', {})),
    );
    await assertFails(
      db
        .collection(`${A}/auditLog`)
        .add(entry(USERS.repA1.uid, 'distributor', { distributorId: 'd1' })),
    );
    await assertFails(db.doc(`${A}/auditLog/au1`).get());
  });

  it('a rep and a store user cannot write the log', async () => {
    for (const key of ['repA1', 'storeA'] as const) {
      const db = as(env, key).firestore();
      await assertFails(
        db
          .collection(`${A}/auditLog`)
          .add(entry(USERS[key].uid, key === 'repA1' ? 'rep' : 'store', { distributorId: 'd1' })),
      );
    }
  });
});

describe('status fields', () => {
  it('a GRN status cannot be changed by any client, and only drafts are editable', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await context
        .firestore()
        .doc(`${A}/grns/draft1`)
        .set({
          status: 'draft',
          distributorId: 'd1',
          fromStoreId: 's1',
          items: [{ productId: 'p1', qtySent: 1 }],
          notes: '',
          vehicleNo: '',
          driverName: '',
          createdBy: USERS.ownerA.uid,
          createdAt: now(),
          updatedAt: now(),
        });
    });
    for (const key of ['ownerA', 'managerA', 'storeA', 'distributorA1'] as UserKey[]) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/grns/draft1`).update({ status: 'approved' }));
      await assertFails(db.doc(`${A}/grns/g1`).update({ notes: 'edit a sent GRN' }));
    }
  });

  it('a payment status cannot be changed by a client (only setPaymentStatus)', async () => {
    for (const key of ['ownerA', 'managerA', 'distributorA1'] as UserKey[]) {
      await assertFails(
        as(env, key).firestore().doc(`${A}/payments/pay1`).update({ status: 'banked' }),
      );
    }
  });

  it('an order status cannot be changed by a client', async () => {
    for (const key of EVERYONE_A) {
      await assertFails(
        as(env, key).firestore().doc(`${A}/orders/o1`).update({ status: 'billed' }),
      );
    }
  });

  it('a client cannot create a distributor bill', async () => {
    for (const key of ['ownerA', 'managerA', 'distributorA1'] as UserKey[]) {
      await assertFails(
        as(env, key).firestore().doc(`${A}/invoices/fake`).set({
          type: 'distributor_sale',
          distributorId: 'd1',
          createdBy: USERS[key].uid,
          total: 1,
        }),
      );
    }
  });
});

describe('settings cannot be set to nonsense', () => {
  const owner = () => as(env, 'ownerA').firestore();
  it('keeps the VAT rate a whole percent between 0 and 100', async () => {
    const ref = owner().doc(A);
    await assertFails(ref.update({ 'settings.vatRate': 1800 }));
    await assertFails(ref.update({ 'settings.vatRate': -1 }));
    await assertFails(ref.update({ 'settings.vatRate': 18.5 }));
    await assertFails(ref.update({ 'settings.vatRate': '18' }));
    await assertSucceeds(ref.update({ 'settings.vatRate': 18 }));
  });
  it('keeps the stock approval limit whole cents of 0 or more', async () => {
    const ref = owner().doc(A);
    await assertFails(ref.update({ 'settings.stockAdjustApprovalValue': -1 }));
    await assertFails(ref.update({ 'settings.stockAdjustApprovalValue': 99.5 }));
    await assertFails(ref.update({ 'settings.stockAdjustApprovalValue': '5000' }));
    await assertFails(ref.update({ 'settings.stockAdjustApprovalValue': 100000000001 }));
    await assertSucceeds(ref.update({ 'settings.stockAdjustApprovalValue': 500000 }));
    await assertSucceeds(
      as(env, 'managerA').firestore().doc(A).update({ 'settings.stockAdjustApprovalValue': 0 }),
    );
    for (const key of ['distributorA1', 'storeA', 'repA1'] as const) {
      await assertFails(
        as(env, key).firestore().doc(A).update({ 'settings.stockAdjustApprovalValue': 1 }),
      );
    }
  });
  it('bounds payment terms, discount cap and credit mode', async () => {
    const ref = owner().doc(A);
    await assertFails(ref.update({ 'settings.defaultPaymentTermsDays': -5 }));
    await assertFails(ref.update({ 'settings.maxRepDiscountPercent': 101 }));
    await assertFails(ref.update({ 'settings.creditLimitMode': 'ignore' }));
    await assertSucceeds(ref.update({ 'settings.defaultPaymentTermsDays': 45 }));
  });
  it('never lets a client change the mode, plan or SMS sender', async () => {
    const ref = owner().doc(A);
    await assertFails(ref.update({ 'settings.mode': 'direct' }));
    await assertFails(ref.update({ mode: 'direct' }));
    await assertFails(ref.update({ plan: 'pro' }));
    await assertFails(ref.update({ 'settings.smsSenderId': 'EVIL' }));
  });
});

it('the matrix covers a sample of every collection in the rules file', () => {
  const paths = new Set(MATRIX.map((e) => e.path.split('/')[1]));
  for (const name of [
    'users',
    'products',
    'categories',
    'brands',
    'priceLists',
    'stores',
    'distributors',
    'vehicles',
    'routes',
    'repCounters',
    'customers',
    'customerRequests',
    'balanceAdjustments',
    'orders',
    'pickLists',
    'reservations',
    'reservedTotals',
    'notifications',
    'smsLog',
    'grns',
    'invoices',
    'payments',
    'returns',
    'attendance',
    'visits',
    'billCancellations',
    'distributorLedger',
    'financeProcessed',
    'paymentAllocations',
    'stockBalances',
    'stockMovements',
    'stockErrors',
    'stockAdjustRequests',
    'dailyStats',
    'statsTotals',
    'distributorBalances',
    'loadings',
    'dayClosings',
    'cashHandovers',
    'repShortages',
    'stocktakes',
    'followUps',
    'chequeDeposits',
    'cashbook',
    'expenses',
    'dayCashCloses',
    'marketReturns',
    'marketClaims',
    'targets',
    'counters',
    'auditLog',
  ]) {
    expect(paths.has(name), name).toBe(true);
  }
});
