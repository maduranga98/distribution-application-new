import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import { ALL_ACTIONS, PERMISSIONS, type Action } from '../../src/lib/permissions';
import type { Role } from '../../src/lib/access';
import { COMPANY_A, COMPANY_B, USERS, as, createEnv, type UserKey } from './helpers';

const A = `companies/${COMPANY_A}`;
const B = `companies/${COMPANY_B}`;

let env: RulesTestEnvironment;

async function seed(): Promise<void> {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const company = (name: string) => ({
      name,
      mode: 'principal',
      plan: 'standard',
      invoicePrefix: 'DEMO',
      timezone: 'Asia/Colombo',
      active: true,
      settings: { mode: 'principal', vatRate: 18 },
    });
    await db.doc(A).set(company('Company A'));
    await db.doc(B).set(company('Company B'));

    await db.doc(`${A}/products/p1`).set({ name: 'Tea', active: true });
    await db.doc(`${A}/stores/s1`).set({ name: 'Main', active: true });
    await db.doc(`${A}/distributors/d1`).set({ name: 'Dist 1', active: true });
    await db.doc(`${A}/distributors/d2`).set({ name: 'Dist 2', active: true });
    await db.doc(`${A}/vehicles/v1`).set({ distributorId: 'd1', active: true });
    await db.doc(`${A}/repCounters/rep1`).set({ distributorId: 'd1', repId: 'rep1', lastEnd: 300 });
    // Distributor operations: one sample each, for the read probes below.
    for (const name of ['loadings', 'repShortages', 'cashbook', 'marketReturns']) {
      await db.doc(`${A}/${name}/x1`).set({ distributorId: 'd1' });
    }
    await db.doc(`${A}/customers/c1`).set({ distributorId: 'd1', name: 'Shop 1', balance: 500 });
    await db.doc(`${A}/customers/c2`).set({ distributorId: 'd2', name: 'Shop 2', balance: 0 });
    await db.doc(`${B}/customers/cb1`).set({ distributorId: 'd1', name: 'Other tenant shop' });
    await db.doc(`${B}/products/pb1`).set({ name: 'Other tenant product' });

    const order = { status: 'placed', createdBy: 'rep1' };
    await db.doc(`${A}/orders/o1`).set({ ...order, distributorId: 'd1', repId: 'rep1' });
    await db.doc(`${A}/orders/o2`).set({ ...order, distributorId: 'd2', repId: 'rep9' });
    await db.doc(`${A}/orders/o-approved`).set({
      ...order,
      status: 'accepted',
      distributorId: 'd1',
      repId: 'rep1',
    });
    await db
      .doc(`${A}/grns/g1`)
      .set({ status: 'sent', distributorId: 'd1', createdBy: 'x', items: [] });
    await db.doc(`${A}/invoices/i1`).set({ distributorId: 'd1', repId: 'rep1', createdBy: 'rep1' });
    await db.doc(`${A}/invoices/i2`).set({ distributorId: 'd2', repId: 'rep9', createdBy: 'rep9' });
    await db
      .doc(`${A}/payments/pay1`)
      .set({ distributorId: 'd1', repId: 'rep1', createdBy: 'rep1' });
    await db.doc(`${A}/invoices/DB-000001`).set({
      type: 'distributor_sale',
      distributorId: 'd1',
      status: 'issued',
      totals: { total: 1 },
    });
    await db.doc(`${A}/distributorLedger/DB-000001`).set({ distributorId: 'd1', amount: 1 });
    await db.doc(`${A}/billCancellations/DB-000001`).set({ distributorId: 'd1', reason: 'x' });
    await db.doc(`${A}/paymentAllocations/pa1`).set({ distributorId: 'd1', billId: 'DB-000001' });
    await db.doc(`${A}/stockBalances/sb1`).set({ distributorId: 'd1', qty: 10 });
    await db.doc(`${A}/dailyStats/ds1`).set({ distributorId: 'd1', sales: 100 });
    await db.doc(`${A}/distributorBalances/db1`).set({ distributorId: 'd1', balance: 0 });
    await db.doc(`${A}/counters/order`).set({ value: 7 });
    await db.doc(`${A}/users/user-rep`).set({ role: 'rep', distributorId: 'd1', active: true });
    await db.doc(`${A}/users/owner-a`).set({ role: 'owner', active: true });
  });
}

