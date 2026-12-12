import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { adminAuth, adminDb } from '../admin';
import { colomboToday } from '../orders/billing';
import { buildDemoPlan, outstandingOf } from './plan';
import { runResetDemo } from './resetDemo';
import { DEMO_FLAG } from './seed';

const db = adminDb();

async function demoCompanies() {
  return db.collection('companies').where(DEMO_FLAG, '==', true).get();
}

describe('the demo company', () => {
  it('is seeded with consistent derived data, and a reset replaces it without touching real companies', async () => {
    const real = db.doc(`companies/real-${randomUUID()}`);
    await real.set({ name: 'A Real Company', mode: 'principal' });
    await real.collection('customers').doc('c1').set({ name: 'Keep me', balance: 123 });

    const first = await runResetDemo('test-admin', db);
    const plan = buildDemoPlan(colomboToday());
    expect(first.counts).toMatchObject({ distributors: 3, products: 60, customers: 300 });
    expect(first.counts.orders).toBe(plan.orders.length);
    expect(first.logins.map((login) => login.role).sort()).toEqual([
      'distributor',
      'distributor',
      'distributor',
      'manager',
      'owner',
      'store',
    ]);

    const company = db.doc(`companies/${first.companyId}`);
    expect((await company.collection('customers').get()).size).toBe(300);
    expect((await company.collection('products').get()).size).toBe(60);
    expect((await company.collection('invoices').get()).size).toBe(first.counts.bills);

    // Each distributor owes exactly what its unpaid bills add up to.
    const distributors = await company.collection('distributors').get();
    for (const distributor of plan.distributors) {
      const doc = distributors.docs.find((d) => d.get('code') === distributor.code);
      const expected = plan.orders
        .filter((order) => order.distributorKey === distributor.key)
        .reduce((sum, order) => sum + outstandingOf(order), 0);
      expect(doc?.get('balance'), distributor.code).toBe(expected);
    }

    // Stock: everything the store sent is at the distributors; the rest is in the store.
    const balances = await company.collection('stockBalances').get();
    const sentByProduct = new Map<string, number>();
    for (const order of plan.orders.filter((o) => o.state === 'received')) {
      for (const line of order.lines) {
        sentByProduct.set(line.productKey, (sentByProduct.get(line.productKey) ?? 0) + line.qty);
      }
    }
    for (const product of plan.products) {
      const sent = sentByProduct.get(product.key) ?? 0;
      const store = balances.docs.find(
        (d) => d.get('productId') === `demo-${product.key}` && d.get('locationType') === 'store',
      );
      expect(store?.get('qty'), product.code).toBe((plan.openingStock[product.key] ?? 0) - sent);
      const atDistributors = balances.docs
        .filter(
          (d) =>
            d.get('productId') === `demo-${product.key}` && d.get('locationType') === 'distributor',
        )
        .reduce((sum, d) => sum + Number(d.get('qty')), 0);
      expect(atDistributors, product.code).toBe(sent);
    }

    // The demo owner can sign in with the printed password.
    const owner = await adminAuth().getUserByEmail(first.ownerEmail);
    expect(owner.customClaims).toMatchObject({ companyId: first.companyId, role: 'owner' });

    // Reset: one demo company again, the old one and its logins gone, the real company intact.
    const second = await runResetDemo('test-admin', db);
    expect(second.companyId).not.toBe(first.companyId);
    expect((await demoCompanies()).docs.map((d) => d.id)).toEqual([second.companyId]);
    expect((await company.get()).exists).toBe(false);
    expect((await real.get()).get('name')).toBe('A Real Company');
    expect((await real.collection('customers').doc('c1').get()).get('balance')).toBe(123);
    expect((await adminAuth().getUserByEmail(second.ownerEmail)).uid).not.toBe(owner.uid);
  }, 240_000);

  it('refuses to run two resets at once', async () => {
    const a = runResetDemo('admin-a', db);
    const b = runResetDemo('admin-b', db);
    const outcomes = await Promise.allSettled([a, b]);
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    const failed = outcomes.find((o) => o.status === 'rejected');
    expect(String((failed as PromiseRejectedResult).reason)).toContain('already running');
  }, 240_000);
});