beforeAll(async () => {
  env = await createEnv({ firestore: true });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});

describe('tenant isolation', () => {
  it('lets a user read their own company', async () => {
    await assertSucceeds(as(env, 'ownerA').firestore().doc(`${A}/products/p1`).get());
  });

  it("stops a company A user reading company B's data", async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${B}`).get());
    await assertFails(db.doc(`${B}/products/pb1`).get());
    await assertFails(db.doc(`${B}/customers/cb1`).get());
    await assertFails(db.collection(`${B}/customers`).get());
  });

  it('stops a company A user writing into company B', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${B}/products/new`).set({ name: 'x' }));
    await assertFails(db.doc(`${B}/products/pb1`).update({ name: 'changed' }));
  });

  it('denies signed-out users and users without a company claim', async () => {
    await assertFails(env.unauthenticatedContext().firestore().doc(`${A}/products/p1`).get());
    const noClaims = env.authenticatedContext('nobody', {}).firestore();
    await assertFails(noClaims.doc(`${A}/products/p1`).get());
    const admin = env.authenticatedContext('admin', { platformAdmin: true }).firestore();
    await assertFails(admin.doc(`${A}/products/p1`).get());
  });

  it('denies paths outside the rules', async () => {
    await assertFails(as(env, 'ownerA').firestore().doc('platform/secrets').get());
  });
});

describe('distributor scope', () => {
  it('lets a distributor read only its own distributorId documents', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.doc(`${A}/customers/c1`).get());
    await assertFails(db.doc(`${A}/customers/c2`).get());
    await assertSucceeds(db.doc(`${A}/orders/o1`).get());
    await assertFails(db.doc(`${A}/orders/o2`).get());
    await assertFails(db.doc(`${A}/invoices/i2`).get());
  });

  it('allows a filtered list but rejects an unfiltered one', async () => {
    const db = as(env, 'distributorA1').firestore();
    const own = await assertSucceeds(
      db.collection(`${A}/customers`).where('distributorId', '==', 'd1').get(),
    );
    expect(own.docs.map((d) => d.id)).toEqual(['c1']);
    await assertFails(db.collection(`${A}/customers`).get());
    await assertFails(db.collection(`${A}/customers`).where('distributorId', '==', 'd2').get());
  });

  it('keeps one distributor out of the other distributors company-level records', async () => {
    const db = as(env, 'distributorA2').firestore();
    await assertSucceeds(db.doc(`${A}/distributors/d2`).get());
    await assertFails(db.doc(`${A}/distributors/d1`).get());
    await assertFails(db.doc(`${A}/dailyStats/ds1`).get());
    await assertFails(db.doc(`${A}/stockBalances/sb1`).get());
  });

  it('cannot create a customer for another distributor or move one', async () => {
    const db = as(env, 'distributorA1').firestore();
    await assertSucceeds(db.doc(`${A}/customers/new`).set({ distributorId: 'd1', name: 'New' }));
    await assertFails(db.doc(`${A}/customers/new2`).set({ distributorId: 'd2', name: 'New' }));
    await assertFails(db.doc(`${A}/customers/c1`).update({ distributorId: 'd2' }));
  });

  it('lets staff and the store role see every distributor', async () => {
    await assertSucceeds(as(env, 'managerA').firestore().doc(`${A}/customers/c2`).get());
    await assertSucceeds(as(env, 'storeA').firestore().doc(`${A}/orders/o2`).get());
  });
});

describe('reps: create-only facts', () => {
  it('cannot edit or delete an invoice', async () => {
    const db = as(env, 'repA1').firestore();
    await assertFails(db.doc(`${A}/invoices/i1`).update({ total: 1 }));
    await assertFails(db.doc(`${A}/invoices/i1`).set({ distributorId: 'd1', repId: 'rep1' }));
    await assertFails(db.doc(`${A}/invoices/i1`).delete());
  });

  it('creates invoices as themselves for their own distributor only', async () => {
    const db = as(env, 'repA1').firestore();
    const fact = { distributorId: 'd1', repId: 'rep1', createdBy: 'rep1', total: 100 };
    await assertSucceeds(db.doc(`${A}/invoices/new`).set(fact));
    await assertFails(db.doc(`${A}/invoices/n2`).set({ ...fact, distributorId: 'd2' }));
    await assertFails(db.doc(`${A}/invoices/n3`).set({ ...fact, repId: 'rep9' }));
    await assertFails(db.doc(`${A}/invoices/n4`).set({ ...fact, createdBy: 'rep9' }));
  });

  it('reads only their own invoices and orders', async () => {
    const db = as(env, 'repA1').firestore();
    await assertSucceeds(db.doc(`${A}/invoices/i1`).get());
    await assertFails(db.doc(`${A}/invoices/i2`).get());
    await assertSucceeds(db.doc(`${A}/orders/o1`).get());
    await assertFails(db.doc(`${A}/orders/o2`).get());
  });

  it('no one, not even the owner, can edit or delete an invoice', async () => {
    for (const key of ['ownerA', 'managerA', 'distributorA1'] as UserKey[]) {
      const db = as(env, key).firestore();
      await assertFails(db.doc(`${A}/invoices/i1`).update({ total: 1 }));
      await assertFails(db.doc(`${A}/invoices/i1`).delete());
    }
  });
});

describe('master data', () => {
  it('lets owner and manager write products', async () => {
    await assertSucceeds(as(env, 'ownerA').firestore().doc(`${A}/products/n1`).set({ name: 'x' }));
    await assertSucceeds(
      as(env, 'managerA').firestore().doc(`${A}/products/p1`).update({ name: 'Tea 2' }),
    );
  });

  it('stops store, distributor and rep writing products', async () => {
    for (const key of ['storeA', 'distributorA1', 'repA1'] as UserKey[]) {
      await assertFails(as(env, key).firestore().doc(`${A}/products/n2`).set({ name: 'x' }));
    }
  });

  it('never allows a hard delete', async () => {
    await assertFails(as(env, 'ownerA').firestore().doc(`${A}/products/p1`).delete());
    await assertFails(as(env, 'ownerA').firestore().doc(`${A}/customers/c1`).delete());
  });

  it('lets only the owner and manager edit settings, never the mode or plan', async () => {
    const owner = as(env, 'ownerA').firestore();
    await assertSucceeds(owner.doc(A).update({ 'settings.vatRate': 18, name: 'Company A Ltd' }));
    await assertFails(owner.doc(A).update({ 'settings.mode': 'direct' }));
    await assertFails(owner.doc(A).update({ mode: 'direct' }));
    await assertFails(owner.doc(A).update({ plan: 'pro' }));
    await assertFails(owner.doc(A).update({ invoicePrefix: 'X' }));
    await assertSucceeds(as(env, 'managerA').firestore().doc(A).update({ name: 'Company A' }));
    await assertFails(as(env, 'storeA').firestore().doc(A).update({ name: 'x' }));
  });
});

describe('derived values and workflow status are server-only', () => {
  it('blocks writes to balances, stock, stats, counters and bills', async () => {
    const db = as(env, 'ownerA').firestore();
    await assertFails(db.doc(`${A}/customers/c1`).update({ balance: 0 }));
    await assertFails(db.doc(`${A}/customers/new`).set({ distributorId: 'd1', balance: 5 }));
    await assertFails(db.doc(`${A}/distributors/d1`).update({ balance: 5 }));
    await assertFails(db.doc(`${A}/stockBalances/sb1`).update({ qty: 99 }));
    await assertFails(db.doc(`${A}/stockBalances/new`).set({ distributorId: 'd1', qty: 1 }));
    await assertFails(db.doc(`${A}/dailyStats/ds1`).update({ sales: 1 }));
    await assertFails(db.doc(`${A}/distributorBalances/db1`).update({ balance: 1 }));
    await assertFails(db.doc(`${A}/invoices/DB-000001`).update({ status: 'paid' }));
    await assertFails(db.doc(`${A}/invoices/DB-000001`).delete());
    await assertFails(
      db.doc(`${A}/invoices/DB-000002`).set({ type: 'distributor_sale', distributorId: 'd1' }),
    );
    await assertFails(db.doc(`${A}/distributorLedger/DB-000001`).update({ amount: 0 }));
    await assertFails(db.doc(`${A}/distributorLedger/x`).set({ distributorId: 'd1', amount: 1 }));
    await assertFails(db.doc(`${A}/billCancellations/x`).set({ distributorId: 'd1' }));
    await assertFails(db.doc(`${A}/paymentAllocations/x`).set({ distributorId: 'd1' }));
    await assertFails(db.doc(`${A}/counters/order`).update({ value: 1 }));
    // Staff may read counters (settings shows the next number); nobody may write.
    await assertSucceeds(db.doc(`${A}/counters/order`).get());
    await assertFails(as(env, 'storeA').firestore().doc(`${A}/counters/order`).get());
  });

  it('still lets a manager edit the other customer fields', async () => {
    await assertSucceeds(
      as(env, 'managerA').firestore().doc(`${A}/customers/c1`).update({ name: 'Renamed' }),
    );
  });

  it('never lets a client create an order', async () => {
    const order = { distributorId: 'd1', repId: 'rep1', createdBy: 'rep1', status: 'placed' };
    for (const key of ['repA1', 'distributorA1', 'managerA', 'ownerA'] as const) {
      const db = as(env, key).firestore();
      await assertFails(
        db.doc(`${A}/orders/new-${key}`).set({ ...order, createdBy: USERS[key].uid }),
      );
    }
  });

  it('never lets a client change an order', async () => {
    const owner = as(env, 'ownerA').firestore();
    await assertFails(owner.doc(`${A}/orders/o1`).update({ status: 'accepted' }));
    await assertFails(owner.doc(`${A}/orders/o1`).update({ orderNo: 'ORD-000001' }));
    await assertFails(owner.doc(`${A}/orders/o1`).update({ notes: 'edited' }));
    await assertFails(
      as(env, 'distributorA1').firestore().doc(`${A}/orders/o1`).update({ notes: 'x' }),
    );
    await assertFails(owner.doc(`${A}/orders/o1`).delete());
  });

  it('blocks client writes to users', async () => {
    const owner = as(env, 'ownerA').firestore();
    await assertFails(owner.doc(`${A}/users/new`).set({ role: 'manager' }));
    await assertFails(owner.doc(`${A}/users/user-rep`).update({ role: 'owner' }));
  });
});

describe('users collection reads', () => {
  it('lets a user read their own profile', async () => {
    await assertSucceeds(as(env, 'ownerA').firestore().doc(`${A}/users/owner-a`).get());
  });

  it('lets a distributor read only its own reps', async () => {
    await assertSucceeds(as(env, 'distributorA1').firestore().doc(`${A}/users/user-rep`).get());
    await assertFails(as(env, 'distributorA2').firestore().doc(`${A}/users/user-rep`).get());
    await assertFails(as(env, 'repA1').firestore().doc(`${A}/users/user-rep`).get());
  });
});

// Every rules-enforced action in src/lib/permissions.ts is probed for every role,
// so the table and the rules cannot drift apart.
type Probe = (db: ReturnType<ReturnType<typeof as>['firestore']>, uid: string) => Promise<unknown>;

const PROBES: Partial<Record<Action, Probe>> = {
  'settings.update': (db) => db.doc(A).update({ 'settings.vatRate': 18 }),
  'masterData.read': (db) => db.doc(`${A}/products/p1`).get(),
  'masterData.write': (db) => db.doc(`${A}/products/probe`).set({ name: 'probe' }),
  // Reading is owner and manager only, like every costing write.
  'costing.manage': (db) => db.doc(`${A}/productCostings/probe`).get(),
  'customer.read': (db) => db.doc(`${A}/customers/c1`).get(),
  'customer.write': (db) =>
    db.doc(`${A}/customers/probe`).set({ distributorId: 'd1', name: 'probe' }),
  'order.read': (db) => db.doc(`${A}/orders/o1`).get(),
  'grn.read': (db) => db.doc(`${A}/grns/g1`).get(),
  'grn.create': (db, uid) =>
    db.doc(`${A}/grns/probe`).set({
      status: 'draft',
      distributorId: 'd1',
      fromStoreId: 's1',
      items: [{ productId: 'p1', qtySent: 1 }],
      notes: '',
      vehicleNo: '',
      driverName: '',
      createdBy: uid,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    }),
  'invoice.read': (db) => db.doc(`${A}/invoices/i1`).get(),
  'invoice.create': (db, uid) =>
    db.doc(`${A}/invoices/probe`).set({ distributorId: 'd1', repId: 'rep1', createdBy: uid }),
  'payment.read': (db) => db.doc(`${A}/payments/pay1`).get(),
  // Company staff may record a distributor's payment; a distributor or rep a customer's.
  // One probe serves every role by trying each shape.
  'payment.create': async (db, uid) => {
    const base = {
      amount: 1000,
      method: 'cash',
      reference: '',
      allocations: [],
      status: 'received',
      receivedBy: uid,
      createdBy: uid,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    };
    try {
      return await db.doc(`${A}/payments/probe-customer`).set({
        ...base,
        type: 'customer',
        partyId: 'c1',
        distributorId: 'd1',
        repId: uid,
      });
    } catch {
      return db
        .doc(`${A}/payments/probe-distributor`)
        .set({ ...base, type: 'distributor', partyId: 'd1', distributorId: 'd1' });
    }
  },
  'bill.read': (db) => db.doc(`${A}/invoices/DB-000001`).get(),
  'stock.read': (db) => db.doc(`${A}/stockBalances/sb1`).get(),
  'material.read': (db) => db.doc(`${A}/materialBalances/probe`).get(),
  // Staff and store adjust a store; a distributor adjusts its own warehouse and must
  // carry its distributorId. One probe serves every role by trying each shape.
  'stock.adjust': async (db, uid) => {
    const movement = {
      type: 'adjustment',
      productId: 'p1',
      qty: 3,
      fromLocation: null,
      refType: 'manual',
      refId: '',
      note: 'probe',
      createdBy: uid,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    };
    try {
      return await db
        .doc(`${A}/stockMovements/probe-store`)
        .set({ ...movement, toLocation: 'store_s1' });
    } catch {
      return db
        .doc(`${A}/stockMovements/probe-own`)
        .set({ ...movement, toLocation: 'dist_d1', distributorId: 'd1' });
    }
  },
  'loading.read': (db) => db.doc(`${A}/loadings/x1`).get(),
  // A distributor's own draft; every other role is refused by the same document.
  'loading.write': (db, uid) =>
    db.doc(`${A}/loadings/probe`).set({
      date: '2026-12-12',
      distributorId: 'd1',
      vehicleId: 'v1',
      repId: 'rep1',
      status: 'draft',
      loadingNo: '',
      lines: [{ productId: 'p1', name: 'Tea', qty: 12, unitPrice: 1000 }],
      totalValue: 12_000,
      note: '',
      createdBy: uid,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    }),
  'closing.read': (db) => db.doc(`${A}/repShortages/x1`).get(),
  'cashbook.read': (db) => db.doc(`${A}/cashbook/x1`).get(),
  'accounts.read': (db) => db.doc(`${A}/companyEntries/x1`).get(),
  'purchase.read': (db) => db.doc(`${A}/purchaseOrders/x1`).get(),
  'accounts.write': (db, uid) =>
    db.doc(`${A}/companyEntries/probe`).set({
      kind: 'expense',
      date: '2026-12-12',
      amount: 1_000,
      accountId: '',
      toAccountId: '',
      category: 'rent',
      payee: '',
      note: '',
      vat: 0,
      dueDate: '',
      refId: '',
      reversesId: '',
      createdBy: uid,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    }),
  // A distributor's own expense; every other role is refused by the same document.
  'cashbook.write': (db, uid) =>
    db.doc(`${A}/expenses/probe`).set({
      distributorId: 'd1',
      date: '2026-12-12',
      category: 'fuel',
      amount: 20_000,
      note: 'Fuel',
      createdBy: uid,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    }),
  'marketReturn.read': (db) => db.doc(`${A}/marketReturns/x1`).get(),
  'report.read': (db) => db.doc(`${A}/dailyStats/ds1`).get(),
  'user.read': (db) => db.doc(`${A}/users/user-rep`).get(),
  'vehicle.write': (db) =>
    db
      .doc(`${A}/vehicles/probe`)
      .set({ distributorId: 'd1', locationType: 'vehicle', locationId: 'probe', active: true }),
  'route.write': (db) =>
    db.doc(`${A}/routes/probe`).set({ distributorId: 'd1', name: 'probe', repIds: [] }),
  'repBlock.read': (db) => db.doc(`${A}/repCounters/rep1`).get(),
};

/**
 * Enforced by callable functions or the UI, covered by the function tests. The
 * distributor-operations writes at the end are functions-only for now (the rules
 * keep those collections read-only); the prompt that adds each screen opens its
 * collection in the rules and moves the action into PROBES.
 */
const NOT_IN_RULES: readonly Action[] = [
  'dashboard.open',
  // A narrower second update rule on distributors/{id}: a distributor edits its own
  // contact fields. Owner and manager reach the same fields through masterData.write,
  // so a per-role probe cannot tell the two apart; tests/rules/distributors.rules.test.ts
  // and the security matrix pin the allowed and refused fields instead.
  'distributor.updateContact',
  // postMaterialMovement and recordProduction; materials.emulator.test.ts covers them.
  'material.move',
  // savePurchaseOrder, receivePurchase and the rest; purchasing.emulator.test.ts covers them.
  'purchase.order',
  'purchase.receive',
  'order.create',
  'order.advance',
  'grn.send',
  'grn.approve',
  'grn.reject',
  'grn.cancel',
  'user.create',
  'user.createManager',
  'user.setActive',
  'user.update',
  'user.resetPassword',
  'repBlock.void',
  'repDevice.revoke',
  'loading.post',
  'loading.cancel',
  'closing.review',
  'credit.manage',
  'cheque.deposit',
  'marketReturn.inspect',
  'claim.submit',
  'claim.decide',
  'target.write',
];

const ROLE_USER: Record<Role, UserKey> = {
  owner: 'ownerA',
  manager: 'managerA',
  store: 'storeA',
  distributor: 'distributorA1',
  rep: 'repA1',
};

describe('rules follow the permissions table', () => {
  it('has a probe or a documented exemption for every action', () => {
    for (const action of ALL_ACTIONS) {
      expect(PROBES[action] !== undefined || NOT_IN_RULES.includes(action), action).toBe(true);
    }
  });

  const roles = Object.keys(PERMISSIONS) as Role[];
  for (const [action, probe] of Object.entries(PROBES) as [Action, Probe][]) {
    for (const role of roles) {
      const allowed = (PERMISSIONS[role] as readonly Action[]).includes(action);
      it(`${role} ${allowed ? 'can' : 'cannot'} ${action}`, async () => {
        const key = ROLE_USER[role];
        const db = as(env, key).firestore();
        const attempt = probe(db, USERS[key].uid);
        await (allowed ? assertSucceeds(attempt) : assertFails(attempt));
      });
    }
  }
});
